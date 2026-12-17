/**
 * Logical-order line breaking for rich text (widths are order-independent). Each output line is a LOGICAL string
 * with balanced isolates (LRI/FSI … PDI): an isolate broken across lines is closed at the end of a line and reopened
 * on the next, so UAX#9 can run per line. `\n` is a hard break; a word wider than the line is split by characters.
 */
import { FSI, LRI, PDI, type RichText } from "@app/core";

interface Ch {
  readonly c: string;
  readonly span: number;
}
export interface WrapOptions {
  readonly measure: (logicalLine: string) => number;
  readonly maxWidth: number;
  readonly maxLines?: number;
}

const ELLIPSIS = "…";

function emit(rt: RichText, chars: readonly Ch[]): string {
  let out = "";
  let open = -1;
  for (const { c, span } of chars) {
    if (span !== open) {
      if (open >= 0 && rt[open]!.iso) out += PDI;
      open = span;
      const iso = rt[span]!.iso;
      if (iso) out += iso === "ltr" ? LRI : FSI;
    }
    out += c;
  }
  if (open >= 0 && rt[open]!.iso) out += PDI;
  return out;
}

/** Splits one hard-break paragraph (chars without "\n") into lines. */
function wrapParagraph(rt: RichText, chars: readonly Ch[], o: WrapOptions): Ch[][] {
  const words: Array<[number, number]> = [];
  let i = 0;
  while (i < chars.length) {
    while (i < chars.length && chars[i]!.c === " ") i++;
    const s = i;
    while (i < chars.length && chars[i]!.c !== " ") i++;
    if (i > s) words.push([s, i]);
  }
  const fits = (a: number, b: number) => o.measure(emit(rt, chars.slice(a, b))) <= o.maxWidth;
  const lines: Ch[][] = [];
  let start = -1;
  let end = -1;
  for (const [ws, we] of words) {
    if (start >= 0 && fits(start, we)) {
      end = we;
      continue;
    }
    if (start >= 0) lines.push(chars.slice(start, end));
    // a single word wider than the line: split by characters
    let s = ws;
    while (!fits(s, we)) {
      let e = s + 1;
      while (e < we && fits(s, e + 1)) e++;
      lines.push(chars.slice(s, e));
      s = e;
    }
    start = s;
    end = we;
  }
  if (start >= 0) lines.push(chars.slice(start, end));
  return lines;
}

export function wrapRichText(rt: RichText, o: WrapOptions): string[] {
  const all: Ch[] = rt.flatMap((s, span) => Array.from(s.text, (c) => ({ c, span })));
  const paragraphs: Ch[][] = [[]];
  for (const ch of all) {
    if (ch.c === "\n") paragraphs.push([]);
    else paragraphs[paragraphs.length - 1]!.push(ch);
  }
  let lines = paragraphs.flatMap((p) => (p.length === 0 ? [[]] : wrapParagraph(rt, p, o)));
  if (o.maxLines !== undefined && lines.length > o.maxLines) {
    lines = lines.slice(0, o.maxLines);
    let last = [...lines[lines.length - 1]!];
    const withDots = () => emit(rt, last) + ELLIPSIS;
    while (last.length > 0 && o.measure(withDots()) > o.maxWidth) last = last.slice(0, -1);
    while (last.length > 0 && last[last.length - 1]!.c === " ") last = last.slice(0, -1);
    return [...lines.slice(0, -1).map((l) => emit(rt, l)), withDots()];
  }
  return lines.map((l) => emit(rt, l));
}
