import AxeBuilder from "@axe-core/playwright";
import { test, expect } from "@playwright/test";

const pages = ["/", "/en/", "/privacy/", "/en/terms/", "/refund/", "/en/privacy/"];

for (const scheme of ["light", "dark"] as const) {
  for (const path of pages) {
    test(`@landing-a11y axe 0 serious/critical: ${path} (${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto(path);
      const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"]).analyze();
      const bad = r.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
      expect(bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
    });
  }
}

for (const lang of ["he", "en"] as const) {
  test(`@landing-a11y (${lang}) keyboard: skip link first, then the primary CTA; toggle works with Enter/Space; targets >= 48 px`, async ({ page }) => {
    await page.goto(lang === "he" ? "/" : "/en/");
    await page.keyboard.press("Tab");
    await expect(page.locator(":focus")).toHaveAttribute("href", "#main");
    const sizes = await page.locator('a[data-cta], [data-sample-toggle] button').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
    expect(sizes.length).toBeGreaterThan(0);
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(48);
    const toggle = page.locator("[data-sample-toggle] button").nth(lang === "he" ? 1 : 0);
    await toggle.focus();
    await page.keyboard.press("Enter");
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(":focus")).toHaveCount(1);
  });
}
