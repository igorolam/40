// Test-only report fixtures (excluded from coverage and from the package barrel). Shared by the core
// reportModel tests and the web-app PDF renderer tests so both exercise the exact same data.
import { addDays, type CivilDate } from "../civilDate.ts";
import type { Locale } from "../locale.ts";
import type { ReportInput } from "../reportModel.ts";
import type { DailyCheckIn, DoseChangeEvent, DoseSnapshot, HrtRegimenItem, UserProfile } from "../schema.ts";

export const REPORT_TODAY = "2026-12-16" as CivilDate;

/** Deterministic pseudo-random sequence (LCG) so fixtures never change between runs. */
function lcg(seed: number) {
  let s = seed >>> 0;
  return (mod: number) => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s % mod;
  };
}

const snap = (num: number, den: number, over: Partial<DoseSnapshot>): DoseSnapshot => ({
  doseNumerator: num,
  doseDenominator: den,
  doseUnit: "pump",
  form: "gel",
  route: "transdermal",
  scheduleType: "daily",
  ...over,
});

let created = 0;
function ev(id: string, regimenItemId: string, effectiveDate: string, changeType: DoseChangeEvent["changeType"], snapshot?: DoseSnapshot): DoseChangeEvent {
  created++;
  return {
    id,
    regimenItemId,
    effectiveDate: effectiveDate as CivilDate,
    changeType,
    ...(snapshot ? { snapshot } : {}),
    createdAt: `${effectiveDate}T08:00:${String(created % 60).padStart(2, "0")}.000Z`,
  };
}

function profile(locale: Locale, over: Partial<UserProfile> = {}): UserProfile {
  return {
    id: "singleton",
    locale,
    birthYear: 1974,
    hasUterus: true,
    lastMenstrualPeriod: "2026-03-02" as CivilDate,
    trackedSymptomIds: ["hot_flushes", "broken_sleep", "brain_fog"],
    priorLabNotes: locale === "he" ? "FSH 48 (מרץ 2026), ויטמין D 22" : "FSH 48 (March 2026), vitamin D 22",
    otherMedsAndHistory: locale === "he" ? "אלטרוקסין 50 mcg כל בוקר" : "Eltroxin 50 mcg every morning",
    doctorQuestions:
      locale === "he"
        ? ["האם כדאי לבדוק שוב את ה־FSH?", "מה לגבי שינה — האם הפרוגסטוגן בערב עדיף?"]
        : ["Should my FSH be checked again?", "Is taking the progestogen in the evening better for sleep?"],
    isOnHrt: true,
    trialStartedAt: "2026-09-01" as CivilDate,
    lastSeenAt: "2026-12-16T09:00:00.000Z",
    licenseStatus: "trial",
    ...over,
  };
}

/** 3 HRT products (estrogen gel 1.5 pumps -> 2 pumps, cyclical progestogen, testosterone 1/8 tube). */
function baseItems(): HrtRegimenItem[] {
  return [
    { id: "est", category: "estrogen", brandOrName: "Oestrogel" },
    { id: "pro", category: "progestogen", brandOrName: "Utrogestan", cyclicalMode: "calendar_days", cyclicalStartDay: 1, cyclicalDurationDays: 12 },
    { id: "tes", category: "testosterone", brandOrName: "Androfeme" },
  ];
}

function baseEvents(): DoseChangeEvent[] {
  return [
    ev("e-est-1", "est", "2026-06-01", "initiated", snap(3, 2, {})),
    ev("e-pro-1", "pro", "2026-06-01", "initiated", snap(100, 1, { doseUnit: "mg", form: "capsule", route: "oral", scheduleType: "cyclical" })),
    ev("e-tes-1", "tes", "2026-11-01", "initiated", snap(1, 8, { doseUnit: "tube_fraction", form: "cream" })),
    ev("e-est-2", "est", "2026-10-20", "dose_changed", snap(2, 1, {})),
  ];
}

function checkIns(today: CivilDate, days: number, opts: { bleedingEvery: number; seed: number; itemIds: readonly string[] }): DailyCheckIn[] {
  const rnd = lcg(opts.seed);
  const out: DailyCheckIn[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const date = addDays(today, -i);
    const sev = () => rnd(4) as 0 | 1 | 2 | 3;
    const intensities = ["spotting", "light", "medium", "heavy"] as const;
    const bleeding: DailyCheckIn["bleeding"] =
      i % opts.bleedingEvery === 0 ? { intensity: intensities[rnd(4)]!, ...(rnd(2) ? { clots: true } : {}), pain: sev() } : { intensity: "none" };
    const statuses = ["taken", "taken", "taken", "late", "missed", "patch_fell"] as const;
    out.push({
      date,
      symptoms: { hot_flushes: sev(), broken_sleep: sev(), brain_fog: sev() },
      nightWakingsCount: rnd(5),
      wokeAround3am: rnd(3) === 0,
      bleeding,
      adherence: opts.itemIds.map((id) => ({ regimenItemId: id, status: statuses[rnd(6)]! })),
      updatedAt: `${date}T21:00:00.000Z`,
    });
  }
  return out;
}

/** Typical 90-day dataset with 3 HRT products (G3-3). */
export function baseReportInput(locale: Locale, over: Partial<ReportInput> = {}): ReportInput {
  return {
    locale,
    today: REPORT_TODAY,
    range: "90d",
    profile: profile(locale),
    items: baseItems(),
    events: baseEvents(),
    checkIns: checkIns(REPORT_TODAY, 90, { bleedingEvery: 11, seed: 7, itemIds: ["est", "pro", "tes"] }),
    ...over,
  };
}

const repeatTo = (unit: string, graphemes: number) => {
  const chars = Array.from(unit);
  return Array.from({ length: graphemes }, (_, i) => chars[i % chars.length]!).join("");
};

/**
 * Max-length stress dataset (G3-4): every free-text field at its schema maximum, 3 long questions, 8 products with
 * 80-grapheme names, 24+ dose events in range, bleeding logged every day for 90 days, cycle_days progestogen.
 */
export function stressReportInput(locale: Locale): ReportInput {
  const he = locale === "he";
  const word = he ? "תסמין ארוך מאוד עם מילים רבות ומספרים 1.5 ו־50 mcg/24h " : "very long symptom note with many words and numbers 1.5 and 50 mcg/24h ";
  const name = (tag: string) => repeatTo(`${tag} ${he ? "שם תכשיר ארוך" : "Long product name"} `, 80);
  const items: HrtRegimenItem[] = [
    { id: "est", category: "estrogen", brandOrName: name("Oestrogel") },
    { id: "pro", category: "progestogen", brandOrName: name("Utrogestan"), cyclicalMode: "cycle_days", cyclicalStartDay: 15, cyclicalDurationDays: 12 },
    { id: "tes", category: "testosterone", brandOrName: name("Androfeme") },
    { id: "pat", category: "estrogen", brandOrName: name("Estradot"), patchDays: [0, 3] },
    { id: "vag", category: "local_vaginal", brandOrName: name("Vagifem") },
    { id: "sup", category: "supplement", brandOrName: name("Vitamin D") },
    { id: "oth", category: "other", brandOrName: name("Magnesium") },
    { id: "non", category: "non_hormonal", brandOrName: name("Veoza") },
  ];
  const events: DoseChangeEvent[] = [
    ev("s-est-0", "est", "2026-01-10", "initiated", snap(1, 1, {})),
    ev("s-pro-0", "pro", "2026-01-10", "initiated", snap(200, 1, { doseUnit: "mg", form: "capsule", route: "oral", scheduleType: "cyclical" })),
    ev("s-tes-0", "tes", "2026-02-01", "initiated", snap(1, 10, { doseUnit: "tube_fraction", form: "cream" })),
    ev("s-pat-0", "pat", "2026-03-01", "initiated", snap(50, 1, { doseUnit: "patch_mcg_24h", form: "patch", scheduleType: "twice_weekly" })),
    ev("s-vag-0", "vag", "2026-03-01", "initiated", snap(10, 1, { doseUnit: "other", form: "pessary", route: "vaginal", scheduleType: "twice_weekly" })),
    ev("s-sup-0", "sup", "2026-03-01", "initiated", snap(1, 1, { doseUnit: "other", form: "tablet", route: "oral" })),
    ev("s-oth-0", "oth", "2026-03-01", "initiated", snap(1, 1, { doseUnit: "other", form: "tablet", route: "oral" })),
    ev("s-non-0", "non", "2026-03-01", "initiated", snap(45, 1, { doseUnit: "mg", form: "tablet", route: "oral" })),
  ];
  // 24 alternating gel dose changes inside the 90-day range.
  for (let i = 0; i < 24; i++) events.push(ev(`s-est-c${i}`, "est", addDays(REPORT_TODAY, -86 + i * 3), "dose_changed", snap(i % 2 ? 3 : 5, 2, {})));
  return {
    locale,
    today: REPORT_TODAY,
    range: "90d",
    profile: profile(locale, {
      priorLabNotes: repeatTo(word, 1000),
      otherMedsAndHistory: repeatTo(word, 1000),
      doctorQuestions: [repeatTo(`1 ${word}`, 280), repeatTo(`2 ${word}`, 280), repeatTo(`3 ${word}`, 280)],
    }),
    items,
    events,
    checkIns: checkIns(REPORT_TODAY, 90, { bleedingEvery: 1, seed: 11, itemIds: items.map((i) => i.id) }),
  };
}
