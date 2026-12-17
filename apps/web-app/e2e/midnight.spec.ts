import { test, expect } from "@playwright/test";
import { L, onboard, readStore, SYMPTOM } from "./m2.helpers";

// TEST_PLAN §2: date E2E repeats in Asia/Jerusalem and Pacific/Auckland.
for (const [tz, offset] of [["Asia/Jerusalem", "+02:00"], ["Pacific/Auckland", "+13:00"]] as const) {
  test.describe(`@midnight G2-9 (${tz})`, () => {
    test.use({ timezoneId: tz });
    test("crossing local 00:00 refreshes Today to the next civil date and saves under the new key", async ({ page }) => {
      await page.clock.install({ time: new Date(`2026-12-17T23:55:00${offset}`) });
      await onboard(page, { locale: "en", symptoms: ["fatigue"], onHrt: false });
      await expect(page.locator("[data-civil-date]")).toHaveAttribute("data-civil-date", "2026-12-17");
      const sev = (k: string) => page.getByRole("group", { name: SYMPTOM.fatigue!.en, exact: true }).getByRole("radio", { name: L("en", k), exact: true });
      await sev("clinical.severity.1").click();
      await expect.poll(async () => (await readStore<{ date: string }>(page, "checkIns")).map((c) => c.date)).toEqual(["2026-12-17"]);

      await page.clock.fastForward("10:00"); // 23:55 -> 00:05 local
      await expect(page.locator("[data-civil-date]")).toHaveAttribute("data-civil-date", "2026-12-18");
      await expect(sev("clinical.severity.1")).not.toBeChecked(); // a fresh day
      await sev("clinical.severity.2").click();
      await expect
        .poll(async () => (await readStore<{ date: string; symptoms: Record<string, number> }>(page, "checkIns")).map((c) => `${c.date}:${c.symptoms.fatigue}`).sort())
        .toEqual(["2026-12-17:1", "2026-12-18:2"]);
    });
  });
}
