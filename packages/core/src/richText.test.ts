import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { FSI, freeText, isolateLtrRuns, LRI, PDI, plainText, withBidiControls, type RichText } from "./richText.ts";

const ltrTexts = (rt: RichText) => rt.filter((s) => s.iso === "ltr").map((s) => s.text);

describe("richText: LTR isolation of tokens and numeric ranges (ADR-004 §3, M3-D7)", () => {
  it.each([
    ["סולם 0–3", ["0–3"]],
    ["ימים 15–26 של המחזור", ["15–26"]],
    ["30–90 ימים", ["30–90"]],
    ["אסטרוג'ל — 1.5 לחיצות", ["1.5"]],
    ["1/8 שפופרת", ["1/8"]],
    ["אסטרדוט 50 mcg/24h פעמיים בשבוע", ["50 mcg/24h"]],
    ["ממוצע 1.4 (n=12)", ["1.4", "n=12"]],
    ["תקופה: 18/09/2026–16/12/2026 (90 ימים)", ["18/09/2026–16/12/2026", "90"]],
    ["נלקח 86% מהימים", ["86%"]],
    ["Oestrogel 1.5 pumps", ["Oestrogel 1.5 pumps"]],
    // a numeric range is always its own isolate, also inside Latin text (preview <bdi dir="ltr">0–3</bdi>, M3-D7)
    ["scale 0–3 (0 None", ["scale", "0–3", "0 None"]],
    ["Days 15–26 of my cycle", ["Days", "15–26", "of my cycle"]],
    ["Period: 18/09/2026–16/12/2026 (90 days)", ["Period", "18/09/2026–16/12/2026", "90 days"]],
  ])("richText: %j isolates %j", (input, expected) => {
    const rt = isolateLtrRuns(input);
    expect(ltrTexts(rt)).toEqual(expected);
    expect(plainText(rt)).toBe(input);
  });
  it("richText: sentence punctuation stays outside the LTR isolate (RTL period lands on the correct side)", () => {
    expect(ltrTexts(isolateLtrRuns("המינון הוא 1.5."))).toEqual(["1.5"]);
    expect(ltrTexts(isolateLtrRuns("שאלה על mg, ועל 2:"))).toEqual(["mg", "2"]);
  });
  it("richText: parentheses are never captured inside an isolate (they mirror with the paragraph)", () => {
    for (const s of isolateLtrRuns("(n=7) (שנת לידה 1972)")) if (s.iso === "ltr") expect(s.text).not.toMatch(/[()]/);
  });
  it("richText: pure Hebrew text is one plain span; empty text is empty", () => {
    expect(isolateLtrRuns("אין דימום")).toEqual([{ text: "אין דימום" }]);
    expect(isolateLtrRuns("")).toEqual([]);
  });
  it("richText: property — round-trips and leaves no Latin letter or digit outside an LTR isolate", () => {
    const alphabet = fc.constantFrom(..."אבג דה 0123456789 abcXYZ ./:=%+–-'(),·".split(""));
    fc.assert(
      fc.property(fc.array(alphabet, { maxLength: 60 }).map((a) => a.join("")), (s) => {
        const rt = isolateLtrRuns(s);
        expect(plainText(rt)).toBe(s);
        for (const span of rt) {
          if (span.iso !== "ltr") expect(span.text).not.toMatch(/[A-Za-z0-9]/);
          else {
            expect(span.text).toMatch(/^[A-Za-z0-9]/);
            expect(span.text).toMatch(/[A-Za-z0-9%]$/);
          }
        }
      }),
    );
  });
  it("richText: free text is isolated as first-strong (dir=auto); empty free text is empty", () => {
    expect(freeText("שאלה about HRT")).toEqual([{ text: "שאלה about HRT", iso: "auto" }]);
    expect(freeText("")).toEqual([]);
  });
  it("richText: withBidiControls wraps LTR spans in LRI…PDI and free text in FSI…PDI", () => {
    expect([LRI, FSI, PDI]).toEqual(["\u2066", "\u2068", "\u2069"]);
    expect(withBidiControls([{ text: "סולם " }, { text: "0–3", iso: "ltr" }, { text: " · " }, { text: "Oestrogel", iso: "auto" }])).toBe(
      `סולם ${LRI}0–3${PDI} · ${FSI}Oestrogel${PDI}`,
    );
  });
  it("richText: user text cannot inject bidi controls (stripped before isolation)", () => {
    expect(freeText("a\u202Eb\u2066c\u200Fd")).toEqual([{ text: "abcd", iso: "auto" }]);
    expect(plainText(isolateLtrRuns("x\u2067y"))).toBe("xy");
  });
});
