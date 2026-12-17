import { describe, expect, it } from "vitest";
import { auditCopy, BANNED_EN, BANNED_HE, MANUAL_REVIEW_HE } from "./copyAudit.ts";
import en from "./i18n/en.json" with { type: "json" };
import he from "./i18n/he.json" with { type: "json" };
import { ALL_PRESETS } from "./presets.ts";
import { SYMPTOMS } from "./symptoms.ts";

describe("copy-audit: he.json / en.json (M1-D6, VOICE_OF_CUSTOMER.md §2)", () => {
  it("copy-audit: en.json has zero banned terms", () => {
    const findings = Object.entries(en).flatMap(([k, v]) => auditCopy(v, "en").map((f) => `${k}: ${f.term}`));
    expect(findings).toEqual([]);
  });
  it("copy-audit: he.json has zero banned terms and zero manual-review flags", () => {
    const findings = Object.entries(he).flatMap(([k, v]) => auditCopy(v, "he").map((f) => `${k}: ${f.term} (${f.severity})`));
    expect(findings).toEqual([]);
  });
  it("copy-audit: M2 catalog strings (symptom labels, preset names) are clean", () => {
    const findings = [
      ...SYMPTOMS.flatMap((x) => [...auditCopy(x.label.he, "he"), ...auditCopy(x.label.en, "en")].map((f) => `${x.id}: ${f.term}`)),
      ...ALL_PRESETS.flatMap((p) => auditCopy(p.name, /[a-z]/i.test(p.name) ? "en" : "he").map((f) => `${p.id}: ${f.term}`)),
    ];
    expect(findings).toEqual([]);
  });
  it("copy-audit: every M2 UI string group exists in both locales", () => {
    for (const prefix of ["nav.", "onboarding.", "today.", "hrt.", "wizard.", "report.", "vault.", "storage."]) {
      expect(Object.keys(en).some((k) => k.startsWith(prefix)), prefix).toBe(true);
    }
    expect(Object.keys(he).sort()).toEqual(Object.keys(en).sort());
  });
  it("copy-audit: banned list matches VOICE_OF_CUSTOMER.md", () => {
    expect(BANNED_EN).toEqual(["aging", "ageing", "old", "past it", "moody", "sweaty", "grumpy", "difficult", "crazy", "just stress", "all in your head", "just in your head", "too young", "just lose weight", "replacement"]);
    expect(BANNED_HE).toEqual(["משוגעת", "מגזימה", "מבוגרות", "סובלת"]);
    expect(MANUAL_REVIEW_HE).toEqual(["ציסטות"]);
  });
  it.each([
    "You are not old", "OLD", "feeling moody", "Grumpy", "it's just stress", "Maybe it is all in your head", "just in your head",
    "too  young", "just lose weight", "hormone replacement therapy", "Aging well", "ageing", "past it", "sweaty nights", "difficult", "crazy",
  ])("copy-audit: en negative fixture %j is flagged", (s) => {
    expect(auditCopy(s, "en").some((f) => f.severity === "banned")).toBe(true);
  });
  it.each(["Hold on", "bold text", "golden", "It's not all in your head", "it’s NOT all in your head.", "IT'S NOT ALL IN YOUR HEAD", "manageable"])(
    "copy-audit: en clean fixture %j passes (word boundaries + FD-4 allowlist)",
    (s) => expect(auditCopy(s, "en")).toEqual([]),
  );
  it("copy-audit: allowlisted phrase does not mask a second, bare occurrence", () => {
    expect(auditCopy("It's not all in your head. But all in your head?", "en").map((f) => f.term)).toEqual(["all in your head"]);
  });
  it.each(["את לא משוגעת", "ומגזימה", "המבוגרות", "שסובלת", "כשסובלת", "לסובלת"])("copy-audit: he negative fixture %j (with prefixes) is flagged", (s) => {
    expect(auditCopy(s, "he").some((f) => f.severity === "banned")).toBe(true);
  });
  it.each(["את לא מדמיינת", "סובלנות", "תמונה ברורה לרופאה"])("copy-audit: he clean fixture %j passes", (s) => {
    expect(auditCopy(s, "he")).toEqual([]);
  });
  it("copy-audit: ציסטות is flagged for manual review, not auto-failed", () => {
    expect(auditCopy("ציסטות בשחלות", "he")).toEqual([{ term: "ציסטות", severity: "manual_review", index: 0 }]);
    expect(auditCopy("והציסטות", "he")).toEqual([{ term: "ציסטות", severity: "manual_review", index: 0 }]);
  });
});
