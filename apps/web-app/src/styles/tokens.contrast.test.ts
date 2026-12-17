import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("./tokens.css", import.meta.url), "utf8");

function vars(block: string): Record<string, string> {
  return Object.fromEntries([...block.matchAll(/--([a-z-]+):\s*(#[0-9A-Fa-f]{6})/g)].map((m) => [m[1]!, m[2]!]));
}
const darkStart = css.indexOf("prefers-color-scheme: dark");
const light = vars(css.slice(0, darkStart));
const dark = { ...light, ...vars(css.slice(darkStart)) };

function lum(hex: string): number {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
}
export function ratio(a: string, b: string): number {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const TEXT_PAIRS: Array<[string, string]> = [
  ["text", "surface"], ["text", "surface-raised"],
  ["text-muted", "surface"], ["text-muted", "surface-raised"],
  ["accent", "surface"], ["accent", "surface-raised"],
  ["clay", "surface"], ["clay", "surface-raised"],
  ["on-accent-strong", "accent-strong"],
];

describe.each([["light", light], ["dark", dark]] as const)("%s tokens", (_name, t) => {
  it("defines every token", () => {
    for (const k of ["surface", "surface-raised", "text", "text-muted", "accent", "accent-strong", "on-accent-strong", "clay", "border-input", "border-decor"]) {
      expect(t[k], k).toMatch(/^#[0-9A-Fa-f]{6}$/);
    }
  });
  it.each(TEXT_PAIRS)("%s on %s >= 4.5:1", (fg, bg) => {
    expect(ratio(t[fg]!, t[bg]!)).toBeGreaterThanOrEqual(4.5);
  });
  it.each([["border-input", "surface"], ["border-input", "surface-raised"]] as const)("non-text %s on %s >= 3:1", (fg, bg) => {
    expect(ratio(t[fg]!, t[bg]!)).toBeGreaterThanOrEqual(3);
  });
});

describe("founder-approved dark values (FD-1)", () => {
  it("uses #8FB09E accent and a clay text token >= 4.5:1 on #171918 and #202321", () => {
    expect(dark["accent"]).toBe("#8FB09E");
    expect(dark["surface"]).toBe("#171918");
    expect(dark["surface-raised"]).toBe("#202321");
    expect(ratio(dark["clay"]!, "#171918")).toBeGreaterThanOrEqual(4.5);
    expect(ratio(dark["clay"]!, "#202321")).toBeGreaterThanOrEqual(4.5);
  });
  it("documented light Calm Sage / Warm Clay values are unchanged", () => {
    expect(light["accent"]).toBe("#4F6D5D");
    expect(light["clay"]).toBe("#9E4A38");
  });
});
