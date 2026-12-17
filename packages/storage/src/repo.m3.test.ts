import { afterEach, describe, expect, it } from "vitest";
import { openVaultDb, type VaultDb } from "./db.ts";
import { listCheckInsBetween, putCheckIn } from "./repo.ts";
import { checkIn, freshDeps } from "./helpers.testutil.ts";

const open: VaultDb[] = [];
const track = (db: VaultDb) => (open.push(db), db);
afterEach(() => {
  for (const db of open.splice(0)) db.close();
});

describe("storage (M3 report reads)", () => {
  it("listCheckInsBetween returns check-ins in [from, to] inclusive, sorted by civil date", async () => {
    const db = track(openVaultDb({ deps: freshDeps() }));
    for (const d of ["2026-12-17", "2026-09-17", "2026-09-18", "2026-12-16", "2026-10-01"]) await putCheckIn(db, checkIn(d));
    expect((await listCheckInsBetween(db, "2026-09-18", "2026-12-16")).map((c) => c.date)).toEqual(["2026-09-18", "2026-10-01", "2026-12-16"]);
    expect(await listCheckInsBetween(db, "2027-01-01", "2027-01-31")).toEqual([]);
  });
  it("listCheckInsBetween refuses an inverted or malformed range", async () => {
    const db = track(openVaultDb({ deps: freshDeps() }));
    await expect(listCheckInsBetween(db, "2026-12-16", "2026-09-18")).rejects.toThrow(RangeError);
    await expect(listCheckInsBetween(db, "2026-13-01", "2026-12-16")).rejects.toThrow(RangeError);
  });
});
