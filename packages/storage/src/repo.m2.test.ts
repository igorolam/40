import { afterEach, describe, expect, it } from "vitest";
import { openVaultDb, type VaultDb } from "./db.ts";
import { addRegimenItemWithEvent, getCheckIn, listDoseEvents, listRegimenItems, putCheckIn, addRegimenItem, appendDoseEvent, ValidationError } from "./repo.ts";
import { checkIn, dump, event, freshDeps, item } from "./helpers.testutil.ts";

const open: VaultDb[] = [];
const track = (db: VaultDb) => (open.push(db), db);
afterEach(() => {
  for (const db of open.splice(0)) db.close();
});

describe("storage (M2 UI reads/writes)", () => {
  it("getCheckIn returns the row for a civil date or null", async () => {
    const db = track(openVaultDb({ deps: freshDeps() }));
    expect(await getCheckIn(db, "2026-12-17")).toBeNull();
    await putCheckIn(db, checkIn("2026-12-17"));
    expect(await getCheckIn(db, "2026-12-17")).toMatchObject({ date: "2026-12-17", symptoms: { hot_flush: 2 } });
  });
  it("listRegimenItems / listDoseEvents return everything (events sorted by createdAt)", async () => {
    const db = track(openVaultDb({ deps: freshDeps() }));
    await addRegimenItem(db, item({ id: "est" }));
    await appendDoseEvent(db, event({ id: "b", createdAt: "2026-01-02T00:00:00.000Z" }));
    await appendDoseEvent(db, event({ id: "a", createdAt: "2026-01-03T00:00:00.000Z", changeType: "dose_changed" }));
    expect((await listRegimenItems(db)).map((i) => i.id)).toEqual(["est"]);
    expect((await listDoseEvents(db)).map((e) => e.id)).toEqual(["b", "a"]);
  });
  it("addRegimenItemWithEvent is atomic: an invalid initial event leaves the DB untouched", async () => {
    const db = track(openVaultDb({ deps: freshDeps() }));
    const before = await dump(db);
    await expect(addRegimenItemWithEvent(db, item({ id: "est" }), event({ id: "e1", regimenItemId: "other" }))).rejects.toBeInstanceOf(ValidationError);
    await expect(addRegimenItemWithEvent(db, item({ id: "est" }), event({ id: "e1", snapshot: undefined }))).rejects.toBeInstanceOf(ValidationError);
    await expect(addRegimenItemWithEvent(db, item({ id: "est", brandOrName: "" }), event({ id: "e1" }))).rejects.toBeInstanceOf(ValidationError);
    expect(await dump(db)).toBe(before);
    await addRegimenItemWithEvent(db, item({ id: "est" }), event({ id: "e1" }));
    expect(await db.regimenItems.count()).toBe(1);
    expect(await db.doseEvents.count()).toBe(1);
    await expect(addRegimenItemWithEvent(db, item({ id: "est" }), event({ id: "e2" }))).rejects.toBeInstanceOf(ValidationError);
    expect(await db.doseEvents.count()).toBe(1);
  });
  it("M2 additive field cyclicalMode round-trips through the item store", async () => {
    const db = track(openVaultDb({ deps: freshDeps() }));
    await addRegimenItem(db, item({ id: "pro", category: "progestogen", cyclicalStartDay: 14, cyclicalDurationDays: 14, cyclicalMode: "cycle_days" }));
    expect((await listRegimenItems(db))[0]?.cyclicalMode).toBe("cycle_days");
  });
});
