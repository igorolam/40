/**
 * The ONLY home of clinical constants (ADR-005, CLAUDE.md rule 2). Every entry carries source metadata.
 *
 * verificationStatus "url_sourced_pending_clinician_signoff" (M1-D1): URLs were supplied by the founder and
 * recorded verbatim. The agent has NOT read these documents; mapping each constant to a source is an
 * UNVERIFIED ASSUMPTION until clinician + legal sign-off (Ring 2 gate). Values are snapshot-locked.
 */
export const VERIFICATION_STATUS = "url_sourced_pending_clinician_signoff" as const;
export type VerificationStatus = typeof VERIFICATION_STATUS;

export interface ClinicalSource {
  readonly sourceName: string;
  readonly publishedAt: string;
  readonly version: string;
  readonly urls: readonly string[];
}

export const CLINICAL_SOURCES = {
  BMS_UNSCHEDULED_BLEEDING_2026: {
    sourceName: "British Menopause Society — Management of unscheduled bleeding on HRT (guideline)",
    publishedAt: "2026-05",
    version: "MAY2026-D",
    urls: ["https://thebms.org.uk/wp-content/uploads/2026/06/01-NEW-BMS-GUIDELINE-Management-of-unscheduled-bleeding-HRT-MAY2026-D.pdf"],
  },
  BMS_PROGESTOGENS_2026: {
    sourceName: "British Menopause Society — Tools for Clinicians: Progestogens and endometrial protection",
    publishedAt: "2026-05",
    version: "MAY2026-A",
    urls: ["https://thebms.org.uk/wp-content/uploads/2026/05/14-NEW-BMS-TfC-Progestogens-and-endometrial-protection-MAY2026-A.pdf"],
  },
  NICE_NG23: {
    sourceName: "NICE guideline NG23 — Menopause: identification and management (recommendations)",
    publishedAt: "current web version (not pinned by agent)",
    version: "NG23",
    urls: ["https://www.nice.org.uk/guidance/ng23/chapter/recommendations"],
  },
  AMS_SYMPTOM_SCORE_CARD_2025: {
    sourceName: "Australasian Menopause Society — Symptom Score Card (0–3 severity)",
    publishedAt: "2025",
    version: "2025",
    urls: ["https://menopause.org.au/images/stories/infosheets/docs/AMS_Symptom_score_card_2025.pdf"],
  },
  AMS_APPOINTMENT_GUIDE: {
    sourceName: "Australasian Menopause Society — Appointment guide: menopause and midlife",
    publishedAt: "undated",
    version: "web PDF",
    urls: ["https://www.menopause.org.au/images/members/Appointment_guide_Menopause_and_midlife.pdf"],
  },
  MENOPAUSE_SOCIETY_2024: {
    sourceName: "The Menopause Society — Preparing for your menopause visit",
    publishedAt: "2024-02",
    version: "Feb 2024",
    urls: ["https://menopause.org/wp-content/uploads/press-release/preparing-for-menopause-visit.pdf"],
  },
  MACCABI_2026: {
    sourceName: "Maccabi Health Services (Israel) — Menopause consultation; Perimenopause bleeding",
    publishedAt: "2026-08",
    version: "Aug 2026",
    urls: [
      "https://www.maccabi4u.co.il/maccabi_circles/women-health/menopause_consultation/",
      "https://www.maccabi4u.co.il/maccabi_circles/women-health/perimenopause_bleeding/",
    ],
  },
} as const satisfies Record<string, ClinicalSource>;
type SourceKey = keyof typeof CLINICAL_SOURCES;

export interface SourceRef {
  readonly sourceName: string;
  readonly publishedAt: string;
  readonly version: string;
  readonly url: string;
}

export interface ClinicalRule<T> extends SourceRef {
  readonly value: T;
  readonly rationale: string;
  readonly verificationStatus: VerificationStatus;
  readonly additionalSources: readonly SourceRef[];
}

function ref(key: SourceKey, urlIndex = 0): SourceRef {
  const s: ClinicalSource = CLINICAL_SOURCES[key];
  return { sourceName: s.sourceName, publishedAt: s.publishedAt, version: s.version, url: s.urls[urlIndex]! };
}

function rule<T>(value: T, rationale: string, primary: SourceRef, ...additionalSources: SourceRef[]): ClinicalRule<T> {
  return Object.freeze({ ...primary, value, rationale, verificationStatus: VERIFICATION_STATUS, additionalSources: Object.freeze(additionalSources) });
}

export const CLINICAL_RULES = Object.freeze({
  INITIATION_WINDOW_DAYS: rule(
    180,
    "Days after starting systemic HRT during which unscheduled bleeding is labelled 'within initiation window' (day <= value within, value+1 beyond).",
    ref("BMS_UNSCHEDULED_BLEEDING_2026"),
  ),
  CHANGE_WINDOW_DAYS: rule(
    90,
    "Days after a systemic estrogen/progestogen initiation, dose or form change during which bleeding is labelled 'within change window'.",
    ref("BMS_UNSCHEDULED_BLEEDING_2026"),
    ref("NICE_NG23"),
  ),
  CYCLICAL_PROGESTOGEN_MIN_DAYS: rule(
    10,
    "Logged cyclical progestogen durations below this value receive a neutral factual note only (no advice).",
    ref("BMS_PROGESTOGENS_2026"),
  ),
  SYMPTOM_SEVERITY_MAX: rule(3, "Symptom severity is logged on a 0..3 scale with plain labels (none/mild/moderate/severe).", ref("AMS_SYMPTOM_SCORE_CARD_2025")),
  MAX_DOCTOR_QUESTIONS: rule(
    3,
    "Visit preparation: up to 3 written questions for the clinician.",
    ref("AMS_APPOINTMENT_GUIDE"),
    ref("MENOPAUSE_SOCIETY_2024"),
    ref("MACCABI_2026", 0),
  ),
  BLEEDING_SAFETY_FOOTER: rule(
    "clinical.safetyFooter",
    "Static safety footer shown with every bleeding summary; message key in i18n (snapshot-locked).",
    ref("MACCABI_2026", 1),
    ref("BMS_UNSCHEDULED_BLEEDING_2026"),
  ),
});
