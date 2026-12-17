/**
 * Synthetic sample report for the landing page (M5-D3, agent call 10). Production code, not a test fixture: a fully
 * made-up, deterministic dataset rendered by the SAME `buildReportModel` the app uses, so the public preview can never
 * drift from the real report. Exported as `@app/core/sample` (off the barrel; the web-app never ships it).
 *
 * Story (all invented): a twice-weekly 50 mcg/24h estradiol patch and continuous oral progestogen since June, an
 * estradiol gel top-up added in September and raised to 1.5 pumps in late October, a few spotting / light-bleeding
 * days mapped to the cited initiation / change windows, and symptoms that ease over the 90 days.
 */
import { addDays, diffDays, type CivilDate } from "./civilDate.ts";
import type { Locale } from "./locale.ts";
import { buildReportModel, type ReportInput, type ReportModel } from "./reportModel.ts";
import type { DailyCheckIn, DoseChangeEvent, DoseSnapshot, HrtRegimenItem } from "./schema.ts";

export const SAMPLE_TODAY = "2026-12-01" as CivilDate;
const DAYS = 90;
const FIRST = addDays(SAMPLE_TODAY, 1 - DAYS);

const NAMES: Record<Locale, { patch: string; gel: string; pro: string }> = {
  en: { patch: "Evorel 50", gel: "Oestrogel", pro: "Utrogestan" },
  he: { patch: "אוורל 50", gel: "אסטרוג'ל", pro: "אוטרוגסטן" },
};

const snap = (num: number, den: number, s: Omit<DoseSnapshot, "doseNumerator" | "doseDenominator">): DoseSnapshot => ({ doseNumerator: num, doseDenominator: den, ...s });
const GEL = { doseUnit: "pump", form: "gel", route: "transdermal", scheduleType: "daily" } as const;

const STARTED = "2026-06-08" as CivilDate;
const GEL_START = "2026-09-22" as CivilDate;
const GEL_UP = "2026-10-27" as CivilDate;

function events(): DoseChangeEvent[] {
  const ev = (id: string, item: string, date: CivilDate, changeType: DoseChangeEvent["changeType"], snapshot: DoseSnapshot, minute: number): DoseChangeEvent => ({
    id,
    regimenItemId: item,
    effectiveDate: date,
    changeType,
    snapshot,
    createdAt: `${date}T08:${String(minute).padStart(2, "0")}:00.000Z`,
  });
  return [
    ev("sample-pat-1", "pat", STARTED, "initiated", snap(50, 1, { doseUnit: "patch_mcg_24h", form: "patch", route: "transdermal", scheduleType: "twice_weekly" }), 1),
    ev("sample-pro-1", "pro", STARTED, "initiated", snap(100, 1, { doseUnit: "mg", form: "capsule", route: "oral", scheduleType: "continuous" }), 2),
    ev("sample-gel-1", "gel", GEL_START, "initiated", snap(1, 1, GEL), 3),
    ev("sample-gel-2", "gel", GEL_UP, "dose_changed", snap(3, 2, GEL), 4),
  ];
}

/** Deterministic pseudo-random sequence (LCG): the sample never changes between builds. */
function lcg(seed: number) {
  let s = seed >>> 0;
  return (mod: number) => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s % mod;
  };
}

const BLEEDING: Readonly<Record<string, DailyCheckIn["bleeding"]>> = {
  "2026-09-10": { intensity: "spotting" },
  "2026-09-11": { intensity: "spotting" },
  "2026-10-06": { intensity: "light", pain: 1 },
  "2026-11-03": { intensity: "spotting" },
  "2026-11-04": { intensity: "spotting" },
  "2026-11-20": { intensity: "light", clots: false, pain: 1 },
};

const sev = (v: number): 0 | 1 | 2 | 3 => Math.max(0, Math.min(3, Math.round(v))) as 0 | 1 | 2 | 3;

function checkIns(): DailyCheckIn[] {
  const rnd = lcg(2026);
  const out: DailyCheckIn[] = [];
  for (let i = 0; i < DAYS; i++) {
    const date = addDays(FIRST, i);
    if (i % 13 === 6) continue; // a few days not logged (real life)
    const t = i / (DAYS - 1); // 0 -> 1 over the period
    const noise = () => (rnd(3) - 1) * 0.6;
    const gelActive = diffDays(GEL_START, date) >= 0;
    const adherence: DailyCheckIn["adherence"] = [
      { regimenItemId: "pat", status: i === 41 ? "patch_fell" : "taken" },
      { regimenItemId: "pro", status: i === 57 ? "missed" : "taken" },
      ...(gelActive ? [{ regimenItemId: "gel", status: i % 17 === 3 ? ("late" as const) : ("taken" as const) }] : []),
    ];
    out.push({
      date,
      symptoms: { hot_flushes: sev(2.8 - 1.9 * t + noise()), broken_sleep: sev(2.4 - 1.4 * t + noise()), brain_fog: sev(2 - 1.1 * t + noise()) },
      nightWakingsCount: Math.max(0, Math.round(3 - 2 * t + (rnd(3) - 1))),
      wokeAround3am: rnd(4) === 0 && t < 0.6,
      bleeding: BLEEDING[date] ?? { intensity: "none" },
      adherence,
      updatedAt: `${date}T21:30:00.000Z`,
    });
  }
  return out;
}

const PROFILE = {
  en: {
    priorLabNotes: "Ferritin 34 (October 2026)",
    otherMedsAndHistory: "Vitamin D 1000 IU daily",
    doctorQuestions: ["Is the spotting after the gel increase something to look at together?", "Should the patch and the gel be reviewed together at this visit?"],
  },
  he: {
    priorLabNotes: "פריטין 34 (אוקטובר 2026)",
    otherMedsAndHistory: "ויטמין D ‏1000 IU ביום",
    doctorQuestions: ["האם כדאי שנסתכל יחד על ההכתמות אחרי העלאת הג'ל?", "האם לבחון יחד את המדבקה ואת הג'ל בביקור הזה?"],
  },
} as const;

export function sampleReportInput(locale: Locale): ReportInput {
  const n = NAMES[locale];
  const items: HrtRegimenItem[] = [
    { id: "pat", category: "estrogen", brandOrName: n.patch, patchDays: [1, 4], lastPatchSite: "abdomen_left" },
    { id: "gel", category: "estrogen", brandOrName: n.gel },
    { id: "pro", category: "progestogen", brandOrName: n.pro },
  ];
  const p = PROFILE[locale];
  return {
    locale,
    today: SAMPLE_TODAY,
    range: "90d",
    profile: {
      birthYear: 1979,
      hasUterus: true,
      lastMenstrualPeriod: "2026-05-18" as CivilDate,
      trackedSymptomIds: ["hot_flushes", "broken_sleep", "brain_fog"],
      priorLabNotes: p.priorLabNotes,
      otherMedsAndHistory: p.otherMedsAndHistory,
      doctorQuestions: [...p.doctorQuestions],
    },
    items,
    events: events(),
    checkIns: checkIns(),
  };
}

/** Both language versions of the sample report model (built with the production report builder). */
export function sampleReportModels(): Readonly<Record<Locale, ReportModel>> {
  return { he: buildReportModel(sampleReportInput("he")), en: buildReportModel(sampleReportInput("en")) };
}
