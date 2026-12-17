/**
 * Non-diagnostic clinical engine (ADR-005, SDD §4). Outputs are factual labels over user-logged data:
 * no diagnoses, no dose advice, no scores. Every threshold comes from clinicalRules.ts.
 */
import { addDays, compareCivil, dayOfMonth, diffDays, type CivilDate } from "./civilDate.ts";
import { CLINICAL_RULES } from "./clinicalRules.ts";
import type { FormattableKey, MessageParams } from "./i18n/index.ts";
import { rational, type Rational } from "./rational.ts";
import { byCreatedAt, deriveItemState, eventStatuses, type ItemState } from "./regimen.ts";
import type { DailyCheckIn, DoseChangeEvent, HrtRegimenItem, RegimenCategory } from "./schema.ts";

/** Only these categories form the systemic bleeding clock (FD-5 / M1-D3). */
export const SYSTEMIC_CATEGORIES = ["estrogen", "progestogen"] as const satisfies readonly RegimenCategory[];
/** Only these change types reset it. `stopped` never does. */
export const CLOCK_RESET_CHANGE_TYPES = ["initiated", "dose_changed", "form_changed"] as const;
/** Presentation parameter for baseline-vs-current symptom comparison (not a clinical threshold). */
export const REPORT_COMPARE_WINDOW_DAYS = 28;

export interface ClinicalProfile {
  readonly hasUterus?: boolean | "unsure" | undefined;
  readonly hormonalContraception?: string | undefined;
  readonly trackedSymptomIds?: readonly string[] | undefined;
}
export interface ClinicalContext {
  readonly profile: ClinicalProfile | null;
  readonly items: readonly HrtRegimenItem[];
  readonly events: readonly DoseChangeEvent[];
}
export interface SystemicClock {
  readonly episodeStart: CivilDate;
  readonly lastChange: CivilDate;
}
export type WindowPosition = "within" | "beyond";
export type BleedingWindow =
  | { readonly kind: "hidden_no_uterus" }
  | { readonly kind: "contraception_context" }
  | { readonly kind: "no_systemic_hrt" }
  | {
      readonly kind: "hrt_windows";
      readonly daysSinceInitiation: number;
      readonly initiation: WindowPosition;
      readonly daysSinceLastChange: number;
      readonly change: WindowPosition;
    };
export interface Message {
  readonly key: FormattableKey;
  readonly params: MessageParams;
}

const isSystemic = (c: RegimenCategory | undefined) => c === "estrogen" || c === "progestogen";
const isResetType = (t: DoseChangeEvent["changeType"]) => t === "initiated" || t === "dose_changed" || t === "form_changed";

export function isClockResetEvent(e: DoseChangeEvent, categories: ReadonlyMap<string, RegimenCategory>): boolean {
  return isSystemic(categories.get(e.regimenItemId)) && isResetType(e.changeType);
}

interface ClockPoint {
  readonly date: CivilDate;
  readonly clock: SystemicClock | null;
}

/** One pass over the active systemic events -> step function of the clock (end-of-day state per change). */
function systemicTimeline(ctx: ClinicalContext): ClockPoint[] {
  const categories = new Map(ctx.items.map((i) => [i.id, i.category] as const));
  const status = eventStatuses(ctx.events);
  const events = ctx.events
    .filter((e) => e.voidsEventId === undefined && status.get(e.id) === "active" && isSystemic(categories.get(e.regimenItemId)))
    .sort((a, b) => compareCivil(a.effectiveDate, b.effectiveDate) || byCreatedAt(a, b));
  const active = new Set<string>();
  const points: ClockPoint[] = [];
  let clock: SystemicClock | null = null;
  for (const e of events) {
    if (isResetType(e.changeType)) {
      active.add(e.regimenItemId);
      clock = { episodeStart: clock ? clock.episodeStart : e.effectiveDate, lastChange: e.effectiveDate };
    } else {
      active.delete(e.regimenItemId);
      if (active.size === 0) clock = null;
    }
    points.push({ date: e.effectiveDate, clock });
  }
  return points;
}

function clockAt(timeline: readonly ClockPoint[], date: CivilDate): SystemicClock | null {
  let lo = 0;
  let hi = timeline.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (compareCivil(timeline[mid]!.date, date) <= 0) lo = mid + 1;
    else hi = mid;
  }
  return lo === 0 ? null : timeline[lo - 1]!.clock;
}

export function systemicClockAt(ctx: ClinicalContext, date: CivilDate): SystemicClock | null {
  return clockAt(systemicTimeline(ctx), date);
}

function hasContraception(p: ClinicalProfile | null): boolean {
  return (p?.hormonalContraception ?? "").trim() !== "";
}

const position = (days: number, limit: number): WindowPosition => (days <= limit ? "within" : "beyond");

function classify(profile: ClinicalProfile | null, clock: SystemicClock | null, date: CivilDate): BleedingWindow {
  if (profile?.hasUterus === false) return { kind: "hidden_no_uterus" };
  if (hasContraception(profile)) return { kind: "contraception_context" };
  if (!clock) return { kind: "no_systemic_hrt" };
  const daysSinceInitiation = diffDays(clock.episodeStart, date);
  const daysSinceLastChange = diffDays(clock.lastChange, date);
  return {
    kind: "hrt_windows",
    daysSinceInitiation,
    initiation: position(daysSinceInitiation, CLINICAL_RULES.INITIATION_WINDOW_DAYS.value),
    daysSinceLastChange,
    change: position(daysSinceLastChange, CLINICAL_RULES.CHANGE_WINDOW_DAYS.value),
  };
}

export function bleedingWindowAt(ctx: ClinicalContext, date: CivilDate): BleedingWindow {
  return classify(ctx.profile, systemicClockAt(ctx, date), date);
}

export function windowMessages(w: BleedingWindow): Message[] {
  switch (w.kind) {
    case "hidden_no_uterus":
      return [];
    case "contraception_context":
      return [{ key: "clinical.context.contraception", params: {} }];
    case "no_systemic_hrt":
      return [{ key: "clinical.context.noSystemicHrt", params: {} }];
    case "hrt_windows":
      return [
        { key: `clinical.window.initiation.${w.initiation}`, params: { days: CLINICAL_RULES.INITIATION_WINDOW_DAYS.value } },
        { key: `clinical.window.change.${w.change}`, params: { days: CLINICAL_RULES.CHANGE_WINDOW_DAYS.value } },
      ];
  }
}

function activeCyclical(ctx: ClinicalContext, item: HrtRegimenItem, date: CivilDate): boolean {
  const state = deriveItemState(ctx.events, item.id, date);
  return state.status === "active" && state.snapshot.scheduleType === "cyclical";
}

/**
 * Cyclical progestogen on/off day mapping (calendar-month days, no wrap). Hidden when hasUterus === false.
 * `cycle_days` items are never mapped (M2 judgment call 2: cycle-day-1 rule pending clinician sign-off).
 */
export function progestogenPhaseOn(ctx: ClinicalContext, regimenItemId: string, date: CivilDate): "on" | "off" | null {
  if (ctx.profile?.hasUterus === false) return null;
  const item = ctx.items.find((i) => i.id === regimenItemId);
  if (!item || item.category !== "progestogen" || item.cyclicalMode === "cycle_days") return null;
  const { cyclicalStartDay: start, cyclicalDurationDays: duration } = item;
  if (start === undefined || duration === undefined || !activeCyclical(ctx, item, date)) return null;
  const dom = dayOfMonth(date);
  return dom >= start && dom < start + duration ? "on" : "off";
}

export interface CyclicalNote {
  readonly regimenItemId: string;
  readonly days: number;
  readonly message: Message;
}

/** Neutral factual note only (SDD §4): "Logged cyclical progestogen duration: X days" when X < threshold. */
export function cyclicalProgestogenNotes(ctx: ClinicalContext, asOf: CivilDate): CyclicalNote[] {
  if (ctx.profile?.hasUterus === false) return [];
  const notes: CyclicalNote[] = [];
  for (const item of ctx.items) {
    const days = item.cyclicalDurationDays;
    if (item.category !== "progestogen" || days === undefined || days >= CLINICAL_RULES.CYCLICAL_PROGESTOGEN_MIN_DAYS.value) continue;
    if (!activeCyclical(ctx, item, asOf)) continue;
    notes.push({ regimenItemId: item.id, days, message: { key: "clinical.cyclical.duration", params: { count: days } } });
  }
  return notes;
}

export interface SummaryInput extends ClinicalContext {
  readonly checkIns: readonly DailyCheckIn[];
  readonly from: CivilDate;
  readonly to: CivilDate;
}
export interface MeanWithN {
  readonly mean: Rational | null;
  readonly n: number;
}
export interface ClinicalSummary {
  readonly period: { readonly from: CivilDate; readonly to: CivilDate; readonly days: number };
  readonly symptoms: ReadonlyArray<{ readonly symptomId: string; readonly baseline: MeanWithN; readonly current: MeanWithN }>;
  readonly bleeding: ReadonlyArray<{
    readonly date: CivilDate;
    readonly intensity: DailyCheckIn["bleeding"]["intensity"];
    readonly clots?: boolean;
    readonly pain?: 0 | 1 | 2 | 3;
    readonly window: BleedingWindow;
  }>;
  readonly nightWakings: ReadonlyArray<{ readonly weekStart: CivilDate } & MeanWithN>;
  readonly adherence: ReadonlyArray<{
    readonly regimenItemId: string;
    readonly taken: number;
    readonly late: number;
    readonly missed: number;
    readonly patchFell: number;
    readonly total: number;
    readonly takenOrLateShare: Rational | null;
  }>;
  readonly regimen: ReadonlyArray<{ readonly regimenItemId: string; readonly category: RegimenCategory; readonly brandOrName: string; readonly state: ItemState }>;
  readonly cyclicalNotes: readonly CyclicalNote[];
}

class Acc {
  sum = 0;
  n = 0;
  push(v: number) {
    this.sum += v;
    this.n++;
  }
  result(): MeanWithN {
    return { mean: this.n === 0 ? null : rational(this.sum, this.n), n: this.n };
  }
}

/** Factual aggregates for the Doctor Report over [from, to] (inclusive). */
export function summarize(input: SummaryInput): ClinicalSummary {
  const { from, to } = input;
  const days = diffDays(from, to) + 1;
  if (days < 1) throw new RangeError("summary period: `to` precedes `from`");
  const baselineEnd = addDays(from, REPORT_COMPARE_WINDOW_DAYS - 1);
  const currentStart = addDays(to, 1 - REPORT_COMPARE_WINDOW_DAYS);
  const checkIns = input.checkIns
    .filter((c) => compareCivil(c.date, from) >= 0 && compareCivil(c.date, to) <= 0)
    .sort((a, b) => compareCivil(a.date, b.date));

  const tracked = input.profile?.trackedSymptomIds ?? [];
  const symptomAcc = tracked.map(() => ({ baseline: new Acc(), current: new Acc() }));
  const weeks = Array.from({ length: Math.ceil(days / 7) }, () => new Acc());
  const itemIndex = new Map(input.items.map((it, i) => [it.id, i] as const));
  const adherence = input.items.map(() => ({ taken: 0, late: 0, missed: 0, patchFell: 0 }));
  const timeline = systemicTimeline(input);
  const bleeding: Array<ClinicalSummary["bleeding"][number]> = [];

  for (const c of checkIns) {
    const inBaseline = compareCivil(c.date, baselineEnd) <= 0;
    const inCurrent = compareCivil(c.date, currentStart) >= 0;
    tracked.forEach((id, i) => {
      const v = c.symptoms[id];
      if (v === undefined) return;
      if (inBaseline) symptomAcc[i]!.baseline.push(v);
      if (inCurrent) symptomAcc[i]!.current.push(v);
    });
    if (c.nightWakingsCount !== undefined) weeks[Math.floor(diffDays(from, c.date) / 7)]!.push(c.nightWakingsCount);
    for (const a of c.adherence) {
      const idx = itemIndex.get(a.regimenItemId);
      if (idx === undefined) continue;
      const counts = adherence[idx]!;
      if (a.status === "patch_fell") counts.patchFell++;
      else counts[a.status]++;
    }
    const b = c.bleeding;
    if (b.intensity !== "none") {
      bleeding.push({
        date: c.date,
        intensity: b.intensity,
        ...(b.clots !== undefined && { clots: b.clots }),
        ...(b.pain !== undefined && { pain: b.pain }),
        window: classify(input.profile, clockAt(timeline, c.date), c.date),
      });
    }
  }

  return {
    period: { from, to, days },
    symptoms: tracked.map((symptomId, i) => ({ symptomId, baseline: symptomAcc[i]!.baseline.result(), current: symptomAcc[i]!.current.result() })),
    bleeding,
    nightWakings: weeks.map((w, i) => ({ weekStart: addDays(from, i * 7), ...w.result() })),
    adherence: input.items.map((it, i) => {
      const a = adherence[i]!;
      const total = a.taken + a.late + a.missed + a.patchFell;
      return { regimenItemId: it.id, ...a, total, takenOrLateShare: total === 0 ? null : rational(a.taken + a.late, total) };
    }),
    regimen: input.items.map((it) => ({ regimenItemId: it.id, category: it.category, brandOrName: it.brandOrName, state: deriveItemState(input.events, it.id, to) })),
    cyclicalNotes: cyclicalProgestogenNotes(input, to),
  };
}
