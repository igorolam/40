import { test, expect, type Locator } from "@playwright/test";
import { addProduct, expectCalm, L, onboard, readStore, SYMPTOM, tab, todayKey } from "./m2.helpers";

type CheckIn = { date: string; symptoms: Record<string, number>; nightWakingsCount?: number; bleeding: { intensity: string }; adherence: { regimenItemId: string; status: string }[] };

for (const locale of ["he", "en"] as const) {
  test.describe(`@checkin G2-1 typical check-in in <= 5 taps (${locale}, 390x844)`, () => {
    test(`5-tap check-in auto-saves to real IndexedDB (${locale})`, async ({ page }) => {
      const ids = ["hot_flushes", "broken_sleep", "brain_fog"];
      await onboard(page, { locale, symptoms: ids, onHrt: true, hasUterus: "yes" });
      await tab(page, locale, "hrt").click();
      await addProduct(page, locale, { preset: "Oestrogel", category: "estrogen", increments: 1 });
      // Opening the app lands on Today: setup is not counted, only the check-in itself.
      await page.reload();
      await expect(page.getByRole("heading", { level: 1, name: L(locale, "today.title") })).toBeVisible();
      const key = await todayKey(page);

      let taps = 0;
      const tap = async (l: Locator) => {
        taps++;
        await l.click();
      };
      const sev = (id: string, k: string) => page.getByRole("group", { name: SYMPTOM[id]![locale], exact: true }).getByRole("radio", { name: L(locale, k), exact: true });
      await tap(sev("hot_flushes", "clinical.severity.2"));
      await tap(sev("broken_sleep", "clinical.severity.3"));
      await tap(sev("brain_fog", "clinical.severity.1"));
      await tap(page.getByRole("button", { name: L(locale, "today.night.more") }));
      await tap(page.getByRole("button", { name: L(locale, "today.hrt.allTaken") }));
      expect(taps).toBeLessThanOrEqual(5);

      await expect(page.getByRole("status").filter({ hasText: L(locale, "today.saved") })).toBeVisible();
      await expect
        .poll(async () => (await readStore<CheckIn>(page, "checkIns")).find((c) => c.date === key))
        .toMatchObject({
          date: key,
          symptoms: { hot_flushes: 2, broken_sleep: 3, brain_fog: 1 },
          nightWakingsCount: 1,
          bleeding: { intensity: "none" },
          adherence: [{ status: "taken" }],
        });
      const items = await readStore<{ id: string }>(page, "regimenItems");
      expect((await readStore<CheckIn>(page, "checkIns"))[0]!.adherence[0]!.regimenItemId).toBe(items[0]!.id);
      // the explicit, visible bleeding default is "No bleeding"
      await expect(page.getByRole("group", { name: L(locale, "today.bleeding.legend") }).getByRole("radio", { name: L(locale, "today.bleeding.none") })).toBeChecked();
      await expectCalm(page);
      // values are restored after a reload
      await page.reload();
      await expect(sev("broken_sleep", "clinical.severity.3")).toBeChecked();
    });
  });
}

test.describe("@checkin per-day add-on symptom and details", () => {
  test("add an untracked symptom for today only; bleeding details; note with dir=auto", async ({ page }) => {
    await onboard(page, { locale: "en", symptoms: ["fatigue"], onHrt: false });
    const key = await todayKey(page);
    await page.getByLabel(L("en", "today.addSymptom")).selectOption("headaches");
    await page.getByRole("group", { name: SYMPTOM.headaches!.en, exact: true }).getByRole("radio", { name: "Moderate", exact: true }).click();
    const bleeding = page.getByRole("group", { name: L("en", "today.bleeding.legend") });
    await bleeding.getByRole("radio", { name: L("en", "today.bleeding.spotting") }).click();
    await page.getByRole("checkbox", { name: L("en", "today.bleeding.clots") }).check();
    const note = page.getByLabel(L("en", "today.note"));
    await expect(note).toHaveAttribute("dir", "auto");
    await note.fill("<img src=x onerror=alert(1)> שלום");
    await expect
      .poll(async () => (await readStore<CheckIn & { freeNote?: string; bleeding: { clots?: boolean } }>(page, "checkIns")).find((c) => c.date === key))
      .toMatchObject({ symptoms: { headaches: 2 }, bleeding: { intensity: "spotting", clots: true }, freeNote: "<img src=x onerror=alert(1)> שלום" });
    // tracked symptoms are unchanged (add-on is per day)
    const profile = (await readStore<{ trackedSymptomIds: string[] }>(page, "profile"))[0]!;
    expect(profile.trackedSymptomIds).toEqual(["fatigue"]);
    await expect(page.locator("img")).toHaveCount(0);
  });
});
