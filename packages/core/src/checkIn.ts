/** Immutable check-in draft helpers for Today. Every result stays valid for `DailyCheckInSchema`. */
import type { CivilDate } from "./civilDate.ts";
import type { DailyCheckIn } from "./schema.ts";
import type { PatchSite } from "./schedule.ts";
import { isWithinGraphemeLimit } from "./text.ts";
import type { Severity } from "./symptoms.ts";

type Bleeding = DailyCheckIn["bleeding"];
type AdherenceStatus = DailyCheckIn["adherence"][number]["status"];

/** A day's draft: bleeding starts as a VISIBLE "none" (the schema requires a value). */
export function emptyCheckIn(date: CivilDate, nowIso: string): DailyCheckIn {
  return { date, symptoms: {}, bleeding: { intensity: "none" }, adherence: [], updatedAt: nowIso };
}

export function withSeverity(c: DailyCheckIn, symptomId: string, severity: Severity): DailyCheckIn {
  return { ...c, symptoms: { ...c.symptoms, [symptomId]: severity } };
}

export function withoutSymptom(c: DailyCheckIn, symptomId: string): DailyCheckIn {
  if (!(symptomId in c.symptoms)) return c;
  const { [symptomId]: _removed, ...rest } = c.symptoms;
  return { ...c, symptoms: rest };
}

export function withBleeding(c: DailyCheckIn, intensity: Bleeding["intensity"], details: Omit<Bleeding, "intensity"> = {}): DailyCheckIn {
  if (intensity === "none") return { ...c, bleeding: { intensity } };
  return { ...c, bleeding: { ...c.bleeding, ...details, intensity } };
}

export function withAdherence(c: DailyCheckIn, regimenItemId: string, status: AdherenceStatus, site?: PatchSite): DailyCheckIn {
  const entry = { regimenItemId, status, ...(site !== undefined ? { patchSiteUsed: site } : {}) };
  const i = c.adherence.findIndex((a) => a.regimenItemId === regimenItemId);
  const adherence = i < 0 ? [...c.adherence, entry] : c.adherence.map((a, j) => (j === i ? entry : a));
  return { ...c, adherence };
}

export function withAllTaken(c: DailyCheckIn, items: readonly { readonly id: string; readonly site?: PatchSite | undefined }[]): DailyCheckIn {
  return items.reduce((acc, it) => withAdherence(acc, it.id, "taken", it.site), c);
}

export function withNightWakings(c: DailyCheckIn, n: number): DailyCheckIn {
  return { ...c, nightWakingsCount: Math.min(30, Math.max(0, Math.trunc(n))) };
}

export function withWoke3am(c: DailyCheckIn, woke: boolean): DailyCheckIn {
  return { ...c, wokeAround3am: woke };
}

/** Empty note removes the field; a note over 280 grapheme clusters is refused (draft unchanged). */
export function withNote(c: DailyCheckIn, note: string): DailyCheckIn {
  if (note === "") {
    const { freeNote: _n, ...rest } = c;
    return rest;
  }
  return isWithinGraphemeLimit(note) ? { ...c, freeNote: note } : c;
}
