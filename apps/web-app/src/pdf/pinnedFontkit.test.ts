import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import fontkit from "@pdf-lib/fontkit";
import { describe, expect, it } from "vitest";
import { ltrPinnedFontkit } from "./pinnedFontkit.ts";

const font = readFileSync(fileURLToPath(new URL("../../../../assets/fonts/heebo/Heebo-Regular-subset.ttf", import.meta.url)));
const cps = (s: string) => Array.from(s).map((c) => c.codePointAt(0)!);

describe("pdf fontkit pin (ADR-004 §2, spike finding 1)", () => {
  it("pdf fontkit: stock fontkit auto-reverses Hebrew (why the pin exists)", () => {
    const f = fontkit.create(font);
    const run = f.layout("אבג");
    expect(run.glyphs.flatMap((g) => g.codePoints)).toEqual(cps("גבא"));
  });
  it("pdf fontkit: the pinned object lays out visual-order text as given (no double reversal)", () => {
    const f = ltrPinnedFontkit(fontkit).create(font);
    expect(f.layout("אבג").glyphs.flatMap((g) => g.codePoints)).toEqual(cps("אבג"));
    expect(f.layout("ab 12").glyphs.flatMap((g) => g.codePoints)).toEqual(cps("ab 12"));
  });
});
