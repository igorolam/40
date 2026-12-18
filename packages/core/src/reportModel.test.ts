import { describe, expect, it } from "vitest";
import { addDays, type CivilDate } from "./civilDate.ts";
import { CLINICAL_RULES } from "./clinicalRules.ts";
import { auditCopy } from "./copyAudit.ts";
import { formatMessage, messages } from "./i18n/index.ts";
import { rational } from "./rational.ts";
import {
  buildReportModel,
  formatCivilNumeric,
  formatMean,
  formatPercent,
  REPORT_LIMITS,
  REPORT_RANGE_DAYS,
  REPORT_RANGES,
  reportPlainText,
  resolveReportPeriod,
  type ReportBlock,
  type ReportInput,
  type ReportModel,
  type SectionId,
} from "./reportModel.ts";
import { plainText, type RichText } from "./richText.ts";
import type { DailyCheckIn, DoseChangeEvent } from "./schema.ts";
import { countGraphemes } from "./text.ts";
import { baseReportInput, REPORT_TODAY, stressReportInput } from "./testing/reportFixtures.ts";

const cd = (s: string) => s as CivilDate;
const pt = (rt: RichText) => plainText(rt);
function section(m: ReportModel, id: SectionId) {
  const s = m.sections.find((x) => x.id === id);
  if (!s) throw new Error(`no section ${id}`);
  return s;
}
function blocksOf<K extends ReportBlock["kind"]>(m: ReportModel, id: SectionId, kind: K): Extract<ReportBlock, { kind: K }>[] {
  return section(m, id).blocks.filter((b): b is Extract<ReportBlock, { kind: K }> => b.kind === kind);
}
const sectionText = (m: ReportModel, id: SectionId) => reportPlainText({ ...m, sections: [section(m, id)] });
const ci = (date: string, over: Partial<DailyCheckIn> = {}): DailyCheckIn => ({
  date: cd(date),
  symptoms: {},
  bleeding: { intensity: "none" },
  adherence: [],
  updatedAt: `${date}T20:00:00.000Z`,
  ...over,
});

describe("reportModel: period ranges (M3-D10)", () => {
  const ev = baseReportInput("en").events;
  it("reportModel: ranges are 30d / 90d / 6m / since last dose change", () => {
    expect(REPORT_RANGES).toEqual(["30d", "90d", "6m", "since_change"]);
    expect(REPORT_RANGE_DAYS).toEqual({ "30d": 30, "90d": 90, "6m": 183 });
  });
  it.each([
    ["30d", "2026-11-17", 30],
    ["90d", "2026-09-18", 90],
    ["6m", "2026-06-17", 183],
  ] as const)("reportModel: %s -> from %s (%i days, inclusive, civil-day math)", (range, from, days) => {
    expect(resolveReportPeriod(range, REPORT_TODAY, ev)).toEqual({ range, from, to: REPORT_TODAY, days, fallback: false });
  });
  it("reportModel: since_change starts at the latest active initiated/dose/form change on or before today", () => {
    expect(resolveReportPeriod("since_change", REPORT_TODAY, ev)).toEqual({ range: "since_change", from: "2026-11-01", to: REPORT_TODAY, days: 46, fallback: false });
  });
  it("reportModel: since_change ignores voided, superseded-away, stopped and future events", () => {
    const extra: DoseChangeEvent[] = [
      ...ev,
      { id: "void-tes", regimenItemId: "tes", effectiveDate: cd("2026-11-01"), changeType: "stopped", voidsEventId: "e-tes-1", createdAt: "2026-12-01T08:00:00.000Z" },
      { id: "stop-est", regimenItemId: "est", effectiveDate: cd("2026-12-10"), changeType: "stopped", createdAt: "2026-12-10T08:00:00.000Z" },
      { id: "future", regimenItemId: "est", effectiveDate: cd("2026-12-20"), changeType: "dose_changed", snapshot: ev[0]!.snapshot!, createdAt: "2026-12-11T08:00:00.000Z" },
    ];
    expect(resolveReportPeriod("since_change", REPORT_TODAY, extra).from).toBe("2026-10-20");
  });
  it("reportModel: since_change with no change logged falls back to 90 days, flagged", () => {
    expect(resolveReportPeriod("since_change", REPORT_TODAY, [])).toEqual({ range: "since_change", from: "2026-09-18", to: REPORT_TODAY, days: 90, fallback: true });
    const m = buildReportModel(baseReportInput("en", { range: "since_change", events: [] }));
    expect(sectionText(m, "header")).toContain(messages.en["report.range.sinceChangeFallback"]);
  });
  it("reportModel: a change logged today gives a 1-day period (singular wording)", () => {
    const today: DoseChangeEvent = { ...ev[3]!, id: "t", effectiveDate: REPORT_TODAY, createdAt: "2026-12-16T09:00:00.000Z" };
    const m = buildReportModel(baseReportInput("en", { range: "since_change", events: [...ev, today] }));
    expect(m.period.days).toBe(1);
    expect(sectionText(m, "header")).toContain("Period: 16/12/2026–16/12/2026 (1 day)");
  });
});

describe("reportModel: formatting helpers (exact integer arithmetic)", () => {
  it.each([
    ["2026-12-16", "16/12/2026"],
    ["2026-03-02", "02/03/2026"],
  ])("reportModel: civil date %s -> %s (no Date/timezone involved)", (d, s) => expect(formatCivilNumeric(cd(d))).toBe(s));
  it.each([
    [3, 2, "1.5"], [4, 3, "1.3"], [5, 3, "1.7"], [1, 20, "0.1"], [0, 1, "0.0"], [2, 1, "2.0"], [29, 10, "2.9"], [119, 40, "3.0"],
  ])("reportModel: mean %i/%i -> %s (one decimal, half up)", (n, d, s) => expect(formatMean(rational(n, d))).toBe(s));
  it.each([
    [6, 7, "86%"], [1, 2, "50%"], [1, 200, "1%"], [0, 1, "0%"], [1, 1, "100%"], [2, 3, "67%"],
  ])("reportModel: share %i/%i -> %s", (n, d, s) => expect(formatPercent(rational(n, d))).toBe(s));
});

describe("reportModel: six sections, header, disclaimer and footer (G3-5)", () => {
  const he = buildReportModel(baseReportInput("he"));
  const en = buildReportModel(baseReportInput("en"));
  it("reportModel: exactly six sections in clinical reading order", () => {
    expect(en.sections.map((s) => s.id)).toEqual(["header", "regimen", "symptoms", "bleeding", "sleep_adherence", "notes"]);
    expect(he.dir).toBe("rtl");
    expect(en.dir).toBe("ltr");
    expect(en.fileName).toBe("doctor-report-2026-12-16.pdf");
  });
  it("reportModel: header lists period, creation date, check-in count, age, LMP, uterus and contraception", () => {
    const t = sectionText(en, "header");
    expect(t).toContain("Period: 18/09/2026–16/12/2026 (90 days)");
    expect(t).toContain("Created 16/12/2026");
    expect(t).toContain("Days with a check-in: 90 of 90");
    const rows = blocksOf(en, "header", "fields")[0]!.rows.map((r) => [r.label, pt(r.value)]);
    expect(rows).toEqual([
      ["Age", "about 52 (born 1974)"],
      ["Last menstrual period", "02/03/2026"],
      ["Uterus", "Yes"],
      ["Hormonal contraception", "Not recorded"],
    ]);
  });
  it("reportModel: missing profile fields read 'Not recorded'; uterus no/unsure; contraception is user free text", () => {
    const base = baseReportInput("he");
    const { birthYear: _b, lastMenstrualPeriod: _l, hasUterus: _u, ...rest } = base.profile;
    const m = buildReportModel({ ...base, profile: rest });
    expect(blocksOf(m, "header", "fields")[0]!.rows.map((r) => pt(r.value))).toEqual(["לא נרשם", "לא נרשם", "לא נרשם", "לא נרשם"]);
    for (const [v, label] of [[false, "אין"], ["unsure", "לא בטוחה"]] as const) {
      const mm = buildReportModel({ ...base, profile: { ...base.profile, hasUterus: v, hormonalContraception: "Mirena" } });
      const rows = blocksOf(mm, "header", "fields")[0]!.rows;
      expect(pt(rows[2]!.value)).toBe(label);
      expect(rows[3]!.value).toEqual([{ text: "Mirena", iso: "auto" }]);
    }
  });
  it("reportModel: non-diagnostic disclaimer is the snapshot-locked clinical string; safety footer is static", () => {
    expect(sectionText(he, "header")).toContain(messages.he["clinical.disclaimer"]);
    expect(sectionText(en, "header")).toContain(messages.en["clinical.disclaimer"]);
    expect(pt(he.safetyFooter)).toBe("התייעצי עם הצוות הרפואי שלך בכל דימום לא צפוי או מדאיג.");
    expect(pt(en.safetyFooter)).toBe("Consult your clinician for any unexpected or concerning bleeding");
  });
});

describe("reportModel: regimen + chronological dose timeline", () => {
  const en = buildReportModel(baseReportInput("en"));
  const he = buildReportModel(baseReportInput("he"));
  it("reportModel: current products with exact doses (1.5 / 2 pumps, 1/8 tube, mg) and LTR-isolated numbers", () => {
    const items = blocksOf(en, "regimen", "list")[0]!.items.map(pt);
    expect(items).toEqual([
      "Oestrogel — Estrogen · 2 pumps · Gel · Daily · since 20/10/2026",
      "Utrogestan — Progestogen · 100 mg · Capsule · Cyclical · Days 1–12 of each calendar month · since 01/06/2026",
      "Androfeme — Testosterone · 1/8 tube · Cream · Daily · since 01/11/2026",
    ]);
    const heItem = blocksOf(he, "regimen", "list")[0]!.items[1]!;
    expect(heItem[0]).toEqual({ text: "Utrogestan", iso: "auto" });
    expect(heItem.filter((s) => s.iso === "ltr").map((s) => s.text)).toEqual(["100 mg", "1–12", "01/06/2026"]);
  });
  it("reportModel: timeline lists active changes inside the period, oldest first", () => {
    const table = blocksOf(en, "regimen", "table")[0]!;
    expect(table.head.map(pt)).toEqual(["Date", "Product", "Change", "Dose"]);
    expect(table.rows.map((r) => r.map(pt))).toEqual([
      ["20/10/2026", "Oestrogel", "Dose changed", "2 pumps"],
      ["01/11/2026", "Androfeme", "Started", "1/8 tube"],
    ]);
  });
  it("reportModel: voided and superseded events never appear; corrections show their own label", () => {
    const base = baseReportInput("en");
    const events: DoseChangeEvent[] = [
      ...base.events,
      { id: "fix", regimenItemId: "est", effectiveDate: cd("2026-10-20"), changeType: "dose_changed", correctsEventId: "e-est-2", snapshot: { ...base.events[3]!.snapshot!, doseNumerator: 5, doseDenominator: 2 }, createdAt: "2026-10-21T08:00:00.000Z" },
      { id: "void", regimenItemId: "tes", effectiveDate: cd("2026-11-01"), changeType: "stopped", voidsEventId: "e-tes-1", createdAt: "2026-11-02T08:00:00.000Z" },
    ];
    const rows = blocksOf(buildReportModel({ ...base, events }), "regimen", "table")[0]!.rows.map((r) => r.map(pt));
    expect(rows).toEqual([["20/10/2026", "Oestrogel", "Correction of an earlier entry", "2.5 pumps"]]);
  });
  it("reportModel: a product stopped inside the period is listed as stopped; one stopped earlier is omitted", () => {
    const base = baseReportInput("en");
    const events: DoseChangeEvent[] = [
      ...base.events,
      { id: "stop-tes", regimenItemId: "tes", effectiveDate: cd("2026-12-01"), changeType: "stopped", createdAt: "2026-12-01T08:00:00.000Z" },
    ];
    const m = buildReportModel({ ...base, events });
    expect(blocksOf(m, "regimen", "list")[0]!.items.map(pt)).toContain("Androfeme — Stopped 01/12/2026");
    const earlier = buildReportModel({ ...base, range: "30d", events: [...base.events, { ...events[4]!, effectiveDate: cd("2026-11-05") }] });
    expect(blocksOf(earlier, "regimen", "list")[0]!.items.map(pt).join("\n")).not.toContain("Androfeme");
    expect(blocksOf(buildReportModel({ ...base, events: [] }), "regimen", "para").map((b) => pt(b.text))).toContain("No active products recorded.");
  });
  it("reportModel: 1-page truncation — at most 6 timeline rows (the latest), with a factual '+ X earlier events in range' line", () => {
    expect(REPORT_LIMITS.doseEventRows).toBe(6);
    const m = buildReportModel(stressReportInput("en"));
    const table = blocksOf(m, "regimen", "table")[0]!;
    expect(table.rows).toHaveLength(6);
    const dates = table.rows.map((r) => pt(r[0]!));
    // stress changes are logged every 3 days from today-86; the latest six are i = 18..23
    expect(dates).toEqual(Array.from({ length: 6 }, (_, k) => formatCivilNumeric(addDays(REPORT_TODAY, -86 + (18 + k) * 3))));
    const paras = section(m, "regimen").blocks.map((b) => (b.kind === "para" ? pt(b.text) : ""));
    expect(paras).toContain("+ 18 earlier events in range");
    expect(sectionText(buildReportModel(stressReportInput("he")), "regimen")).toContain("+ 18 אירועים מוקדמים נוספים בטווח");
  });
  it("reportModel: at most 6 products listed, then '+ X more products'", () => {
    expect(REPORT_LIMITS.regimenItems).toBe(6);
    const items = blocksOf(buildReportModel(stressReportInput("en")), "regimen", "list")[0]!.items.map(pt);
    expect(items).toHaveLength(7);
    expect(items[6]).toBe("+ 2 more products");
  });
  it("reportModel: twice-weekly patch days and the logged cyclical duration note are factual", () => {
    const m = buildReportModel(stressReportInput("en"));
    const t = sectionText(m, "regimen");
    expect(t).toContain("50 mcg/24h · Patch · Twice a week (patch) · Change days: Sunday, Wednesday");
    expect(t).toContain("Days 15–26 of my cycle");
  });
  it("reportModel: cyclical duration under the rule threshold renders the locked clinical note", () => {
    const base = baseReportInput("en");
    const items = base.items.map((i) => (i.id === "pro" ? { ...i, cyclicalDurationDays: 7 } : i));
    expect(sectionText(buildReportModel({ ...base, items }), "regimen")).toContain(formatMessage("en", "clinical.cyclical.duration", { count: 7 }));
    expect(CLINICAL_RULES.CYCLICAL_PROGESTOGEN_MIN_DAYS.value).toBeGreaterThan(7);
  });
});

describe("reportModel: top-3 symptoms baseline vs current with n", () => {
  it("reportModel: baseline = first 28 days, current = last 28 days; mean with sample size n; '—' when no data", () => {
    const base = baseReportInput("en", {
      range: "30d",
      checkIns: [
        ci("2026-11-17", { symptoms: { hot_flushes: 3, broken_sleep: 2 } }),
        ci("2026-11-18", { symptoms: { hot_flushes: 2 } }),
        ci("2026-11-19", { symptoms: { hot_flushes: 2 } }),
        ci("2026-12-16", { symptoms: { hot_flushes: 0 } }),
      ],
    });
    const m = buildReportModel(base);
    const table = blocksOf(m, "symptoms", "table")[0]!;
    expect(table.head.map(pt)).toEqual(["Symptom", "First 28 days", "Last 28 days"]);
    expect(table.rows.map((r) => r.map(pt))).toEqual([
      ["Hot flushes / flashes", "2.3 (n=3)", "1.0 (n=2)"],
      ["Broken sleep", "2.0 (n=1)", "— (n=0)"],
      ["Brain fog & trouble focusing", "— (n=0)", "— (n=0)"],
    ]);
    const note = pt(blocksOf(m, "symptoms", "para")[0]!.text);
    expect(note).toBe(
      "Average logged severity, scale 0–3 (0 None · 1 Mild · 2 Moderate · 3 Severe); n = days logged. Compared: 17/11/2026–14/12/2026 and 19/11/2026–16/12/2026.",
    );
    const heNote = blocksOf(buildReportModel({ ...base, locale: "he" }), "symptoms", "para")[0]!.text;
    expect(heNote.filter((s) => s.iso === "ltr").map((s) => s.text)).toContain("0–3");
  });
  it("reportModel: no tracked symptoms -> calm factual line, no table", () => {
    const base = baseReportInput("en");
    const m = buildReportModel({ ...base, profile: { ...base.profile, trackedSymptomIds: [] } });
    expect(blocksOf(m, "symptoms", "table")).toEqual([]);
    expect(sectionText(m, "symptoms")).toContain("No symptoms were chosen for tracking.");
  });
});

describe("reportModel: factual bleeding table (BMS windows, ADR-005)", () => {
  const withBleeding = (over: Partial<ReportInput> = {}) =>
    baseReportInput("en", {
      checkIns: [
        ci("2026-10-25", { bleeding: { intensity: "spotting" } }),
        ci("2026-11-30", { bleeding: { intensity: "medium", clots: true, pain: 2 } }),
        ci("2026-12-01", { bleeding: { intensity: "none" } }),
      ],
      ...over,
    });
  it("reportModel: rows for bleeding days only; spotting distinct; clots/pain; window labels from clinical strings", () => {
    const m = buildReportModel(withBleeding());
    const table = blocksOf(m, "bleeding", "table")[0]!;
    expect(table.head.map(pt)).toEqual(["Date", "Bleeding", "Clots / pain", "Context (from logged therapy dates)"]);
    const w = (k: "initiation" | "change", p: "within" | "beyond") =>
      formatMessage("en", `clinical.window.${k}.${p}`, { days: CLINICAL_RULES[k === "initiation" ? "INITIATION_WINDOW_DAYS" : "CHANGE_WINDOW_DAYS"].value });
    expect(table.rows.map((r) => r.map(pt))).toEqual([
      ["25/10/2026", "Spotting", "—", `${w("initiation", "within")}\n${w("change", "within")}`],
      ["30/11/2026", "Medium", "Clots · Pain: Moderate", `${w("initiation", "beyond")}\n${w("change", "within")}`],
    ]);
    expect(sectionText(m, "bleeding")).toContain("Days with bleeding logged: 2 (spotting: 1)");
  });
  it("reportModel: hasUterus === false -> no endometrial window labels anywhere", () => {
    const base = withBleeding();
    const m = buildReportModel({ ...base, profile: { ...base.profile, hasUterus: false } });
    expect(blocksOf(m, "bleeding", "table")[0]!.rows.map((r) => pt(r[3]!))).toEqual(["—", "—"]);
    const all = reportPlainText(m);
    for (const k of ["initiation.within", "initiation.beyond", "change.within", "change.beyond"] as const) {
      expect(all).not.toContain(messages.en[`clinical.window.${k}`].replace(/\{days\}.*/, ""));
    }
  });
  it("reportModel: hormonal contraception -> neutral context label, HRT windows not applied", () => {
    const base = withBleeding();
    const m = buildReportModel({ ...base, profile: { ...base.profile, hormonalContraception: "Mirena" } });
    expect(blocksOf(m, "bleeding", "table")[0]!.rows.map((r) => pt(r[3]!))).toEqual([messages.en["clinical.context.contraception"], messages.en["clinical.context.contraception"]]);
  });
  it("reportModel: no bleeding -> calm factual line", () => {
    const m = buildReportModel(baseReportInput("en", { checkIns: [ci("2026-12-01")] }));
    expect(blocksOf(m, "bleeding", "table")).toEqual([]);
    expect(sectionText(m, "bleeding")).toContain("No bleeding or spotting logged in this period.");
  });
  it("reportModel: 1-page truncation — at most 8 bleeding rows (the latest), '+ X earlier bleeding days in range'", () => {
    expect(REPORT_LIMITS.bleedingRows).toBe(8);
    const m = buildReportModel(stressReportInput("en"));
    const rows = blocksOf(m, "bleeding", "table")[0]!.rows.map((r) => pt(r[0]!));
    expect(rows).toEqual(Array.from({ length: 8 }, (_, i) => formatCivilNumeric(addDays(REPORT_TODAY, i - 7))));
    expect(sectionText(m, "bleeding")).toContain("+ 82 earlier bleeding days in range");
  });
  it("reportModel: cycle_days progestogen -> locked factual note (M3-D8); calendar_days -> no note", () => {
    const note = messages.en["clinical.cyclical.cycleDaysNote"];
    expect(note).toBe("Cyclical progestogen was logged by cycle days, so the progestogen phase is not mapped to dates in the bleeding table.");
    expect(sectionText(buildReportModel(stressReportInput("en")), "bleeding")).toContain(note);
    expect(sectionText(buildReportModel(stressReportInput("he")), "bleeding")).toContain(messages.he["clinical.cyclical.cycleDaysNote"]);
    expect(reportPlainText(buildReportModel(baseReportInput("en")))).not.toContain(note);
  });
});

describe("reportModel: night wakings, 3 a.m. and adherence", () => {
  it("reportModel: weekly averages with n; weeks without data show '—'; 3 a.m. count over answered nights", () => {
    const m = buildReportModel(
      baseReportInput("en", {
        range: "30d",
        checkIns: [
          ci("2026-11-17", { nightWakingsCount: 3, wokeAround3am: true }),
          ci("2026-11-18", { nightWakingsCount: 0, wokeAround3am: false }),
          ci("2026-12-16", { nightWakingsCount: 2 }),
        ],
      }),
    );
    const grid = blocksOf(m, "sleep_adherence", "grid")[0]!;
    expect(grid.items.map(pt)).toEqual([
      "17/11/2026: 1.5 (n=2)",
      "24/11/2026: — (n=0)",
      "01/12/2026: — (n=0)",
      "08/12/2026: — (n=0)",
      "15/12/2026: 2.0 (n=1)",
    ]);
    expect(sectionText(m, "sleep_adherence")).toContain("Woke around 3 a.m.: 1 of 2 nights answered");
  });
  it("reportModel: 1-page truncation — at most 13 weeks (the latest), '+ X earlier weeks in range'", () => {
    expect(REPORT_LIMITS.nightWeeks).toBe(13);
    const m = buildReportModel(baseReportInput("en", { range: "6m" }));
    expect(blocksOf(m, "sleep_adherence", "grid")[0]!.items).toHaveLength(13);
    expect(sectionText(m, "sleep_adherence")).toContain("+ 14 earlier weeks in range");
    expect(sectionText(buildReportModel(baseReportInput("en")), "sleep_adherence")).not.toContain("earlier weeks");
  });
  it("reportModel: adherence % = (taken + later than usual) / logged, with missed and patch-came-off counts", () => {
    const m = buildReportModel(
      baseReportInput("en", {
        range: "30d",
        checkIns: [
          ci("2026-12-10", { adherence: [{ regimenItemId: "est", status: "taken" }, { regimenItemId: "tes", status: "missed" }] }),
          ci("2026-12-11", { adherence: [{ regimenItemId: "est", status: "late" }] }),
          ci("2026-12-12", { adherence: [{ regimenItemId: "est", status: "patch_fell" }] }),
        ],
      }),
    );
    const t = blocksOf(m, "sleep_adherence", "table")[0]!;
    expect(t.head.map(pt)).toEqual(["Product", "Taken (incl. later than usual)", "Not taken", "Patch came off", "Days logged"]);
    expect(t.rows.map((r) => r.map(pt))).toEqual([
      ["Oestrogel", "67%", "0", "1", "3"],
      ["Androfeme", "0%", "1", "0", "1"],
    ]);
    const none = buildReportModel(baseReportInput("en", { checkIns: [] }));
    expect(sectionText(none, "sleep_adherence")).toContain("No therapy intake logged in this period.");
    expect(sectionText(none, "sleep_adherence")).toContain("No night wakings logged in this period.");
  });
});

describe("reportModel: product names and adherence rows (1-page truncation)", () => {
  it("reportModel: product names in tables are shortened to 32 graphemes (full names stay in the product list)", () => {
    expect(REPORT_LIMITS.tableNameGraphemes).toBe(32);
    const m = buildReportModel(stressReportInput("en"));
    const timelineNames = blocksOf(m, "regimen", "table")[0]!.rows.map((r) => pt(r[1]!));
    for (const n of timelineNames) {
      expect(countGraphemes(n)).toBeLessThanOrEqual(33);
      expect(n.endsWith("…")).toBe(true);
    }
    expect(blocksOf(m, "regimen", "list")[0]!.items[0]![0]!.text).toHaveLength(80);
    const base = buildReportModel(baseReportInput("en"));
    expect(blocksOf(base, "sleep_adherence", "table")[0]!.rows.map((r) => pt(r[0]!))).toEqual(["Oestrogel", "Utrogestan", "Androfeme"]);
  });
  it("reportModel: at most 6 adherence rows, then '+ X more products'", () => {
    expect(REPORT_LIMITS.adherenceRows).toBe(6);
    const m = buildReportModel(stressReportInput("en"));
    expect(blocksOf(m, "sleep_adherence", "table")[0]!.rows).toHaveLength(6);
    expect(sectionText(m, "sleep_adherence")).toContain("+ 2 more products");
  });
});

describe("reportModel: notes and questions (deterministic 1-page truncation)", () => {
  it("reportModel: lab notes, other meds/history (user free text, dir=auto) and up to 3 questions", () => {
    const m = buildReportModel(baseReportInput("he"));
    const paras = blocksOf(m, "notes", "para");
    expect(paras.map((p) => p.text)).toEqual([
      [{ text: "FSH 48 (מרץ 2026), ויטמין D 22", iso: "auto" }],
      [{ text: "אלטרוקסין 50 mcg כל בוקר", iso: "auto" }],
    ]);
    const list = blocksOf(m, "notes", "list")[0]!;
    expect(list.ordered).toBe(true);
    expect(list.items.map(pt)).toEqual(["האם כדאי לבדוק שוב את ה־FSH?", "מה לגבי שינה — האם הפרוגסטוגן בערב עדיף?"]);
  });
  it("reportModel: blank questions are skipped; empty notes read 'Not recorded'", () => {
    const base = baseReportInput("en");
    const { priorLabNotes: _p, otherMedsAndHistory: _o, ...rest } = base.profile;
    const m = buildReportModel({ ...base, profile: { ...rest, doctorQuestions: ["  ", "Only this one?"] } });
    expect(blocksOf(m, "notes", "para").map((p) => pt(p.text))).toEqual(["Not recorded", "Not recorded"]);
    expect(blocksOf(m, "notes", "list")[0]!.items.map(pt)).toEqual(["Only this one?"]);
    const none = buildReportModel({ ...base, profile: { ...rest, doctorQuestions: [] } });
    expect(blocksOf(none, "notes", "list")).toEqual([]);
  });
  it("reportModel: notes longer than the 1-page limit are shortened at a grapheme boundary with a visible marker", () => {
    expect(REPORT_LIMITS.noteGraphemes).toBe(300);
    const m = buildReportModel(stressReportInput("he"));
    const [labs, meds] = blocksOf(m, "notes", "para");
    for (const p of [labs!, meds!]) {
      expect(p.text[0]!.iso).toBe("auto");
      expect(countGraphemes(p.text[0]!.text)).toBeLessThanOrEqual(301); // <= 300 (trailing space trimmed) + "…"
      expect(countGraphemes(p.text[0]!.text)).toBeGreaterThan(290);
      expect(p.text[0]!.text.endsWith("…")).toBe(true);
      expect(pt(p.text)).toContain(messages.he["report.notes.shortened"]);
    }
    expect(blocksOf(m, "notes", "list")[0]!.items).toHaveLength(3);
  });
});

describe("reportModel: BiDi guarantees, copy and determinism", () => {
  const models = [buildReportModel(baseReportInput("he")), buildReportModel(stressReportInput("he")), buildReportModel(baseReportInput("he", { range: "6m" }))];
  it("reportModel: in Hebrew, every Latin letter or digit outside user free text sits inside an LTR isolate", () => {
    const walk = (rt: RichText) => {
      for (const s of rt) if (s.iso === undefined) expect(s.text, s.text).not.toMatch(/[A-Za-z0-9]/);
    };
    for (const m of models) {
      walk(m.title);
      walk(m.safetyFooter);
      for (const sec of m.sections) {
        walk(sec.title);
        for (const b of sec.blocks) {
          if (b.kind === "para") walk(b.text);
          if (b.kind === "list" || b.kind === "grid") b.items.forEach(walk);
          if (b.kind === "table") [b.head, ...b.rows].forEach((r) => r.forEach(walk));
          if (b.kind === "fields") b.rows.forEach((r) => walk(r.value));
        }
      }
    }
  });
  it("reportModel: rendered report copy passes the copy audit (he + en)", () => {
    for (const l of ["he", "en"] as const) {
      expect(auditCopy(reportPlainText(buildReportModel(baseReportInput(l))), l)).toEqual([]);
      expect(auditCopy(reportPlainText(buildReportModel(stressReportInput(l))), l).filter((f) => f.severity === "banned")).toEqual([]);
    }
  });
  it("reportModel: deterministic — same input, same model", () => {
    expect(buildReportModel(stressReportInput("he"))).toEqual(buildReportModel(stressReportInput("he")));
  });
  it("reportModel: clinical summary text is snapshot-locked (he + en)", () => {
    expect(reportPlainText(buildReportModel(baseReportInput("he")))).toMatchSnapshot();
    expect(reportPlainText(buildReportModel(baseReportInput("en")))).toMatchSnapshot();
  });
});
