import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { L, onboard, readStore } from "./m2.helpers";
import { civilAdd, openReport, putRows } from "./m3.helpers";
import { openVault, setHidden } from "./m4.helpers";

const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];
async function axe(page: Page, where: string) {
  await page.evaluate(() => document.fonts.ready);
  const r = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  const bad = r.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(bad.map((v) => `${where} ${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
}
async function targets48(page: Page, where: string) {
  const small = await page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>("button, a[href], select, summary, input:not([type=radio]):not([type=checkbox]), label:has(> input[type=radio]), label:has(> input[type=checkbox])"))
      .filter((el) => el.offsetParent !== null)
      .map((el) => ({ el: (el.textContent ?? el.getAttribute("aria-label") ?? el.tagName).trim().slice(0, 30), r: el.getBoundingClientRect() }))
      .filter(({ r }) => r.height < 48 || r.width < 48)
      .map(({ el, r }) => `${el} ${Math.round(r.width)}x${Math.round(r.height)}`),
  );
  expect(small, where).toEqual([]);
}
const noOverflow = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
const noRed = async (page: Page) => {
  const reds = await page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>("body *")).flatMap((el) => {
      const cs = getComputedStyle(el);
      return [cs.color, cs.backgroundColor, cs.borderTopColor].filter((c) => {
        const m = /rgba?\((\d+), (\d+), (\d+)/.exec(c);
        return !!m && Number(m[1]) > 190 && Number(m[2]) < 90 && Number(m[3]) < 90;
      });
    }),
  );
  expect(reds).toEqual([]);
};

for (const scheme of ["light", "dark"] as const) {
  for (const locale of ["he", "en"] as const) {
    test(`@vault-a11y M4 Vault, backup reminder, unlock card and lock screen: ${scheme} / ${locale}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await onboard(page, { locale, symptoms: ["fatigue"], onHrt: false });
      // test data: trial started 20 days ago with an entry -> trial ended + backup reminder due
      const [p] = await readStore<Record<string, unknown> & { trialStartedAt: string }>(page, "profile");
      const today = await page.locator("[data-civil-date]").first().getAttribute("data-civil-date");
      await putRows(page, "profile", [{ ...p, trialStartedAt: civilAdd(today!, -20) }]);
      await putRows(page, "checkIns", [{ date: civilAdd(today!, -1), symptoms: { fatigue: 1 }, bleeding: { intensity: "none" }, adherence: [], updatedAt: new Date().toISOString() }]);
      await page.reload();
      await openVault(page, locale);
      await expect(page.getByRole("status").filter({ hasText: L(locale, "vault.reminder") })).toBeVisible();
      await page.getByText(L(locale, "vault.network.airplane.title")).click();
      await axe(page, "vault");
      await targets48(page, "vault");
      await noOverflow(page);
      await noRed(page);
      await openReport(page, locale);
      await expect(page.getByRole("region", { name: L(locale, "unlock.title") })).toBeVisible();
      await axe(page, "report-unlock");
      await targets48(page, "report-unlock");
      await noRed(page);
      await openVault(page, locale);
      await page.getByLabel(L(locale, "vault.pin.new")).fill("1234");
      await page.getByRole("button", { name: L(locale, "vault.pin.set") }).click();
      await expect(page.getByText(L(locale, "vault.pin.on"))).toBeVisible();
      await setHidden(page, true);
      await setHidden(page, false);
      await expect(page.getByRole("heading", { level: 1, name: L(locale, "lock.title") })).toBeVisible();
      await axe(page, "lock");
      await targets48(page, "lock");
      await noOverflow(page);
    });
  }
}
