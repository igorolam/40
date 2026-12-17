import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { addDays, type CivilDate } from "./civilDate.ts";
import {
  bleedingWindowAt,
  CLOCK_RESET_CHANGE_TYPES,
  cyclicalProgestogenNotes,
  isClockResetEvent,
  progestogenPhaseOn,
  REPORT_COMPARE_WINDOW_DAYS,
  summarize,
  SYSTEMIC_CATEGORIES,
  systemicClockAt,
  windowMessages,
  type ClinicalContext,
} from "./clinicalEngine.ts";
import { CLINICAL_RULES } from "./clinicalRules.ts";
import type { RegimenCategory } from "./schema.ts";
import { cd, makeCheckIn, makeEvent, makeItem, makeStop, makeVoid, snap } from "./testing/fixtures.ts";

const START = cd("2026-01-01");
const est = makeItem({ id: "est", category: "estrogen" });
const pro = makeItem({ id: "pro", category: "progestogen", brandOrName: "Utrogestan" });

function ctx(over: Partial<ClinicalContext> = {}): ClinicalContext {
  return {
    profile: { hasUterus: true },
    items: [est, pro],
    events: [makeEvent({ id: "init", regimenItemId: "est", effectiveDate: START, createdAt: "2026-01-01T08:00:00.000Z" })],
    ...over,
  };
}
const day = (n: number): CivilDate => addDays(START, n);

describe("windows: boundaries (G1-8)", () => {
  it("windows: constants come from clinicalRules", () => {
    expect(CLINICAL_RULES.INITIATION_WINDOW_DAYS.value).toBe(180);
    expect(CLINICAL_RULES.CHANGE_WINDOW_DAYS.value).toBe(90);
  });
  it.each([
    [0, "within"], [1, "within"], [179, "within"], [180, "within"], [181, "beyond"], [400, "beyond"],
  ] as const)("windows: initiation day %i -> %s", (n, expected) => {
    expect(bleedingWindowAt(ctx(), day(n))).toMatchObject({ kind: "hrt_windows", daysSinceInitiation: n, initiation: expected });
  });
  it.each([
    [0, "within"], [89, "within"], [90, "within"], [91, "beyond"], [92, "beyond"],
  ] as const)("windows: change day %i -> %s", (n, expected) => {
    const changeDate = cd("2026-07-01");
    const c = ctx({
      events: [
        makeEvent({ id: "init", effectiveDate: START, createdAt: "2026-01-01T08:00:00.000Z" }),
        makeEvent({ id: "chg", changeType: "dose_changed", effectiveDate: changeDate, snapshot: snap(2, 1), createdAt: "2026-07-01T08:00:00.000Z" }),
      ],
    });
    const w = bleedingWindowAt(c, addDays(changeDate, n));
    expect(w).toMatchObject({ kind: "hrt_windows", daysSinceLastChange: n, change: expected, initiation: "beyond" });
  });
  it("windows: before the first systemic event -> no_systemic_hrt", () => {
    expect(bleedingWindowAt(ctx(), day(-1))).toEqual({ kind: "no_systemic_hrt" });
    expect(bleedingWindowAt(ctx({ events: [] }), day(10))).toEqual({ kind: "no_systemic_hrt" });
  });
  it("windows: initiation counts as the first change", () => {
    expect(bleedingWindowAt(ctx(), day(30))).toEqual({
      kind: "hrt_windows", daysSinceInitiation: 30, initiation: "within", daysSinceLastChange: 30, change: "within",
    });
  });
});

describe("clock: reset rules (G1-9, FD-5 / M1-D3)", () => {
  it("clock: constants", () => {
    expect(SYSTEMIC_CATEGORIES).toEqual(["estrogen", "progestogen"]);
    expect(CLOCK_RESET_CHANGE_TYPES).toEqual(["initiated", "dose_changed", "form_changed"]);
  });
  it.each(["dose_changed", "form_changed"] as const)("clock: systemic estrogen %s resets the change clock", (changeType) => {
    const c = ctx({ events: [...ctx().events, makeEvent({ id: "x", changeType, effectiveDate: day(100), snapshot: snap(2, 1), createdAt: "2026-04-11T00:00:00.000Z" })] });
    expect(systemicClockAt(c, day(150))).toEqual({ episodeStart: START, lastChange: day(100) });
    expect(bleedingWindowAt(c, day(150))).toMatchObject({ daysSinceLastChange: 50, change: "within", daysSinceInitiation: 150 });
  });
  it("clock: progestogen initiated while estrogen active resets change clock but not initiation", () => {
    const c = ctx({ events: [...ctx().events, makeEvent({ id: "p", regimenItemId: "pro", effectiveDate: day(120), createdAt: "2026-05-01T00:00:00.000Z" })] });
    expect(systemicClockAt(c, day(130))).toEqual({ episodeStart: START, lastChange: day(120) });
  });
  const NON_SYSTEMIC: RegimenCategory[] = ["testosterone", "supplement", "local_vaginal", "non_hormonal", "other"];
  for (const category of NON_SYSTEMIC) {
    for (const changeType of CLOCK_RESET_CHANGE_TYPES) {
      it(`clock: ${category} ${changeType} does NOT reset the systemic bleeding clock`, () => {
        const other = makeItem({ id: "o", category });
        const c = ctx({
          items: [est, pro, other],
          events: [...ctx().events, makeEvent({ id: "o1", regimenItemId: "o", changeType, effectiveDate: day(100), snapshot: snap(1, 1), createdAt: "2026-04-11T00:00:00.000Z" })],
        });
        expect(systemicClockAt(c, day(120))).toEqual({ episodeStart: START, lastChange: START });
        expect(bleedingWindowAt(c, day(120))).toMatchObject({ daysSinceLastChange: 120, change: "beyond" });
      });
    }
    it(`clock: ${category} alone never starts a systemic episode`, () => {
      const other = makeItem({ id: "o", category });
      const c = ctx({ items: [other], events: [makeEvent({ id: "o1", regimenItemId: "o", effectiveDate: START })] });
      expect(systemicClockAt(c, day(5))).toBeNull();
      expect(bleedingWindowAt(c, day(5))).toEqual({ kind: "no_systemic_hrt" });
    });
  }
  it("clock: voided systemic change does NOT reset", () => {
    const c = ctx({
      events: [
        ...ctx().events,
        makeEvent({ id: "x", changeType: "dose_changed", effectiveDate: day(100), snapshot: snap(2, 1), createdAt: "2026-04-11T00:00:00.000Z" }),
        makeVoid("v", "x", "2026-04-12T00:00:00.000Z"),
      ],
    });
    expect(systemicClockAt(c, day(120))).toEqual({ episodeStart: START, lastChange: START });
  });
  it("clock: corrected change uses the corrected date", () => {
    const c = ctx({
      events: [
        ...ctx().events,
        makeEvent({ id: "x", changeType: "dose_changed", effectiveDate: day(100), snapshot: snap(2, 1), createdAt: "2026-04-11T00:00:00.000Z" }),
        makeEvent({ id: "fix", changeType: "dose_changed", correctsEventId: "x", effectiveDate: day(95), snapshot: snap(2, 1), createdAt: "2026-04-12T00:00:00.000Z" }),
      ],
    });
    expect(systemicClockAt(c, day(120))).toEqual({ episodeStart: START, lastChange: day(95) });
  });
  it("clock: stop -> restart starts a fresh 180-day clock at the restart date", () => {
    const restart = day(200);
    const c = ctx({
      events: [
        ...ctx().events,
        makeStop("s", day(150), "2026-05-31T00:00:00.000Z"),
        makeEvent({ id: "r", effectiveDate: restart, createdAt: "2026-07-20T00:00:00.000Z" }),
      ],
    });
    expect(bleedingWindowAt(c, day(160))).toEqual({ kind: "no_systemic_hrt" });
    expect(systemicClockAt(c, day(160))).toBeNull();
    expect(bleedingWindowAt(c, addDays(restart, 9))).toMatchObject({ daysSinceInitiation: 9, initiation: "within", daysSinceLastChange: 9 });
    expect(bleedingWindowAt(c, addDays(restart, 180))).toMatchObject({ initiation: "within" });
    expect(bleedingWindowAt(c, addDays(restart, 181))).toMatchObject({ initiation: "beyond" });
  });
  it("clock: stopping one of two systemic items keeps the episode and does not reset", () => {
    const c = ctx({
      events: [
        ...ctx().events,
        makeEvent({ id: "p", regimenItemId: "pro", effectiveDate: day(10), createdAt: "2026-01-11T00:00:00.000Z" }),
        makeStop("ps", day(50), "2026-02-20T00:00:00.000Z", "pro"),
      ],
    });
    expect(systemicClockAt(c, day(60))).toEqual({ episodeStart: START, lastChange: day(10) });
  });
  it("clock: same-day stop then restart (ordered by createdAt) restarts the episode", () => {
    const c = ctx({
      events: [
        ...ctx().events,
        makeStop("s", day(100), "2026-04-11T08:00:00.000Z"),
        makeEvent({ id: "r", effectiveDate: day(100), createdAt: "2026-04-11T09:00:00.000Z" }),
      ],
    });
    expect(systemicClockAt(c, day(101))).toEqual({ episodeStart: day(100), lastChange: day(100) });
  });
  it("clock: isClockResetEvent predicate", () => {
    const cats = new Map<string, RegimenCategory>([["est", "estrogen"], ["t", "testosterone"]]);
    expect(isClockResetEvent(makeEvent({ id: "a" }), cats)).toBe(true);
    expect(isClockResetEvent(makeStop("s", "2026-01-01", "2026-01-01T00:00:00.000Z"), cats)).toBe(false);
    expect(isClockResetEvent(makeEvent({ id: "b", regimenItemId: "t" }), cats)).toBe(false);
    expect(isClockResetEvent(makeEvent({ id: "c", regimenItemId: "missing" }), cats)).toBe(false);
  });
});

describe("context: uterus & contraception rules (G1-10)", () => {
  it("context: hasUterus=false hides endometrial bleeding window notes", () => {
    expect(bleedingWindowAt(ctx({ profile: { hasUterus: false } }), day(10))).toEqual({ kind: "hidden_no_uterus" });
    expect(windowMessages({ kind: "hidden_no_uterus" })).toEqual([]);
  });
  it("context: hasUterus unsure / unknown keeps windows (conservative default)", () => {
    expect(bleedingWindowAt(ctx({ profile: { hasUterus: "unsure" } }), day(10))).toMatchObject({ kind: "hrt_windows" });
    expect(bleedingWindowAt(ctx({ profile: {} }), day(10))).toMatchObject({ kind: "hrt_windows" });
    expect(bleedingWindowAt(ctx({ profile: null }), day(10))).toMatchObject({ kind: "hrt_windows" });
  });
  it("context: hormonal contraception -> neutral label, no HRT window flags", () => {
    const w = bleedingWindowAt(ctx({ profile: { hasUterus: true, hormonalContraception: "מירנה" } }), day(10));
    expect(w).toEqual({ kind: "contraception_context" });
    expect(windowMessages(w)).toEqual([{ key: "clinical.context.contraception", params: {} }]);
  });
  it("context: blank contraception string is treated as absent", () => {
    expect(bleedingWindowAt(ctx({ profile: { hasUterus: true, hormonalContraception: "   " } }), day(10))).toMatchObject({ kind: "hrt_windows" });
  });
  it("context: no uterus takes precedence over contraception", () => {
    expect(bleedingWindowAt(ctx({ profile: { hasUterus: false, hormonalContraception: "יאז" } }), day(10))).toEqual({ kind: "hidden_no_uterus" });
  });
  it("context: hasUterus=false hides progestogen phase mapping", () => {
    const cyc = makeItem({ id: "pro", category: "progestogen", cyclicalStartDay: 15, cyclicalDurationDays: 12 });
    const events = [makeEvent({ id: "p", regimenItemId: "pro", snapshot: snap(1, 1, { scheduleType: "cyclical", form: "capsule", route: "oral", doseUnit: "mg" }) })];
    const on = ctx({ items: [cyc], events });
    expect(progestogenPhaseOn(on, "pro", cd("2026-01-15"))).toBe("on");
    expect(progestogenPhaseOn(on, "pro", cd("2026-01-26"))).toBe("on");
    expect(progestogenPhaseOn(on, "pro", cd("2026-01-27"))).toBe("off");
    expect(progestogenPhaseOn(on, "pro", cd("2026-01-14"))).toBe("off");
    expect(progestogenPhaseOn(ctx({ items: [cyc], events, profile: { hasUterus: false } }), "pro", cd("2026-01-15"))).toBeNull();
  });
  it("M2: cyclical_cycle_days is never mapped to calendar phases (needs a clinician-approved cycle-day-1 rule)", () => {
    const events = [makeEvent({ id: "p", regimenItemId: "pro", snapshot: snap(1, 1, { scheduleType: "cyclical", form: "capsule", route: "oral", doseUnit: "mg" }) })];
    const cycleDays = makeItem({ id: "pro", category: "progestogen", cyclicalStartDay: 15, cyclicalDurationDays: 12, cyclicalMode: "cycle_days" });
    const calendar = makeItem({ id: "pro", category: "progestogen", cyclicalStartDay: 15, cyclicalDurationDays: 12, cyclicalMode: "calendar_days" });
    expect(progestogenPhaseOn(ctx({ items: [cycleDays], events }), "pro", cd("2026-01-15"))).toBeNull();
    expect(progestogenPhaseOn(ctx({ items: [calendar], events }), "pro", cd("2026-01-15"))).toBe("on");
    expect(progestogenPhaseOn(ctx({ items: [calendar], events }), "pro", cd("2026-01-27"))).toBe("off");
    // the factual duration note applies to both modes
    const short = makeItem({ id: "pro", category: "progestogen", cyclicalStartDay: 15, cyclicalDurationDays: 9, cyclicalMode: "cycle_days" });
    expect(cyclicalProgestogenNotes(ctx({ items: [short], events }), cd("2026-01-20")).map((n) => n.days)).toEqual([9]);
  });
  it("context: phase mapping null for non-cyclical, non-progestogen, unknown, inactive items", () => {
    const cycNoDays = makeItem({ id: "pro", category: "progestogen" });
    const daily = [makeEvent({ id: "p", regimenItemId: "pro" })];
    expect(progestogenPhaseOn(ctx({ items: [cycNoDays], events: daily }), "pro", cd("2026-01-15"))).toBeNull();
    const cyc = makeItem({ id: "pro", category: "progestogen", cyclicalStartDay: 1, cyclicalDurationDays: 14 });
    const cyclicalSnap = snap(1, 1, { scheduleType: "cyclical" });
    expect(progestogenPhaseOn(ctx({ items: [cyc], events: daily }), "pro", cd("2026-01-15"))).toBeNull();
    expect(progestogenPhaseOn(ctx({ items: [cyc], events: [makeEvent({ id: "p", regimenItemId: "pro", snapshot: cyclicalSnap })] }), "pro", cd("2025-12-31"))).toBeNull();
    expect(progestogenPhaseOn(ctx({ items: [cyc], events: [makeEvent({ id: "p", regimenItemId: "pro", snapshot: cyclicalSnap })] }), "missing", cd("2026-01-15"))).toBeNull();
    const estCyc = makeItem({ id: "est", category: "estrogen", cyclicalStartDay: 1, cyclicalDurationDays: 14 });
    expect(progestogenPhaseOn(ctx({ items: [estCyc], events: [makeEvent({ id: "e", snapshot: cyclicalSnap })] }), "est", cd("2026-01-02"))).toBeNull();
    const cycNoDuration = makeItem({ id: "pro", category: "progestogen", cyclicalStartDay: 1 });
    expect(progestogenPhaseOn(ctx({ items: [cycNoDuration], events: [makeEvent({ id: "p", regimenItemId: "pro", snapshot: cyclicalSnap })] }), "pro", cd("2026-01-02"))).toBeNull();
    const stopped = [makeEvent({ id: "p", regimenItemId: "pro", snapshot: cyclicalSnap }), makeStop("s", "2026-01-05", "2026-01-05T00:00:00.000Z", "pro")];
    expect(progestogenPhaseOn(ctx({ items: [cyc], events: stopped }), "pro", cd("2026-01-06"))).toBeNull();
  });
  it("context: cyclical progestogen < 10 days -> neutral duration note only", () => {
    const short = makeItem({ id: "pro", category: "progestogen", cyclicalStartDay: 1, cyclicalDurationDays: 9 });
    const tenDays = makeItem({ id: "pro", category: "progestogen", cyclicalStartDay: 1, cyclicalDurationDays: 10 });
    const events = [makeEvent({ id: "p", regimenItemId: "pro", snapshot: snap(1, 1, { scheduleType: "cyclical" }) })];
    expect(CLINICAL_RULES.CYCLICAL_PROGESTOGEN_MIN_DAYS.value).toBe(10);
    expect(cyclicalProgestogenNotes(ctx({ items: [short], events }), cd("2026-02-01"))).toEqual([
      { regimenItemId: "pro", days: 9, message: { key: "clinical.cyclical.duration", params: { count: 9 } } },
    ]);
    expect(cyclicalProgestogenNotes(ctx({ items: [tenDays], events }), cd("2026-02-01"))).toEqual([]);
    expect(cyclicalProgestogenNotes(ctx({ items: [short], events, profile: { hasUterus: false } }), cd("2026-02-01"))).toEqual([]);
    expect(cyclicalProgestogenNotes(ctx({ items: [short], events: [makeEvent({ id: "p", regimenItemId: "pro" })] }), cd("2026-02-01"))).toEqual([]);
  });
  it("context: window messages for every kind", () => {
    expect(windowMessages({ kind: "no_systemic_hrt" })).toEqual([{ key: "clinical.context.noSystemicHrt", params: {} }]);
    expect(windowMessages({ kind: "hrt_windows", daysSinceInitiation: 10, initiation: "within", daysSinceLastChange: 10, change: "within" })).toEqual([
      { key: "clinical.window.initiation.within", params: { days: 180 } },
      { key: "clinical.window.change.within", params: { days: 90 } },
    ]);
    expect(windowMessages({ kind: "hrt_windows", daysSinceInitiation: 200, initiation: "beyond", daysSinceLastChange: 95, change: "beyond" })).toEqual([
      { key: "clinical.window.initiation.beyond", params: { days: 180 } },
      { key: "clinical.window.change.beyond", params: { days: 90 } },
    ]);
  });
});

describe("summary: non-diagnostic factual aggregates", () => {
  it("summary: symptoms baseline vs current with n (exact rationals)", () => {
    expect(REPORT_COMPARE_WINDOW_DAYS).toBe(28);
    const checkIns = [
      makeCheckIn("2026-01-01", { symptoms: { hot_flush: 3, sleep: 2 } }),
      makeCheckIn("2026-01-02", { symptoms: { hot_flush: 2 } }),
      makeCheckIn("2026-01-28", { symptoms: { hot_flush: 2 } }),
      makeCheckIn("2026-01-29", { symptoms: { hot_flush: 0 } }), // outside both 28-day windows of a 90-day period
      makeCheckIn("2026-03-05", { symptoms: { hot_flush: 1 } }),
      makeCheckIn("2026-03-31", { symptoms: { hot_flush: 0, sleep: 1 } }),
      makeCheckIn("2026-04-01", { symptoms: { hot_flush: 3 } }), // after `to`
    ];
    const s = summarize({ ...ctx(), profile: { hasUterus: true, trackedSymptomIds: ["hot_flush", "sleep", "mood"] }, checkIns, from: cd("2026-01-01"), to: cd("2026-03-31") });
    expect(s.period).toEqual({ from: "2026-01-01", to: "2026-03-31", days: 90 });
    expect(s.symptoms).toEqual([
      { symptomId: "hot_flush", baseline: { mean: { num: 7, den: 3 }, n: 3 }, current: { mean: { num: 1, den: 2 }, n: 2 } },
      { symptomId: "sleep", baseline: { mean: { num: 2, den: 1 }, n: 1 }, current: { mean: { num: 1, den: 1 }, n: 1 } },
      { symptomId: "mood", baseline: { mean: null, n: 0 }, current: { mean: null, n: 0 } },
    ]);
  });
  it("summary: bleeding table carries window labels; spotting distinct; none excluded", () => {
    const checkIns = [
      makeCheckIn("2026-01-05", { bleeding: { intensity: "spotting" } }),
      makeCheckIn("2026-01-06", { bleeding: { intensity: "none" } }),
      makeCheckIn("2026-08-01", { bleeding: { intensity: "medium", clots: true, pain: 2 } }),
    ];
    const s = summarize({ ...ctx(), checkIns, from: cd("2025-12-01"), to: cd("2026-08-31") });
    expect(s.bleeding).toEqual([
      { date: "2026-01-05", intensity: "spotting", window: { kind: "hrt_windows", daysSinceInitiation: 4, initiation: "within", daysSinceLastChange: 4, change: "within" } },
      { date: "2026-08-01", intensity: "medium", clots: true, pain: 2, window: { kind: "hrt_windows", daysSinceInitiation: 212, initiation: "beyond", daysSinceLastChange: 212, change: "beyond" } },
    ]);
  });
  it("summary: weekly night-wakings average", () => {
    const checkIns = [
      makeCheckIn("2026-01-01", { nightWakingsCount: 2 }),
      makeCheckIn("2026-01-03", { nightWakingsCount: 3 }),
      makeCheckIn("2026-01-07", { nightWakingsCount: 1 }),
      makeCheckIn("2026-01-08", { nightWakingsCount: 4 }),
      makeCheckIn("2026-01-09"),
    ];
    const s = summarize({ ...ctx(), checkIns, from: cd("2026-01-01"), to: cd("2026-01-21") });
    expect(s.nightWakings).toEqual([
      { weekStart: "2026-01-01", mean: { num: 2, den: 1 }, n: 3 },
      { weekStart: "2026-01-08", mean: { num: 4, den: 1 }, n: 1 },
      { weekStart: "2026-01-15", mean: null, n: 0 },
    ]);
  });
  it("summary: adherence counts and taken-or-late share", () => {
    const checkIns = [
      makeCheckIn("2026-01-01", { adherence: [{ regimenItemId: "est", status: "taken" }, { regimenItemId: "pro", status: "missed" }] }),
      makeCheckIn("2026-01-02", { adherence: [{ regimenItemId: "est", status: "late" }] }),
      makeCheckIn("2026-01-03", { adherence: [{ regimenItemId: "est", status: "patch_fell" }] }),
      makeCheckIn("2026-01-04", { adherence: [{ regimenItemId: "est", status: "missed" }] }),
    ];
    const s = summarize({ ...ctx(), checkIns, from: cd("2026-01-01"), to: cd("2026-01-31") });
    expect(s.adherence).toEqual([
      { regimenItemId: "est", taken: 1, late: 1, missed: 1, patchFell: 1, total: 4, takenOrLateShare: { num: 1, den: 2 } },
      { regimenItemId: "pro", taken: 0, late: 0, missed: 1, patchFell: 0, total: 1, takenOrLateShare: { num: 0, den: 1 } },
    ]);
  });
  it("summary: adherence share null when no entries; regimen state as of `to`; empty period guard", () => {
    const s = summarize({ ...ctx(), checkIns: [], from: cd("2026-01-01"), to: cd("2026-01-31") });
    expect(s.adherence).toEqual([
      { regimenItemId: "est", taken: 0, late: 0, missed: 0, patchFell: 0, total: 0, takenOrLateShare: null },
      { regimenItemId: "pro", taken: 0, late: 0, missed: 0, patchFell: 0, total: 0, takenOrLateShare: null },
    ]);
    expect(s.regimen).toEqual([
      { regimenItemId: "est", category: "estrogen", brandOrName: "Oestrogel", state: { status: "active", snapshot: snap(3, 2), since: "2026-01-01", lastEventId: "init" } },
      { regimenItemId: "pro", category: "progestogen", brandOrName: "Utrogestan", state: { status: "not_started" } },
    ]);
    expect(s.symptoms).toEqual([]);
    expect(s.cyclicalNotes).toEqual([]);
    expect(() => summarize({ ...ctx(), checkIns: [], from: cd("2026-02-01"), to: cd("2026-01-31") })).toThrow(RangeError);
  });
});

describe("clock/summary: mutation-hardening", () => {
  it("clock: events are folded in effective-date order even when appended out of order (back-dated entry)", () => {
    const c = ctx({
      events: [
        makeEvent({ id: "init", effectiveDate: START, createdAt: "2026-01-01T08:00:00.000Z" }),
        makeEvent({ id: "mar", changeType: "dose_changed", effectiveDate: cd("2026-03-01"), snapshot: snap(2, 1), createdAt: "2026-03-01T08:00:00.000Z" }),
        makeEvent({ id: "feb", changeType: "dose_changed", effectiveDate: cd("2026-02-01"), snapshot: snap(5, 4), createdAt: "2026-04-01T08:00:00.000Z" }),
      ],
    });
    expect(systemicClockAt(c, cd("2026-03-15"))).toEqual({ episodeStart: START, lastChange: cd("2026-03-01") });
    expect(systemicClockAt(c, cd("2026-02-15"))).toEqual({ episodeStart: START, lastChange: cd("2026-02-01") });
  });
  it("clock: same-day events are ordered by createdAt, not array position", () => {
    const c = ctx({
      events: [
        makeEvent({ id: "init", effectiveDate: START, createdAt: "2026-01-01T08:00:00.000Z" }),
        makeEvent({ id: "r", effectiveDate: day(100), createdAt: "2026-04-11T09:00:00.000Z" }),
        makeStop("s", day(100), "2026-04-11T08:00:00.000Z"),
      ],
    });
    expect(systemicClockAt(c, day(101))).toEqual({ episodeStart: day(100), lastChange: day(100) });
  });
  it("context: null profile is handled everywhere (no throw)", () => {
    const cyc = makeItem({ id: "pro", category: "progestogen", cyclicalStartDay: 1, cyclicalDurationDays: 5 });
    const events = [makeEvent({ id: "p", regimenItemId: "pro", snapshot: snap(1, 1, { scheduleType: "cyclical" }) })];
    const c = ctx({ profile: null, items: [cyc], events });
    expect(progestogenPhaseOn(c, "pro", cd("2026-01-02"))).toBe("on");
    expect(cyclicalProgestogenNotes(c, cd("2026-01-02"))).toHaveLength(1);
    expect(summarize({ ...c, checkIns: [], from: START, to: START }).symptoms).toEqual([]);
  });
  it("context: phase mapping requires a start day even when the item is cyclical and active", () => {
    const noStart = makeItem({ id: "pro", category: "progestogen", cyclicalDurationDays: 12 });
    const events = [makeEvent({ id: "p", regimenItemId: "pro", snapshot: snap(1, 1, { scheduleType: "cyclical" }) })];
    expect(progestogenPhaseOn(ctx({ items: [noStart], events }), "pro", cd("2026-01-15"))).toBeNull();
  });
  it("context: cyclical notes only for progestogen items with a logged duration", () => {
    const cyclicalSnap = snap(1, 1, { scheduleType: "cyclical" });
    const estShort = makeItem({ id: "est", category: "estrogen", cyclicalStartDay: 1, cyclicalDurationDays: 5 });
    expect(cyclicalProgestogenNotes(ctx({ items: [estShort], events: [makeEvent({ id: "e", snapshot: cyclicalSnap })] }), cd("2026-01-10"))).toEqual([]);
    const proNoDuration = makeItem({ id: "pro", category: "progestogen", cyclicalStartDay: 1 });
    expect(cyclicalProgestogenNotes(ctx({ items: [proNoDuration], events: [makeEvent({ id: "p", regimenItemId: "pro", snapshot: cyclicalSnap })] }), cd("2026-01-10"))).toEqual([]);
  });
  it("summary: single-day period is valid; inverted period message is specific", () => {
    expect(summarize({ ...ctx(), checkIns: [], from: START, to: START }).period).toEqual({ from: START, to: START, days: 1 });
    expect(() => summarize({ ...ctx(), checkIns: [], from: day(1), to: START })).toThrow(/`to` precedes `from`/);
  });
  it("summary: check-ins outside [from, to] are excluded and rows are date-sorted", () => {
    const checkIns = [
      makeCheckIn("2026-01-20", { bleeding: { intensity: "light" }, symptoms: { hot_flush: 1 } }),
      makeCheckIn("2025-12-31", { bleeding: { intensity: "heavy" }, symptoms: { hot_flush: 3 }, nightWakingsCount: 9 }),
      makeCheckIn("2026-01-10", { bleeding: { intensity: "spotting" }, symptoms: { hot_flush: 2 } }),
      makeCheckIn("2026-02-01", { bleeding: { intensity: "heavy" }, symptoms: { hot_flush: 3 } }),
    ];
    const s = summarize({ ...ctx(), profile: { trackedSymptomIds: ["hot_flush"] }, checkIns, from: START, to: cd("2026-01-31") });
    expect(s.bleeding.map((b) => [b.date, b.intensity])).toEqual([["2026-01-10", "spotting"], ["2026-01-20", "light"]]);
    expect(s.symptoms[0]!.baseline).toEqual({ mean: { num: 3, den: 2 }, n: 2 });
    expect(s.nightWakings.every((w) => w.n === 0)).toBe(true);
  });
  it("summary: a check-in exactly on the first day of the current window counts as current", () => {
    const to = cd("2026-03-31");
    const currentStart = addDays(to, 1 - REPORT_COMPARE_WINDOW_DAYS);
    const s = summarize({ ...ctx(), profile: { trackedSymptomIds: ["sleep"] }, checkIns: [makeCheckIn(currentStart, { symptoms: { sleep: 2 } })], from: START, to });
    expect(s.symptoms[0]!.current).toEqual({ mean: { num: 2, den: 1 }, n: 1 });
  });
  it("summary: adherence for unknown regimen items is ignored", () => {
    const s = summarize({ ...ctx(), checkIns: [makeCheckIn("2026-01-02", { adherence: [{ regimenItemId: "ghost", status: "taken" }] })], from: START, to: day(5) });
    expect(s.adherence.map((a) => a.total)).toEqual([0, 0]);
  });
  it("summary: bleeding rows omit clots/pain keys when not logged (strict shape)", () => {
    const s = summarize({ ...ctx(), checkIns: [makeCheckIn("2026-01-05", { bleeding: { intensity: "light" } })], from: START, to: day(10) });
    expect(s.bleeding[0]).toStrictEqual({ date: "2026-01-05", intensity: "light", window: bleedingWindowAt(ctx(), cd("2026-01-05")) });
    expect(s.bleeding[0]).not.toHaveProperty("clots");
    expect(s.bleeding[0]).not.toHaveProperty("pain");
  });
});

describe("windows property (fast-check): clinical windows over 1900..2100", () => {
  it("property: windows follow day <= limit -> within, else beyond, for any start date and offsets", () => {
    const arbStart = fc.integer({ min: 0, max: 73_000 }).map((n) => addDays(cd("1900-01-01"), n));
    fc.assert(
      fc.property(arbStart, fc.integer({ min: 0, max: 400 }), fc.integer({ min: 0, max: 400 }), (start, changeOffset, n) => {
        const change = addDays(start, changeOffset);
        const c = ctx({
          events: [
            makeEvent({ id: "i", effectiveDate: start, createdAt: "2026-01-01T00:00:00.000Z" }),
            makeEvent({ id: "c", changeType: "dose_changed", effectiveDate: change, snapshot: snap(2, 1), createdAt: "2026-01-02T00:00:00.000Z" }),
          ],
        });
        const date = addDays(change, n);
        const w = bleedingWindowAt(c, date);
        expect(w).toEqual({
          kind: "hrt_windows",
          daysSinceInitiation: changeOffset + n,
          initiation: changeOffset + n <= 180 ? "within" : "beyond",
          daysSinceLastChange: n,
          change: n <= 90 ? "within" : "beyond",
        });
        expect(bleedingWindowAt(c, addDays(start, -1))).toEqual({ kind: "no_systemic_hrt" });
      }),
      { numRuns: 1000 },
    );
  });
});
