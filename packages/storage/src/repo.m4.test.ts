import { afterEach, describe, expect, it } from "vitest";
import { openVaultDb, type VaultDb } from "./db.ts";
import { addRegimenItemWithEvent, patchProfile, putCheckIn, saveProfile, ValidationError } from "./repo.ts";
import { getLastBackup, getLatestEntryAt, setLastBackup } from "./vaultMeta.ts";
import { readRawSnapshot } from "./emergency.ts";
import { checkIn, cd, event, freshDeps, item, profile } from "./helpers.testutil.ts";

const open: VaultDb[] = [];
const track = (db: VaultDb) => (open.push(db), db);
afterEach(() => {
  for (const db of open.splice(0)) db.close();
});

describe("storage (M4 vault meta)", () => {
  it("lastBackup: null until recorded, then round-trips; device-local meta row", async () => {
    const db = track(openVaultDb({ deps: freshDeps() }));
    expect(await getLastBackup(db)).toBeNull();
    await setLastBackup(db, { on: cd("2026-12-17"), at: "2026-12-17T10:00:00.000Z" });
    expect(await getLastBackup(db)).toEqual({ on: "2026-12-17", at: "2026-12-17T10:00:00.000Z" });
    expect(await db.meta.get("lastBackup")).toEqual({ key: "lastBackup", value: { on: "2026-12-17", at: "2026-12-17T10:00:00.000Z" } });
  });
  it("lastBackup: invalid input is refused; a corrupt stored row reads as null", async () => {
    const db = track(openVaultDb({ deps: freshDeps() }));
    await expect(setLastBackup(db, { on: cd("2026-13-40"), at: "nope" })).rejects.toThrow(/validation/);
    await db.meta.put({ key: "lastBackup", value: { on: 5 } });
    expect(await getLastBackup(db)).toBeNull();
  });
  it("latestEntryAt: max over check-in updatedAt and dose event createdAt", async () => {
    const db = track(openVaultDb({ deps: freshDeps() }));
    expect(await getLatestEntryAt(db)).toBeNull();
    await addRegimenItemWithEvent(db, item({ id: "est" }), event({ id: "e1", createdAt: "2026-12-05T08:00:00.000Z" }));
    expect(await getLatestEntryAt(db)).toBe("2026-12-05T08:00:00.000Z");
    await putCheckIn(db, checkIn("2026-12-03"));
    expect(await getLatestEntryAt(db)).toBe("2026-12-05T08:00:00.000Z");
    await putCheckIn(db, checkIn("2026-12-06"));
    expect(await getLatestEntryAt(db)).toBe("2026-12-06T20:00:00.000Z");
  });
});

describe("storage (M4 emergency read for the VersionError recovery screen)", () => {
  it("reads every exported table raw (no schema version requested), unvalidated", async () => {
    const deps = freshDeps();
    const db = openVaultDb({ deps });
    await saveProfile(db, profile({ pinHash: "pin1:x:y", licenseToken: "a.b" }));
    await addRegimenItemWithEvent(db, item({ id: "est" }), event({ id: "e1" }));
    await putCheckIn(db, checkIn("2026-12-03"));
    db.close();
    const snap = await readRawSnapshot({ indexedDB: deps.indexedDB });
    expect(snap.profile).toMatchObject({ id: "singleton", pinHash: "pin1:x:y" });
    expect(snap.regimenItems.map((i) => i.id)).toEqual(["est"]);
    expect(snap.doseEvents.map((e) => e.id)).toEqual(["e1"]);
    expect(snap.checkIns.map((c) => c.date)).toEqual(["2026-12-03"]);
  });
  it("a database at a NEWER version (that Dexie code might refuse) is still readable", async () => {
    const deps = freshDeps();
    const db = openVaultDb({ deps });
    await putCheckIn(db, checkIn("2026-12-04"));
    db.close();
    await new Promise<void>((resolve, reject) => {
      const r = deps.indexedDB.open("local-health-vault", 999);
      r.onupgradeneeded = () => r.result.createObjectStore("future", { keyPath: "id" });
      r.onsuccess = () => (r.result.close(), resolve());
      r.onerror = () => reject(r.error);
    });
    const snap = await readRawSnapshot({ indexedDB: deps.indexedDB });
    expect(snap.checkIns.map((c) => c.date)).toEqual(["2026-12-04"]);
    expect(snap.profile).toBeNull();
  });
  it("missing stores read as empty (never throws for partial databases)", async () => {
    const deps = freshDeps();
    await new Promise<void>((resolve) => {
      const r = deps.indexedDB.open("local-health-vault");
      r.onupgradeneeded = () => r.result.createObjectStore("checkIns", { keyPath: "date" });
      r.onsuccess = () => (r.result.close(), resolve());
    });
    expect(await readRawSnapshot({ indexedDB: deps.indexedDB })).toEqual({ profile: null, regimenItems: [], doseEvents: [], checkIns: [] });
  });
});

describe("storage (M4 profile writes: monotonic lastSeenAt, transactional patch)", () => {
  it("saveProfile never moves lastSeenAt backwards (a stale full-profile save cannot extend the trial, ADR-006)", async () => {
    const db = track(openVaultDb({ deps: freshDeps() }));
    await saveProfile(db, profile({ lastSeenAt: "2026-12-20T10:00:00.000Z" }));
    await saveProfile(db, profile({ lastSeenAt: "2026-12-11T10:00:00.000Z", locale: "en" }));
    const p = await db.profile.get("singleton");
    expect(p?.lastSeenAt).toBe("2026-12-20T10:00:00.000Z");
    expect(p?.locale).toBe("en");
    await saveProfile(db, profile({ lastSeenAt: "2026-12-21T10:00:00.000Z" }));
    expect((await db.profile.get("singleton"))?.lastSeenAt).toBe("2026-12-21T10:00:00.000Z");
  });
  it("patchProfile is a validated read-modify-write on the CURRENT row (other fields untouched)", async () => {
    const db = track(openVaultDb({ deps: freshDeps() }));
    expect(await patchProfile(db, (p) => p)).toBeNull(); // no profile yet: nothing written
    await saveProfile(db, profile({ priorLabNotes: "keep me" }));
    const next = await patchProfile(db, (p) => ({ ...p, pinHash: "pin1:a:b" }));
    expect(next).toMatchObject({ pinHash: "pin1:a:b", priorLabNotes: "keep me" });
    await patchProfile(db, ({ pinHash: _drop, ...rest }) => rest);
    expect(await db.profile.get("singleton")).not.toHaveProperty("pinHash");
    await expect(patchProfile(db, (p) => ({ ...p, locale: "fr" as never }))).rejects.toBeInstanceOf(ValidationError);
    expect((await db.profile.get("singleton"))?.locale).toBe("he");
  });
});
