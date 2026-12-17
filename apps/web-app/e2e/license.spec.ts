import { test, expect, type Page } from "@playwright/test";
import { trackCspViolations } from "./helpers";
import { addProduct, L, onboard, readStore, SYMPTOM, tab } from "./m2.helpers";
import { downloadPdf, expectOneA4Page, openReport, trackRequests } from "./m3.helpers";
import { clickDownload, openVault, ORIGIN } from "./m4.helpers";
import { DEV_LICENSE_TOKENS, tamperToken } from "../../../packages/core/src/testing/licenseFixtures.ts";

const DAY = 86_400_000; // test-side clock arithmetic only (app code uses civil-day math)

/** Records every history.replaceState call (URL + document.readyState at that moment) from page start. */
async function trackReplaceState(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __rs: { url: string; ready: string; hashBefore: string }[] };
    w.__rs = [];
    const orig = history.replaceState.bind(history);
    history.replaceState = (data: unknown, unused: string, url?: string | URL | null) => {
      w.__rs.push({ url: String(url), ready: document.readyState, hashBefore: location.hash });
      orig(data, unused, url);
    };
  });
  return () => page.evaluate(() => (window as unknown as { __rs: { url: string; ready: string; hashBefore: string }[] }).__rs);
}

async function offlineReload(page: Page, context: import("@playwright/test").BrowserContext) {
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await context.setOffline(true);
}

const profile = async (page: Page) => (await readStore<{ licenseStatus: string; licenseToken?: string; lastSeenAt: string }>(page, "profile"))[0]!;

test("@license G4-7 paid token via #license= activates OFFLINE; fragment stripped before render; persisted", async ({ page, context }) => {
  const csp = await trackCspViolations(page);
  const req = trackRequests(page, ORIGIN);
  const rs = await trackReplaceState(page);
  await onboard(page, { locale: "he", symptoms: ["fatigue"], onHrt: false });
  await offlineReload(page, context);
  await page.goto("about:blank");
  await page.goto(`/#license=${DEV_LICENSE_TOKENS.paid}`);
  await expect(page.getByRole("status").filter({ hasText: L("he", "license.activated") })).toBeVisible();
  expect(page.url()).toBe(`${ORIGIN}/`);
  expect(await page.evaluate(() => location.hash)).toBe("");
  const calls = await rs();
  expect(calls).toHaveLength(1);
  expect(calls[0]).toMatchObject({ url: "/", hashBefore: `#license=${DEV_LICENSE_TOKENS.paid}` });
  expect(calls[0]!.ready).not.toBe("complete"); // stripped while the entry module runs, before the app renders
  await expect.poll(async () => (await profile(page)).licenseStatus).toBe("licensed_paid");
  expect((await profile(page)).licenseToken).toBe(DEV_LICENSE_TOKENS.paid);
  await openVault(page, "he");
  await expect(page.getByText(L("he", "vault.license.paid"))).toBeVisible();
  expect(await csp()).toEqual([]);
  expect(req.crossOrigin()).toEqual([]);
  expect(req.urls.filter((u) => u.includes("license="))).toEqual([]); // the token never travelled in a request URL
  await context.setOffline(false);
});

test("@license G4-7 open_door link opened BEFORE onboarding: stripped at once, applied when the profile exists", async ({ page }) => {
  await page.goto(`/#license=${DEV_LICENSE_TOKENS.openDoor}`);
  await expect(page.getByRole("button", { name: L("en", "onboarding.welcome.start") }).or(page.getByRole("button", { name: L("he", "onboarding.welcome.start") }))).toBeVisible();
  expect(await page.evaluate(() => location.hash)).toBe("");
  await page.getByRole("button", { name: "English" }).click();
  await page.getByRole("button", { name: L("en", "onboarding.welcome.start") }).click();
  await page.getByRole("button", { name: L("en", "onboarding.continue") }).click();
  await page.getByRole("button", { name: L("en", "onboarding.skip") }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: L("en", "today.title") })).toBeVisible();
  await expect.poll(async () => (await profile(page)).licenseStatus).toBe("licensed_open_door");
  await expect(page.getByRole("status").filter({ hasText: L("en", "license.activated") })).toBeVisible();
});

for (const [name, token] of [
  ["tampered", tamperToken(DEV_LICENSE_TOKENS.paid)],
  ["unknown kid", DEV_LICENSE_TOKENS.unknownKid],
  ["non-canonical", DEV_LICENSE_TOKENS.nonCanonical],
  ["garbage", "abc"],
] as const) {
  test(`@license G4-7 invalid fragment (${name}): calm message, nothing stored, fragment stripped`, async ({ page }) => {
    await onboard(page, { locale: "en", symptoms: ["fatigue"], onHrt: false });
    await page.goto("about:blank");
    await page.goto(`/#license=${token}`);
    await expect(page.getByRole("status").filter({ hasText: L("en", "license.invalid") })).toBeVisible();
    await expect(page.getByRole("alert")).toHaveCount(0);
    expect(await page.evaluate(() => location.hash)).toBe("");
    const p = await profile(page);
    expect(p.licenseToken).toBeUndefined();
    expect(p.licenseStatus).toBe("trial");
  });
}

test("@license G4-7 ?license= in the query string is ignored", async ({ page }) => {
  await onboard(page, { locale: "en", symptoms: ["fatigue"], onHrt: false });
  await page.goto(`/?license=${DEV_LICENSE_TOKENS.paid}`);
  await expect(page.getByRole("heading", { level: 1, name: L("en", "today.title") })).toBeVisible();
  await page.waitForTimeout(500);
  await expect(page.getByRole("status").filter({ hasText: L("en", "license.activated") })).toHaveCount(0);
  expect((await profile(page)).licenseToken).toBeUndefined();
});

test("@license G4-7 manual key paste in Vault (Open Door code by email); invalid paste refused calmly", async ({ page }) => {
  await onboard(page, { locale: "en", symptoms: ["fatigue"], onHrt: false });
  await openVault(page, "en");
  await expect(page.getByText(L("en", "vault.license.trial").split("{")[0]!)).toBeVisible();
  await page.getByLabel(L("en", "license.key.label")).fill(tamperToken(DEV_LICENSE_TOKENS.openDoor));
  await page.getByRole("button", { name: L("en", "license.key.activate") }).click();
  await expect(page.getByText(L("en", "license.invalid"))).toBeVisible();
  expect((await profile(page)).licenseToken).toBeUndefined();
  await page.getByLabel(L("en", "license.key.label")).fill(`  ${DEV_LICENSE_TOKENS.openDoor}  `);
  await page.getByRole("button", { name: L("en", "license.key.activate") }).click();
  await expect(page.getByText(L("en", "license.activated"))).toBeVisible();
  await expect(page.getByText(L("en", "vault.license.openDoor"))).toBeVisible();
  expect((await profile(page)).licenseStatus).toBe("licensed_open_door");
});

test("@trial-gate G4-6 mock clock day 15: logging, HRT, preview and ALL exports stay open; only new PDF gated; clock rollback can't reopen; key unlocks", async ({ page }, info) => {
  test.setTimeout(120_000);
  const t0 = Date.now();
  await page.clock.install({ time: t0 });
  const dialogs: string[] = [];
  page.on("dialog", (d) => (dialogs.push(d.message()), void d.dismiss()));
  await onboard(page, { locale: "en", symptoms: ["fatigue"], onHrt: true });
  // day 0: within the trial the PDF button is there
  await openReport(page, "en");
  await expect(page.getByRole("button", { name: L("en", "report.download") })).toBeVisible();

  await page.clock.setSystemTime(t0 + 15 * DAY);
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: L("en", "today.title") })).toBeVisible();
  const seen15 = (await profile(page)).lastSeenAt;
  expect(Date.parse(seen15)).toBeGreaterThanOrEqual(t0 + 15 * DAY - 60_000);
  await expect.poll(async () => (await profile(page)).licenseStatus).toBe("trial_expired");
  // daily check-in still works
  await page.getByRole("group", { name: SYMPTOM.fatigue!.en, exact: true }).getByRole("radio", { name: L("en", "clinical.severity.2"), exact: true }).click();
  await expect.poll(async () => (await readStore(page, "checkIns")).length).toBe(1);
  // HRT management still works
  await tab(page, "en", "hrt").click();
  await addProduct(page, "en", { preset: "Oestrogel", category: "estrogen" });
  expect(await readStore(page, "doseEvents")).toHaveLength(1);
  // report preview open, new PDF gated behind a calm card (no modal)
  await openReport(page, "en");
  await expect(page.getByRole("region", { name: L("en", "report.preview.title") })).toBeVisible();
  await expect(page.getByRole("button", { name: L("en", "report.download") })).toHaveCount(0);
  const card = page.getByRole("region", { name: L("en", "unlock.title") });
  await expect(card).toBeVisible();
  await expect(card.getByText(L("en", "unlock.body"))).toBeVisible();
  await expect(card.getByText(L("en", "unlock.checkout.license_only"))).toBeVisible();
  await expect(card.getByText(L("en", "unlock.openDoor").split("{")[0]!.trim())).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  // every export stays open
  await openVault(page, "en");
  await expect(page.getByText(L("en", "vault.license.expired"))).toBeVisible();
  await clickDownload(page, info, L("en", "vault.export.json"), "d15.json");
  await clickDownload(page, info, L("en", "vault.export.csvCheckIns"), "d15-c.csv");
  await clickDownload(page, info, L("en", "vault.export.csvDoses"), "d15-d.csv");
  await page.getByLabel(L("en", "vault.backup.passphrase")).fill("day fifteen backup");
  const enc = await clickDownload(page, info, L("en", "vault.backup.download"), "d15.enc");
  expect(JSON.parse(enc.text)).toMatchObject({ magic: "QLV1" });

  // rolling the device clock back to day 2 does not reopen the trial (monotonic lastSeenAt)
  await page.clock.setSystemTime(t0 + 2 * DAY);
  await page.reload();
  await openReport(page, "en");
  await expect(page.getByRole("region", { name: L("en", "unlock.title") })).toBeVisible();
  await expect(page.getByRole("button", { name: L("en", "report.download") })).toHaveCount(0);
  expect(Date.parse((await profile(page)).lastSeenAt)).toBeGreaterThanOrEqual(Date.parse(seen15));

  // a pasted Open Door key unlocks new PDFs right in the card
  await card.getByLabel(L("en", "license.key.label")).fill(DEV_LICENSE_TOKENS.openDoor);
  await card.getByRole("button", { name: L("en", "license.key.activate") }).click();
  await expect(page.getByRole("button", { name: L("en", "report.download") })).toBeVisible();
  const { bytes } = await downloadPdf(page, "en", info, "unlocked");
  await expectOneA4Page(bytes);
  expect(dialogs).toEqual([]);
});
