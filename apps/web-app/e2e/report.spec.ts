import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { trackCspViolations } from "./helpers";
import { addProduct, L, onboard, readStore, tab, todayKey } from "./m2.helpers";
import { checkInRows, civilAdd, downloadPdf, expectOneA4Page, itemIds, maybeRenderPreview, openReport, pdfText, putRows, trackRequests } from "./m3.helpers";

type Locale = "he" | "en";
const ORIGIN = "http://127.0.0.1:4173";
const SYMPTOMS = ["hot_flushes", "broken_sleep", "brain_fog"];
const LAZY = /\/assets\/(pdf-[^/]+\.js|[^/]+\.ttf)$/;

/** Onboarding + 3 HRT products through the UI, then 90 days of check-ins as test data. Returns today's civil date. */
async function setup90Days(page: Page, locale: Locale): Promise<string> {
  await onboard(page, { locale, symptoms: SYMPTOMS, onHrt: true, hasUterus: "yes" });
  const today = await todayKey(page);
  await tab(page, locale, "hrt").click();
  await addProduct(page, locale, { preset: locale === "he" ? "אסטרוג'ל" : "Oestrogel", category: "estrogen", increments: 1 });
  await addProduct(page, locale, { name: "Utrogestan", category: "progestogen", unit: "mg", form: "capsule", amount: "100", schedule: "cyclical", cyclicalMode: "calendar_days", cyclicalStart: "1", cyclicalDays: "12" });
  await addProduct(page, locale, { name: "Androfeme", category: "testosterone", unit: "tube_fraction", form: "cream" });
  // effective dates of the UI-created products are "today"; move them to the start of the 90-day window (test data)
  const events = await readStore<{ effectiveDate: string }>(page, "doseEvents");
  await putRows(page, "doseEvents", events.map((e) => ({ ...e, effectiveDate: civilAdd(today, -100) })));
  await putRows(page, "checkIns", checkInRows(today, 90, { symptoms: SYMPTOMS, itemIds: await itemIds(page), bleedingEvery: 11 }));
  return today;
}

async function offlineReload(page: Page, context: import("@playwright/test").BrowserContext) {
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload(); // controlled by the SW from here on
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await context.setOffline(true);
  await page.reload();
}

for (const locale of ["he", "en"] as const) {
  test(`@pdf G3-3 90 days + 3 HRT products -> exactly 1 A4 page in < 1.5 s, offline after reload, real click, prod CSP (${locale})`, async ({ page, context }, info) => {
    const csp = await trackCspViolations(page);
    const req = trackRequests(page, ORIGIN);
    await setup90Days(page, locale);
    await offlineReload(page, context);
    await expect(page.getByRole("heading", { level: 1, name: L(locale, "today.title") })).toBeVisible();
    // lazy: nothing of the PDF engine or its fonts was requested by the page before the Report tab opens
    expect(req.urls.filter((u) => LAZY.test(u))).toEqual([]);
    await openReport(page, locale, "90d");
    await expect(page.getByRole("region", { name: L(locale, "report.preview.title") })).toBeVisible();
    const { bytes, ms, file } = await downloadPdf(page, locale, info, `report-${locale}`);
    console.log(`[@pdf ${locale}] click->download ${ms} ms, ${bytes.length} bytes`);
    expect(ms).toBeLessThan(1500);
    await expectOneA4Page(bytes);
    await expect(page.getByRole("status").filter({ hasText: L(locale, "report.downloaded") })).toBeVisible();
    expect(req.urls.some((u) => LAZY.test(u))).toBe(true); // the engine really was loaded lazily, from the SW cache
    expect(await csp()).toEqual([]);
    expect(req.crossOrigin()).toEqual([]);
    maybeRenderPreview(file, `production-${locale}-90d`);
    await context.setOffline(false);
  });
}

for (const locale of ["he", "en"] as const) {
  test(`@pdf-stress G3-4 max-length dataset still renders exactly 1 page (${locale})`, async ({ page }, info) => {
    const csp = await trackCspViolations(page);
    await onboard(page, { locale, symptoms: SYMPTOMS, onHrt: true, hasUterus: "yes" });
    const today = await todayKey(page);
    const name = (tag: string) => `${tag} ${"שם תכשיר ארוך Long product name ".repeat(3)}`.slice(0, 80);
    const kinds = [
      ["est", "estrogen", 3, 2, "pump", "gel"],
      ["pro", "progestogen", 200, 1, "mg", "capsule"],
      ["tes", "testosterone", 1, 10, "tube_fraction", "cream"],
      ["pat", "estrogen", 50, 1, "patch_mcg_24h", "patch"],
      ["vag", "local_vaginal", 10, 1, "other", "pessary"],
      ["sup", "supplement", 1, 1, "other", "tablet"],
      ["oth", "other", 1, 1, "other", "tablet"],
      ["non", "non_hormonal", 45, 1, "mg", "tablet"],
    ] as const;
    await putRows(page, "regimenItems", kinds.map(([id, category]) => ({ id, category, brandOrName: name(id), ...(id === "pro" ? { cyclicalMode: "cycle_days", cyclicalStartDay: 15, cyclicalDurationDays: 12 } : {}) })));
    const snap = (num: number, den: number, unit: string, form: string) => ({ doseNumerator: num, doseDenominator: den, doseUnit: unit, form, route: "other", scheduleType: unit === "mg" && form === "capsule" ? "cyclical" : "daily" });
    let n = 0;
    const at = (d: string) => `${d}T08:00:${String(n++ % 60).padStart(2, "0")}.000Z`;
    const events = kinds.map(([id, , num, den, unit, form]) => ({ id: `i-${id}`, regimenItemId: id, effectiveDate: civilAdd(today, -200), changeType: "initiated", snapshot: snap(num, den, unit, form), createdAt: at(civilAdd(today, -200)) }));
    for (let i = 0; i < 24; i++) {
      const d = civilAdd(today, -86 + i * 3);
      events.push({ id: `c-${i}`, regimenItemId: "est", effectiveDate: d, changeType: "dose_changed", snapshot: snap(i % 2 ? 3 : 5, 2, "pump", "gel"), createdAt: at(d) });
    }
    await putRows(page, "doseEvents", events);
    await putRows(page, "checkIns", checkInRows(today, 90, { symptoms: SYMPTOMS, itemIds: kinds.map((k) => k[0]), bleedingEvery: 1, seed: 11 }));
    await page.reload();
    await openReport(page, locale, "90d");
    // max-length free text typed through the real (auto-saving) fields
    const long = (unit: string, len: number) => unit.repeat(Math.ceil(len / unit.length)).slice(0, len);
    const word = locale === "he" ? "תסמין ארוך עם מספרים 1.5 ו־50 mcg/24h " : "long note with numbers 1.5 and 50 mcg/24h ";
    await page.getByLabel(L(locale, "report.notes.labs")).fill(long(word, 1000));
    await page.getByLabel(L(locale, "report.notes.meds")).fill(long(word, 1000));
    for (const q of [1, 2, 3]) await page.getByLabel(L(locale, "report.edit.question").replace("{n}", String(q)), { exact: true }).fill(long(`${q} ${word}`, 280));
    await expect.poll(async () => (await readStore<{ doctorQuestions: string[] }>(page, "profile"))[0]?.doctorQuestions.length).toBe(3);
    const { bytes, file } = await downloadPdf(page, locale, info, `stress-${locale}`);
    await expectOneA4Page(bytes);
    const text = pdfText(file);
    expect(text).toContain(locale === "he" ? "מוקדמים" : "+ 18 earlier events in range");
    expect(await csp()).toEqual([]);
    maybeRenderPreview(file, `production-${locale}-stress`);
  });
}

test("@pdf-content G3-5 disclaimer, safety footer and factual bleeding table are in the PDF and in the HTML preview", async ({ page }, info) => {
  await setup90Days(page, "en");
  await page.reload();
  await openReport(page, "en", "90d");
  const preview = page.getByRole("region", { name: L("en", "report.preview.title") });
  for (const key of ["clinical.disclaimer", "clinical.safetyFooter", "report.section.bleeding"]) await expect(preview).toContainText(L("en", key));
  const bleeding = preview.getByRole("table", { name: L("en", "report.section.bleeding") });
  await expect(bleeding.getByRole("columnheader")).toHaveText(["Date", "Bleeding", "Clots / pain", "Context (from logged therapy dates)"]);
  await expect(bleeding.getByRole("row")).toHaveCount(9); // header + 8 rows (cap) for bleeding every 11 days over 90 days
  const { file } = await downloadPdf(page, "en", info, "content-en");
  const text = pdfText(file).replace(/\s+/g, " ");
  expect(text).toContain(L("en", "clinical.disclaimer"));
  expect(text).toContain(L("en", "clinical.safetyFooter"));
  expect(text).toContain("Bleeding log");
  expect(text).toContain("Context (from logged therapy dates)");
  expect(text).toMatch(/(Within|More than) (the first )?\d+ days after/);
});

test("@pdf-content G3-5 Hebrew PDF text layer carries the disclaimer, footer and bleeding table (Poppler re-applies BiDi)", async ({ page }, info) => {
  await setup90Days(page, "he");
  await page.reload();
  await openReport(page, "he", "90d");
  const { file } = await downloadPdf(page, "he", info, "content-he");
  // The text layer is visual-order/untagged (ADR-004 §6): Poppler re-applies BiDi and wraps lines in embedding
  // controls, and mirrored brackets come back swapped. Compare without controls and brackets; words must match.
  const norm = (s: string) => s.replace(/[\u200E\u200F\u202A-\u202E\u2066-\u2069()]/g, "").replace(/\s+/g, " ");
  const text = norm(pdfText(file));
  for (const key of ["report.section.bleeding", "report.bleeding.head.window"]) expect(text).toContain(norm(L("he", key)));
  for (const word of ["אינו", "מהווה", "אבחנה", "התייעצי", "מדאיג"]) expect(text).toContain(word);
});

test("@report-edit notes and up to 3 questions auto-save to the profile and survive reload", async ({ page }) => {
  await onboard(page, { locale: "he", symptoms: ["fatigue"], onHrt: false });
  await openReport(page, "he", "30d");
  await page.getByLabel(L("he", "report.notes.labs")).fill("FSH 48, ויטמין D 22");
  await page.getByLabel(L("he", "report.notes.meds")).fill("<img src=x onerror=alert(1)>");
  await page.getByLabel(L("he", "report.edit.question").replace("{n}", "1"), { exact: true }).fill("האם כדאי לבדוק שוב?");
  await expect(page.getByLabel(L("he", "report.edit.question").replace("{n}", "4"), { exact: true })).toHaveCount(0);
  await expect.poll(async () => (await readStore<{ priorLabNotes?: string; otherMedsAndHistory?: string; doctorQuestions: string[] }>(page, "profile"))[0]).toMatchObject({
    priorLabNotes: "FSH 48, ויטמין D 22",
    otherMedsAndHistory: "<img src=x onerror=alert(1)>",
    doctorQuestions: ["האם כדאי לבדוק שוב?"],
  });
  page.on("dialog", () => {
    throw new Error("free text executed as markup");
  });
  await page.reload();
  await openReport(page, "he", "30d");
  await expect(page.getByLabel(L("he", "report.notes.labs"))).toHaveValue("FSH 48, ויטמין D 22");
  const preview = page.getByRole("region", { name: L("he", "report.preview.title") });
  await expect(preview).toContainText("<img src=x onerror=alert(1)>");
  await expect(preview.locator("img")).toHaveCount(0);
});

const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];
for (const scheme of ["light", "dark"] as const) {
  for (const locale of ["he", "en"] as const) {
    test(`@a11y @report-a11y Report screen with 90 days of data: ${scheme} / ${locale}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await setup90Days(page, locale);
      await page.reload();
      await openReport(page, locale, "90d");
      await page.evaluate(() => document.fonts.ready);
      const r = await new AxeBuilder({ page }).withTags(TAGS).analyze();
      expect(r.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${v.id}: ${v.nodes.map((x) => x.target.join(" ")).join(", ")}`)).toEqual([]);
      const small = await page.evaluate(() =>
        Array.from(document.querySelectorAll<HTMLElement>("button, a[href], select, textarea, input:not([type=radio]):not([type=checkbox]), label:has(> input[type=radio])"))
          .filter((el) => el.offsetParent !== null)
          .map((el) => ({ t: (el.textContent ?? el.tagName).trim().slice(0, 30), r: el.getBoundingClientRect() }))
          .filter(({ r }) => r.height < 48 || r.width < 48)
          .map(({ t, r }) => `${t} ${Math.round(r.width)}x${Math.round(r.height)}`),
      );
      expect(small).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
      // mixed-direction tokens in the preview are isolated (M3-D7): ranges and doses scan left-to-right
      const preview = page.getByRole("region", { name: L(locale, "report.preview.title") });
      await expect(preview.locator('bdi[dir="ltr"]').filter({ hasText: /^0–3$/ }).first()).toBeVisible();
      await expect(preview.locator('bdi[dir="ltr"]').filter({ hasText: /^1\/8/ }).first()).toBeVisible();
      await expect(preview.getByRole("heading", { level: 2 })).toHaveCount(6);
    });
  }
}
