import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { brandConfig } from "@app/core";
import { DEV_PUBLIC_KEYS } from "@app/core";
import { allowDevLicenseKeys, assertBrandAllowed, scanDistForDevLicenseKeys } from "./brandGuard.ts";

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
      env: { ...process.env, ALLOW_PLACEHOLDER_BRAND: "", ...env },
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
