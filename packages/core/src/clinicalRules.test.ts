import { describe, expect, it } from "vitest";
import { CLINICAL_RULES, CLINICAL_SOURCES, VERIFICATION_STATUS } from "./clinicalRules.ts";
import { formatMessage, messages, type MessageKey } from "./i18n/index.ts";
import { LOCALES } from "./locale.ts";

const FIELDS = ["sourceName", "publishedAt", "version", "url", "verificationStatus"] as const;

describe("clinical-strings: rules carry source metadata (G1-11, M1-D1)", () => {
  it("clinical-strings: every rule has sourceName, publishedAt, version, url, verificationStatus", () => {
    const entries = Object.entries(CLINICAL_RULES);
    expect(entries.length).toBeGreaterThanOrEqual(5);
    for (const [id, rule] of entries) {
      for (const f of FIELDS) {
        const v = (rule as unknown as Record<string, unknown>)[f];
        expect(typeof v, `${id}.${f}`).toBe("string");
        expect((v as string).length, `${id}.${f}`).toBeGreaterThan(0);
      }
      expect(rule.url, id).toMatch(/^https:\/\//);
      expect(rule.verificationStatus, id).toBe("url_sourced_pending_clinician_signoff");
      expect(rule.additionalSources.every((s) => s.url.startsWith("https://")), id).toBe(true);
    }
  });
  it("clinical-strings: every founder-supplied source URL is referenced exactly as supplied", () => {
    const used = new Set(Object.values(CLINICAL_RULES).flatMap((r) => [r.url, ...r.additionalSources.map((s) => s.url)]));
    for (const src of Object.values(CLINICAL_SOURCES)) for (const u of src.urls) expect(used.has(u), u).toBe(true);
    expect(Object.values(CLINICAL_SOURCES).flatMap((s) => s.urls)).toEqual([
      "https://thebms.org.uk/wp-content/uploads/2026/06/01-NEW-BMS-GUIDELINE-Management-of-unscheduled-bleeding-HRT-MAY2026-D.pdf",
      "https://thebms.org.uk/wp-content/uploads/2026/05/14-NEW-BMS-TfC-Progestogens-and-endometrial-protection-MAY2026-A.pdf",
      "https://www.nice.org.uk/guidance/ng23/chapter/recommendations",
      "https://menopause.org.au/images/stories/infosheets/docs/AMS_Symptom_score_card_2025.pdf",
      "https://www.menopause.org.au/images/members/Appointment_guide_Menopause_and_midlife.pdf",
      "https://menopause.org/wp-content/uploads/press-release/preparing-for-menopause-visit.pdf",
      "https://www.maccabi4u.co.il/maccabi_circles/women-health/menopause_consultation/",
      "https://www.maccabi4u.co.il/maccabi_circles/women-health/perimenopause_bleeding/",
    ]);
    expect(VERIFICATION_STATUS).toBe("url_sourced_pending_clinician_signoff");
  });
  it("clinical-strings: rules table is snapshot-locked", () => {
    expect(CLINICAL_RULES).toMatchSnapshot();
  });
  it("clinical-strings: every clinical.* message (he + en) is snapshot-locked", () => {
    const keys = (Object.keys(messages.en) as MessageKey[]).filter((k) => k.startsWith("clinical."));
    expect(keys.length).toBeGreaterThanOrEqual(12);
    const locked = Object.fromEntries(LOCALES.map((l) => [l, Object.fromEntries(keys.map((k) => [k, messages[l][k]]))]));
    expect(locked).toMatchSnapshot();
  });
  it("clinical-strings: rendered window/safety strings are snapshot-locked", () => {
    const rendered = Object.fromEntries(
      LOCALES.map((l) => [
        l,
        {
          initWithin: formatMessage(l, "clinical.window.initiation.within", { days: CLINICAL_RULES.INITIATION_WINDOW_DAYS.value }),
          initBeyond: formatMessage(l, "clinical.window.initiation.beyond", { days: CLINICAL_RULES.INITIATION_WINDOW_DAYS.value }),
          changeWithin: formatMessage(l, "clinical.window.change.within", { days: CLINICAL_RULES.CHANGE_WINDOW_DAYS.value }),
          changeBeyond: formatMessage(l, "clinical.window.change.beyond", { days: CLINICAL_RULES.CHANGE_WINDOW_DAYS.value }),
          cyclical1: formatMessage(l, "clinical.cyclical.duration", { count: 1 }),
          cyclical2: formatMessage(l, "clinical.cyclical.duration", { count: 2 }),
          cyclical9: formatMessage(l, "clinical.cyclical.duration", { count: 9 }),
          safety: formatMessage(l, "clinical.safetyFooter", {}),
        },
      ]),
    );
    expect(rendered).toMatchSnapshot();
    expect(rendered["en"]!.safety).toBe("Consult your clinician for any unexpected or concerning bleeding");
  });
});
