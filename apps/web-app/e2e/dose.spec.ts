import { test, expect } from "@playwright/test";
import { addProduct, L, onboard, readStore, tab } from "./m2.helpers";

type Ev = { id: string; regimenItemId: string; changeType: string; effectiveDate: string; createdAt: string; voidsEventId?: string; correctsEventId?: string;
  snapshot?: { doseNumerator: number; doseDenominator: number; doseUnit: string; form: string; route: string; scheduleType: string } };
type Item = { id: string; brandOrName: string; category: string; patchDays?: number[]; cyclicalMode?: string; cyclicalStartDay?: number; cyclicalDurationDays?: number };

test.describe("@dose-wizard G2-3 regimen + dose-change wizard", () => {
  test("presets prefill name/form only; exact 3/2 pumps; change appends one event and leaves history intact", async ({ page }) => {
    await onboard(page, { locale: "en", symptoms: ["fatigue"], onHrt: true });
    await tab(page, "en", "hrt").click();
    await page.getByRole("button", { name: L("en", "hrt.add") }).click();
    // FD-5: contraception presets are not offered in the regimen wizard
    for (const c of ["יאז", "גנרה", "נוברינג", "מירנה"]) await expect(page.getByRole("button", { name: c, exact: true })).toHaveCount(0);
    await page.getByRole("button", { name: "Oestrogel", exact: true }).click();
    await expect(page.getByLabel(L("en", "wizard.name"))).toHaveValue("Oestrogel");
    await expect(page.getByLabel(L("en", "wizard.form"))).toHaveValue("gel");
    // category is never prefilled by a preset
    for (const c of ["estrogen", "progestogen", "testosterone", "local_vaginal", "non_hormonal", "supplement", "other"]) {
      await expect(page.getByRole("radio", { name: L("en", `category.${c}`), exact: true })).not.toBeChecked();
    }
    // saving without a category is refused calmly
    await page.getByRole("button", { name: L("en", "wizard.save") }).click();
    await expect(page.getByText(L("en", "wizard.error.category"))).toBeVisible();
    await page.getByRole("button", { name: L("en", "wizard.cancel") }).click();

    await addProduct(page, "en", { preset: "Oestrogel", category: "estrogen", increments: 1 });
    const card = page.getByRole("article").filter({ has: page.getByRole("heading", { name: "Oestrogel" }) });
    await expect(card.locator('bdi[dir="ltr"]').filter({ hasText: "1.5" })).toBeVisible();
    await expect(card).toContainText("1.5 pumps");

    const before = await readStore<Ev>(page, "doseEvents");
    expect(before).toHaveLength(1);
    expect(before[0]).toMatchObject({ changeType: "initiated", snapshot: { doseNumerator: 3, doseDenominator: 2, doseUnit: "pump", form: "gel", route: "transdermal", scheduleType: "daily" } });

    await card.getByRole("button", { name: L("en", "hrt.change") }).click();
    await expect(page.getByRole("heading", { level: 1, name: L("en", "wizard.title.change") })).toBeVisible();
    await page.getByRole("button", { name: L("en", "wizard.increase") }).click();
    await page.getByRole("button", { name: L("en", "wizard.save") }).click();
    await expect(card).toContainText("2 pumps");

    const after = await readStore<Ev>(page, "doseEvents");
    expect(after).toHaveLength(before.length + 1);
    expect(after.find((e) => e.id === before[0]!.id)).toEqual(before[0]);
    expect(after.find((e) => e.id !== before[0]!.id)).toMatchObject({ changeType: "dose_changed", snapshot: { doseNumerator: 2, doseDenominator: 1 } });

    // undo a mistaken entry = append a void event (history length never decreases)
    await card.getByRole("button", { name: L("en", "hrt.history") }).click();
    await page.getByRole("button", { name: L("en", "hrt.undo") }).first().click();
    await page.getByRole("button", { name: L("en", "hrt.undo.confirm") }).click();
    const voided = await readStore<Ev>(page, "doseEvents");
    expect(voided).toHaveLength(3);
    for (const e of after) expect(voided.find((x) => x.id === e.id)).toEqual(e);
    expect(voided.some((e) => e.voidsEventId !== undefined)).toBe(true);
    await expect(card).toContainText("1.5 pumps");
  });

  test("testosterone 1/8 tube, twice-weekly 50 mcg/24h patch with site rotation, cyclical (both modes), correction", async ({ page }) => {
    await onboard(page, { locale: "he", symptoms: ["fatigue"], onHrt: true, hasUterus: "yes" });
    await tab(page, "he", "hrt").click();
    await addProduct(page, "he", { name: "Androfeme", category: "testosterone", form: "cream", unit: "tube_fraction", increments: 1, decrements: 1 }); // 1/8 -> 1/4 -> 1/8 (helper steps up first)
    await addProduct(page, "he", { preset: "Evorel", category: "estrogen", schedule: "twice_weekly", firstPatchDay: "1", amount: "50" });
    await addProduct(page, "he", { preset: "Utrogestan", category: "progestogen", amount: "200", schedule: "cyclical", cyclicalMode: "cycle_days", cyclicalStart: "15", cyclicalDays: "14" });
    await addProduct(page, "he", { preset: "פרימולוט נור", category: "progestogen", amount: "5", schedule: "cyclical", cyclicalMode: "calendar_days", cyclicalStart: "1", cyclicalDays: "12" });

    const items = await readStore<Item>(page, "regimenItems");
    const events = await readStore<Ev>(page, "doseEvents");
    const ev = (name: string) => events.find((e) => e.regimenItemId === items.find((i) => i.brandOrName === name)!.id)!;
    expect(ev("Androfeme").snapshot).toMatchObject({ doseNumerator: 1, doseDenominator: 8, doseUnit: "tube_fraction", form: "cream" });
    expect(ev("Evorel").snapshot).toMatchObject({ doseNumerator: 50, doseDenominator: 1, doseUnit: "patch_mcg_24h", form: "patch", scheduleType: "twice_weekly" });
    expect(items.find((i) => i.brandOrName === "Evorel")!.patchDays).toEqual([1, 4]); // 3.5-day schedule suggestion: Mon/Thu
    expect(items.find((i) => i.brandOrName === "Utrogestan")).toMatchObject({ cyclicalMode: "cycle_days", cyclicalStartDay: 15, cyclicalDurationDays: 14 });
    expect(items.find((i) => i.brandOrName === "פרימולוט נור")).toMatchObject({ cyclicalMode: "calendar_days", cyclicalStartDay: 1, cyclicalDurationDays: 12 });
    expect(ev("Utrogestan").snapshot).toMatchObject({ doseNumerator: 200, doseUnit: "mg", form: "capsule", route: "oral", scheduleType: "cyclical" });

    // mixed-direction tokens are isolated as LTR
    const evorel = page.getByRole("article").filter({ has: page.getByRole("heading", { name: "Evorel" }) });
    await expect(evorel.locator('bdi[dir="ltr"]').filter({ hasText: "50 mcg/24h" })).toBeVisible();
    const andro = page.getByRole("article").filter({ has: page.getByRole("heading", { name: "Androfeme" }) });
    await expect(andro.locator('bdi[dir="ltr"]').filter({ hasText: "1/8" })).toBeVisible();

    // correction: replace the Androfeme entry with 1/10 (appends an event with correctsEventId)
    await andro.getByRole("button", { name: L("he", "hrt.history") }).click();
    await page.getByRole("button", { name: L("he", "hrt.correct") }).first().click();
    await expect(page.getByRole("heading", { level: 1, name: L("he", "wizard.title.correct") })).toBeVisible();
    await page.getByRole("button", { name: L("he", "wizard.decrease") }).click();
    await page.getByRole("button", { name: L("he", "wizard.save") }).click();
    const corrected = await readStore<Ev>(page, "doseEvents");
    expect(corrected).toHaveLength(events.length + 1);
    for (const e of events) expect(corrected.find((x) => x.id === e.id)).toEqual(e);
    const fix = corrected.find((e) => e.correctsEventId === ev("Androfeme").id)!;
    expect(fix.snapshot).toMatchObject({ doseNumerator: 1, doseDenominator: 10 });
    await expect(andro.locator('bdi[dir="ltr"]').filter({ hasText: "1/10" })).toBeVisible();
  });

  test("patch change day on Today suggests the next rotation site", async ({ page }) => {
    await page.clock.install({ time: new Date("2026-12-17T09:00:00") }); // a Thursday
    await onboard(page, { locale: "en", symptoms: ["fatigue"], onHrt: true });
    await tab(page, "en", "hrt").click();
    await addProduct(page, "en", { preset: "Evorel", category: "estrogen", schedule: "twice_weekly", firstPatchDay: "1", amount: "50" });
    await tab(page, "en", "today").click();
    const site = page.getByLabel(L("en", "today.hrt.site"));
    await expect(site).toHaveValue("abdomen_left");
    await page.getByRole("button", { name: L("en", "today.hrt.allTaken") }).click();
    await expect
      .poll(async () => (await readStore<{ adherence: { patchSiteUsed?: string }[] }>(page, "checkIns"))[0]?.adherence[0]?.patchSiteUsed)
      .toBe("abdomen_left");
    await expect.poll(async () => (await readStore<{ lastPatchSite?: string }>(page, "regimenItems"))[0]?.lastPatchSite).toBe("abdomen_left");
  });
});
