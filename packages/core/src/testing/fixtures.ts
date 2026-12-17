// Test-only builders (excluded from coverage and from the package barrel).
import type { CivilDate } from "../civilDate.ts";
import type { DailyCheckIn, DoseChangeEvent, DoseSnapshot, HrtRegimenItem, UserProfile } from "../schema.ts";

export const cd = (s: string) => s as CivilDate;

export function snap(num: number, den: number, over: Partial<DoseSnapshot> = {}): DoseSnapshot {
  return { doseNumerator: num, doseDenominator: den, doseUnit: "pump", form: "gel", route: "transdermal", scheduleType: "daily", ...over };
}

type EventOver = Partial<DoseChangeEvent> & { id: string };
let seq = 0;
export function makeEvent(over: EventOver): DoseChangeEvent {
  seq++;
  const base: DoseChangeEvent = {
    id: over.id,
    regimenItemId: "est",
    effectiveDate: cd("2026-01-01"),
    changeType: "initiated",
    snapshot: snap(3, 2),
    createdAt: `2026-01-01T08:00:${String(seq % 60).padStart(2, "0")}.000Z`,
  };
  return { ...base, ...over };
}

/** A pure meta-event cancelling `target` (no snapshot). */
export function makeVoid(id: string, target: string, createdAt: string, regimenItemId = "est"): DoseChangeEvent {
  return { id, regimenItemId, effectiveDate: cd("2026-01-01"), changeType: "stopped", voidsEventId: target, createdAt };
}

export function makeStop(id: string, effectiveDate: string, createdAt: string, regimenItemId = "est"): DoseChangeEvent {
  return { id, regimenItemId, effectiveDate: cd(effectiveDate), changeType: "stopped", createdAt };
}

export function makeItem(over: Partial<HrtRegimenItem> & { id: string }): HrtRegimenItem {
  return { category: "estrogen", brandOrName: "Oestrogel", ...over };
}

export function makeProfile(over: Partial<UserProfile> = {}): UserProfile {
  return {
    id: "singleton",
    locale: "he",
    hasUterus: true,
    trackedSymptomIds: ["hot_flush", "sleep", "mood"],
    doctorQuestions: [],
    isOnHrt: true,
    trialStartedAt: cd("2026-12-01"),
    lastSeenAt: "2026-12-01T09:00:00.000Z",
    licenseStatus: "trial",
    pinHash: "PIN_HASH_MARKER_7f3a",
    licenseToken: "LICENSE_TOKEN_MARKER_9c1e",
    ...over,
  };
}

export function makeCheckIn(date: string, over: Partial<DailyCheckIn> = {}): DailyCheckIn {
  return { date: cd(date), symptoms: {}, bleeding: { intensity: "none" }, adherence: [], updatedAt: `${date}T20:00:00.000Z`, ...over };
}
