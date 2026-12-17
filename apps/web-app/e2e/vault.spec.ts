import { writeFileSync } from "node:fs";
import { test, expect } from "@playwright/test";
import { trackCspViolations } from "./helpers";
import { L, onboard, readStore, tab } from "./m2.helpers";
import { putRows, trackRequests } from "./m3.helpers";
import { clickDownload, decryptInNode, F, openVault, ORIGIN, rawSnapshot, restoreFrom, seed90Days, setHidden, STORES } from "./m4.helpers";
import { DEV_LICENSE_TOKENS } from "../../../packages/core/src/testing/licenseFixtures.ts";

const FOREIGN_PIXEL = "https://example.com/pixel.gif";

for (const locale of ["he", "en"] as const) {
  test(`@counter G4-1 best-effort local check counts CSP violations; airplane-mode walkthrough (${locale})`, async ({ page }) => {
    await onboard(page, { locale, symptoms: ["fatigue"], onHrt: false });
    await openVault(page, locale);
    const card = page.getByRole("region", { name: L(locale, "vault.network.title") });
    await expect(card).toBeVisible();
    if (locale === "he") await expect(card.getByRole("heading", { level: 2 })).toContainText("בדיקה מקומית");
    else await expect(card.getByRole("heading", { level: 2 })).toContainText("Best-effort local check");
    await expect(card.getByText(F(locale, "vault.network.foreign", { count: 0 }))).toBeVisible();
    await expect(card.getByText(F(locale, "vault.network.blocked", { count: 0 }))).toBeVisible();
    // A foreign image injected into the page is blocked by the production CSP -> the listener counts it.
    await page.evaluate((src) => {
      const img = document.createElement("img");
      img.src = src;
      img.alt = "";
      document.body.append(img);
    }, FOREIGN_PIXEL);
    await expect(card.getByText(F(locale, "vault.network.blocked", { count: 1 }))).toBeVisible();
    await expect(card.getByText(F(locale, "vault.network.foreign", { count: 0 }))).toBeVisible(); // blocked = never sent
    // airplane-mode walkthrough
    await card.getByText(L(locale, "vault.network.airplane.title")).click();
    for (const k of [1, 2, 3, 4]) await expect(card.getByText(L(locale, `vault.network.airplane.${k}`))).toBeVisible();
  });
}

test("@persist G4-2 navigator.storage.persist() is called on boot and its REAL answer is shown", async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { __persist: boolean[] };
    w.__persist = [];
    const orig = navigator.storage.persist.bind(navigator.storage);
    navigator.storage.persist = async () => {
      const r = await orig();
      w.__persist.push(r);
      return r;
    };
  });
  await onboard(page, { locale: "en", symptoms: ["fatigue"], onHrt: false });
  const calls = await page.evaluate(() => (window as unknown as { __persist: boolean[] }).__persist);
  expect(calls.length).toBeGreaterThanOrEqual(1);
  await openVault(page, "en");
  const real = calls.at(-1)!;
  await expect(page.getByText(L("en", real ? "vault.persist.granted" : "vault.persist.denied"))).toBeVisible();
  await expect(page.getByText(L("en", real ? "vault.persist.denied" : "vault.persist.granted"))).toHaveCount(0);
});

for (const answer of [true, false]) {
  test(`@persist G4-2 UI mirrors persist() = ${answer} (not hard-coded)`, async ({ page }) => {
    await page.addInitScript((a) => {
      navigator.storage.persist = async () => a;
    }, answer);
    await onboard(page, { locale: "he", symptoms: ["fatigue"], onHrt: false });
    await openVault(page, "he");
    await expect(page.getByText(L("he", answer ? "vault.persist.granted" : "vault.persist.denied"))).toBeVisible();
  });
}

test("@pin G4-3 optional PIN: honest copy, blur on hidden, lock on return and on boot, wrong PIN refused", async ({ page }) => {
  await onboard(page, { locale: "en", symptoms: ["fatigue"], onHrt: false });
  await openVault(page, "en");
  await expect(page.getByText(L("en", "vault.pin.notEncryption"))).toBeVisible();
  await expect(page.getByText(L("en", "vault.atRest"))).toBeVisible();
  // blur on hidden even without a PIN (app-switcher snapshot), no lock without a PIN
  await setHidden(page, true);
  await expect(page.locator("html")).toHaveClass(/privacy-blur/);
  expect(await page.evaluate(() => getComputedStyle(document.getElementById("root")!).filter)).toMatch(/blur/);
  await setHidden(page, false);
  await expect(page.locator("html")).not.toHaveClass(/privacy-blur/);
  await expect(page.getByRole("heading", { level: 1, name: L("en", "lock.title") })).toHaveCount(0);

  await page.getByLabel(L("en", "vault.pin.new")).fill("12a");
  await page.getByRole("button", { name: L("en", "vault.pin.set") }).click();
  await expect(page.getByText(L("en", "vault.pin.invalid"))).toBeVisible();
  expect((await readStore<{ pinHash?: string }>(page, "profile"))[0]?.pinHash).toBeUndefined();
  await page.getByLabel(L("en", "vault.pin.new")).fill("2468");
  await page.getByRole("button", { name: L("en", "vault.pin.set") }).click();
  await expect(page.getByText(L("en", "vault.pin.on"))).toBeVisible();
  const stored = (await readStore<{ pinHash?: string }>(page, "profile"))[0]?.pinHash;
  expect(stored).toMatch(/^pin1:/);
  expect(stored).not.toContain("2468");

  await setHidden(page, true);
  await expect(page.locator("html")).toHaveClass(/privacy-blur/);
  await setHidden(page, false);
  const lock = page.getByRole("heading", { level: 1, name: L("en", "lock.title") });
  await expect(lock).toBeVisible();
  await expect(page.getByText(L("en", "lock.note"))).toBeVisible();
  await expect(page.getByRole("navigation", { name: L("en", "nav.label") })).toHaveCount(0); // journal hidden
  await page.getByLabel(L("en", "lock.pin")).fill("1111");
  await page.getByRole("button", { name: L("en", "lock.unlock") }).click();
  await expect(page.getByText(L("en", "lock.wrong"))).toBeVisible();
  await expect(lock).toBeVisible();
  await page.getByLabel(L("en", "lock.pin")).fill("2468");
  await page.getByRole("button", { name: L("en", "lock.unlock") }).click();
  await expect(lock).toHaveCount(0);
  await expect(page.getByRole("navigation", { name: L("en", "nav.label") })).toBeVisible();

  await page.reload(); // locked on boot
  await expect(lock).toBeVisible();
  await page.getByLabel(L("en", "lock.pin")).fill("2468");
  await page.getByRole("button", { name: L("en", "lock.unlock") }).click();
  await openVault(page, "en");
  await page.getByRole("button", { name: L("en", "vault.pin.remove") }).click();
  await expect.poll(async () => (await readStore<{ pinHash?: string }>(page, "profile"))[0]?.pinHash).toBeUndefined();
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: L("en", "today.title") })).toBeVisible();
});

test("@vault-cycle G4-4 seed 90 d -> .enc (real 600k PBKDF2 + AES-GCM) -> wrong/tampered leave DB untouched -> wipe -> restore -> 100% equality", async ({ page }, info) => {
  test.setTimeout(120_000);
  const csp = await trackCspViolations(page);
  const req = trackRequests(page, ORIGIN);
  await seed90Days(page, "en");
  const before = await rawSnapshot(page);
  expect(before.checkIns).toHaveLength(90);
  expect(before.regimenItems).toHaveLength(3);

  await openVault(page, "en");
  await expect(page.getByText(L("en", "vault.backup.never"))).toBeVisible();
  await expect(page.getByText(L("en", "vault.backup.notice"))).toBeVisible();
  await page.getByRole("button", { name: L("en", "vault.backup.generate") }).click();
  const passphrase = await page.getByLabel(L("en", "vault.backup.passphrase")).inputValue();
  expect(passphrase).toMatch(/^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){5}$/);
  const t0 = Date.now();
  const enc = await clickDownload(page, info, L("en", "vault.backup.download"), "backup.enc");
  console.log(`[@vault-cycle] encrypt+download ${Date.now() - t0} ms, ${enc.text.length} chars`);
  expect(enc.name).toMatch(/^journal-backup-\d{4}-\d{2}-\d{2}\.enc$/);
  const header = JSON.parse(enc.text) as Record<string, unknown>;
  expect(header).toMatchObject({ magic: "QLV1", version: 1, kdf: "PBKDF2-SHA256", iterations: 600000 });
  for (const marker of ["MARKER-NOTE", "MARKER-LABS", "Utrogestan", "Androfeme", "שָׁלוֹם"]) expect(enc.text).not.toContain(marker);
  await expect(page.getByText(L("en", "vault.backup.done"))).toBeVisible();
  await expect(page.getByText(L("en", "vault.backup.never"))).toHaveCount(0);

  // wrong passphrase -> calm error, DB byte-identical
  await restoreFrom(page, "en", enc.file, "wrong-passphrase-123");
  await expect(page.getByText(L("en", "restore.failed"))).toBeVisible();
  expect(JSON.stringify(await rawSnapshot(page))).toBe(JSON.stringify(before));
  // tampered ciphertext (1 char) -> same
  const tampered = { ...header, ciphertextB64: (() => { const c = String(header.ciphertextB64); const i = 40; return c.slice(0, i) + (c[i] === "A" ? "B" : "A") + c.slice(i + 1); })() };
  const tamperedFile = info.outputPath("tampered.enc");
  writeFileSync(tamperedFile, JSON.stringify(tampered));
  await restoreFrom(page, "en", tamperedFile, passphrase);
  await expect(page.getByText(L("en", "restore.failed"))).toBeVisible();
  expect(JSON.stringify(await rawSnapshot(page))).toBe(JSON.stringify(before));

  // wipe IndexedDB for real (the app closes its connection on versionchange)
  const wiped = await page.evaluate(
    () =>
      new Promise<string>((resolve) => {
        const r = indexedDB.deleteDatabase("local-health-vault");
        r.onsuccess = () => resolve("deleted");
        r.onerror = () => resolve(`error ${r.error?.name}`);
      }),
  );
  expect(wiped).toBe("deleted");
  await page.reload();
  await page.getByRole("button", { name: "English" }).click(); // no profile any more: back to the default locale
  await expect(page.getByRole("button", { name: L("en", "onboarding.welcome.start") })).toBeVisible();
  for (const s of STORES) expect(await readStore(page, s)).toEqual([]);

  // fresh device: restore from the onboarding welcome screen
  await page.getByRole("button", { name: L("en", "onboarding.restore") }).click();
  const t1 = Date.now();
  await restoreFrom(page, "en", enc.file, passphrase);
  await expect(page.getByRole("heading", { level: 1, name: L("en", "today.title") })).toBeVisible({ timeout: 20_000 });
  console.log(`[@vault-cycle] decrypt+validate+restore ${Date.now() - t1} ms`);
  const after = await rawSnapshot(page);
  expect(after.regimenItems).toEqual(before.regimenItems);
  expect(after.doseEvents).toEqual(before.doseEvents);
  expect(after.checkIns).toEqual(before.checkIns);
  const [pb, pa] = [before.profile![0] as Record<string, unknown>, after.profile![0] as Record<string, unknown>];
  const { lastSeenAt: lb, ...restB } = pb;
  const { lastSeenAt: la, ...restA } = pa;
  expect(restA).toEqual(restB); // every field equal; lastSeenAt is monotonic by design (ADR-006)
  expect(Date.parse(String(la))).toBeGreaterThanOrEqual(Date.parse(String(lb)));
  expect(await csp()).toEqual([]);
  expect(req.crossOrigin()).toEqual([]);
});

test("@export-redaction G4-5 pinHash + licenseToken absent from JSON, CSV and decrypted .enc; CSV formula cells escaped", async ({ page }, info) => {
  test.setTimeout(90_000);
  await onboard(page, { locale: "en", symptoms: ["fatigue"], onHrt: true });
  const [p0] = await readStore<Record<string, unknown>>(page, "profile");
  await putRows(page, "regimenItems", [{ id: "inj", category: "other", brandOrName: "=cmd|' /C calc'!A0" }]);
  await putRows(page, "doseEvents", [{ id: "e-inj", regimenItemId: "inj", effectiveDate: "2026-01-01", changeType: "initiated", snapshot: { doseNumerator: 1, doseDenominator: 1, doseUnit: "other", form: "other", route: "other", scheduleType: "daily" }, note: "@SUM(1+1)", createdAt: "2026-01-01T08:00:00.000Z" }]);
  const notes = ["=1+1", "+SUM(A1)", "-2+3", "@cmd", "\tTAB", "<img src=x onerror=alert(1)>"];
  await putRows(page, "checkIns", notes.map((n, i) => ({ date: `2026-01-0${i + 1}`, symptoms: { fatigue: 1 }, bleeding: { intensity: "none" }, adherence: [], freeNote: n, updatedAt: `2026-01-0${i + 1}T20:00:00.000Z` })));
  await page.reload();
  await openVault(page, "en");
  // device secrets exist: PIN + license
  await page.getByLabel(L("en", "vault.pin.new")).fill("1357");
  await page.getByRole("button", { name: L("en", "vault.pin.set") }).click();
  await expect(page.getByText(L("en", "vault.pin.on"))).toBeVisible();
  await page.getByLabel(L("en", "license.key.label")).fill(DEV_LICENSE_TOKENS.paid);
  await page.getByRole("button", { name: L("en", "license.key.activate") }).click();
  await expect(page.getByText(L("en", "license.activated"))).toBeVisible();
  const [prof] = await readStore<{ pinHash?: string; licenseToken?: string }>(page, "profile");
  expect(prof?.pinHash).toMatch(/^pin1:/);
  expect(prof?.licenseToken).toBe(DEV_LICENSE_TOKENS.paid);
  expect(p0).toBeTruthy();
  const secrets = [prof!.pinHash!, ...prof!.pinHash!.split(":").slice(1), DEV_LICENSE_TOKENS.paid, ...DEV_LICENSE_TOKENS.paid.split(".")];

  const json = await clickDownload(page, info, L("en", "vault.export.json"), "export.json");
  const csvC = await clickDownload(page, info, L("en", "vault.export.csvCheckIns"), "checkins.csv");
  const csvD = await clickDownload(page, info, L("en", "vault.export.csvDoses"), "doses.csv");
  await page.getByLabel(L("en", "vault.backup.passphrase")).fill("correct horse battery");
  const enc = await clickDownload(page, info, L("en", "vault.backup.download"), "export.enc");
  const decrypted = await decryptInNode(enc.text, "correct horse battery");
  for (const [name, text] of [["json", json.text], ["csv-checkins", csvC.text], ["csv-doses", csvD.text], ["enc", enc.text], ["enc-decrypted", decrypted]] as const) {
    expect(text, name).not.toMatch(/pinHash|licenseToken/);
    for (const s of secrets) expect(text.includes(s), `${name} leaks ${s.slice(0, 12)}…`).toBe(false);
  }
  for (const payload of [JSON.parse(json.text), JSON.parse(decrypted)]) {
    expect(payload.profile).not.toHaveProperty("pinHash");
    expect(payload.profile).not.toHaveProperty("licenseToken");
    expect(payload.profile.licenseStatus).toBe("trial");
    expect(payload.checkIns).toHaveLength(6);
  }
  // CSV formula-injection escaping (=, +, -, @, tab) — every risky cell starts with a quote
  for (const n of ["=1+1", "+SUM(A1)", "-2+3", "@cmd", "\tTAB"]) expect(csvC.text).toContain(`'${n}`);
  expect(csvD.text).toContain(`'=cmd|' /C calc'!A0`);
  expect(csvD.text).toContain(`'@SUM(1+1)`);
  const cells = [csvC.text, csvD.text].flatMap((t) => t.replace(/^\uFEFF/, "").split("\r\n")).flatMap((line) => line.split(","));
  expect(cells.filter((c) => /^[=+\-@\t\r]/.test(c))).toEqual([]);
  expect(json.name).toMatch(/^journal-export-\d{4}-\d{2}-\d{2}\.json$/);
  expect(csvC.name).toMatch(/^journal-check-ins-\d{4}-\d{2}-\d{2}\.csv$/);
  expect(csvD.name).toMatch(/^journal-dose-changes-\d{4}-\d{2}-\d{2}\.csv$/);
});

test("@recovery-export M2 debt: VersionError recovery screen offers JSON + .enc copies of what is readable", async ({ page }, info) => {
  await onboard(page, { locale: "en", symptoms: ["fatigue"], onHrt: false });
  await putRows(page, "checkIns", [{ date: "2026-01-02", symptoms: { fatigue: 2 }, bleeding: { intensity: "none" }, adherence: [], freeNote: "RECOVERY-MARKER", updatedAt: "2026-01-02T20:00:00.000Z" }]);
  await openVault(page, "en");
  await page.getByLabel(L("en", "vault.pin.new")).fill("4321");
  await page.getByRole("button", { name: L("en", "vault.pin.set") }).click();
  await expect(page.getByText(L("en", "vault.pin.on"))).toBeVisible();
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const a = indexedDB.open("lhv-versionerror-probe", 2);
        a.onsuccess = () => (a.result.close(), resolve());
      }),
  );
  // Fault injection (test-only): every open of the journal made by the app's Dexie layer (boot bundle; Dexie 4 also
  // retries without a version) is routed to a genuine browser VersionError. Opens issued from the lazy
  // RecoveryExport chunk (the emergency raw reader) reach the real database — i.e. "Dexie cannot open it, a raw
  // read still can", the situation the recovery export exists for.
  await page.addInitScript(() => {
    const orig = IDBFactory.prototype.open;
    IDBFactory.prototype.open = function (this: IDBFactory, name: string, version?: number) {
      const fromRecovery = /\/assets\/RecoveryExport-/.test(new Error().stack ?? "");
      if (name === "local-health-vault" && !fromRecovery) return orig.call(this, "lhv-versionerror-probe", 1);
      return version === undefined ? orig.call(this, name) : orig.call(this, name, version);
    };
  });
  await page.reload();
  await page.getByRole("button", { name: "English" }).click(); // the profile is unreadable here: default locale
  await expect(page.getByRole("heading", { level: 1, name: L("en", "recovery.title") })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: L("en", "recovery.export.title") })).toBeVisible();
  const json = await clickDownload(page, info, L("en", "recovery.export.json"), "recovery.json");
  const payload = JSON.parse(json.text);
  expect(payload.checkIns.map((c: { freeNote?: string }) => c.freeNote)).toEqual(["RECOVERY-MARKER"]);
  expect(payload.profile).not.toHaveProperty("pinHash");
  expect(json.text).not.toContain("pin1:");
  await page.getByLabel(L("en", "vault.backup.passphrase"), { exact: true }).fill("recovery passphrase 1");
  const enc = await clickDownload(page, info, L("en", "recovery.export.enc"), "recovery.enc");
  const dec = JSON.parse(await decryptInNode(enc.text, "recovery passphrase 1"));
  expect(dec.checkIns).toHaveLength(1);
  expect(dec.profile).not.toHaveProperty("pinHash");
});

test("@vault-lazy M4-D2 the Vault chunk and the ed25519 verifier are not loaded before they are needed", async ({ page }) => {
  const req = trackRequests(page, ORIGIN);
  await onboard(page, { locale: "en", symptoms: ["fatigue"], onHrt: false });
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: L("en", "today.title") })).toBeVisible();
  const lazy = (re: RegExp) => req.urls.filter((u) => re.test(u));
  expect(lazy(/\/assets\/Vault-[^/]+\.js$/)).toEqual([]);
  expect(lazy(/\/assets\/verify-[^/]+\.js$/)).toEqual([]);
  await tab(page, "en", "vault").click();
  await expect(page.getByRole("heading", { level: 2, name: L("en", "vault.backup.title") })).toBeVisible();
  expect(lazy(/\/assets\/Vault-[^/]+\.js$/)).toHaveLength(1);
});
