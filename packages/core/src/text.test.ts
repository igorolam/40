import { describe, expect, it } from "vitest";
import { countGraphemes, FREE_NOTE_MAX_GRAPHEMES, isWithinGraphemeLimit } from "./text.ts";

const FAMILY = "👩‍👩‍👧‍👦"; // 1 grapheme, 11 UTF-16 code units
const FLAG = "🇮🇱"; // 1 grapheme, 4 code units
const NIQQUD = "שָׁ"; // shin + qamats + shin dot: 1 grapheme, 3 code points
const THUMB = "👍🏽"; // emoji + skin tone modifier: 1 grapheme

describe("grapheme: freeNote limit via Intl.Segmenter", () => {
  it("grapheme: counts clusters, not code units", () => {
    expect(countGraphemes("")).toBe(0);
    expect(countGraphemes("abc")).toBe(3);
    expect(countGraphemes(FAMILY)).toBe(1);
    expect(FAMILY.length).toBe(11);
    expect(countGraphemes(FLAG)).toBe(1);
    expect(countGraphemes(NIQQUD)).toBe(1);
    expect(countGraphemes(THUMB)).toBe(1);
    expect(countGraphemes("שָׁלוֹם")).toBe(4);
    expect(countGraphemes("e\u0301")).toBe(1);
  });
  it("grapheme: limit is 280", () => expect(FREE_NOTE_MAX_GRAPHEMES).toBe(280));
  it.each([
    ["emoji ZWJ families", FAMILY],
    ["flags", FLAG],
    ["Hebrew with niqqud", NIQQUD],
    ["skin-tone emoji", THUMB],
    ["ASCII", "a"],
  ])("grapheme: 280 clusters of %s accepted, 281 rejected", (_label, unit) => {
    const ok = unit.repeat(280);
    const tooLong = unit.repeat(281);
    expect(countGraphemes(ok)).toBe(280);
    expect(isWithinGraphemeLimit(ok)).toBe(true);
    expect(isWithinGraphemeLimit(tooLong)).toBe(false);
  });
  it("grapheme: mixed content at the boundary", () => {
    const mixed = (FAMILY + NIQQUD + "x" + FLAG).repeat(70); // 4 * 70 = 280
    expect(isWithinGraphemeLimit(mixed)).toBe(true);
    expect(isWithinGraphemeLimit(mixed + THUMB)).toBe(false);
    expect(mixed.length).toBeGreaterThan(280);
  });
  it("grapheme: custom limit", () => {
    expect(isWithinGraphemeLimit("abc", 3)).toBe(true);
    expect(isWithinGraphemeLimit("abcd", 3)).toBe(false);
  });
});
