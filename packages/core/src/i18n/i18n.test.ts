import { describe, expect, it } from "vitest";
import { formatMessage, messages, pluralCategory, t } from "./index.ts";

describe("i18n: format & plurals", () => {
  it("he/en parity", () => expect(Object.keys(messages.he).sort()).toEqual(Object.keys(messages.en).sort()));
  it("t returns raw strings", () => expect(t("en", "boot.locale.label")).toBe("Language"));
  it("plural categories (Hebrew one/two/other)", () => {
    expect([1, 2, 3, 0, 11].map((n) => pluralCategory("he", n))).toEqual(["one", "two", "other", "other", "other"]);
    expect([1, 2, 3].map((n) => pluralCategory("en", n))).toEqual(["one", "other", "other"]);
  });
  it("formatMessage interpolates and selects plural forms", () => {
    expect(formatMessage("en", "clinical.cyclical.duration", { count: 1 })).toBe("Logged cyclical progestogen duration: 1 day");
    expect(formatMessage("en", "clinical.cyclical.duration", { count: 2 })).toBe("Logged cyclical progestogen duration: 2 days");
    expect(formatMessage("he", "clinical.cyclical.duration", { count: 1 })).toBe("משך הפרוגסטוגן המחזורי שנרשם: יום אחד");
    expect(formatMessage("he", "clinical.cyclical.duration", { count: 2 })).toBe("משך הפרוגסטוגן המחזורי שנרשם: יומיים");
    expect(formatMessage("he", "clinical.cyclical.duration", { count: 7 })).toBe("משך הפרוגסטוגן המחזורי שנרשם: 7 ימים");
    expect(formatMessage("en", "clinical.window.change.within", { days: 90 })).toBe("Within 90 days after a systemic dose or form change");
  });
  it("formatMessage refuses missing params (never renders a raw placeholder)", () => {
    expect(() => formatMessage("en", "clinical.window.change.within", {})).toThrow(/days/);
    expect(() => formatMessage("en", "clinical.cyclical.duration", {})).toThrow(/count/);
  });
  it("formatMessage with no placeholders returns the plain message", () => {
    expect(formatMessage("en", "boot.locale.label", {})).toBe("Language");
  });
});
