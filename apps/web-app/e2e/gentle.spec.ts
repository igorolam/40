import { test, expect } from "@playwright/test";
import { addProduct, L, onboard, readStore, tab } from "./m2.helpers";

for (const locale of ["he", "en"] as const) {
  test(`@gentle-mode G2-2 not on HRT: no adherence on Today; HRT tab stays gently available (${locale})`, async ({ page }) => {
    await onboard(page, { locale, symptoms: ["fatigue"], onHrt: false });
    // 4 tabs always rendered (Founder Decision #1)
    for (const k of ["today", "hrt", "report", "vault"] as const) await expect(tab(page, locale, k)).toBeVisible();
    await expect(page.getByRole("heading", { name: L(locale, "today.hrt.title") })).toHaveCount(0);
    await expect(page.getByRole("button", { name: L(locale, "today.hrt.allTaken") })).toHaveCount(0);
    await expect(page.getByRole("radio", { name: L(locale, "adherence.taken"), exact: true })).toHaveCount(0);

    await tab(page, locale, "hrt").click();
    await expect(page.getByText(L(locale, "hrt.gentle.body"))).toBeVisible();
    await expect(page.getByRole("button", { name: L(locale, "hrt.gentle.start") })).toBeVisible();
    // logging a supplement does not switch gentle mode off and adds no adherence cards
    await page.getByRole("button", { name: L(locale, "hrt.gentle.supplement") }).click();
    await page.getByLabel(L(locale, "wizard.name")).fill("Vitamin D");
    await expect(page.getByRole("radio", { name: L(locale, "category.supplement"), exact: true })).toBeChecked();
    await page.getByRole("button", { name: L(locale, "wizard.save") }).click();
    await expect(page.getByRole("heading", { level: 2, name: "Vitamin D" })).toBeVisible();
    expect((await readStore<{ isOnHrt: boolean }>(page, "profile"))[0]!.isOnHrt).toBe(false);
    await tab(page, locale, "today").click();
    await expect(page.getByRole("radio", { name: L(locale, "adherence.taken"), exact: true })).toHaveCount(0);

    // starting HRT tracking anytime turns adherence on
    await tab(page, locale, "hrt").click();
    await page.getByRole("button", { name: L(locale, "hrt.gentle.start") }).click();
    await expect.poll(async () => (await readStore<{ isOnHrt: boolean }>(page, "profile"))[0]!.isOnHrt).toBe(true);
    await expect(page.getByRole("heading", { level: 1, name: L(locale, "wizard.title.new") })).toBeVisible();
    await page.getByRole("button", { name: L(locale, "wizard.cancel") }).click();
    await addProduct(page, locale, { preset: "Oestrogel", category: "estrogen" });
    await tab(page, locale, "today").click();
    await expect(page.getByRole("button", { name: L(locale, "today.hrt.allTaken") })).toBeVisible();
  });
}
