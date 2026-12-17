import { afterEach, describe, expect, it } from "vitest";
import { assertAdditive, classifyStorageError, DB_NAME, DB_VERSIONS, openVaultDb, type DbVersionSpec } from "./db.ts";
import { addRegimenItem, appendDoseEvent, getProfile, putCheckIn, readSnapshot, saveProfile, updateRegimenItem, DuplicateEventError, ValidationError } from "./repo.ts";
import { checkIn, dump, event, freshDeps, item, profile } from "./helpers.testutil.ts";
import type { VaultDb } from "./db.ts";

const open: VaultDb[] = [];
const track = (db: VaultDb) => (open.push(db), db);
afterEach(() => {
  for (const db of open.splice(0)) db.close();
});

describe("storage: Dexie on fake-indexeddb (G1-19)", () => {
  it("storage: brand-independent DB name and v1 tables", async () => {
    expect(DB_NAME).toBe("local-health-vault");
    const db = track(openVaultDb({ deps: freshDeps() }));
    await db.open();
    expect(db.name).toBe("local-health-vault");
    expect(db.tables.map((t) => t.name).sort()).toEqual(["checkIns", "doseEvents", "meta", "profile", "regimenItems"]);
    expect(DB_VERSIONS.map((v) => v.version)).toEqual([1]);
  });
  it("storage: profile round trip", async () => {
    const db = track(openVaultDb({ deps: freshDeps() }));
    expect(await getProfile(db)).toBeNull();
    await saveProfile(db, profile({ locale: "en" }));
    expect(await getProfile(db)).toMatchObject({ id: "singleton", locale: "en" });
  });
  it("storage: dose events are append-only (duplicate id refused, never overwritten)", async () => {
    const db = track(openVaultDb({ deps: freshDeps() }));
    await addRegimenItem(db, item({ id: "est" }));
    await appendDoseEvent(db, event({ id: "e1" }));
    await expect(appendDoseEvent(db, event({ id: "e1", snapshot: { doseNumerator: 9, doseDenominator: 1, doseUnit: "pump", form: "gel", route: "transdermal", scheduleType: "daily" } }))).rejects.toBeInstanceOf(DuplicateEventError);
    expect((await db.doseEvents.get("e1"))?.snapshot?.doseNumerator).toBe(3);
  });
  it("storage: dose event must reference an existing item and existing earlier event", async () => {
    const db = track(openVaultDb({ deps: freshDeps() }));
    await expect(appendDoseEvent(db, event({ id: "e1" }))).rejects.toBeInstanceOf(ValidationError);
    await addRegimenItem(db, item({ id: "est" }));
    await appendDoseEvent(db, event({ id: "e1" }));
    await expect(appendDoseEvent(db, event({ id: "c1", correctsEventId: "missing", createdAt: "2026-01-02T00:00:00.000Z" }))).rejects.toBeInstanceOf(ValidationError);
    await appendDoseEvent(db, event({ id: "c1", correctsEventId: "e1", createdAt: "2026-01-02T00:00:00.000Z" }));
    expect(await db.doseEvents.count()).toBe(2);
  });
  it("storage: invalid inputs are rejected by Zod before any write", async () => {
    const db = track(openVaultDb({ deps: freshDeps() }));
    const before = await dump(db);
    await expect(saveProfile(db, { ...profile(), pinHash: 5 } as never)).rejects.toBeInstanceOf(ValidationError);
    await expect(putCheckIn(db, { ...checkIn("2026-01-01"), freeNote: "x".repeat(281) })).rejects.toBeInstanceOf(ValidationError);
    await expect(addRegimenItem(db, { ...item({ id: "x" }), category: "contraceptive" } as never)).rejects.toBeInstanceOf(ValidationError);
    await expect(appendDoseEvent(db, { ...event({ id: "e" }), snapshot: { doseNumerator: 1.5, doseDenominator: 1 } } as never)).rejects.toBeInstanceOf(ValidationError);
    expect(await dump(db)).toBe(before);
  });
  it("storage: check-in upsert by civil date; regimen item metadata editable", async () => {
    const db = track(openVaultDb({ deps: freshDeps() }));
    await putCheckIn(db, checkIn("2026-01-01"));
    await putCheckIn(db, checkIn("2026-01-01", { symptoms: { hot_flush: 3 } }));
    expect(await db.checkIns.count()).toBe(1);
    expect((await db.checkIns.get("2026-01-01"))?.symptoms).toEqual({ hot_flush: 3 });
    await addRegimenItem(db, item({ id: "est" }));
    await expect(addRegimenItem(db, item({ id: "est" }))).rejects.toBeInstanceOf(ValidationError);
    await updateRegimenItem(db, item({ id: "est", brandOrName: "Estrogel" }));
    expect((await db.regimenItems.get("est"))?.brandOrName).toBe("Estrogel");
    await expect(updateRegimenItem(db, item({ id: "nope" }))).rejects.toBeInstanceOf(ValidationError);
  });
  it("storage: adherence must reference existing items", async () => {
    const db = track(openVaultDb({ deps: freshDeps() }));
    await expect(putCheckIn(db, checkIn("2026-01-01", { adherence: [{ regimenItemId: "ghost", status: "taken" }] }))).rejects.toBeInstanceOf(ValidationError);
  });
  it("storage: readSnapshot reads every table consistently", async () => {
    const db = track(openVaultDb({ deps: freshDeps() }));
    await saveProfile(db, profile());
    await addRegimenItem(db, item({ id: "est" }));
    await appendDoseEvent(db, event({ id: "e1" }));
    await putCheckIn(db, checkIn("2026-01-02"));
    const s = await readSnapshot(db);
    expect(s.profile?.id).toBe("singleton");
    expect(s.regimenItems).toHaveLength(1);
    expect(s.doseEvents).toHaveLength(1);
    expect(s.checkIns).toHaveLength(1);
  });
});

describe("storage: additive migrations (ADR-002)", () => {
  const V2: DbVersionSpec = { version: 2, stores: { checkIns: "date, updatedAt", notes: "id" } };
  it("storage: additive migration v1 -> v2 keeps all data", async () => {
    const deps = freshDeps();
    const v1 = openVaultDb({ deps });
    await saveProfile(v1, profile());
    await addRegimenItem(v1, item({ id: "est" }));
    await appendDoseEvent(v1, event({ id: "e1" }));
    for (const d of ["2026-01-01", "2026-01-02", "2026-01-03"]) await putCheckIn(v1, checkIn(d));
    const before = await dump(v1);
    v1.close();
    const v2 = track(openVaultDb({ deps, versions: [...DB_VERSIONS, V2] }));
    await v2.open();
    expect(v2.verno).toBe(2);
    const after = JSON.parse(await dump(v2)) as Record<string, unknown[]>;
    expect(after["notes"]).toEqual([]);
    delete after["notes"];
    expect(JSON.stringify(after)).toBe(before);
    expect(await v2.checkIns.where("updatedAt").above("2026-01-02T00:00:00.000Z").count()).toBe(2);
  });
  it("storage: non-additive specs are refused (dropped store, changed primary key, dropped index)", () => {
    expect(() => assertAdditive(DB_VERSIONS)).not.toThrow();
    expect(() => assertAdditive([...DB_VERSIONS, V2])).not.toThrow();
    expect(() => assertAdditive([...DB_VERSIONS, { version: 2, stores: { meta: null } }])).toThrow(/removes store 'meta'/);
    expect(() => assertAdditive([...DB_VERSIONS, { version: 2, stores: { checkIns: "id" } }])).toThrow(/primary key/);
    expect(() => assertAdditive([...DB_VERSIONS, { version: 2, stores: { doseEvents: "id, regimenItemId" } }])).toThrow(/drops index 'effectiveDate'/);
    expect(() => assertAdditive([...DB_VERSIONS, { version: 1, stores: { x: "id" } }])).toThrow(/increasing/);
    expect(() => assertAdditive([])).toThrow(/at least one/);
    expect(() => openVaultDb({ deps: freshDeps(), versions: [...DB_VERSIONS, { version: 2, stores: { meta: null } }] })).toThrow(/removes store/);
  });
  it("storage: versionchange from a newer tab closes this connection and notifies", async () => {
    const deps = freshDeps();
    let notified = 0;
    const a = track(openVaultDb({ deps, onVersionChange: () => notified++ }));
    await a.open();
    const b = track(openVaultDb({ deps, versions: [...DB_VERSIONS, V2] }));
    await b.open();
    expect(notified).toBe(1);
    expect(a.isOpen()).toBe(false);
    expect(b.verno).toBe(2);
  });
  it("storage: rollback — older v1 code opens a DB already upgraded to additive v2 and reads all data (no VersionError)", async () => {
    const deps = freshDeps();
    const b = openVaultDb({ deps, versions: [...DB_VERSIONS, V2] });
    await saveProfile(b, profile());
    await putCheckIn(b, checkIn("2026-01-01"));
    const before = JSON.parse(await dump(b)) as Record<string, unknown[]>;
    delete before["notes"];
    b.close();
    const a = track(openVaultDb({ deps }));
    await a.open();
    expect(await dump(a)).toBe(JSON.stringify(before));
  });
  it("storage: a genuine IndexedDB VersionError is classified for the recovery UI", async () => {
    const deps = freshDeps();
    const openRaw = (version: number) =>
      new Promise<IDBDatabase>((resolve, reject) => {
        const req = deps.indexedDB.open("raw-version-probe", version);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    (await openRaw(5)).close();
    const err = await openRaw(1).then(() => null, (e: unknown) => e);
    expect((err as { name?: string }).name).toBe("VersionError");
    expect(classifyStorageError(err)).toBe("version");
  });
  it("storage: error classification", () => {
    expect(classifyStorageError({ name: "QuotaExceededError" })).toBe("quota");
    expect(classifyStorageError({ name: "AbortError", inner: { name: "QuotaExceededError" } })).toBe("quota");
    expect(classifyStorageError({ name: "VersionError" })).toBe("version");
    expect(classifyStorageError(new Error("x"))).toBe("other");
    expect(classifyStorageError(null)).toBe("other");
    expect(classifyStorageError("str")).toBe("other");
  });
});
