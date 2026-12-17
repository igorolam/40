import { readFileSync } from "node:fs";
import { PDFDocument } from "pdf-lib";
import { test, expect, type Page } from "@playwright/test";
import { brandConfig } from "@app/core";
import he from "../src/i18n/he.json" with { type: "json" };
import en from "../src/i18n/en.json" with { type: "json" };

const ORIGIN = "http://127.0.0.1:4174";
const C = { he, en } as const;
type Locale = keyof typeof C;
const HOME: Record<Locale, string> = { he: "/", en: "/en/" };

function watch(page: Page) {
  const urls: string[] = [];
  page.on("request", (r) => urls.push(r.url()));
  return { urls, external: () => urls.filter((u) => !u.startsWith(ORIGIN) && !u.startsWith("data:") && !u.startsWith("blob:")) };
}
async function cspViolations(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __csp: string[] };
    w.__csp = [];
    document.addEventListener("securitypolicyviolation", (e) => w.__csp.push(`${e.violatedDirective} ${e.blockedURI}`));
  });
  return () => page.evaluate(() => (window as unknown as { __csp: string[] }).__csp);
}

for (const l of ["he", "en"] as const) {
  test(`@landing G5-2 (${l}) hero: identity-first h1, ONE primary CTA above the fold to the app origin, no cookies, 0 external requests, strict headers`, async ({ page, context }) => {
    const net = watch(page);
    const csp = await cspViolations(page);
    const errors: string[] = [];
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    const res = await page.goto(HOME[l]);
    const h = res!.headers();
    expect(h["content-security-policy"]).toMatch(/default-src 'none'/);
    expect(h["content-security-policy"]).toMatch(/script-src 'self'/);
    expect(h["content-security-policy"]).toMatch(/frame-ancestors 'none'/);
    expect(h["content-security-policy"]).not.toMatch(/unsafe-inline|unsafe-eval|https?:/);
    expect(h["x-content-type-options"]).toBe("nosniff");
    expect(h["referrer-policy"]).toBe("no-referrer");
    await expect(page.locator("html")).toHaveAttribute("lang", l);
    await expect(page.locator("html")).toHaveAttribute("dir", l === "he" ? "rtl" : "ltr");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(C[l].hero.title);
    const ctas = page.locator('[data-cta="primary"]');
    await expect(ctas).toHaveCount(1);
    await expect(ctas).toHaveAttribute("href", `${brandConfig.appOrigin}/`);
    await expect(ctas).toBeInViewport({ ratio: 1 });
    const box = (await ctas.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(48);
    // every other link to the app is secondary; no forms, no checkout widgets, no iframes
    await expect(page.locator("form, iframe")).toHaveCount(0);
    await page.waitForLoadState("networkidle");
    expect(await context.cookies()).toEqual([]);
    expect(await page.evaluate(() => document.cookie)).toBe("");
    expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0]);
    expect(net.external()).toEqual([]);
    expect(await csp()).toEqual([]);
    expect(errors).toEqual([]);
    // fonts are local WOFF2
    expect(net.urls.filter((u) => u.endsWith(".woff2")).length).toBeGreaterThan(0);
    expect(net.urls.filter((u) => /\.(woff2?|ttf)$/.test(u)).every((u) => u.startsWith(`${ORIGIN}/assets/`))).toBe(true);
    // no horizontal overflow at 390 px
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  });

  test(`@landing G5-2 (${l}) interactive sample A4 report: no login, HE/EN toggle, real 1-page A4 sample PDF`, async ({ page }, info) => {
    const net = watch(page);
    await page.goto(HOME[l]);
    const region = page.getByRole("region", { name: C[l].sample.title });
    await expect(region).toBeVisible();
    const group = region.getByRole("group", { name: C[l].sample.toggleLabel });
    const btnHe = group.getByRole("button", { name: C[l].sample.toggleHe, exact: true });
    const btnEn = group.getByRole("button", { name: C[l].sample.toggleEn, exact: true });
    const visiblePreview = region.locator("[data-sample-preview]:visible");
    await expect(visiblePreview).toHaveCount(1);
    await expect(visiblePreview).toHaveAttribute("lang", l);
    await expect(l === "he" ? btnHe : btnEn).toHaveAttribute("aria-pressed", "true");
    // page-locale sample content: exact doses, patch, bleeding table, safety footer
    const doseText = l === "en" ? /1\.5 pumps/ : /1\.5\s*לחיצות/;
    await expect(visiblePreview).toContainText(doseText);
    await expect(visiblePreview).toContainText("50 mcg/24h");
    await expect(visiblePreview.getByRole("table").first()).toBeVisible();
    // toggle to the other language
    const other: Locale = l === "he" ? "en" : "he";
    await (other === "en" ? btnEn : btnHe).click();
    await expect(region.locator("[data-sample-preview]:visible")).toHaveAttribute("lang", other);
    await expect(region.locator("[data-sample-preview]:visible")).toHaveAttribute("dir", other === "he" ? "rtl" : "ltr");
    await expect(other === "en" ? btnEn : btnHe).toHaveAttribute("aria-pressed", "true");
    await expect(l === "he" ? btnHe : btnEn).toHaveAttribute("aria-pressed", "false");
    await expect(region.locator("[data-sample-preview]:visible")).toContainText(other === "en" ? /1\.5 pumps/ : /1\.5\s*לחיצות/);
    // and back
    await (l === "he" ? btnHe : btnEn).click();
    await expect(region.locator("[data-sample-preview]:visible")).toHaveAttribute("lang", l);
    // the downloadable sample is the real 1-page A4 PDF (static file, no login)
    for (const [label, lang] of [[C[l].sample.downloadHe, "he"], [C[l].sample.downloadEn, "en"]] as const) {
      const wait = page.waitForEvent("download");
      await region.getByRole("link", { name: label }).click();
      const dl = await wait;
      const file = info.outputPath(`sample-${lang}.pdf`);
      await dl.saveAs(file);
      const doc = await PDFDocument.load(new Uint8Array(readFileSync(file)));
      expect(doc.getPageCount()).toBe(1);
      const { width, height } = doc.getPage(0).getSize();
      expect([Math.round(width * 100) / 100, Math.round(height * 100) / 100]).toEqual([595.28, 841.89]);
    }
    expect(net.external()).toEqual([]);
  });

  test(`@landing G5-2 (${l}) sections, SEO head, legal pages, language switch`, async ({ page }) => {
    const net = watch(page);
    await page.goto(HOME[l]);
    const title = await page.title();
    expect(title.length).toBeLessThanOrEqual(60);
    const desc = (await page.locator('meta[name="description"]').getAttribute("content"))!;
    expect(desc.length).toBeLessThanOrEqual(155);
    expect(desc.length).toBeGreaterThan(50);
    await expect(page.locator('link[rel="alternate"][hreflang="he"]')).toHaveCount(1);
    await expect(page.locator('link[rel="alternate"][hreflang="en"]')).toHaveCount(1);
    for (const h of [C[l].sample.title, C[l].privacy.title, C[l].story.title, C[l].pricing.title, C[l].openDoor.title, C[l].faq.title]) {
      await expect(page.getByRole("heading", { level: 2, name: h, exact: true })).toBeVisible();
    }
    await expect(page.locator("details")).toHaveCount(5);
    await expect(page.getByRole("table", { name: C[l].privacy.caption.replace("{brand}", brandConfig.displayName[l]) })).toBeVisible();
    await expect(page.getByText(brandConfig.supportEmail).first()).toBeVisible();
    // language switch
    await page.getByRole("link", { name: C[l].nav.langSwitchLabel }).click();
    await expect(page.locator("html")).toHaveAttribute("lang", l === "he" ? "en" : "he");
    await page.goto(HOME[l]);
    for (const key of ["privacy", "terms", "refund"] as const) {
      await page.goto(HOME[l]);
      await page.getByRole("contentinfo").getByRole("link", { name: C[l].footer[key], exact: true }).click();
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(C[l].legal[key].title);
      await expect(page.getByText(C[l].legal.draft)).toBeVisible();
      expect((await page.title()).length).toBeLessThanOrEqual(60);
    }
    expect(net.external()).toEqual([]);
  });
}

test("@landing G5-2 the sample-report island ships no framework runtime and no third-party code", async ({ page }) => {
  const js: string[] = [];
  page.on("response", async (r) => {
    if (r.url().endsWith(".js")) js.push(await r.text());
  });
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  const total = js.reduce((n, s) => n + s.length, 0);
  expect(js.length).toBeGreaterThan(0);
  expect(total).toBeLessThan(10_000); // progressive enhancement only (toggle); React runs at build time
});
