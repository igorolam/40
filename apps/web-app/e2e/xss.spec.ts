import { test, expect } from "@playwright/test";
import { trackCspViolations } from "./helpers";
import { addProduct, L, onboard, tab } from "./m2.helpers";
import { downloadPdf, openReport, pdfText, trackRequests } from "./m3.helpers";
import { ORIGIN } from "./m4.helpers";

const P = `<img src=x onerror="window.__xss=true">`;
const P2 = `"><svg onload=window.__xss=true>`;
const P3 = `<script>window.__xss=true</script>`;
const squash = (s: string) => s.replace(/[\s\u2066-\u2069\u200e\u200f]+/g, "");

test("@xss G4-8 payloads in freeNote, brandOrName, priorLabNotes, otherMedsAndHistory, doctorQuestions stay inert text in UI and PDF", async ({ page }, info) => {
  const csp = await trackCspViolations(page);
  const req = trackRequests(page, ORIGIN);
  const dialogs: string[] = [];
  page.on("dialog", (d) => (dialogs.push(d.message()), void d.dismiss()));
  await onboard(page, { locale: "en", symptoms: ["fatigue"], onHrt: true });
  // freeNote (Today)
  await page.getByLabel(L("en", "today.note")).fill(P);
  // brandOrName (HRT wizard)
  await tab(page, "en", "hrt").click();
  await addProduct(page, "en", { name: P, category: "estrogen" });
  await expect(page.getByRole("heading", { level: 2, name: P })).toBeVisible();
  // report free text
  await openReport(page, "en");
  await page.getByLabel(L("en", "report.notes.labs")).fill(P);
  await page.getByLabel(L("en", "report.notes.meds")).fill(P2);
  await page.getByLabel(L("en", "report.edit.question").replace("{n}", "1")).fill(P3);
  const preview = page.getByRole("region", { name: L("en", "report.preview.title") });
  await expect(preview.getByText(P, { exact: false }).first()).toBeVisible();
  await expect(preview.getByText(P2, { exact: false }).first()).toBeVisible();
  await expect(preview.getByText(P3, { exact: false }).first()).toBeVisible();
  const { file } = await downloadPdf(page, "en", info, "xss");
  const text = squash(pdfText(file));
  for (const p of [P, P2, P3]) expect(text, p).toContain(squash(p).slice(0, 18));
  expect(text).toContain(squash(P)); // the full labs payload is in the PDF text layer as plain characters
  // back on Today: the saved note renders as the field's text value
  await tab(page, "en", "today").click();
  await expect(page.getByLabel(L("en", "today.note"))).toHaveValue(P);

  expect(await page.evaluate(() => (window as unknown as { __xss?: unknown }).__xss)).toBeUndefined();
  expect(await page.locator("img[src='x'], svg[onload], script:not([src])").count()).toBe(0);
  expect(dialogs).toEqual([]);
  expect(req.urls.filter((u) => /\/x$/.test(u))).toEqual([]); // the inert <img src=x> never fetched
  expect(await csp()).toEqual([]);
  expect(req.crossOrigin()).toEqual([]);
});
