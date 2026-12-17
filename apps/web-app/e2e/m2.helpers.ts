import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, type Locator, type Page } from "@playwright/test";

type Locale = "he" | "en";
const i18nDir = fileURLToPath(new URL("../../../packages/core/src/i18n/", import.meta.url));
const MSG: Record<Locale, Record<string, string>> = {
  he: JSON.parse(readFileSync(i18nDir + "he.json", "utf8")),
  en: JSON.parse(readFileSync(i18nDir + "en.json", "utf8")),
};
/** UI copy by i18n key (tests address controls by their real accessible names). */
export function L(locale: Locale, key: string): string {
  const v = MSG[locale][key];
  if (v === undefined) throw new Error(`missing i18n key ${key}`);
  return v;
}
export const exact = (s: string) => new RegExp(`^${s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`);

/** Founder symptom catalog labels used by the tests (verbatim). */
export const SYMPTOM: Record<string, Record<Locale, string>> = {
  broken_sleep: { he: "שינה נקטעת בלילה", en: "Broken sleep" },
  hot_flushes: { he: "גלי חום (בעירה מבפנים)", en: "Hot flushes / flashes" },
  brain_fog: { he: "ערפל מוחי וקושי להתרכז", en: "Brain fog & trouble focusing" },
  fatigue: { he: "עייפות ותשישות", en: "Fatigue or low energy" },
  headaches: { he: "כאבי ראש או מיגרנות", en: "Headaches or migraines" },
};

/** Raw IndexedDB read (no app code): proves what was really committed to the browser's database. */
export async function readStore<T = Record<string, unknown>>(page: Page, store: string): Promise<T[]> {
  return page.evaluate(
    (s) =>
      new Promise<T[]>((resolve, reject) => {
        const req = indexedDB.open("local-health-vault");
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(s)) {
            db.close();
            resolve([]);
            return;
          }
          const q = db.transaction(s, "readonly").objectStore(s).getAll();
          q.onsuccess = () => {
            db.close();
            resolve(q.result as T[]);
          };
          q.onerror = () => reject(q.error);
        };
      }),
    store,
  );
}

export async function todayKey(page: Page): Promise<string> {
  const v = await page.locator("[data-civil-date]").first().getAttribute("data-civil-date");
  expect(v).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  return v!;
}

export interface OnboardOpts {
  locale: Locale;
  symptoms: string[]; // symptom ids
  onHrt: boolean;
  hasUterus?: "yes" | "no" | "unsure";
}

/** Fresh context -> completes onboarding -> lands on Today. */
export async function onboard(page: Page, o: OnboardOpts): Promise<void> {
  await page.goto("/");
  await page.getByRole("button", { name: o.locale === "he" ? "עברית" : "English" }).click();
  await page.getByRole("button", { name: L(o.locale, "onboarding.welcome.start") }).click();
  for (const id of o.symptoms) await page.getByRole("checkbox", { name: SYMPTOM[id]![o.locale], exact: true }).check();
  await page.getByRole("button", { name: L(o.locale, "onboarding.continue") }).click();
  await page.getByRole("radio", { name: L(o.locale, o.onHrt ? "onboarding.hrt.yes" : "onboarding.hrt.notYet") }).check();
  await page.getByRole("button", { name: L(o.locale, "onboarding.continue") }).click();
  if (o.hasUterus) await page.getByRole("radio", { name: L(o.locale, `onboarding.uterus.${o.hasUterus}`), exact: true }).check();
  await page.getByRole("button", { name: L(o.locale, "onboarding.finish") }).click();
  await expect(page.getByRole("heading", { level: 1, name: L(o.locale, "today.title") })).toBeVisible();
}

export function tab(page: Page, locale: Locale, key: "today" | "hrt" | "report" | "vault"): Locator {
  return page.getByRole("navigation", { name: L(locale, "nav.label") }).getByRole("button", { name: L(locale, `nav.${key}`) });
}

export interface ProductOpts {
  preset?: string;
  name?: string;
  category: "estrogen" | "progestogen" | "testosterone" | "local_vaginal" | "non_hormonal" | "supplement" | "other";
  unit?: string;
  form?: string;
  increments?: number; // taps on "Increase dose"
  decrements?: number;
  amount?: string; // typed dose amount
  schedule?: "daily" | "twice_weekly" | "cyclical" | "continuous" | "as_needed";
  cyclicalMode?: "cycle_days" | "calendar_days";
  cyclicalStart?: string;
  cyclicalDays?: string;
  firstPatchDay?: string; // weekday index as string
}

/** From the HRT tab: opens the wizard and saves a new product. */
export async function addProduct(page: Page, locale: Locale, p: ProductOpts): Promise<void> {
  await page.getByRole("button", { name: L(locale, "hrt.add") }).click();
  await expect(page.getByRole("heading", { level: 1, name: L(locale, "wizard.title.new") })).toBeVisible();
  if (p.preset) await page.getByRole("button", { name: p.preset, exact: true }).click();
  if (p.name) await page.getByLabel(L(locale, "wizard.name")).fill(p.name);
  await page.getByRole("radio", { name: L(locale, `category.${p.category}`), exact: true }).check();
  if (p.form) await page.getByLabel(L(locale, "wizard.form")).selectOption(p.form);
  if (p.unit) await page.getByLabel(L(locale, "wizard.unit")).selectOption(p.unit);
  if (p.amount !== undefined) await page.getByLabel(L(locale, "wizard.amount")).fill(p.amount);
  for (let i = 0; i < (p.increments ?? 0); i++) await page.getByRole("button", { name: L(locale, "wizard.increase") }).click();
  for (let i = 0; i < (p.decrements ?? 0); i++) await page.getByRole("button", { name: L(locale, "wizard.decrease") }).click();
  if (p.schedule) await page.getByRole("radio", { name: L(locale, `schedule.${p.schedule}`), exact: true }).check();
  if (p.firstPatchDay !== undefined) await page.getByLabel(L(locale, "wizard.patchDay1")).selectOption(p.firstPatchDay);
  if (p.cyclicalMode) await page.getByRole("radio", { name: L(locale, `wizard.cyclical.${p.cyclicalMode}`) }).check();
  if (p.cyclicalStart) await page.getByLabel(L(locale, "wizard.cyclical.start")).fill(p.cyclicalStart);
  if (p.cyclicalDays) await page.getByLabel(L(locale, "wizard.cyclical.days")).fill(p.cyclicalDays);
  await page.getByRole("button", { name: L(locale, "wizard.save") }).click();
  await expect(page.getByRole("heading", { level: 1, name: L(locale, "hrt.title") })).toBeVisible();
}

/** No streaks, no overdue language, nothing alarm-red (calm UX rule 8). */
export async function expectCalm(page: Page): Promise<void> {
  const text = await page.locator("body").innerText();
  expect(text).not.toMatch(/streak|overdue|in a row|רצף|באיחור/i);
  const reds = await page.evaluate(() => {
    const out: string[] = [];
    for (const el of Array.from(document.querySelectorAll<HTMLElement>("body *"))) {
      const cs = getComputedStyle(el);
      for (const c of [cs.color, cs.backgroundColor, cs.borderTopColor]) {
        const m = /rgba?\((\d+), (\d+), (\d+)/.exec(c);
        if (m && Number(m[1]) > 190 && Number(m[2]) < 90 && Number(m[3]) < 90) out.push(`${el.tagName}:${c}`);
      }
    }
    return out;
  });
  expect(reds).toEqual([]);
}
