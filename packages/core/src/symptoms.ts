/**
 * Canonical symptom catalog (M2 Founder Decision #2). IDs are persisted in check-ins and the profile;
 * never rename or reorder without a migration. Labels are plain, non-copyrighted, copy-audit clean.
 * Severity uses the AMS 0–3 tiers with plain labels (`clinical.severity.*`, ADR-005).
 */
import type { Locale } from "./locale.ts";

export const SYMPTOM_IDS = [
  "not_feeling_myself",
  "broken_sleep",
  "night_sweats",
  "hot_flushes",
  "brain_fog",
  "word_finding",
  "anxiety_restlessness",
  "overwhelm_low_mood",
  "on_edge",
  "fatigue",
  "heart_palpitations",
  "joint_muscle_aches",
  "headaches",
  "breast_tenderness",
  "bloating_digestion",
  "vaginal_dryness",
  "hair_skin_changes",
  "libido_changes",
] as const;
export type SymptomId = (typeof SYMPTOM_IDS)[number];

export interface SymptomDef {
  readonly id: SymptomId;
  readonly label: Readonly<Record<Locale, string>>;
}

const LABELS: Record<SymptomId, Record<Locale, string>> = {
  not_feeling_myself: { he: "תחושה שאני לא כמו עצמי", en: "Not feeling like myself" },
  broken_sleep: { he: "שינה נקטעת בלילה", en: "Broken sleep" },
  night_sweats: { he: "הזעות לילה", en: "Night sweats" },
  hot_flushes: { he: "גלי חום (בעירה מבפנים)", en: "Hot flushes / flashes" },
  brain_fog: { he: "ערפל מוחי וקושי להתרכז", en: "Brain fog & trouble focusing" },
  word_finding: { he: "שכחת מילים או שמות", en: "Forgetting words or names" },
  anxiety_restlessness: { he: "חרדה או אי-שקט פנימי", en: "Anxiety or inner restlessness" },
  overwhelm_low_mood: { he: "הצפה רגשית או מצב רוח ירוד", en: "Feeling overwhelmed or low mood" },
  on_edge: { he: 'תחושת "על הקצה" או חוסר סבלנות', en: "Feeling on edge or easily irritated" },
  fatigue: { he: "עייפות ותשישות", en: "Fatigue or low energy" },
  heart_palpitations: { he: "דפיקות לב מואצות", en: "Heart palpitations" },
  joint_muscle_aches: { he: "כאבי מפרקים או שרירים", en: "Joint or muscle aches" },
  headaches: { he: "כאבי ראש או מיגרנות", en: "Headaches or migraines" },
  breast_tenderness: { he: "רגישות בשדיים", en: "Breast tenderness" },
  bloating_digestion: { he: "נפיחות או שינוי בעיכול", en: "Bloating or digestive changes" },
  vaginal_dryness: { he: "יובש או אי-נוחות אינטימית", en: "Vaginal dryness or discomfort" },
  hair_skin_changes: { he: "נשירת שיער או יובש בעור", en: "Hair shedding or dry skin" },
  libido_changes: { he: "שינוי בחשק המיני", en: "Changes in libido" },
};

export const SYMPTOMS: readonly SymptomDef[] = Object.freeze(SYMPTOM_IDS.map((id) => Object.freeze({ id, label: Object.freeze(LABELS[id]) })));
export const MAX_TRACKED_SYMPTOMS = 3;
/** AMS 0–3 severity tiers (labels: `clinical.severity.0..3`). */
export const SEVERITY_LEVELS = [0, 1, 2, 3] as const;
export type Severity = (typeof SEVERITY_LEVELS)[number];

export function isSymptomId(v: unknown): v is SymptomId {
  return typeof v === "string" && Object.prototype.hasOwnProperty.call(LABELS, v);
}

/** Unknown (legacy/imported) ids are shown as-is rather than hidden. */
export function symptomLabel(locale: Locale, id: string): string {
  return isSymptomId(id) ? LABELS[id][locale] : id;
}

/** Adds or removes a primary tracked symptom; a 4th is refused (returns an unchanged copy). */
export function toggleTrackedSymptom(current: readonly string[], id: SymptomId): string[] {
  if (current.includes(id)) return current.filter((x) => x !== id);
  return current.length >= MAX_TRACKED_SYMPTOMS ? [...current] : [...current, id];
}
