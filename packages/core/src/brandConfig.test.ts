import { describe, expect, it } from "vitest";
import { brandConfig, hasPlaceholderBrand } from "./brandConfig.ts";
import { messages } from "./i18n/index.ts";

describe("brandConfig", () => {
  it("is a placeholder until the founder wires the real brand", () => {
    expect(brandConfig.isPlaceholder).toBe(true);
    expect(hasPlaceholderBrand()).toBe(true);
  });
  it("detects placeholder origins even when the flag is flipped", () => {
    expect(hasPlaceholderBrand({ ...brandConfig, isPlaceholder: false })).toBe(true);
    expect(
      hasPlaceholderBrand({
        ...brandConfig,
        isPlaceholder: false,
        appOrigin: "https://a.test",
        landingOrigin: "https://b.test",
        supportEmail: "s@b.test",
      }),
    ).toBe(false);
  });
});

describe("i18n parity", () => {
  it("he and en define identical keys", () => {
    expect(Object.keys(messages.he).sort()).toEqual(Object.keys(messages.en).sort());
  });
});
