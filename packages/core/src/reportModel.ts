/**
 * Doctor Report model (SDD §5.4, M3-D10). Pure: builds the complete 6-section factual summary that BOTH the
 * accessible HTML preview and the 1-page PDF render, so the two can never disagree (ADR-004 §6).
 *
 * Non-diagnostic (ADR-005): only logged facts, counts, means with sample size `n`, and the snapshot-locked
 * clinical window labels from clinicalEngine. No scores, no advice.
 *
 * 1-page guarantee, part 1 (deterministic truncation, tested): at most REPORT_LIMITS rows per list/table — the
 * LATEST entries are kept, older ones are summarised by a factual "+ X earlier … in range" line — and long notes
 * are shortened at a grapheme boundary with a visible marker. Part 2 (font-metric fitting) lives in the renderer.
 */
import { addDays, compareCivil, diffDays, type CivilDate } from "./civilDate.ts";
import { summarize, windowMessages, REPORT_COMPARE_WINDOW_DAYS } from "./clinicalEngine.ts";
import { formatDose } from "./dose.ts";
import { formatMessage, messages, type FormattableKey, type MessageKey, type MessageParams } from "./i18n/index.ts";
import { DIRECTION, type Locale } from "./locale.ts";
import type { Rational } from "./rational.ts";
import { eventStatuses, stateEvents, deriveItemState } from "./regimen.ts";
import { freeText, isolateLtrRuns, plainText, type RichText } from "./richText.ts";
import { REGIMEN_CATEGORIES, type DailyCheckIn, type DoseChangeEvent, type DoseSnapshot, type HrtRegimenItem, type UserProfile } from "./schema.ts";
import { symptomLabel } from "./symptoms.ts";

export const REPORT_RANGES = ["30d", "90d", "6m", "since_change"] as const;
export type ReportRange = (typeof REPORT_RANGES)[number];
/** Presentation parameters (not clinical constants): fixed-length periods, inclusive of today. */
export const REPORT_RANGE_DAYS = Object.freeze({ "30d": 30, "90d": 90, "6m": 183 } as const);
/** Deterministic 1-page truncation rules (G3-4). */
export const REPORT_LIMITS = Object.freeze({ regimenItems: 6, doseEventRows: 6, bleedingRows: 8, nightWeeks: 13, noteGraphemes: 300, questions: 3, tableNameGraphemes: 32, adherenceRows: 6 } as const);

export interface ReportPeriod {
  readonly range: ReportRange;
  readonly from: CivilDate;
  readonly to: CivilDate;
  readonly days: number;
  /** `since_change` with no change logged -> the 90-day period is shown instead (and said so). */
  readonly fallback: boolean;
}

export type ReportProfile = Pick<UserProfile, "trackedSymptomIds" | "doctorQuestions"> &
  Partial<Pick<UserProfile, "birthYear" | "hasUterus" | "hormonalContraception" | "lastMenstrualPeriod" | "priorLabNotes" | "otherMedsAndHistory">>;

export interface ReportInput {
  readonly locale: Locale;
  readonly today: CivilDate;
  readonly range: ReportRange;
  readonly profile: ReportProfile;
  readonly items: readonly HrtRegimenItem[];
  readonly events: readonly DoseChangeEvent[];
  readonly checkIns: readonly DailyCheckIn[];
}

export type SectionId = "header" | "regimen" | "symptoms" | "bleeding" | "sleep_adherence" | "notes";
export type ReportBlock =
  | { readonly kind: "para"; readonly text: RichText; readonly tone?: "muted" | "strong"; readonly auto?: boolean }
  | { readonly kind: "subheading"; readonly text: RichText }
  | { readonly kind: "fields"; readonly rows: ReadonlyArray<{ readonly label: string; readonly value: RichText }> }
  | { readonly kind: "list"; readonly items: readonly RichText[]; readonly ordered: boolean; readonly auto?: boolean }
  | { readonly kind: "grid"; readonly items: readonly RichText[]; readonly columns: number }
  | { readonly kind: "table"; readonly caption: string; readonly head: readonly RichText[]; readonly rows: ReadonlyArray<readonly RichText[]>; readonly widths: readonly number[] };
export interface ReportSection {
  readonly id: SectionId;
  readonly title: RichText;
  readonly blocks: readonly ReportBlock[];
}
export interface ReportModel {
  readonly locale: Locale;
  readonly dir: "rtl" | "ltr";
  readonly title: RichText;
  readonly period: ReportPeriod;
  readonly sections: readonly ReportSection[];
  readonly safetyFooter: RichText;
  readonly fileName: string;
}

const RESET_TYPES = new Set<DoseChangeEvent["changeType"]>(["initiated", "dose_changed", "form_changed"]);
const NO_DATA = "—";

/** `DD/MM/YYYY` straight from the civil date's digits (no Date, no timezone). */
export function formatCivilNumeric(d: CivilDate): string {
  const [y, m, day] = d.split("-") as [string, string, string];
  return `${day}/${m}/${y}`;
}

/** One decimal, half up, exact integer arithmetic (values are non-negative means). */
export function formatMean(r: Rational): string {
  const tenths = Math.floor((r.num * 20 + r.den) / (2 * r.den));
  return `${Math.floor(tenths / 10)}.${tenths % 10}`;
}

/** Whole percent, half up, exact integer arithmetic. */
export function formatPercent(r: Rational): string {
  return `${Math.floor((r.num * 200 + r.den) / (2 * r.den))}%`;
}

function lastChangeOnOrBefore(events: readonly DoseChangeEvent[], today: CivilDate): CivilDate | null {
  const status = eventStatuses(events);
  let best: CivilDate | null = null;
  for (const e of events) {
    if (e.voidsEventId !== undefined || status.get(e.id) !== "active" || !RESET_TYPES.has(e.changeType)) continue;
    if (compareCivil(e.effectiveDate, today) > 0) continue;
    if (best === null || compareCivil(e.effectiveDate, best) > 0) best = e.effectiveDate;
  }
  return best;
}

export function resolveReportPeriod(range: ReportRange, today: CivilDate, events: readonly DoseChangeEvent[]): ReportPeriod {
  if (range === "since_change") {
    const from = lastChangeOnOrBefore(events, today);
    if (from !== null) return { range, from, to: today, days: diffDays(from, today) + 1, fallback: false };
    return { ...resolveReportPeriod("90d", today, events), range, fallback: true };
  }
  const days = REPORT_RANGE_DAYS[range];
  return { range, from: addDays(today, 1 - days), to: today, days, fallback: false };
}

const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
function truncateGraphemes(s: string, max: number): { text: string; cut: boolean } {
  const parts = Array.from(segmenter.segment(s), (x) => x.segment);
  if (parts.length <= max) return { text: s, cut: false };
  return { text: `${parts.slice(0, max).join("").trimEnd()}…`, cut: true };
}
/** Product name inside a table cell (the full name is shown in the product list). */
const tableName = (name: string | undefined) => freeText(truncateGraphemes((name ?? "").trim(), REPORT_LIMITS.tableNameGraphemes).text);

class Builder {
  readonly locale: Locale;
  constructor(locale: Locale) {
    this.locale = locale;
  }
  m(key: MessageKey): string {
    return messages[this.locale][key];
  }
  f(key: FormattableKey, params: MessageParams = {}): string {
    return formatMessage(this.locale, key, params);
  }
  /** App-generated text: LTR tokens isolated. */
  rt(s: string): RichText {
    return isolateLtrRuns(s);
  }
  date(d: CivilDate): string {
    return formatCivilNumeric(d);
  }
  dose(s: DoseSnapshot): string {
    const d = formatDose(this.locale, s);
    return `${d.amount} ${d.unit}`;
  }
  more(key: "report.regimen.more" | "report.timeline.more" | "report.bleeding.more" | "report.night.more", count: number): RichText {
    return this.rt(this.f(key, { count }));
  }
}

/** Keeps the latest `limit` entries (input is oldest-first); returns them and how many earlier ones were dropped. */
function latest<T>(rows: readonly T[], limit: number): { kept: T[]; dropped: number } {
  const dropped = Math.max(0, rows.length - limit);
  return { kept: rows.slice(dropped), dropped };
}

const CATEGORY_ORDER = new Map(REGIMEN_CATEGORIES.map((c, i) => [c, i] as const));

function headerSection(b: Builder, input: ReportInput, period: ReportPeriod, logged: number): ReportSection {
  const p = input.profile;
  const notRecorded = b.rt(b.m("report.field.notRecorded"));
  const year = Number(input.today.slice(0, 4));
  const age = p.birthYear !== undefined && year - p.birthYear >= 0 ? b.rt(b.f("report.field.age.value", { age: year - p.birthYear, year: p.birthYear })) : notRecorded;
  const uterus =
    p.hasUterus === undefined ? notRecorded : b.rt(b.m(p.hasUterus === true ? "report.field.uterus.yes" : p.hasUterus === false ? "report.field.uterus.no" : "report.field.uterus.unsure"));
  const contraception = (p.hormonalContraception ?? "").trim();
  const blocks: ReportBlock[] = [
    { kind: "para", tone: "muted", text: b.rt(b.f("report.meta.period", { from: b.date(period.from), to: b.date(period.to), count: period.days })) },
  ];
  if (period.fallback) blocks.push({ kind: "para", tone: "muted", text: b.rt(b.m("report.range.sinceChangeFallback")) });
  blocks.push(
    { kind: "para", tone: "muted", text: b.rt(`${b.f("report.meta.created", { date: b.date(input.today) })} · ${b.f("report.meta.checkIns", { count: logged, days: period.days })}`) },
    {
      kind: "fields",
      rows: [
        { label: b.m("report.field.age"), value: age },
        { label: b.m("report.field.lmp"), value: p.lastMenstrualPeriod ? b.rt(b.date(p.lastMenstrualPeriod)) : notRecorded },
        { label: b.m("report.field.uterus"), value: uterus },
        { label: b.m("report.field.contraception"), value: contraception ? freeText(contraception) : notRecorded },
      ],
    },
    { kind: "para", tone: "strong", text: b.rt(b.m("clinical.disclaimer")) },
  );
  return { id: "header", title: b.rt(b.m("report.doc.title")), blocks };
}

function itemLine(b: Builder, item: HrtRegimenItem, snapshot: DoseSnapshot, since: CivilDate): RichText {
  const parts = [b.m(`category.${item.category}` as MessageKey), b.dose(snapshot), b.m(`form.${snapshot.form}` as MessageKey), b.m(`schedule.${snapshot.scheduleType}` as MessageKey)];
  if (snapshot.scheduleType === "twice_weekly" && item.patchDays) parts.push(b.f("hrt.patchDays", { days: item.patchDays.map((d) => b.m(`weekday.${d}` as MessageKey)).join(", ") }));
  if (snapshot.scheduleType === "cyclical" && item.cyclicalStartDay !== undefined && item.cyclicalDurationDays !== undefined) {
    parts.push(
      b.f(item.cyclicalMode === "cycle_days" ? "hrt.cyclical.cycle_days" : "hrt.cyclical.calendar_days", {
        from: item.cyclicalStartDay,
        to: item.cyclicalStartDay + item.cyclicalDurationDays - 1,
      }),
    );
  }
  parts.push(b.f("report.regimen.since", { date: b.date(since) }));
  return [...freeText(item.brandOrName), ...b.rt(` — ${parts.join(" · ")}`)];
}

function regimenSection(b: Builder, input: ReportInput, period: ReportPeriod, cyclicalNotes: readonly string[]): ReportSection {
  const lines: RichText[] = [];
  const ordered = [...input.items].sort((x, y) => CATEGORY_ORDER.get(x.category)! - CATEGORY_ORDER.get(y.category)!);
  for (const item of ordered) {
    const s = deriveItemState(input.events, item.id, period.to);
    if (s.status === "active") lines.push(itemLine(b, item, s.snapshot, s.since));
    else if (s.status === "stopped" && compareCivil(s.since, period.from) >= 0) lines.push([...freeText(item.brandOrName), ...b.rt(` — ${b.f("report.regimen.stoppedOn", { date: b.date(s.since) })}`)]);
  }
  const blocks: ReportBlock[] = [];
  if (lines.length === 0) blocks.push({ kind: "para", text: b.rt(b.m("report.regimen.empty")) });
  else {
    const shown = lines.slice(0, REPORT_LIMITS.regimenItems);
    if (lines.length > shown.length) shown.push(b.more("report.regimen.more", lines.length - shown.length));
    blocks.push({ kind: "list", ordered: false, items: shown });
  }
  for (const n of cyclicalNotes) blocks.push({ kind: "para", tone: "muted", text: b.rt(n) });

  const names = new Map(input.items.map((i) => [i.id, i.brandOrName] as const));
  const changes = input.items
    .flatMap((i) => stateEvents(input.events, i.id, period.to))
    .filter((e) => compareCivil(e.effectiveDate, period.from) >= 0)
    .sort((x, y) => compareCivil(x.effectiveDate, y.effectiveDate) || (x.createdAt < y.createdAt ? -1 : x.createdAt > y.createdAt ? 1 : 0));
  blocks.push({ kind: "subheading", text: b.rt(b.m("report.timeline.title")) });
  if (changes.length === 0) blocks.push({ kind: "para", tone: "muted", text: b.rt(b.m("report.timeline.empty")) });
  else {
    const { kept, dropped } = latest(changes, REPORT_LIMITS.doseEventRows);
    if (dropped > 0) blocks.push({ kind: "para", tone: "muted", text: b.more("report.timeline.more", dropped) });
    blocks.push({
      kind: "table",
      caption: b.m("report.timeline.title"),
      head: [b.m("report.bleeding.head.date"), b.m("report.adherence.head.product"), b.m("report.timeline.head.change"), b.m("report.timeline.head.dose")].map((h) => b.rt(h)),
      widths: [2, 4, 3, 2.4],
      rows: kept.map((e) => [
        b.rt(b.date(e.effectiveDate)),
        tableName(names.get(e.regimenItemId)),
        b.rt(e.correctsEventId !== undefined ? b.m("hrt.event.correction") : b.m(`hrt.event.${e.changeType}` as MessageKey)),
        b.rt(e.snapshot ? b.dose(e.snapshot) : NO_DATA),
      ]),
    });
  }
  return { id: "regimen", title: b.rt(b.m("report.section.regimen")), blocks };
}

const cell = (b: Builder, r: { mean: Rational | null; n: number }) => b.rt(b.f("report.symptoms.cell", { mean: r.mean ? formatMean(r.mean) : NO_DATA, n: r.n }));

function symptomsSection(b: Builder, input: ReportInput, period: ReportPeriod, summary: ReturnType<typeof summarize>): ReportSection {
  const title = b.rt(b.m("report.section.symptoms"));
  if (summary.symptoms.length === 0) return { id: "symptoms", title, blocks: [{ kind: "para", text: b.rt(b.m("report.symptoms.empty")) }] };
  const w = REPORT_COMPARE_WINDOW_DAYS;
  const labels = [0, 1, 2, 3].map((v) => `${v} ${b.m(`clinical.severity.${v}` as MessageKey)}`).join(" · ");
  const note = b.f("report.symptoms.note", {
    labels,
    bFrom: b.date(period.from),
    bTo: b.date(addDays(period.from, w - 1)),
    cFrom: b.date(addDays(period.to, 1 - w)),
    cTo: b.date(period.to),
  });
  return {
    id: "symptoms",
    title,
    blocks: [
      {
        kind: "table",
        caption: b.m("report.section.symptoms"),
        head: [b.m("report.symptoms.head.symptom"), b.f("report.symptoms.head.baseline", { days: w }), b.f("report.symptoms.head.current", { days: w })].map((h) => b.rt(h)),
        widths: [5, 2.5, 2.5],
        rows: summary.symptoms.map((s) => [b.rt(symptomLabel(input.locale, s.symptomId)), cell(b, s.baseline), cell(b, s.current)]),
      },
      { kind: "para", tone: "muted", text: b.rt(note) },
    ],
  };
}

function bleedingSection(b: Builder, summary: ReturnType<typeof summarize>, cycleDaysNote: boolean): ReportSection {
  const title = b.rt(b.m("report.section.bleeding"));
  const blocks: ReportBlock[] = [];
  const rows = summary.bleeding;
  if (rows.length === 0) blocks.push({ kind: "para", text: b.rt(b.m("report.bleeding.empty")) });
  else {
    const spotting = rows.filter((r) => r.intensity === "spotting").length;
    blocks.push({ kind: "para", tone: "muted", text: b.rt(b.f("report.bleeding.summary", { count: rows.length, spotting })) });
    const { kept, dropped } = latest(rows, REPORT_LIMITS.bleedingRows);
    if (dropped > 0) blocks.push({ kind: "para", tone: "muted", text: b.more("report.bleeding.more", dropped) });
    blocks.push({
      kind: "table",
      caption: b.m("report.section.bleeding"),
      head: [b.m("report.bleeding.head.date"), b.m("report.bleeding.head.type"), b.m("report.bleeding.head.details"), b.m("report.bleeding.head.window")].map((h) => b.rt(h)),
      widths: [2, 1.6, 2.2, 6],
      rows: kept.map((r) => {
        const details = [...(r.clots ? [b.m("today.bleeding.clots")] : []), ...(r.pain !== undefined && r.pain > 0 ? [b.f("report.bleeding.pain", { level: b.m(`clinical.severity.${r.pain}` as MessageKey) })] : [])];
        const windows = windowMessages(r.window).map((msg) => b.f(msg.key, msg.params));
        return [
          b.rt(b.date(r.date)),
          b.rt(b.m(`today.bleeding.${r.intensity}` as MessageKey)),
          b.rt(details.length ? details.join(" · ") : NO_DATA),
          b.rt(windows.length ? windows.join("\n") : NO_DATA),
        ];
      }),
    });
  }
  if (cycleDaysNote) blocks.push({ kind: "para", tone: "muted", text: b.rt(b.m("clinical.cyclical.cycleDaysNote")) });
  return { id: "bleeding", title, blocks };
}

function sleepAdherenceSection(b: Builder, input: ReportInput, checkIns: readonly DailyCheckIn[], summary: ReturnType<typeof summarize>): ReportSection {
  const blocks: ReportBlock[] = [{ kind: "subheading", text: b.rt(b.m("report.night.title")) }];
  if (summary.nightWakings.every((w) => w.n === 0)) blocks.push({ kind: "para", tone: "muted", text: b.rt(b.m("report.night.none")) });
  else {
    const { kept, dropped } = latest(summary.nightWakings, REPORT_LIMITS.nightWeeks);
    if (dropped > 0) blocks.push({ kind: "para", tone: "muted", text: b.more("report.night.more", dropped) });
    blocks.push({
      kind: "grid",
      columns: 4,
      items: kept.map((w) => b.rt(b.f("report.night.cell", { date: b.date(w.weekStart), mean: w.mean ? formatMean(w.mean) : NO_DATA, n: w.n }))),
    });
  }
  const answered = checkIns.filter((c) => c.wokeAround3am !== undefined);
  if (answered.length > 0) {
    blocks.push({ kind: "para", text: b.rt(b.f("report.night.woke3am", { count: answered.filter((c) => c.wokeAround3am).length, n: answered.length })) });
  }
  blocks.push({ kind: "subheading", text: b.rt(b.m("report.adherence.title")) });
  const names = new Map(input.items.map((i) => [i.id, i.brandOrName] as const));
  const all = summary.adherence.filter((a) => a.total > 0);
  const rows = all.slice(0, REPORT_LIMITS.adherenceRows);
  if (all.length === 0) blocks.push({ kind: "para", tone: "muted", text: b.rt(b.m("report.adherence.none")) });
  else {
    blocks.push({
      kind: "table",
      caption: b.m("report.adherence.title"),
      head: (["product", "taken", "missed", "patchFell", "n"] as const).map((k) => b.rt(b.m(`report.adherence.head.${k}`))),
      widths: [4, 2.6, 1.6, 1.8, 1.6],
      rows: rows.map((a) => [tableName(names.get(a.regimenItemId)), b.rt(formatPercent(a.takenOrLateShare!)), b.rt(String(a.missed)), b.rt(String(a.patchFell)), b.rt(String(a.total))]),
    });
  }
  if (all.length > rows.length) blocks.push({ kind: "para", tone: "muted", text: b.more("report.regimen.more", all.length - rows.length) });
  return { id: "sleep_adherence", title: b.rt(b.m("report.section.sleepAdherence")), blocks };
}

function noteBlock(b: Builder, text: string | undefined): ReportBlock {
  const t = (text ?? "").trim();
  if (t === "") return { kind: "para", tone: "muted", text: b.rt(b.m("report.field.notRecorded")) };
  const { text: shown, cut } = truncateGraphemes(t, REPORT_LIMITS.noteGraphemes);
  return { kind: "para", auto: true, text: cut ? [...freeText(shown), ...b.rt(` ${b.m("report.notes.shortened")}`)] : freeText(shown) };
}

function notesSection(b: Builder, input: ReportInput): ReportSection {
  const p = input.profile;
  const questions = p.doctorQuestions.map((q) => q.trim()).filter((q) => q !== "").slice(0, REPORT_LIMITS.questions);
  const blocks: ReportBlock[] = [
    { kind: "subheading", text: b.rt(b.m("report.notes.labs")) },
    noteBlock(b, p.priorLabNotes),
    { kind: "subheading", text: b.rt(b.m("report.notes.meds")) },
    noteBlock(b, p.otherMedsAndHistory),
  ];
  if (questions.length > 0) {
    blocks.push({ kind: "subheading", text: b.rt(b.m("report.notes.questions")) }, { kind: "list", ordered: true, auto: true, items: questions.map((q) => freeText(q)) });
  }
  return { id: "notes", title: b.rt(b.m("report.section.notes")), blocks };
}

export function buildReportModel(input: ReportInput): ReportModel {
  const b = new Builder(input.locale);
  const period = resolveReportPeriod(input.range, input.today, input.events);
  const inRange = input.checkIns.filter((c) => compareCivil(c.date, period.from) >= 0 && compareCivil(c.date, period.to) <= 0);
  const summary = summarize({ profile: input.profile, items: input.items, events: input.events, checkIns: inRange, from: period.from, to: period.to });
  const cyclicalNotes = summary.cyclicalNotes.map((n) => b.f(n.message.key, n.message.params));
  const cycleDaysNote = input.items.some((i) => {
    if (i.category !== "progestogen" || i.cyclicalMode !== "cycle_days") return false;
    const s = deriveItemState(input.events, i.id, period.to);
    return s.status === "active" && s.snapshot.scheduleType === "cyclical";
  });
  return {
    locale: input.locale,
    dir: DIRECTION[input.locale],
    title: b.rt(b.m("report.doc.title")),
    period,
    sections: [
      headerSection(b, input, period, inRange.length),
      regimenSection(b, input, period, cyclicalNotes),
      symptomsSection(b, input, period, summary),
      bleedingSection(b, summary, cycleDaysNote),
      sleepAdherenceSection(b, input, inRange, summary),
      notesSection(b, input),
    ],
    safetyFooter: b.rt(b.m("clinical.safetyFooter")),
    fileName: `doctor-report-${period.to}.pdf`,
  };
}

/** Plain-text rendering (snapshot lock, copy audit, search). One line per paragraph / list item / table row. */
export function reportPlainText(m: ReportModel): string {
  const out: string[] = [plainText(m.title)];
  for (const s of m.sections) {
    out.push(`## ${plainText(s.title)}`);
    for (const blk of s.blocks) {
      switch (blk.kind) {
        case "para":
        case "subheading":
          out.push(plainText(blk.text));
          break;
        case "fields":
          for (const r of blk.rows) out.push(`${r.label}: ${plainText(r.value)}`);
          break;
        case "list":
        case "grid":
          blk.items.forEach((it, i) => out.push(`${blk.kind === "list" && blk.ordered ? `${i + 1}.` : "-"} ${plainText(it)}`));
          break;
        case "table":
          for (const row of [blk.head, ...blk.rows]) out.push(row.map(plainText).join(" | "));
          break;
      }
    }
  }
  out.push(plainText(m.safetyFooter));
  return out.join("\n");
}
