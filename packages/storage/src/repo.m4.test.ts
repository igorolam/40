import { afterEach, describe, expect, it } from "vitest";
import { openVaultDb, type VaultDb } from "./db.ts";
import { addRegimenItemWithEvent, putCheckIn, saveProfile } from "./repo.ts";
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
