import { test, expect, type Page } from "@playwright/test";
import { L, onboard, readStore, SYMPTOM, todayKey } from "./m2.helpers";

type CheckIn = { date: string; symptoms: Record<string, number> };

/** Freezes page timers so the 200 ms debounce can only complete through an explicit flush. */
async function freezeTimers(page: Page) {
  await page.clock.install();
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: L("en", "today.title") })).toBeVisible();
  await page.clock.pauseAt(Date.now() + 60_000);
}
const sev = (page: Page, id: string, k: string) =>
  page.getByRole("group", { name: SYMPTOM[id]!.en, exact: true }).getByRole("radio", { name: L("en", k), exact: true });
const severityOf = async (page: Page, key: string, id: string) => (await readStore<CheckIn>(page, "checkIns")).find((c) => c.date === key)?.symptoms[id];

test.describe("@autosave G2-5 debounce flush + calm quota handling", () => {
  test("visibilitychange:hidden flushes the pending write inside the debounce window", async ({ page }) => {
    await onboard(page, { locale: "en", symptoms: ["fatigue"], onHrt: false });
    await freezeTimers(page);
    const key = await todayKey(page);
    await sev(page, "fatigue", "clinical.severity.2").click();
    await page.waitForTimeout(400); // real time passes; page timers are frozen
    expect(await severityOf(page, key, "fatigue")).toBeUndefined(); // still debounced
    await page.evaluate(() => {
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await expect.poll(() => severityOf(page, key, "fatigue"), { timeout: 2000 }).toBe(2);
  });

  test("pagehide flushes the pending write inside the debounce window", async ({ page }) => {
    await onboard(page, { locale: "en", symptoms: ["fatigue"], onHrt: false });
    await freezeTimers(page);
    const key = await todayKey(page);
    await sev(page, "fatigue", "clinical.severity.3").click();
    await page.waitForTimeout(400);
    expect(await severityOf(page, key, "fatigue")).toBeUndefined();
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: false })));
    await expect.poll(() => severityOf(page, key, "fatigue"), { timeout: 2000 }).toBe(3);
  });

  test("QuotaExceededError: calm message, earlier committed record untouched, recovers when space returns", async ({ page }) => {
    await onboard(page, { locale: "en", symptoms: ["fatigue"], onHrt: false });
    const key = await todayKey(page);
    await sev(page, "fatigue", "clinical.severity.1").click();
    await expect.poll(() => severityOf(page, key, "fatigue")).toBe(1);
    // Fault injection (test-only): every IndexedDB put now fails like a full disk.
    await page.evaluate(() => {
      const w = window as unknown as { __origPut: typeof IDBObjectStore.prototype.put };
      w.__origPut = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function () {
        throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
      };
    });
    await sev(page, "fatigue", "clinical.severity.3").click();
    const msg = page.getByRole("status").filter({ hasText: L("en", "storage.quota") });
    await expect(msg).toBeVisible();
    const color = await msg.evaluate((el) => getComputedStyle(el).color);
    const [r, g, b] = /(\d+), (\d+), (\d+)/.exec(color)!.slice(1).map(Number) as [number, number, number];
    expect(r > 190 && g < 90 && b < 90).toBe(false); // never alarm red
    expect(await severityOf(page, key, "fatigue")).toBe(1); // already-committed data intact
    await expect(page.getByRole("alert")).toHaveCount(0);
    // space comes back: the next edit saves and the message clears
    await page.evaluate(() => {
      const w = window as unknown as { __origPut: typeof IDBObjectStore.prototype.put };
      IDBObjectStore.prototype.put = w.__origPut;
    });
    await sev(page, "fatigue", "clinical.severity.2").click();
    await expect.poll(() => severityOf(page, key, "fatigue")).toBe(2);
    await expect(msg).toHaveCount(0);
  });
});
