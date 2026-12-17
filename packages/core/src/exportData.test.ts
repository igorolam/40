import { describe, expect, it } from "vitest";
import { checkInsToCsv, doseEventsToCsv } from "./csv.ts";
import { decryptVault, MAX_PLAINTEXT_BYTES, type VaultCrypto, type VaultPolicy } from "./cryptoVault.ts";
import { buildExportPayload, exportEnc, exportJson, prepareRestore, type VaultSnapshot } from "./exportData.ts";
import { EXPORT_FORMAT, SCHEMA_VERSION } from "./schema.ts";
import { makeCheckIn, makeEvent, makeItem, makeProfile, snap } from "./testing/fixtures.ts";

const webCrypto = (globalThis as unknown as { crypto: VaultCrypto }).crypto;
const FAST: VaultPolicy = { iterations: 1_000, minIterations: 1_000, maxIterations: 2_000_000, maxPlaintextBytes: MAX_PLAINTEXT_BYTES };
const PIN = "PIN_HASH_MARKER_7f3a";
const TOKEN = "LICENSE_TOKEN_MARKER_9c1e";
const AT = "2026-12-17T10:00:00.000Z";

const snapshot = (): VaultSnapshot => ({
  profile: makeProfile({ pinHash: PIN, licenseToken: TOKEN, licenseStatus: "licensed_paid" }),
  regimenItems: [makeItem({ id: "est" }), makeItem({ id: "tube", brandOrName: "Testogel", category: "testosterone" })],
  doseEvents: [
    makeEvent({ id: "e1", snapshot: snap(3, 2), createdAt: "2026-01-01T08:00:00.000Z" }),
    makeEvent({ id: "t1", regimenItemId: "tube", snapshot: snap(1, 8, { doseUnit: "tube_fraction", form: "cream" }), createdAt: "2026-01-02T08:00:00.000Z" }),
    makeEvent({ id: "t2", regimenItemId: "tube", changeType: "dose_changed", effectiveDate: "2026-02-01" as never, snapshot: snap(1, 10, { doseUnit: "tube_fraction", form: "cream" }), createdAt: "2026-02-01T08:00:00.000Z" }),
  ],
  checkIns: [makeCheckIn("2026-01-02", { freeNote: "private note", adherence: [{ regimenItemId: "est", status: "taken" }] })],
});

describe("export: pinHash / licenseToken stripped from JSON, CSV and .enc (M1-D4, ADR-003)", () => {
  it("export: payload type has no secret fields and input is not mutated", () => {
    const s = snapshot();
    const p = buildExportPayload(s, AT);
    expect(p).toMatchObject({ format: EXPORT_FORMAT, schemaVersion: SCHEMA_VERSION, exportedAt: AT });
    expect(p.profile).not.toHaveProperty("pinHash");
    expect(p.profile).not.toHaveProperty("licenseToken");
    expect(s.profile?.pinHash).toBe(PIN);
    expect(buildExportPayload({ ...s, profile: null }, AT).profile).toBeNull();
  });
  it("export: JSON contains neither secret", () => {
    const json = exportJson(snapshot(), AT);
    expect(json).not.toContain(PIN);
    expect(json).not.toContain(TOKEN);
    expect(json).not.toMatch(/pinHash|licenseToken/);
  });
  it("export: CSV contains neither secret", () => {
    const p = buildExportPayload(snapshot(), AT);
    for (const csv of [checkInsToCsv(p), doseEventsToCsv(p)]) {
      expect(csv).not.toContain(PIN);
      expect(csv).not.toContain(TOKEN);
    }
  });
  it("export: .enc (both ciphertext envelope and decrypted plaintext) contains neither secret", async () => {
    const env = await exportEnc(snapshot(), AT, "pw-123456", webCrypto, FAST);
    expect(env).not.toContain(PIN);
    expect(env).not.toContain(TOKEN);
    const plain = await decryptVault(env, "pw-123456", webCrypto, FAST);
    expect(plain).not.toContain(PIN);
    expect(plain).not.toContain(TOKEN);
    expect(plain).not.toMatch(/pinHash|licenseToken/);
    expect(plain).not.toContain("licensed_paid");
  });
  it("export: exported licenseStatus is neutralised to 'trial' (license lives with the token, never in exports)", () => {
    expect(buildExportPayload(snapshot(), AT).profile?.licenseStatus).toBe("trial");
  });
});

describe("dose: exact rationals round-trip through Zod and .enc unchanged (G1-6)", () => {
  it("dose: 3/2 pumps, 1/8 and 1/10 tube survive export -> encrypt -> decrypt -> Zod", async () => {
    const env = await exportEnc(snapshot(), AT, "pw-123456", webCrypto, FAST);
    const r = await prepareRestore(env, "pw-123456", webCrypto, FAST);
    if (!r.ok) throw new Error(r.code);
    const doses = r.payload.doseEvents.map((e) => [e.snapshot?.doseNumerator, e.snapshot?.doseDenominator]);
    expect(doses).toEqual([[3, 2], [1, 8], [1, 10]]);
    expect(r.payload).toEqual(buildExportPayload(snapshot(), AT));
  });
});

describe("restore: pure decode pipeline (decrypt -> size -> JSON -> Zod .strict -> migrate)", () => {
  it("restore: wrong password", async () => {
    const env = await exportEnc(snapshot(), AT, "pw-123456", webCrypto, FAST);
    expect(await prepareRestore(env, "nope", webCrypto, FAST)).toEqual({ ok: false, code: "auth_failed" });
  });
  it("restore: oversize envelope", async () => {
    expect(await prepareRestore("x".repeat(14_000_000), "pw", webCrypto, FAST)).toEqual({ ok: false, code: "too_large" });
  });
  it("restore: valid encryption of invalid JSON / invalid schema / future version", async () => {
    const { encryptVault } = await import("./cryptoVault.ts");
    const cases: Array<[string, string]> = [
      ["{not json", "invalid"],
      [JSON.stringify({ ...buildExportPayload(snapshot(), AT), extra: 1 }), "invalid"],
      [JSON.stringify({ ...buildExportPayload(snapshot(), AT), schemaVersion: 99 }), "unsupported_version"],
    ];
    for (const [plain, code] of cases) {
      const env = await encryptVault(plain, "pw-123456", webCrypto, FAST);
      expect(await prepareRestore(env, "pw-123456", webCrypto, FAST)).toEqual({ ok: false, code });
    }
  });
});
