import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { verifyLicenseToken } from "../packages/core/src/licenseVerify.ts";
import { runKeygen, KEYGEN_WARNING } from "./keygen.ts";
import { issueLicense, loadSigningKey } from "./issue-license.ts";

const repoRoot = path.resolve(import.meta.dirname, "..");
const outside = () => fs.mkdtempSync(path.join(os.tmpdir(), "m5-keys-"));
const node = (args: string[], env: Record<string, string> = {}) =>
  spawnSync(process.execPath, ["--experimental-strip-types", "--no-warnings", ...args], { cwd: repoRoot, encoding: "utf8", env: { PATH: process.env.PATH ?? "", ...env } });

describe("M5-D2 keygen.ts — founder-run Production Key Ceremony helper (ephemeral keys in tests only)", () => {
  it("keygen: writes the private key file OUTSIDE the repo with mode 0600 and prints only public material + instructions", () => {
    const dir = outside();
    const r = runKeygen({ kid: "prod-k1", outDir: dir, repoRoot });
    expect(fs.statSync(r.keyFile).mode & 0o777).toBe(0o600);
    const file = JSON.parse(fs.readFileSync(r.keyFile, "utf8"));
    expect(file).toMatchObject({ kid: "prod-k1", alg: "Ed25519", publicKeyB64: r.publicKeyB64 });
    expect(file.secretKeyB64).toMatch(/^[A-Za-z0-9+/]{43}=$/);
    expect(r.stdout).toContain(`"prod-k1": "${r.publicKeyB64}"`);
    expect(r.stdout).toContain("BUNDLED_PUBLIC_KEYS");
    expect(r.stdout).toMatch(/wrangler secret put LICENSE_SIGNING_KEY --env production/);
    expect(r.stdout).toContain(KEYGEN_WARNING);
    expect(r.stdout).not.toContain(file.secretKeyB64); // the secret never goes to stdout (terminal scrollback / transcripts)
  });
  it("keygen: refuses an output directory inside the repository", () => {
    expect(() => runKeygen({ kid: "prod-k1", outDir: path.join(repoRoot, "scripts"), repoRoot })).toThrow(/inside the repository/);
    expect(() => runKeygen({ kid: "prod-k1", outDir: repoRoot, repoRoot })).toThrow(/inside the repository/);
  });
  it("keygen: refuses dev-/e2e- kids for production ceremonies and invalid kids", () => {
    for (const kid of ["dev-k2", "e2e-x", "Prod K1", ""]) expect(() => runKeygen({ kid, outDir: outside(), repoRoot })).toThrow(/kid/);
  });
  it("keygen: never overwrites an existing key file", () => {
    const dir = outside();
    runKeygen({ kid: "prod-k1", outDir: dir, repoRoot });
    expect(() => runKeygen({ kid: "prod-k1", outDir: dir, repoRoot })).toThrow(/exists/);
  });
  it("keygen CLI: exit 0 with --kid/--out outside the repo; exit 1 without --out", () => {
    const dir = outside();
    const ok = node(["scripts/keygen.ts", "--kid", "prod-k1", "--out", dir]);
    expect(ok.status, ok.stderr).toBe(0);
    expect(ok.stdout).toContain("wrangler secret put LICENSE_SIGNING_KEY");
    expect(fs.readdirSync(dir)).toEqual(["prod-k1.ed25519.private.key"]);
    const bad = node(["scripts/keygen.ts", "--kid", "prod-k1"]);
    expect(bad.status).toBe(1);
  });
});

describe("M5-D2 issue-license.ts — offline minting of canonical signed tokens", () => {
  const ceremony = () => runKeygen({ kid: "test-k1", outDir: outside(), repoRoot, allowNonProdKid: true });
  it.each(["paid", "open_door"] as const)("issue-license: %s token from a key FILE verifies against the printed public key", (tier) => {
    const kc = ceremony();
    const key = loadSigningKey({ LICENSE_SIGNING_KEY_FILE: kc.keyFile }, repoRoot);
    const out = issueLicense({ tier, issuedAt: "2026-12-17", key, appOrigin: "https://app.test" });
    expect(verifyLicenseToken(out.token, { "test-k1": kc.publicKeyB64 })).toEqual({ ok: true, payload: { v: 1, kid: "test-k1", tier, issuedAt: "2026-12-17" } });
    expect(out.activationUrl).toBe(`https://app.test/#license=${out.token}`);
  });
  it("issue-license: key from env (LICENSE_SIGNING_KEY + LICENSE_KID)", () => {
    const kc = ceremony();
    const secret = JSON.parse(fs.readFileSync(kc.keyFile, "utf8")).secretKeyB64 as string;
    const key = loadSigningKey({ LICENSE_SIGNING_KEY: secret, LICENSE_KID: "test-k1" }, repoRoot);
    expect(key.kid).toBe("test-k1");
    expect(key.publicKeyB64).toBe(kc.publicKeyB64);
  });
  it("issue-license: refuses a key file inside the repository, a missing kid, a kid mismatch, or no key at all", () => {
    const kc = ceremony();
    const inRepo = path.join(repoRoot, "scripts", "leak.ed25519.private.key");
    expect(() => loadSigningKey({ LICENSE_SIGNING_KEY_FILE: inRepo }, repoRoot)).toThrow(/inside the repository/);
    const secret = JSON.parse(fs.readFileSync(kc.keyFile, "utf8")).secretKeyB64 as string;
    expect(() => loadSigningKey({ LICENSE_SIGNING_KEY: secret }, repoRoot)).toThrow(/LICENSE_KID/);
    expect(() => loadSigningKey({ LICENSE_SIGNING_KEY_FILE: kc.keyFile, LICENSE_KID: "other-k9" }, repoRoot)).toThrow(/mismatch/);
    expect(() => loadSigningKey({}, repoRoot)).toThrow(/LICENSE_SIGNING_KEY/);
  });
  it("issue-license: a key file whose public key does not match its secret is refused", () => {
    const kc = ceremony();
    const other = ceremony();
    const f = JSON.parse(fs.readFileSync(kc.keyFile, "utf8"));
    fs.writeFileSync(kc.keyFile, JSON.stringify({ ...f, publicKeyB64: other.publicKeyB64 }));
    expect(() => loadSigningKey({ LICENSE_SIGNING_KEY_FILE: kc.keyFile }, repoRoot)).toThrow(/does not match/);
  });
  it("issue-license: refuses bad tier / date / non-https origin", () => {
    const key = loadSigningKey({ LICENSE_SIGNING_KEY_FILE: ceremony().keyFile }, repoRoot);
    expect(() => issueLicense({ tier: "gold" as "paid", issuedAt: "2026-12-17", key })).toThrow();
    expect(() => issueLicense({ tier: "paid", issuedAt: "2026-13-01", key })).toThrow();
    expect(() => issueLicense({ tier: "paid", issuedAt: "2026-12-17", key, appOrigin: "http://app.test" })).toThrow(/https/);
  });
  it("issue-license CLI: prints a verifying token + fragment-only activation link; secret never printed", () => {
    const kc = ceremony();
    const r = node(["scripts/issue-license.ts", "--tier", "open_door", "--issued-at", "2026-12-17", "--app-origin", "https://app.test"], { LICENSE_SIGNING_KEY_FILE: kc.keyFile });
    expect(r.status, r.stderr).toBe(0);
    const token = /#license=([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)/.exec(r.stdout)?.[1];
    expect(token).toBeDefined();
    expect(verifyLicenseToken(token!, { "test-k1": kc.publicKeyB64 })).toMatchObject({ ok: true, payload: { tier: "open_door" } });
    expect(r.stdout).not.toMatch(/\?license=/);
    expect(r.stdout + r.stderr).not.toContain(JSON.parse(fs.readFileSync(kc.keyFile, "utf8")).secretKeyB64);
  });
});
