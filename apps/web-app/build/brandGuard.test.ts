import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { brandConfig } from "@app/core";
import { DEV_PUBLIC_KEYS } from "@app/core";
import { allowDevLicenseKeys, assertBrandAllowed, assertProductionLicenseKeys, parseStagingExtraKeys, scanDistForDevLicenseKeys } from "./brandGuard.ts";

const real = { ...brandConfig, isPlaceholder: false, appOrigin: "https://app.test", landingOrigin: "https://www.test", supportEmail: "s@www.test" };

describe("G0-10 assertBrandAllowed (unit)", () => {
  it("refuses a production build with placeholder brand", () => {
    expect(() => assertBrandAllowed({ isProduction: true, allowPlaceholder: false, brand: brandConfig })).toThrow(/brand-guard/);
  });
  it("refuses isPlaceholder=false when an example.invalid origin remains", () => {
    expect(() => assertBrandAllowed({ isProduction: true, allowPlaceholder: false, brand: { ...real, appOrigin: "https://x.example.invalid" } })).toThrow();
  });
  it("allows with ALLOW_PLACEHOLDER_BRAND, in non-production, or with real brand", () => {
    expect(() => assertBrandAllowed({ isProduction: true, allowPlaceholder: true, brand: brandConfig })).not.toThrow();
    expect(() => assertBrandAllowed({ isProduction: false, allowPlaceholder: false, brand: brandConfig })).not.toThrow();
    expect(() => assertBrandAllowed({ isProduction: true, allowPlaceholder: false, brand: real })).not.toThrow();
  });
});

describe("G0-10 real `vite build` (integration)", () => {
  const appDir = path.resolve(import.meta.dirname, "..");
  const run = (env: Record<string, string>) => {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), "brandguard-"));
    const r = spawnSync("pnpm", ["exec", "vite", "build", "--outDir", out, "--emptyOutDir"], {
      cwd: appDir,
      encoding: "utf8",
      // M5-D2 agent call 1: every production-mode build now also passes the production key guard; staging builds opt in
      // explicitly with ALLOW_EMPTY_PROD_KEYS=true (harness default here; the key-guard tests below override it).
      env: { ...process.env, ALLOW_PLACEHOLDER_BRAND: "", ALLOW_EMPTY_PROD_KEYS: "true", STAGING_EXTRA_LICENSE_KEYS: "", ...env },
    });
    return { r, out };
  };
  it("production build FAILS with placeholder brand", () => {
    const { r, out } = run({});
    expect(r.status).not.toBe(0);
    expect(r.stdout + r.stderr).toMatch(/brand-guard/);
    expect(fs.existsSync(path.join(out, "index.html"))).toBe(false);
  });
  it("same build SUCCEEDS with ALLOW_PLACEHOLDER_BRAND=true", () => {
    const { r, out } = run({ ALLOW_PLACEHOLDER_BRAND: "true" });
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(fs.existsSync(path.join(out, "index.html"))).toBe(true);
    // M4-D4: staging/preview builds carry the dev-k1 verification key (pre-signed dev tokens activate there)
    expect(scanDistForDevLicenseKeys(out).length).toBeGreaterThan(0);
    // M4-D2: the size-limit "initial boot bundle" glob (index-*.js + rolldown-runtime-*.js) IS the entry graph:
    // index.html loads/preloads only those two, and the entry's static imports are only the runtime.
    const html = fs.readFileSync(path.join(out, "index.html"), "utf8");
    const js = [...html.matchAll(/(?:src|href)="\/assets\/([^"]+\.js)"/g)].map((m) => m[1]!).sort();
    const names = js.map((f) => f.replace(/-[\w-]{8}\.js$/, ""));
    expect(names).toContain("index");
    expect(names.every((n) => n === "index" || n === "rolldown-runtime"), names.join(",")).toBe(true); // runtime chunk is emitted only when needed
    const entry = js.find((f) => f.startsWith("index-"))!;
    const code = fs.readFileSync(path.join(out, "assets", entry), "utf8");
    const staticImports = [...code.matchAll(/(?:^|[;\s}])import\s*(?:[\w${},*\s]+from\s*)?"\.\/([^"]+)"/g)].map((m) => m[1]!);
    expect(staticImports.every((f) => f.startsWith("rolldown-runtime-"))).toBe(true);
  });
  it("staging build with ALLOW_DEV_LICENSE_KEYS=false contains NO dev-k1 key (define + tree-shaking really drop it)", () => {
    const { r, out } = run({ ALLOW_PLACEHOLDER_BRAND: "true", ALLOW_DEV_LICENSE_KEYS: "false" });
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(scanDistForDevLicenseKeys(out)).toEqual([]);
  });
});

describe("M4-D4 dev-k1 license key never reaches production", () => {
  it("allowDevLicenseKeys: production without ALLOW_PLACEHOLDER_BRAND is always false, even with an override", () => {
    expect(allowDevLicenseKeys({ isProduction: true, allowPlaceholder: false, override: undefined })).toBe(false);
    expect(allowDevLicenseKeys({ isProduction: true, allowPlaceholder: false, override: "true" })).toBe(false);
  });
  it("allowDevLicenseKeys: staging/preview and dev default to true; 'false' override turns it off", () => {
    expect(allowDevLicenseKeys({ isProduction: true, allowPlaceholder: true, override: undefined })).toBe(true);
    expect(allowDevLicenseKeys({ isProduction: false, allowPlaceholder: false, override: undefined })).toBe(true);
    expect(allowDevLicenseKeys({ isProduction: true, allowPlaceholder: true, override: "false" })).toBe(false);
  });
  it("scanDistForDevLicenseKeys finds the dev-k1 public key in any text asset", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "devkey-"));
    fs.mkdirSync(path.join(dir, "assets"));
    fs.writeFileSync(path.join(dir, "assets", "a.js"), "const x = 1;");
    expect(scanDistForDevLicenseKeys(dir)).toEqual([]);
    fs.writeFileSync(path.join(dir, "assets", "b.js"), `const k = ${JSON.stringify(DEV_PUBLIC_KEYS["dev-k1"])};`);
    expect(scanDistForDevLicenseKeys(dir)).toEqual([path.join(dir, "assets", "b.js")]);
  });
});

const PK = (fill: number) => Buffer.alloc(32, fill).toString("base64");

describe("M5-D2 production license key guard (unit)", () => {
  it("refuses a production build whose BUNDLED_PUBLIC_KEYS has 0 non-dev keys", () => {
    expect(() => assertProductionLicenseKeys({ isProduction: true, allowEmptyProdKeys: false, keys: {} })).toThrow(/license-key-guard/);
  });
  it("dev-/e2e- kids and the dev-k1 key material never count as production keys (and are refused outright)", () => {
    expect(() => assertProductionLicenseKeys({ isProduction: true, allowEmptyProdKeys: false, keys: { "dev-k2": PK(1) } })).toThrow(/license-key-guard/);
    expect(() => assertProductionLicenseKeys({ isProduction: true, allowEmptyProdKeys: false, keys: { "prod-k1": PK(1), "e2e-x": PK(2) } })).toThrow(/license-key-guard/);
    expect(() => assertProductionLicenseKeys({ isProduction: true, allowEmptyProdKeys: false, keys: { "prod-k1": DEV_PUBLIC_KEYS["dev-k1"]! } })).toThrow(/license-key-guard/);
    expect(() => assertProductionLicenseKeys({ isProduction: true, allowEmptyProdKeys: true, keys: { "dev-k2": PK(1) } })).toThrow(/license-key-guard/);
  });
  it("refuses malformed production key material (not 32-byte base64)", () => {
    expect(() => assertProductionLicenseKeys({ isProduction: true, allowEmptyProdKeys: false, keys: { "prod-k1": "abc" } })).toThrow(/license-key-guard/);
  });
  it("passes with >= 1 real production key; ALLOW_EMPTY_PROD_KEYS=true lets pre-launch staging through; dev mode is not checked", () => {
    expect(() => assertProductionLicenseKeys({ isProduction: true, allowEmptyProdKeys: false, keys: { "prod-k1": PK(1) } })).not.toThrow();
    expect(() => assertProductionLicenseKeys({ isProduction: true, allowEmptyProdKeys: true, keys: {} })).not.toThrow();
    expect(() => assertProductionLicenseKeys({ isProduction: false, allowEmptyProdKeys: false, keys: {} })).not.toThrow();
  });
});

describe("M5-D2 agent call 2: STAGING_EXTRA_LICENSE_KEYS (ephemeral e2e public keys) are staging-only", () => {
  it("unset/empty -> no extra keys", () => {
    expect(parseStagingExtraKeys(undefined, { devKeysAllowed: true })).toEqual({});
    expect(parseStagingExtraKeys("", { devKeysAllowed: false })).toEqual({});
  });
  it("accepts e2e- kids with 32-byte base64 public keys when dev keys are allowed", () => {
    expect(parseStagingExtraKeys(JSON.stringify({ "e2e-run": PK(3) }), { devKeysAllowed: true })).toEqual({ "e2e-run": PK(3) });
  });
  it("refused in any build without dev keys (production), for non-e2e kids, bad JSON or bad key material", () => {
    expect(() => parseStagingExtraKeys(JSON.stringify({ "e2e-run": PK(3) }), { devKeysAllowed: false })).toThrow(/license-key-guard/);
    expect(() => parseStagingExtraKeys(JSON.stringify({ "prod-k1": PK(3) }), { devKeysAllowed: true })).toThrow(/license-key-guard/);
    expect(() => parseStagingExtraKeys("{not json", { devKeysAllowed: true })).toThrow(/license-key-guard/);
    expect(() => parseStagingExtraKeys(JSON.stringify({ "e2e-run": "AAAA" }), { devKeysAllowed: true })).toThrow(/license-key-guard/);
    expect(() => parseStagingExtraKeys(JSON.stringify(["x"]), { devKeysAllowed: true })).toThrow(/license-key-guard/);
  });
});

describe("M5-D2 production license key guard (real `vite build`)", () => {
  const appDir = path.resolve(import.meta.dirname, "..");
  const run = (env: Record<string, string>) => {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), "keyguard-"));
    const r = spawnSync("pnpm", ["exec", "vite", "build", "--outDir", out, "--emptyOutDir"], {
      cwd: appDir,
      encoding: "utf8",
      env: { ...process.env, ALLOW_PLACEHOLDER_BRAND: "true", ALLOW_EMPTY_PROD_KEYS: "", STAGING_EXTRA_LICENSE_KEYS: "", ...env },
    });
    return { r, out };
  };
  it("production-mode build with 0 production keys FAILS without ALLOW_EMPTY_PROD_KEYS=true", () => {
    const { r, out } = run({});
    expect(r.status).not.toBe(0);
    expect(r.stdout + r.stderr).toMatch(/license-key-guard/);
    expect(fs.existsSync(path.join(out, "index.html"))).toBe(false);
  });
  it("STAGING_EXTRA_LICENSE_KEYS reaches a staging build, and is refused when dev keys are off (production flavour)", () => {
    const key = PK(9);
    const ok = run({ ALLOW_EMPTY_PROD_KEYS: "true", STAGING_EXTRA_LICENSE_KEYS: JSON.stringify({ "e2e-guard": key }) });
    expect(ok.r.status, ok.r.stdout + ok.r.stderr).toBe(0);
    const js = fs.readdirSync(path.join(ok.out, "assets")).filter((f) => f.endsWith(".js")).map((f) => fs.readFileSync(path.join(ok.out, "assets", f), "utf8")).join("\n");
    expect(js).toContain(key);
    const bad = run({ ALLOW_EMPTY_PROD_KEYS: "true", ALLOW_DEV_LICENSE_KEYS: "false", STAGING_EXTRA_LICENSE_KEYS: JSON.stringify({ "e2e-guard": key }) });
    expect(bad.r.status).not.toBe(0);
    expect(bad.r.stdout + bad.r.stderr).toMatch(/license-key-guard/);
  });
});
