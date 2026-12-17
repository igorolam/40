// THROWAWAY spike fixture (G3-1). Strings marked "approved refinement" are the founder-approved
// M3 copy (applied to production he.json only in M3 Step 2). Everything else is spike data.

export const A4 = { width: 595.28, height: 841.89 };

// LRI ... PDI: the PDF-side equivalent of the app's <bdi dir="ltr"> for mixed brand/unit/number tokens.
export const ltr = (t) => `\u2066${t}\u2069`;

const pad = (n) => String(n).padStart(2, "0");

// Integer civil-day arithmetic over a proleptic Gregorian calendar (no Date, no ms math).
function daysFromCivil(y, m, d) {
  y -= m <= 2 ? 1 : 0;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}
function civilFromDays(z) {
  z += 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp + (mp < 10 ? 3 : -9);
  return `${yoe + era * 400 + (m <= 2 ? 1 : 0)}-${pad(m)}-${pad(d)}`;
}
const END = daysFromCivil(2026, 12, 17);

/** 90 days of check-ins + 20 dose events (stress input; the report model summarises it). */
export function stressData() {
  const days = [];
  for (let i = 89; i >= 0; i--) {
    const k = END - i;
    days.push({
      date: civilFromDays(k),
      hotFlushes: (k * 7) % 4,
      sleep: (k * 5) % 4,
      mood: (k * 3) % 4,
      nightWakings: (k * 11) % 5,
      bleeding: k % 23 === 0 ? "light" : k % 31 === 0 ? "spotting" : "none",
      taken: k % 9 !== 0,
    });
  }
  const doseEvents = [];
  for (let i = 0; i < 20; i++) {
    doseEvents.push({ date: civilFromDays(END - 88 + i * 4), item: i % 3, num: 1 + (i % 3), den: 2 });
  }
  return { days, doseEvents };
}

/** Pure summary the spike renders (stand-in for the M3 Step 2 report model). */
export function buildReport(lang = "he") {
  const { days, doseEvents } = stressData();
  const avg = (key, from, to) => {
    const slice = days.slice(from, to);
    const sum = slice.reduce((s, d) => s + d[key], 0);
    return { tenths: Math.round((sum * 10) / slice.length), n: slice.length };
  };
  const fmt = (t) => `${Math.floor(t.tenths / 10)}.${t.tenths % 10}`;
  const bleeds = days.filter((d) => d.bleeding !== "none");
  const takenCount = days.filter((d) => d.taken).length;
  const he = lang === "he";
  return {
    lang,
    title: he ? "סיכום לפגישה עם הרופא/ה" : "Summary for your clinician visit",
    period: he ? "תקופה: 2026-09-19 עד 2026-12-17 (90 ימים, n=90)" : "Period: 2026-09-19 to 2026-12-17 (90 days, n=90)",
    // Multi-line Hebrew paragraph: wraps across >= 3 lines at A4 width; tests punctuation at line ends.
    intro: he
      ? "המסמך מסכם את מה שרשמת ביומן במהלך 90 הימים האחרונים: תסמינים מרכזיים, הטיפול ההורמונלי הנוכחי, שינויים במינון, אירועי דימום ונטילת התכשירים. הנתונים מוצגים כפי שנרשמו, ללא פרשנות. אם משהו נראה לא מדויק, אפשר לתקן אותו ביומן ולהפיק את המסמך מחדש (גרסה 2026-12-17, n=12)."
      : "This page summarises what you logged over the last 90 days: main symptoms, current hormone therapy, dose changes, bleeding events and adherence. Data is shown as recorded, without interpretation. If anything looks wrong, correct it in the log and generate the page again (version 2026-12-17, n=12).",
    symptomsTitle: he ? "תסמינים מרכזיים (ממוצע 0–3)" : "Main symptoms (average 0–3)",
    symptoms: [
      [he ? "גלי חום" : "Hot flushes", fmt(avg("hotFlushes", 0, 14)), fmt(avg("hotFlushes", 76, 90)), "n=14"],
      [he ? "שינה" : "Sleep", fmt(avg("sleep", 0, 14)), fmt(avg("sleep", 76, 90)), "n=14"],
      [he ? "מצב רוח" : "Mood", fmt(avg("mood", 0, 14)), fmt(avg("mood", 76, 90)), "n=14"],
    ],
    symptomsHead: he ? ["תסמין", "שבועיים ראשונים", "שבועיים אחרונים", "n"] : ["Symptom", "First 2 weeks", "Last 2 weeks", "n"],
    regimenTitle: he ? "טיפול נוכחי" : "Current regimen",
    regimen: he
      ? [
          "אסטרוג'ל / Oestrogel — 1.5 לחיצות (pumps) פעם ביום",
          `מבודד: אסטרוג'ל / ${ltr("Oestrogel")} — ${ltr("1.5")} לחיצות (${ltr("pumps")}) פעם ביום`,
          "מדבקת אסטרדיול / Estradot 50 mcg/24h — פעמיים בשבוע (כל 3.5 ימים)",
          "אוטרוגסטן / Utrogestan 100 mg — ימים 1–12 בכל חודש קלנדרי",
          "קרם ווגינלי / Ovestin — 1/8 שפופרת, פעמיים בשבוע",
          "בלי בידוד: מדבקה Estradot 50 mcg/24h 2 פעמים בשבוע",
          `עם בידוד LRI/PDI: מדבקה ${ltr("Estradot 50 mcg/24h")} 2 פעמים בשבוע`,
          "פרוגסטוגן מחזורי (מצב ימי מחזור): 14 ימים מיום 1 של המחזור שנרשם — שלב לא חושב",
        ]
      : [
          "Oestrogel — 1.5 pumps once daily",
          "Estradot 50 mcg/24h — twice weekly (every 3.5 days)",
          "Utrogestan 100 mg — days 1–12 of each calendar month",
          "Ovestin vaginal cream — 1/8 tube, twice weekly",
          `Hebrew brand inside English: ${"\u2067"}אסטרוג'ל 2${"\u2069"} pumps`,
          "Cyclical progestogen (cycle-day mode): 14 days from logged cycle day 1 — phase not computed",
        ],
    doseEventsLine: he
      ? `שינויי מינון שנרשמו: ${doseEvents.length} (האחרון: 2026-12-04)`
      : `Recorded dose changes: ${doseEvents.length} (latest: 2026-12-04)`,
    bleedingTitle: he ? "אירועי דימום" : "Bleeding events",
    bleedingHead: he ? ["תאריך", "סוג", "עוצמה", "חלון ביחס לטיפול"] : ["Date", "Type", "Intensity", "Window vs. therapy"],
    bleeding: bleeds.slice(0, 6).map((d, i) => [
      d.date,
      d.bleeding === "spotting" ? (he ? "הכתמה" : "Spotting") : he ? "דימום" : "Bleeding",
      d.bleeding === "spotting" ? (he ? "—" : "—") : he ? "קל" : "Light",
      i % 2 === 0
        ? he
          ? "בתוך 90 ימים משינוי מינון או תכשיר בטיפול ההורמונלי המערכתי" // approved refinement
          : "Within 90 days of a systemic HRT dose or product change"
        : he
          ? "יותר מ־90 ימים מהשינוי האחרון במינון או בתכשיר הטיפול ההורמונלי המערכתי" // approved refinement
          : "More than 90 days since the last systemic HRT dose or product change",
    ]),
    adherence: he
      ? `נטילה: ${Math.round((takenCount * 100) / days.length)}% (${takenCount}/${days.length} ימים), 2 מדבקות נפלו`
      : `Adherence: ${Math.round((takenCount * 100) / days.length)}% (${takenCount}/${days.length} days), 2 patches fell off`,
    disclaimer: he
      ? "תיעוד אישי של הנתונים שרשמת. המסמך אינו מהווה אבחנה רפואית או המלצת מינון." // approved refinement
      : "A personal record of the data you logged. This document is not a medical diagnosis or dosing advice.",
    safetyFooter: he
      ? "התייעצי עם הצוות הרפואי שלך בכל דימום לא צפוי או מדאיג." // approved refinement
      : "Consult your clinician about any unexpected or concerning bleeding.",
  };
}
