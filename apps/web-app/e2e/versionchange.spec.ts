import { test, expect } from "@playwright/test";
import { L, onboard, readStore, SYMPTOM } from "./m2.helpers";

test.describe("@versionchange G2-6 multi-tab + VersionError recovery", () => {
  test("a second tab opening a newer schema closes our connection and shows a calm reload prompt", async ({ page, context }) => {
    await onboard(page, { locale: "en", symptoms: ["fatigue"], onHrt: false });
    const other = await context.newPage();
    await other.goto("/");
    await expect(other.getByRole("heading", { level: 1, name: L("en", "today.title") })).toBeVisible();
    // the newer build in tab B upgrades the database (real IndexedDB versionchange)
    const upgraded = await other.evaluate(
      () =>
        new Promise<string>((resolve) => {
          const r = indexedDB.open("local-health-vault", 1000);
          r.onupgradeneeded = () => r.result.createObjectStore("futureStore", { keyPath: "id" });
          r.onsuccess = () => {
            r.result.close();
            resolve("upgraded");
          };
          r.onerror = () => resolve(`error ${r.error?.name}`);
          r.onblocked = () => resolve("blocked");
        }),
    );
    expect(upgraded).toBe("upgraded"); // not blocked: our tabs closed their connections
    const prompt = page.getByRole("status").filter({ hasText: L("en", "storage.versionchange") });
    await expect(prompt).toBeVisible();
    await expect(page.getByRole("alert")).toHaveCount(0);
    // rollback property in a real browser: this (older) build still opens the newer, additive DB and keeps data
    await prompt.getByRole("button", { name: L("en", "storage.reload") }).click();
    await expect(page.getByRole("heading", { level: 1, name: L("en", "today.title") })).toBeVisible();
    await page.getByRole("group", { name: SYMPTOM.fatigue!.en, exact: true }).getByRole("radio", { name: "Mild", exact: true }).click();
    await expect.poll(async () => (await readStore(page, "checkIns")).length).toBe(1);
    expect(await readStore(page, "profile")).toHaveLength(1);
  });

  test("a genuine IndexedDB VersionError shows the recovery screen; nothing is deleted", async ({ page, context }) => {
    await onboard(page, { locale: "he", symptoms: ["fatigue"], onHrt: false });
    // Prepare a probe DB at version 2 so that opening it at version 1 raises a REAL browser VersionError.
    const raw = await page.evaluate(
      () =>
        new Promise<string>((resolve) => {
          const a = indexedDB.open("lhv-versionerror-probe", 2);
          a.onsuccess = () => {
            a.result.close();
            const b = indexedDB.open("lhv-versionerror-probe", 1);
            b.onsuccess = () => resolve("success");
            b.onerror = () => resolve(b.error?.name ?? "?");
          };
        }),
    );
    expect(raw).toBe("VersionError");
    // Fault injection (test-only, this page only): route the app's open() to that genuine VersionError request.
    // Needed because Dexie 4 transparently re-opens newer/rolled-back schemas (proven in the test above).
    await page.addInitScript(() => {
      const orig = IDBFactory.prototype.open;
      IDBFactory.prototype.open = function (this: IDBFactory, name: string, version?: number) {
        if (name === "local-health-vault") return orig.call(this, "lhv-versionerror-probe", 1);
        return version === undefined ? orig.call(this, name) : orig.call(this, name, version);
      };
    });
    await page.reload();
    await expect(page.getByRole("heading", { level: 1, name: L("he", "recovery.title") })).toBeVisible();
    await expect(page.getByText(L("he", "recovery.body"))).toBeVisible();
    await expect(page.getByRole("button", { name: L("he", "storage.reload") })).toBeVisible();
    await expect(page.getByRole("alert")).toHaveCount(0);
    // data untouched: a normal tab opens it fine
    const fresh = await context.newPage();
    await fresh.goto("/");
    await expect(fresh.getByRole("heading", { level: 1, name: L("he", "today.title") })).toBeVisible();
    expect(await readStore(fresh, "profile")).toHaveLength(1);
  });
});
