/**
 * Copy audit (VOICE_OF_CUSTOMER.md §2, FD-4, M1-D6). Pure function; the test runs it over he.json/en.json.
 * - Word-boundary matching is Unicode-aware (letters/marks/digits), case-insensitive: `old` never matches `hold`.
 * - FD-4 allowlist: the whole phrase "It's not all in your head" (straight or curly apostrophe) is masked first;
 *   any other `all in your head` / `just in your head` is still banned.
 * - Hebrew matches allow up to three one-letter prefixes (ו ה ש ב ל מ כ).
 * - `ציסטות` is flagged for manual review (context-dependent), not auto-failed.
 */
export const BANNED_EN = [
  "aging", "ageing", "old", "past it", "moody", "sweaty", "grumpy", "difficult", "crazy", "just stress",
  "all in your head", "just in your head", "too young", "just lose weight", "replacement",
] as const;
export const BANNED_HE = ["משוגעת", "מגזימה", "מבוגרות", "סובלת"] as const;
export const MANUAL_REVIEW_HE = ["ציסטות"] as const;

export interface CopyFinding {
  readonly term: string;
  readonly severity: "banned" | "manual_review";
  readonly index: number;
}

const BEFORE = "(?<![\\p{L}\\p{M}\\p{N}])";
const AFTER = "(?![\\p{L}\\p{M}\\p{N}])";
const HE_PREFIX = "[ובהשלמכ]{0,3}";
const ALLOWLIST = /it['\u2019]s\s+not\s+all\s+in\s+your\s+head/giu;
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function matcher(term: string, locale: "he" | "en"): RegExp {
  const body = term.split(" ").map(escape).join("\\s+");
  return new RegExp(`${BEFORE}${locale === "he" ? HE_PREFIX : ""}${body}${AFTER}`, "giu");
}

export function auditCopy(text: string, locale: "he" | "en"): CopyFinding[] {
  const masked = text.replace(ALLOWLIST, (m) => " ".repeat(m.length));
  const rules: Array<[readonly string[], CopyFinding["severity"]]> =
    locale === "en" ? [[BANNED_EN, "banned"]] : [[BANNED_HE, "banned"], [MANUAL_REVIEW_HE, "manual_review"]];
  const findings: CopyFinding[] = [];
  for (const [terms, severity] of rules) {
    for (const term of terms) for (const m of masked.matchAll(matcher(term, locale))) findings.push({ term, severity, index: m.index });
  }
  return findings.sort((a, b) => a.index - b.index);
}
