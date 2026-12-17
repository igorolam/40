import { describe, expect, it } from "vitest";
import { auditCopy, brandConfig } from "@app/core";
import he from "./i18n/he.json";
import en from "./i18n/en.json";
import { copyFor, fill, PAGES, pageMeta, routeFor, allStrings } from "./content.ts";

const keysOf = (o: unknown, prefix = ""): string[] =>
  o !== null && typeof o === "object"
    ? Object.entries(o as Record<string, unknown>).flatMap(([k, v]) => keysOf(v, Array.isArray(o) ? `${prefix}[]` : `${prefix}.${k}`))
    : [prefix];

describe("landing copy (M5-D3): copy-audit, parity, identity-first phrases", () => {
  it("copy: he and en have the same structure (keys and list lengths)", () => {
    expect(keysOf(he).sort()).toEqual(keysOf(en).sort());
    expect(he.faq.items).toHaveLength(en.faq.items.length);
    expect(he.privacy.rows).toHaveLength(en.privacy.rows.length);
  });
  it.each(["he", "en"] as const)("copy: every %s string (filled) passes the copy audit with zero findings", (l) => {
    const findings = allStrings(l).flatMap((s) => auditCopy(s, l).map((f) => `${f.term} in: ${s}`));
    expect(findings).toEqual([]);
  });
  it("copy: identity & clarity first (VOICE_OF_CUSTOMER §1)", () => {
    expect(he.hero.title).toBe("להרגיש שוב כמו עצמך");
    expect(he.hero.lead.startsWith("את לא מדמיינת")).toBe(true);
    expect(he.sample.lead).toBe("תגיעי לתור אצל הרופאה רגועה, ברורה ועם כל הנתונים בדף אחד.");
    expect(he.sample.title).toBe("תמונה ברורה לרופאה");
    expect(en.hero.title).toBe("Feel like yourself again");
    expect(en.hero.lead.startsWith("It's not all in your head.")).toBe(true);
    expect(en.sample.title).toBe("A clear picture for your doctor");
  });
  it("copy: exactly 5 objection-handling FAQs per language", () => {
    expect(copyFor("he").faq.items).toHaveLength(5);
    expect(copyFor("en").faq.items).toHaveLength(5);
  });
  it("copy: no unfilled {placeholders} remain after filling", () => {
    for (const l of ["he", "en"] as const) for (const s of allStrings(l)) expect(s, s).not.toMatch(/\{\w+\}/);
  });
  it("copy: fill() replaces known params and refuses unknown ones", () => {
    expect(fill("a {x} b", { x: 1 })).toBe("a 1 b");
    expect(() => fill("a {y}", { x: 1 })).toThrow(/y/);
  });
  it("copy: price, trial and refund come from brandConfig (single source)", () => {
    const strings = allStrings("en").join("\n");
    expect(strings).toContain(`$${brandConfig.pricing.oneTimeUsd} one-time payment`);
    expect(strings).toContain(`${brandConfig.refundWindowDays} days`);
    expect(allStrings("he").join("\n")).toContain(`${brandConfig.pricing.oneTimeIls} ש״ח`);
  });
});

describe("landing SEO + legal (M5-D3)", () => {
  it.each(["he", "en"] as const)("seo: every %s page title <= 60 chars and meta description <= 155 chars", (l) => {
    for (const p of PAGES) {
      const m = pageMeta(l, p);
      expect(m.title.length, m.title).toBeLessThanOrEqual(60);
      expect(m.title.length).toBeGreaterThan(10);
      expect(m.description.length, m.description).toBeLessThanOrEqual(155);
      expect(m.description.length).toBeGreaterThan(50);
    }
  });
  it("routes: Hebrew at the root, English under /en/, legal pages as folders", () => {
    expect(PAGES).toEqual(["home", "privacy", "terms", "refund"]);
    expect(routeFor("he", "home")).toBe("/");
    expect(routeFor("en", "home")).toBe("/en/");
    expect(routeFor("he", "privacy")).toBe("/privacy/");
    expect(routeFor("en", "refund")).toBe("/en/refund/");
  });
  it.each(["he", "en"] as const)("legal (%s): terms state 18+ and non-diagnostic; refund states 30 days and non-revocable offline license", (l) => {
    const c = copyFor(l);
    const terms = c.legal.terms.sections.flatMap((s) => [s.h, ...s.p]).join(" ");
    const refund = c.legal.refund.sections.flatMap((s) => [s.h, ...s.p]).join(" ");
    expect(terms).toContain("18");
    expect(terms).toMatch(l === "en" ? /does not diagnose/ : /לא מאבחנת/);
    expect(refund).toContain("30");
    expect(refund).toMatch(l === "en" ? /cannot be revoked remotely/ : /אי אפשר לבטל אותו מרחוק/);
    const privacy = c.legal.privacy.sections.flatMap((s) => [s.h, ...s.p]).join(" ");
    expect(privacy).toMatch(l === "en" ? /do not store your email/ : /לא שומרים את כתובת המייל/);
  });
});

describe("landing copy: numbers that the e2e compares verbatim stay in sync with brandConfig", () => {
  it("refund-window literals in titles equal brandConfig.refundWindowDays", () => {
    for (const l of ["he", "en"] as const) {
      const c = copyFor(l);
      for (const s of [c.legal.refund.title, c.meta.refund.title]) expect(s.match(/\d+/)?.[0], s).toBe(String(brandConfig.refundWindowDays));
    }
  });
});
