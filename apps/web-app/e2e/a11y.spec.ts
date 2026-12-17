import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { addProduct, L, onboard, readStore, SYMPTOM, tab } from "./m2.helpers";

const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];
async function axe(page: Page, where: string) {
  await page.evaluate(() => document.fonts.ready);
  const r = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  const bad = r.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(bad.map((v) => `${where} ${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
}
async function targets48(page: Page, where: string) {
  const small = await page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>("button, a[href], select, input:not([type=radio]):not([type=checkbox]), label:has(> input[type=radio]), label:has(> input[type=checkbox])"))
      .filter((el) => el.offsetParent !== null)
      .map((el) => ({ el: (el.textContent ?? el.getAttribute("aria-label") ?? el.tagName).trim().slice(0, 30), r: el.getBoundingClientRect() }))
      .filter(({ r }) => r.height < 48 || r.width < 48)
      .map(({ el, r }) => `${el} ${Math.round(r.width)}x${Math.round(r.height)}`),
  );
  expect(small, where).toEqual([]);
}
async function noOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
}

for (const scheme of ["light", "dark"] as const) {
  for (const locale of ["he", "en"] as const) {
    test(`@a11y G2-7 every M2 screen: ${scheme} / ${locale}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto("/");
      await page.getByRole("button", { name: locale === "he" ? "עברית" : "English" }).click();
      await axe(page, "welcome");
      await page.getByRole("button", { name: L(locale, "onboarding.welcome.start") }).click();
      await axe(page, "onboarding-symptoms");
      await targets48(page, "onboarding-symptoms");
      await page.getByRole("checkbox", { name: SYMPTOM.fatigue![locale], exact: true }).check();
      await page.getByRole("button", { name: L(locale, "onboarding.continue") }).click();
      await axe(page, "onboarding-hrt");
      await page.getByRole("radio", { name: L(locale, "onboarding.hrt.yes") }).check();
      await page.getByRole("button", { name: L(locale, "onboarding.continue") }).click();
      await axe(page, "onboarding-about");
      await page.getByRole("button", { name: L(locale, "onboarding.finish") }).click();
      await axe(page, "today");
      await targets48(page, "today");
      await noOverflow(page);
      await tab(page, locale, "hrt").click();
      await axe(page, "hrt");
      await page.getByRole("button", { name: L(locale, "hrt.add") }).click();
      await axe(page, "wizard");
      await targets48(page, "wizard");
      await noOverflow(page);
      await page.getByRole("button", { name: L(locale, "wizard.cancel") }).click();
      await addProduct(page, locale, { preset: "Evorel", category: "estrogen", schedule: "twice_weekly", amount: "50" });
      await axe(page, "hrt-with-item");
      await targets48(page, "hrt-with-item");
      await tab(page, locale, "today").click();
      await axe(page, "today-with-hrt");
      await tab(page, locale, "report").click();
      await axe(page, "report");
      await tab(page, locale, "vault").click();
      await axe(page, "vault");
      await targets48(page, "vault");
      // bottom nav: 4 tabs, 48px, current page marked
      const nav = page.getByRole("navigation", { name: L(locale, "nav.label") });
      await expect(nav.getByRole("button")).toHaveCount(4);
      await expect(nav.getByRole("button", { name: L(locale, "nav.vault") })).toHaveAttribute("aria-current", "page");
      await noOverflow(page);
    });
  }
}

test("@a11y G2-7 keyboard-only: onboarding, check-in and adding a product without a pointer", async ({ page }) => {
  await page.goto("/");
  const press = (k: string) => page.keyboard.press(k);
  /** Tabs forward until the focused element has the accessible name/label, then returns. */
  async function focusByName(name: string, max = 80) {
    for (let i = 0; i < max; i++) {
      await press("Tab");
      const n = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        if (!el) return "";
        const lab = (el as HTMLInputElement).labels?.[0]?.textContent ?? "";
        return `${el.getAttribute("aria-label") ?? ""}|${lab}|${el.textContent ?? ""}`;
      });
      if (n.split("|").some((s) => s.trim() === name)) return;
    }
    throw new Error(`could not reach "${name}" with Tab`);
  }
  await focusByName("English");
  await press("Enter");
  await focusByName(L("en", "onboarding.welcome.start"));
  await press("Enter");
  await focusByName(SYMPTOM.fatigue!.en);
  await press("Space");
  await focusByName(L("en", "onboarding.continue"));
  await press("Enter");
  await focusByName(L("en", "onboarding.hrt.yes"));
  await press("Space");
  await focusByName(L("en", "onboarding.continue"));
  await press("Enter");
  await focusByName(L("en", "onboarding.finish"));
  await press("Enter");
  await expect(page.getByRole("heading", { level: 1, name: L("en", "today.title") })).toBeVisible();
  // severity radios: focus the group's first radio, arrow to "Moderate"
  await focusByName(L("en", "clinical.severity.0"));
  await press("ArrowRight");
  await press("ArrowRight");
  await expect(page.getByRole("group", { name: SYMPTOM.fatigue!.en, exact: true }).getByRole("radio", { name: "Moderate", exact: true })).toBeChecked();
  await expect.poll(async () => (await readStore<{ symptoms: Record<string, number> }>(page, "checkIns"))[0]?.symptoms.fatigue).toBe(2);
  // add a product with keyboard only
  await focusByName(L("en", "nav.hrt"));
  await press("Enter");
  await focusByName(L("en", "hrt.add"));
  await press("Enter");
  await focusByName("Oestrogel");
  await press("Enter");
  await focusByName(L("en", "category.estrogen"));
  await press("Space");
  await focusByName(L("en", "wizard.save"));
  await press("Enter");
  await expect(page.getByRole("heading", { level: 2, name: "Oestrogel" })).toBeVisible();
  expect(await readStore(page, "doseEvents")).toHaveLength(1);
  // focus is never lost to <body> after a screen change
  expect(await page.evaluate(() => document.activeElement !== document.body)).toBe(true);
});

test("@a11y G2-7 regression: Today keeps ONE <h1> across the async check-in load, so keyboard focus is never pulled back", async ({ page }) => {
  // Root cause of the M2..M5 G2-7 flake: a loading-state <h1> was replaced by a new one after IndexedDB answered, and
  // the new ScreenTitle's focus effect moved focus away from the control the keyboard user had just reached.
  await page.addInitScript(() => {
    const w = window as unknown as { __h1Added: number };
    w.__h1Added = 0;
    new MutationObserver((recs) => {
      for (const r of recs) for (const n of r.addedNodes) if (n instanceof HTMLElement) w.__h1Added += (n.matches("h1") ? 1 : 0) + n.querySelectorAll("h1").length;
    }).observe(document, { childList: true, subtree: true });
  });
  await onboard(page, { locale: "en", symptoms: ["fatigue"], onHrt: false });
  const before = await page.evaluate(() => (window as unknown as { __h1Added: number }).__h1Added);
  await page.reload(); // Today mounts directly: loading state -> loaded state
  await expect(page.getByRole("radio", { name: "Moderate", exact: true })).toBeVisible();
  await page.waitForTimeout(300);
  const added = await page.evaluate(() => (window as unknown as { __h1Added: number }).__h1Added);
  expect(before).toBeGreaterThan(0);
  expect(added).toBe(1);
});
