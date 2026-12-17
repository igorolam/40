import { readFileSync } from "node:fs";
import { webcrypto } from "node:crypto";
import { expect, type Page, type TestInfo } from "@playwright/test";
import { decryptVault, type VaultCrypto } from "../../../packages/core/src/cryptoVault.ts";
import { addProduct, L, onboard, readStore, tab, todayKey } from "./m2.helpers";
import { checkInRows, civilAdd, itemIds, putRows } from "./m3.helpers";

type Locale = "he" | "en";
export const ORIGIN = "http://127.0.0.1:4173";
export const STORES = ["profile", "regimenItems", "doseEvents", "checkIns"] as const;

/** i18n template with `{name}` params filled (the UI renders exactly this text). */
export function F(locale: Locale, key: string, params: Record<string, string | number>): string {
  return L(locale, key).replace(/\{(\w+)\}/g, (_, n: string) => String(params[n]));
}

export async function openVault(page: Page, locale: Locale) {
  await tab(page, locale, "vault").click();
  await expect(page.getByRole("heading", { level: 1, name: L(locale, "vault.title") })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: L(locale, "vault.backup.title") })).toBeVisible();
}

/** Every exported table, read raw from the browser's real IndexedDB (deterministic key order). */
export async function rawSnapshot(page: Page): Promise<Record<string, unknown[]>> {
  const out: Record<string, unknown[]> = {};
  for (const s of STORES) out[s] = await readStore(page, s);
  return out;
}

/** Real click -> real `download` event; returns the saved file path and its text. */
export async function clickDownload(page: Page, info: TestInfo, buttonName: string, saveAs: string) {
  const wait = page.waitForEvent("download");
  await page.getByRole("button", { name: buttonName, exact: true }).click();
  const dl = await wait;
  const file = info.outputPath(saveAs);
  await dl.saveAs(file);
  return { file, name: dl.suggestedFilename(), text: readFileSync(file, "utf8") };
}

/** Simulates the page being hidden/shown (app switch) through the real visibilitychange event. */
export async function setHidden(page: Page, hidden: boolean) {
  await page.evaluate((h) => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (h ? "hidden" : "visible") });
    Object.defineProperty(document, "hidden", { configurable: true, get: () => h });
    document.dispatchEvent(new Event("visibilitychange"));
  }, hidden);
}

/** Node-side decryption with the SAME core module (production 600k policy) to inspect what the browser exported. */
export function decryptInNode(envelope: string, passphrase: string): Promise<string> {
  return decryptVault(envelope, passphrase, webcrypto as unknown as VaultCrypto);
}

export const SYMPTOMS = ["hot_flushes", "broken_sleep", "brain_fog"];

/** Onboarding + 3 HRT products through the UI, then 90 days of check-ins (with free notes) as test data. */
export async function seed90Days(page: Page, locale: Locale): Promise<string> {
  await onboard(page, { locale, symptoms: SYMPTOMS, onHrt: true, hasUterus: "yes" });
  const today = await todayKey(page);
  await tab(page, locale, "hrt").click();
  await addProduct(page, locale, { preset: locale === "he" ? "אסטרוג'ל" : "Oestrogel", category: "estrogen", increments: 1 });
  await addProduct(page, locale, { name: "Utrogestan", category: "progestogen", unit: "mg", form: "capsule", amount: "100", schedule: "cyclical", cyclicalMode: "calendar_days", cyclicalStart: "1", cyclicalDays: "12" });
  await addProduct(page, locale, { name: "Androfeme", category: "testosterone", unit: "tube_fraction", form: "cream" });
  const events = await readStore<{ effectiveDate: string }>(page, "doseEvents");
  await putRows(page, "doseEvents", events.map((e) => ({ ...e, effectiveDate: civilAdd(today, -100) })));
  const rows = checkInRows(today, 90, { symptoms: SYMPTOMS, itemIds: await itemIds(page), bleedingEvery: 11 }).map((r, i) =>
    i % 9 === 0 ? { ...r, freeNote: `MARKER-NOTE-${i} הערה 🙂 ניקוד: שָׁלוֹם` } : r,
  );
  await putRows(page, "checkIns", rows);
  const [profile] = await readStore<Record<string, unknown>>(page, "profile");
  await putRows(page, "profile", [{ ...profile, priorLabNotes: "MARKER-LABS ferritin 30", otherMedsAndHistory: "MARKER-MEDS", doctorQuestions: ["MARKER-Q1?"] }]);
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: L(locale, "today.title") })).toBeVisible();
  return today;
}

/** Fills the restore panel (Vault or onboarding) and taps Restore. */
export async function restoreFrom(page: Page, locale: Locale, file: string, passphrase: string) {
  await page.getByLabel(L(locale, "restore.file"), { exact: true }).setInputFiles(file);
  await page.getByLabel(L(locale, "restore.passphrase"), { exact: true }).fill(passphrase);
  await page.getByRole("button", { name: L(locale, "restore.action"), exact: true }).click();
}
