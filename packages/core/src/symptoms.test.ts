import { describe, expect, it } from "vitest";
import { auditCopy } from "./copyAudit.ts";
import { isSymptomId, MAX_TRACKED_SYMPTOMS, SEVERITY_LEVELS, SYMPTOM_IDS, SYMPTOMS, symptomLabel, toggleTrackedSymptom } from "./symptoms.ts";

// Founder Decision #2 (M2): exact IDs, order and labels. Any change must be deliberate.
const EXPECTED: ReadonlyArray<[string, string, string]> = [
  ["not_feeling_myself", "תחושה שאני לא כמו עצמי", "Not feeling like myself"],
  ["broken_sleep", "שינה נקטעת בלילה", "Broken sleep"],
  ["night_sweats", "הזעות לילה", "Night sweats"],
  ["hot_flushes", "גלי חום (בעירה מבפנים)", "Hot flushes / flashes"],
  ["brain_fog", "ערפל מוחי וקושי להתרכז", "Brain fog & trouble focusing"],
  ["word_finding", "שכחת מילים או שמות", "Forgetting words or names"],
  ["anxiety_restlessness", "חרדה או אי-שקט פנימי", "Anxiety or inner restlessness"],
  ["overwhelm_low_mood", "הצפה רגשית או מצב רוח ירוד", "Feeling overwhelmed or low mood"],
  ["on_edge", 'תחושת "על הקצה" או חוסר סבלנות', "Feeling on edge or easily irritated"],
  ["fatigue", "עייפות ותשישות", "Fatigue or low energy"],
  ["heart_palpitations", "דפיקות לב מואצות", "Heart palpitations"],
  ["joint_muscle_aches", "כאבי מפרקים או שרירים", "Joint or muscle aches"],
  ["headaches", "כאבי ראש או מיגרנות", "Headaches or migraines"],
  ["breast_tenderness", "רגישות בשדיים", "Breast tenderness"],
  ["bloating_digestion", "נפיחות או שינוי בעיכול", "Bloating or digestive changes"],
  ["vaginal_dryness", "יובש או אי-נוחות אינטימית", "Vaginal dryness or discomfort"],
  ["hair_skin_changes", "נשירת שיער או יובש בעור", "Hair shedding or dry skin"],
  ["libido_changes", "שינוי בחשק המיני", "Changes in libido"],
];

describe("symptom catalog (M2 Founder Decision #2)", () => {
  it("has exactly the 18 founder IDs in order", () => {
    expect(SYMPTOM_IDS).toEqual(EXPECTED.map(([id]) => id));
    expect(SYMPTOMS.map((s) => s.id)).toEqual(EXPECTED.map(([id]) => id));
    expect(new Set(SYMPTOM_IDS).size).toBe(18);
  });
  it.each(EXPECTED)("labels for %s are verbatim", (id, he, en) => {
    expect(symptomLabel("he", id)).toBe(he);
    expect(symptomLabel("en", id)).toBe(en);
  });
  it("copy-audit: every symptom label is clean in both locales", () => {
    const findings = SYMPTOMS.flatMap((s) => [...auditCopy(s.label.he, "he"), ...auditCopy(s.label.en, "en")].map((f) => `${s.id}: ${f.term}`));
    expect(findings).toEqual([]);
  });
  it("unknown ids fall back to the raw id (legacy data stays visible)", () => {
    expect(symptomLabel("en", "legacy_x")).toBe("legacy_x");
    expect(isSymptomId("legacy_x")).toBe(false);
    expect(isSymptomId("fatigue")).toBe(true);
    expect(isSymptomId(3)).toBe(false);
  });
  it("AMS 0-3 severity scale and max 3 tracked", () => {
    expect(SEVERITY_LEVELS).toEqual([0, 1, 2, 3]);
    expect(MAX_TRACKED_SYMPTOMS).toBe(3);
  });
  it("toggleTrackedSymptom adds, removes, and refuses a 4th", () => {
    let t: string[] = [];
    t = toggleTrackedSymptom(t, "fatigue");
    t = toggleTrackedSymptom(t, "brain_fog");
    t = toggleTrackedSymptom(t, "night_sweats");
    expect(t).toEqual(["fatigue", "brain_fog", "night_sweats"]);
    expect(toggleTrackedSymptom(t, "headaches")).toEqual(t);
    expect(toggleTrackedSymptom(t, "brain_fog")).toEqual(["fatigue", "night_sweats"]);
    const frozen = Object.freeze(["fatigue"]);
    expect(toggleTrackedSymptom(frozen, "fatigue")).toEqual([]);
  });
});
