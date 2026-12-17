import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { brandConfig } from "@app/core";
import { assertBrandAllowed } from "./brandGuard.ts";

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
  });
});
