import { describe, expect, it } from "vitest";
import { FSI, LRI, PDI, type RichText } from "@app/core";
import { stripBidiControls } from "./bidiLine.ts";
import { wrapRichText } from "./wrap.ts";

/** Monospace measure: 1 unit per visible character (bidi controls are zero-width). */
const measure = (s: string) => Array.from(stripBidiControls(s)).length;

function balanced(line: string): boolean {
  let depth = 0;
  for (const ch of line) {
    if (ch === LRI || ch === FSI) depth++;
    if (ch === PDI) depth--;
    if (depth < 0) return false;
  }
  return depth === 0;
}

describe("pdf wrap: logical-order line breaking with balanced isolates", () => {
  const rt: RichText = [{ text: "אחת שתיים " }, { text: "50 mcg/24h", iso: "ltr" }, { text: " שלוש ארבע " }, { text: "free text that is long", iso: "auto" }];
  it("pdf wrap: no line exceeds the width; every line has balanced isolates; text is preserved", () => {
    const lines = wrapRichText(rt, { measure, maxWidth: 12 });
    expect(lines.length).toBeGreaterThan(3);
    for (const l of lines) {
      expect(measure(l)).toBeLessThanOrEqual(12);
      expect(balanced(l)).toBe(true);
    }
    expect(lines.map(stripBidiControls).join(" ")).toBe("אחת שתיים 50 mcg/24h שלוש ארבע free text that is long");
  });
  it("pdf wrap: an isolate broken across lines is closed at the line end and reopened on the next line", () => {
    const lines = wrapRichText([{ text: "free text that is long", iso: "auto" }], { measure, maxWidth: 10 });
    expect(lines).toEqual([`${FSI}free text${PDI}`, `${FSI}that is${PDI}`, `${FSI}long${PDI}`]);
  });
  it("pdf wrap: adjacent spans without a space stay in one word ('(' + isolate + ')')", () => {
    expect(wrapRichText([{ text: "(" }, { text: "n=12", iso: "ltr" }, { text: ")" }], { measure, maxWidth: 40 })).toEqual([`(${LRI}n=12${PDI})`]);
  });
  it("pdf wrap: hard line breaks are kept; a word wider than the line is split by characters", () => {
    expect(wrapRichText([{ text: "a\nb" }], { measure, maxWidth: 40 })).toEqual(["a", "b"]);
    expect(wrapRichText([{ text: "abcdefghij" }], { measure, maxWidth: 4 })).toEqual(["abcd", "efgh", "ij"]);
  });
  it("pdf wrap: maxLines truncates deterministically with an ellipsis that still fits", () => {
    const lines = wrapRichText([{ text: "one two three four five six seven" }], { measure, maxWidth: 9, maxLines: 2 });
    expect(lines).toHaveLength(2);
    expect(lines[1]!.endsWith("…")).toBe(true);
    expect(measure(lines[1]!)).toBeLessThanOrEqual(9);
  });
});
