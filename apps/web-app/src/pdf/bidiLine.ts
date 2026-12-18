/**
 * One visual line from one logical line (ADR-004 §2): UAX#9 levels (bidi-js) -> mirror brackets in odd levels ->
 * reverse segments (grapheme-safe: combining marks stay after their base letter) -> strip bidi controls.
 * The result is drawn left-to-right by a fontkit pinned to 'ltr' (see pinnedFontkit.ts).
 */
import bidiFactory from "bidi-js";

const bidi = bidiFactory();
const BIDI_CONTROLS = /[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/g;
/** A code unit that continues the previous cluster: combining mark, low surrogate, ZWJ/ZWNJ, variation selector. */
const MARK = /^\p{M}$/u;
function continuesCluster(ch: string): boolean {
  const c = ch.charCodeAt(0);
  return (c >= 0xdc00 && c <= 0xdfff) || c === 0x200c || c === 0x200d || (c >= 0xfe00 && c <= 0xfe0f) || MARK.test(ch);
}

export type Direction = "ltr" | "rtl";

export function stripBidiControls(s: string): string {
  return s.replace(BIDI_CONTROLS, "");
}

/** Reverses chars[s..e] cluster by cluster (each cluster keeps its internal order). */
function reverseClusters(chars: string[], s: number, e: number): void {
  const clusters: string[][] = [];
  for (let i = s; i <= e; i++) {
    const ch = chars[i]!;
    const last = clusters[clusters.length - 1];
    if (last && continuesCluster(ch)) last.push(ch);
    else clusters.push([ch]);
  }
  chars.splice(s, e - s + 1, ...clusters.reverse().flat());
}

export function toVisual(line: string, base: Direction): string {
  const levels = bidi.getEmbeddingLevels(line, base);
  const chars = line.split("");
  // NOTE (spike finding 2): the mirror map takes the raw `levels` array; the reorder call takes the result object.
  for (const [i, ch] of bidi.getMirroredCharactersMap(line, levels.levels)) chars[i] = ch;
  for (const [s, e] of bidi.getReorderSegments(line, levels)) reverseClusters(chars, s!, e!);
  return stripBidiControls(chars.join(""));
}

const FIRST_STRONG = /[\p{Script=Hebrew}\p{Script=Arabic}]|\p{L}/u;
const RTL_SCRIPT = /[\p{Script=Hebrew}\p{Script=Arabic}]/u;

/** HTML `dir="auto"`: the first strong letter decides; no letter -> fallback. */
export function paragraphDirection(text: string, fallback: Direction): Direction {
  const m = FIRST_STRONG.exec(stripBidiControls(text));
  if (!m) return fallback;
  return RTL_SCRIPT.test(m[0]) ? "rtl" : "ltr";
}
