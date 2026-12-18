import { describe, expect, it } from "vitest";
import { FSI, LRI, PDI } from "@app/core";
import { paragraphDirection, stripBidiControls, toVisual } from "./bidiLine.ts";

describe("pdf bidi: UAX#9 line reordering (ADR-004 §2, spike findings 2-3)", () => {
  it("pdf bidi: brackets in RTL runs are mirrored (getMirroredCharactersMap gets the raw levels array)", () => {
    // logical "(90 ימים)" -> drawn left-to-right as "(םימי 90)"; the unmirrored bug drew ")םימי 90(".
    expect(toVisual("(90 ימים)", "rtl")).toBe("(םימי 90)");
  });
  it("pdf bidi: an LRI…PDI-isolated dose token never glues to a following number; controls are stripped", () => {
    expect(toVisual(`מינון ${LRI}50 mcg/24h${PDI} 2`, "rtl")).toBe("2 50 mcg/24h ןונימ");
    // without isolation UAX#9 glues the trailing "2" onto the unit (the hazard the isolates exist for)
    const bare = toVisual("מינון 50 mcg/24h 2", "rtl");
    expect(bare).toContain("mcg/24h 2");
    expect(bare).not.toBe("2 50 mcg/24h ןונימ");
  });
  it("pdf bidi: an isolated numeric range keeps left-to-right order in RTL (M3-D7: never 3–0)", () => {
    expect(toVisual(`סולם ${LRI}0–3${PDI}`, "rtl")).toBe("0–3 םלוס");
  });
  it("pdf bidi: combining marks (niqqud) stay attached after their base letter when a run is reversed", () => {
    const shalom = "\u05E9\u05B8\u05C1\u05DC\u05D5\u05B9\u05DD"; // shin+qamats+shin-dot, lamed, vav+holam, final mem
    expect(toVisual(shalom, "rtl")).toBe("\u05DD" + "\u05D5\u05B9" + "\u05DC" + "\u05E9\u05B8\u05C1");
  });
  it("pdf bidi: Hebrew inside an LTR line is reversed in place; free text in FSI resolves its own direction", () => {
    expect(toVisual("Name אסטרוג'ל tube", "ltr")).toBe("Name ל'גורטסא tube");
    expect(toVisual(`שאלה: ${FSI}is it OK?${PDI}`, "rtl")).toBe("is it OK? :הלאש");
  });
  it("pdf bidi: paragraph direction follows the first strong character (dir=auto), with a fallback", () => {
    expect(paragraphDirection("FSH 48, ויטמין", "rtl")).toBe("ltr");
    expect(paragraphDirection("ויטמין D", "ltr")).toBe("rtl");
    expect(paragraphDirection("123 —", "rtl")).toBe("rtl");
    expect(paragraphDirection("123 —", "ltr")).toBe("ltr");
  });
  it("pdf bidi: stripBidiControls removes every explicit directional formatting character", () => {
    expect(stripBidiControls("a\u2066b\u2067c\u2068d\u2069e\u202Af\u202Bg\u202Ch\u202Di\u202Ej\u200Ek\u200Fl\u061Cm")).toBe("abcdefghijklm");
  });
});
