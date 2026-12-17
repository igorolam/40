/** Schedule helpers for Today: weekdays, twice-weekly patches, 6-site rotation, cyclical days (pure). */
import { dayOfMonth, toDayNumber, type CivilDate } from "./civilDate.ts";
import { deriveItemState } from "./regimen.ts";
import { PATCH_SITES, type DoseChangeEvent, type HrtRegimenItem } from "./schema.ts";

export type PatchSite = (typeof PATCH_SITES)[number];

/** 0 = Sunday … 6 = Saturday, from integer civil-day math (day 0 = 1970-01-01, a Thursday). */
export function weekdayOf(date: CivilDate): number {
  return (((toDayNumber(date) + 4) % 7) + 7) % 7;
}

/** 3.5-day schedule: two change days per week, 3 then 4 days apart (e.g. Mon/Thu). */
export function suggestPatchDays(firstDay: number): [number, number] {
  return [firstDay, (firstDay + 3) % 7];
}

/** Rotation suggestion across the 6 sites (the user can always pick another). */
export function nextPatchSite(last: PatchSite | undefined): PatchSite {
  const i = last === undefined ? -1 : PATCH_SITES.indexOf(last);
  return PATCH_SITES[(i + 1) % PATCH_SITES.length]!;
}

export function isPatchChangeDay(item: HrtRegimenItem, date: CivilDate): boolean {
  return item.patchDays === undefined || item.patchDays.includes(weekdayOf(date));
}

/**
 * Calendar-month cyclical days are on for [start, start + duration). `cycle_days` depends on a cycle-day-1
 * definition that needs clinician sign-off, so it returns null (unknown) rather than guessing.
 */
export function cyclicalOnDay(item: HrtRegimenItem, date: CivilDate): boolean | null {
  const { cyclicalStartDay: start, cyclicalDurationDays: days } = item;
  if (item.cyclicalMode === "cycle_days" || start === undefined || days === undefined) return null;
  const dom = dayOfMonth(date);
  return dom >= start && dom < start + days;
}

/** Items active on `date` whose schedule makes them relevant that day (for adherence cards). */
export function dueItemsOn(ctx: { readonly items: readonly HrtRegimenItem[]; readonly events: readonly DoseChangeEvent[] }, date: CivilDate): HrtRegimenItem[] {
  return ctx.items.filter((item) => {
    const state = deriveItemState(ctx.events, item.id, date);
    if (state.status !== "active") return false;
    if (state.snapshot.scheduleType === "twice_weekly") return isPatchChangeDay(item, date);
    if (state.snapshot.scheduleType === "cyclical") return cyclicalOnDay(item, date) !== false;
    return true;
  });
}
