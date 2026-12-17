/**
 * Rich text for the Doctor Report (ADR-004 §3, M3-D7): a list of spans where mixed-direction tokens are marked
 * for isolation. The HTML preview renders `ltr` spans as `<bdi dir="ltr">` and `auto` spans as `<bdi>`; the PDF
 * renderer wraps them in LRI…PDI / FSI…PDI before UAX#9 reordering. Pure: no DOM, no fonts.
 */
export type Isolation = "ltr" | "auto";
export interface Span {
  readonly text: string;
  readonly iso?: Isolation;
}
export type RichText = readonly Span[];

/** U+2066 LEFT-TO-RIGHT ISOLATE, U+2068 FIRST STRONG ISOLATE, U+2069 POP DIRECTIONAL ISOLATE. */
export const LRI = "\u2066";
export const FSI = "\u2068";
export const PDI = "\u2069";

/** Every explicit directional formatting character (embeddings, overrides, isolates, marks). */
const BIDI_CONTROLS = /[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/g;
export const stripControls = (s: string) => s.replace(BIDI_CONTROLS, "");

/**
 * An LTR run: a token that starts with a Latin letter or digit and ends with one (or `%`), with Latin/number
 * punctuation inside (`1.5`, `1/8`, `0–3`, `n=12`, `mcg/24h`, `18/09/2026–16/12/2026`), followed by further such
 * tokens separated by single spaces (`50 mcg/24h`). Sentence punctuation and brackets stay outside the isolate so
 * they take the paragraph direction (and mirror correctly in RTL).
 */
const TOKEN = "[A-Za-z0-9](?:[A-Za-z0-9./:=%+\\u2013\\-_']*[A-Za-z0-9%])?";
/** A numeric range (`0–3`, `15–26`, `18/09/2026–16/12/2026`) is always an isolate of its own, never merged (M3-D7). */
const RANGE = "[0-9](?:[0-9./]*[0-9])?\\u2013[0-9](?:[0-9./]*[0-9])?(?![A-Za-z0-9%])";
const LTR_RUN = new RegExp(`${RANGE}|${TOKEN}(?: (?!${RANGE})${TOKEN})*`, "g");

/** Splits app-generated text into plain spans and LTR-isolated runs. User free text must use `freeText`. */
export function isolateLtrRuns(input: string): RichText {
  const text = stripControls(input);
  const out: Span[] = [];
  let last = 0;
  for (const m of text.matchAll(LTR_RUN)) {
    if (m.index > last) out.push({ text: text.slice(last, m.index) });
    out.push({ text: m[0], iso: "ltr" });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
}

/** User free text: one first-strong isolate (HTML `dir="auto"` equivalent). Bidi controls typed by the user are removed. */
export function freeText(input: string): RichText {
  const text = stripControls(input);
  return text === "" ? [] : [{ text, iso: "auto" }];
}

export function plainText(rt: RichText): string {
  return rt.map((s) => s.text).join("");
}

/** The PDF-side encoding: LTR spans in LRI…PDI, free text in FSI…PDI. */
export function withBidiControls(rt: RichText): string {
  return rt.map((s) => (s.iso === "ltr" ? `${LRI}${s.text}${PDI}` : s.iso === "auto" ? `${FSI}${s.text}${PDI}` : s.text)).join("");
}
