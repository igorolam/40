// Test-only helpers (not exported from the package barrel; excluded from coverage via *.testutil.ts).
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import type { DailyCheckIn, DoseChangeEvent, HrtRegimenItem, UserProfile, CivilDate } from "@app/core";
import type { VaultDb } from "./db.ts";

export const freshDeps = () => ({ indexedDB: new IDBFactory(), IDBKeyRange });

export const cd = (s: string) => s as CivilDate;
export const profile = (over: Partial<UserProfile> = {}): UserProfile => ({
  id: "singleton",
  locale: "he",
  hasUterus: true,
  trackedSymptomIds: ["hot_flush"],
  doctorQuestions: [],
  isOnHrt: true,
  trialStartedAt: cd("2026-12-10"),
  lastSeenAt: "2026-12-10T09:00:00.000Z",
  licenseStatus: "trial",
  ...over,
});
export const item = (over: Partial<HrtRegimenItem> & { id: string }): HrtRegimenItem => ({ category: "estrogen", brandOrName: "Oestrogel", ...over });
export const event = (over: Partial<DoseChangeEvent> & { id: string }): DoseChangeEvent => ({
  regimenItemId: "est",
  effectiveDate: cd("2026-01-01"),
  changeType: "initiated",
  snapshot: { doseNumerator: 3, doseDenominator: 2, doseUnit: "pump", form: "gel", route: "transdermal", scheduleType: "daily" },
  createdAt: "2026-01-01T08:00:00.000Z",
  ...over,
});
export const checkIn = (date: string, over: Partial<DailyCheckIn> = {}): DailyCheckIn => ({
  date: cd(date),
  symptoms: { hot_flush: 2 },
  bleeding: { intensity: "none" },
  adherence: [],
  updatedAt: `${date}T20:00:00.000Z`,
  ...over,
});

/** Deterministic full dump of every table (for byte-identical before/after comparisons). */
export async function dump(db: VaultDb): Promise<string> {
  const out: Record<string, unknown[]> = {};
  for (const t of db.tables.map((x) => x.name).sort()) out[t] = await db.table(t).toArray();
  return JSON.stringify(out);
}
