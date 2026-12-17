import { test, expect } from "@playwright/test";
import { addProduct, L, onboard, readStore, SYMPTOM, tab, todayKey } from "./m2.helpers";

test("@offline G2-4 full flow persists after reload with setOffline(true)", async ({ page, context }) => {
  await onboard(page, { locale: "he", symptoms: ["hot_flushes"], onHrt: true });
  await page.evaluate(() => navigator.serviceWorker.ready);
  await tab(page, "he", "hrt").click();
  await addProduct(page, "he", { preset: "אסטרוג'ל", category: "estrogen", increments: 1 });
  await tab(page, "he", "today").click();
  const key = await todayKey(page);
  await page.getByRole("group", { name: SYMPTOM.hot_flushes!.he, exact: true }).getByRole("radio", { name: L("he", "clinical.severity.2"), exact: true }).click();
  await page.getByRole("button", { name: L("he", "today.hrt.allTaken") }).click();
  await expect.poll(async () => (await readStore<{ date: string }>(page, "checkIns")).map((c) => c.date)).toEqual([key]);

  await page.reload(); // controlled by the SW from here on
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: L("he", "today.title") })).toBeVisible();
  await expect(page.getByRole("group", { name: SYMPTOM.hot_flushes!.he, exact: true }).getByRole("radio", { name: L("he", "clinical.severity.2"), exact: true })).toBeChecked();
  await expect(page.getByRole("radio", { name: L("he", "adherence.taken"), exact: true })).toBeChecked();
  await tab(page, "he", "hrt").click();
  await expect(page.getByRole("heading", { level: 2, name: "אסטרוג'ל" })).toBeVisible();
  // offline edits still commit
  await tab(page, "he", "today").click();
  await page.getByRole("group", { name: SYMPTOM.hot_flushes!.he, exact: true }).getByRole("radio", { name: L("he", "clinical.severity.3"), exact: true }).click();
  await expect.poll(async () => (await readStore<{ symptoms: Record<string, number> }>(page, "checkIns"))[0]?.symptoms.hot_flushes).toBe(3);
  await context.setOffline(false);
});
