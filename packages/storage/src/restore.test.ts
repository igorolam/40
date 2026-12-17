import { encryptVault, exportEnc, MAX_PLAINTEXT_BYTES, type VaultCrypto, type VaultPolicy } from "@app/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { openVaultDb, type VaultDb } from "./db.ts";
import { addRegimenItem, appendDoseEvent, putCheckIn, readSnapshot, saveProfile } from "./repo.ts";
import { restoreFromEnc } from "./restore.ts";
import { checkIn, cd, dump, event, freshDeps, item, profile } from "./helpers.testutil.ts";

const webCrypto = (globalThis as unknown as { crypto: VaultCrypto }).crypto;
const FAST: VaultPolicy = { iterations: 1_000, minIterations: 1_000, maxIterations: 2_000_000, maxPlaintextBytes: MAX_PLAINTEXT_BYTES };
const PW = "restore-pw";
const VALID = "VALID_LICENSE_TOKEN";
const NOW = new Date(2026, 11, 17, 12);
const opts = { now: NOW, isLicenseValid: (t: string) => t === VALID, policy: FAST };

const open: VaultDb[] = [];
afterEach(() => {
  for (const db of open.splice(0)) db.close();
  vi.restoreAllMocks();
});

async function seededDb(over: Parameters<typeof profile>[0] = {}) {
  const db = openVaultDb({ deps: freshDeps() });
  open.push(db);
  await saveProfile(db, profile({ licenseStatus: "licensed_paid", licenseToken: VALID, pinHash: "device-pin", trialStartedAt: cd("2026-12-10"), ...over }));
  await addRegimenItem(db, item({ id: "est" }));
  await appendDoseEvent(db, event({ id: "existing-e1" }));
  await putCheckIn(db, checkIn("2026-12-01", { freeNote: "existing note" }));
  return db;
}

async function backupFrom(trialStartedAt: string) {
  const src = openVaultDb({ deps: freshDeps() });
  open.push(src);
  await saveProfile(src, profile({ trialStartedAt: cd(trialStartedAt), locale: "en", pinHash: "other-pin", licenseToken: "other-token" }));
  await addRegimenItem(src, item({ id: "pro", category: "progestogen", brandOrName: "Utrogestan" }));
  await appendDoseEvent(src, event({ id: "b1", regimenItemId: "pro", snapshot: { doseNumerator: 1, doseDenominator: 8, doseUnit: "tube_fraction", form: "cream", route: "transdermal", scheduleType: "daily" } }));
  for (let d = 1; d <= 9; d++) await putCheckIn(src, checkIn(`2026-11-0${d}`));
  return exportEnc(await readSnapshot(src), "2026-12-16T10:00:00.000Z", PW, webCrypto, FAST);
}

describe("restore: atomic .enc restore (G1-13, M1-D4)", () => {
  it("restore: success replaces data in one transaction; earliest trialStartedAt; valid license and device PIN kept", async () => {
    const db = await seededDb();
    const r = await restoreFromEnc(db, await backupFrom("2026-11-01"), PW, webCrypto, opts);
    expect(r).toEqual({ ok: true, counts: { regimenItems: 1, doseEvents: 1, checkIns: 9 } });
    const s = await readSnapshot(db);
    expect(s.regimenItems.map((i) => i.id)).toEqual(["pro"]);
    expect(s.doseEvents.map((e) => [e.id, e.snapshot?.doseNumerator, e.snapshot?.doseDenominator])).toEqual([["b1", 1, 8]]);
    expect(s.checkIns).toHaveLength(9);
    expect(s.profile).toMatchObject({ trialStartedAt: "2026-11-01", locale: "en", licenseStatus: "licensed_paid", licenseToken: VALID, pinHash: "device-pin" });
  });
  it("restore: existing earlier trialStartedAt wins", async () => {
    const db = await seededDb({ trialStartedAt: cd("2026-10-01") });
    await restoreFromEnc(db, await backupFrom("2026-11-01"), PW, webCrypto, opts);
    expect((await readSnapshot(db)).profile?.trialStartedAt).toBe("2026-10-01");
  });
  it("restore: > 10 MB rejected; DB byte-identical", async () => {
    const db = await seededDb();
    const before = await dump(db);
    const huge = await encryptVault("a".repeat(MAX_PLAINTEXT_BYTES + 1), PW, webCrypto, { ...FAST, maxPlaintextBytes: MAX_PLAINTEXT_BYTES * 2 });
    expect(await restoreFromEnc(db, huge, PW, webCrypto, opts)).toEqual({ ok: false, code: "too_large" });
    expect(await restoreFromEnc(db, "x".repeat(14_000_000), PW, webCrypto, opts)).toEqual({ ok: false, code: "too_large" });
    expect(await dump(db)).toBe(before);
  }, 60_000);
  it("restore: Zod .strict() failure leaves DB byte-identical", async () => {
    const db = await seededDb();
    const before = await dump(db);
    const good = await backupFrom("2026-11-01");
    const { decryptVault } = await import("@app/core");
    const payload = JSON.parse(await decryptVault(good, PW, webCrypto, FAST)) as Record<string, unknown>;
    for (const bad of [
      { ...payload, injected: true },
      { ...payload, profile: { ...(payload["profile"] as object), pinHash: "smuggled" } },
      { ...payload, checkIns: [{ date: "2026-02-30" }] },
      { ...payload, doseEvents: [{ ...(payload["doseEvents"] as object[])[0], snapshot: { doseNumerator: 1.5, doseDenominator: 1, doseUnit: "pump", form: "gel", route: "transdermal", scheduleType: "daily" } }] },
    ]) {
      const env = await encryptVault(JSON.stringify(bad), PW, webCrypto, FAST);
      expect(await restoreFromEnc(db, env, PW, webCrypto, opts)).toEqual({ ok: false, code: "invalid" });
    }
    expect(await dump(db)).toBe(before);
  });
  it("restore: wrong password / tampered file leave DB byte-identical", async () => {
    const db = await seededDb();
    const before = await dump(db);
    const good = await backupFrom("2026-11-01");
    expect(await restoreFromEnc(db, good, "wrong", webCrypto, opts)).toEqual({ ok: false, code: "auth_failed" });
    const env = JSON.parse(good) as Record<string, unknown>;
    expect(await restoreFromEnc(db, JSON.stringify({ ...env, magic: "XXXX" }), PW, webCrypto, opts)).toEqual({ ok: false, code: "bad_magic" });
    expect(await dump(db)).toBe(before);
  });
  it("restore: failure inside the write transaction rolls back (DB byte-identical)", async () => {
    const db = await seededDb();
    const before = await dump(db);
    const good = await backupFrom("2026-11-01");
    vi.spyOn(db.checkIns, "bulkAdd").mockImplementation(() => {
      throw new Error("simulated mid-commit failure");
    });
    expect(await restoreFromEnc(db, good, PW, webCrypto, opts)).toEqual({ ok: false, code: "commit_failed" });
    vi.restoreAllMocks();
    expect(await dump(db)).toBe(before);
  });
  it("restore: into an empty DB (fresh device) yields a trial profile without secrets", async () => {
    const db = openVaultDb({ deps: freshDeps() });
    open.push(db);
    await restoreFromEnc(db, await backupFrom("2026-12-12"), PW, webCrypto, opts);
    const p = (await readSnapshot(db)).profile;
    expect(p).toMatchObject({ trialStartedAt: "2026-12-12", licenseStatus: "trial" });
    expect(p).not.toHaveProperty("pinHash");
    expect(p).not.toHaveProperty("licenseToken");
  });
});
