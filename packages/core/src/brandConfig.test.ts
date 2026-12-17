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

describe("brandConfig pricing (M5-D3: one centralized placeholder price)", () => {
  it("one-time placeholder price is $19 / 69 ILS, 30-day refund window, 14-day trial", async () => {
    const { brandConfig: b, formatOneTimePrice } = await import("./brandConfig.ts");
    const { TRIAL_DAYS } = await import("./trial.ts");
    expect(b.pricing).toEqual({ oneTimeUsd: 19, oneTimeIls: 69, isPlaceholder: true });
    expect(b.refundWindowDays).toBe(30);
    expect(TRIAL_DAYS).toBe(14);
    expect(formatOneTimePrice("en")).toBe("$19");
    expect(formatOneTimePrice("he")).toBe("69 ש״ח");
    expect(formatOneTimePrice("en", { ...b.pricing, oneTimeUsd: 24 })).toBe("$24");
  });
});
