import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, type Page, type TestInfo } from "@playwright/test";
import { PDFDocument } from "pdf-lib";
import { L, readStore, tab } from "./m2.helpers";

type Locale = "he" | "en";

/**
 * TEST DATA SETUP ONLY (never used to generate the PDF): writes rows straight into the browser's real IndexedDB,
 * the same way a restored backup would land, then the app is reloaded and reads them through its own code.
 * Writing 90 days of check-ins through the UI would take minutes per test and test nothing new (G2-1 covers it).
 */
export async function putRows(page: Page, store: string, rows: unknown[]): Promise<void> {
  await page.evaluate(
    ({ s, r }) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open("local-health-vault");
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(s, "readwrite");
          for (const row of r) tx.objectStore(s).put(row);
          tx.oncomplete = () => (db.close(), resolve());
          tx.onerror = () => (db.close(), reject(tx.error));
        };
      }),
    { s: store, r: rows },
  );
}

/** Civil date `n` days from `base` (pure integer day-number math, H. Hinnant's algorithms; no Date, no timezone). */
export function civilAdd(base: string, n: number): string {
  const [y0, m, d] = base.split("-").map(Number) as [number, number, number];
  const y = m <= 2 ? y0 - 1 : y0;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  const z = era * 146097 + doe + n; // day number (epoch 0000-03-01)
  const era2 = Math.floor(z / 146097);
  const doe2 = z - era2 * 146097;
  const yoe2 = Math.floor((doe2 - Math.floor(doe2 / 1460) + Math.floor(doe2 / 36524) - Math.floor(doe2 / 146096)) / 365);
  const doy2 = doe2 - (365 * yoe2 + Math.floor(yoe2 / 4) - Math.floor(yoe2 / 100));
  const mp = Math.floor((5 * doy2 + 2) / 153);
  const dd = doy2 - Math.floor((153 * mp + 2) / 5) + 1;
  const mm = mp < 10 ? mp + 3 : mp - 9;
  const yy = yoe2 + era2 * 400 + (mm <= 2 ? 1 : 0);
  return `${yy}-${String(mm).padStart(2, "0")}-${String(dd).padStart(2, "0")}`;
}

function lcg(seed: number) {
  let s = seed >>> 0;
  return (mod: number) => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s % mod;
  };
}

/** 90 (or `days`) deterministic check-ins ending on `today`, for the given tracked symptoms and products. */
export function checkInRows(today: string, days: number, o: { symptoms: string[]; itemIds: string[]; bleedingEvery: number; seed?: number }) {
  const rnd = lcg(o.seed ?? 7);
  const intensities = ["spotting", "light", "medium", "heavy"] as const;
  const statuses = ["taken", "taken", "taken", "late", "missed", "patch_fell"] as const;
  return Array.from({ length: days }, (_, k) => {
    const i = days - 1 - k;
    const date = civilAdd(today, -i);
    return {
      date,
      symptoms: Object.fromEntries(o.symptoms.map((s) => [s, rnd(4)])),
      nightWakingsCount: rnd(5),
      wokeAround3am: rnd(3) === 0,
      bleeding: i % o.bleedingEvery === 0 ? { intensity: intensities[rnd(4)], clots: true, pain: rnd(4) } : { intensity: "none" },
      adherence: o.itemIds.map((id) => ({ regimenItemId: id, status: statuses[rnd(6)] })),
      updatedAt: `${date}T21:00:00.000Z`,
    };
  });
}

export async function itemIds(page: Page): Promise<string[]> {
  return (await readStore<{ id: string }>(page, "regimenItems")).map((i) => i.id);
}

/** Records every request the PAGE makes and flags any that leave the app origin. */
export function trackRequests(page: Page, origin: string) {
  const urls: string[] = [];
  page.on("request", (r) => urls.push(r.url()));
  return {
    urls,
    crossOrigin: () => urls.filter((u) => !u.startsWith(origin) && !u.startsWith("blob:") && !u.startsWith("data:")),
  };
}

export async function openReport(page: Page, locale: Locale, range: "30d" | "90d" | "6m" | "since_change" = "90d") {
  await tab(page, locale, "report").click();
  await expect(page.getByRole("heading", { level: 1, name: L(locale, "report.title") })).toBeVisible();
  await page.getByRole("radio", { name: L(locale, `report.range.${range}`), exact: true }).check();
}

/** Real user click on the download button; returns the PDF bytes and click->download wall time. */
export async function downloadPdf(page: Page, locale: Locale, info: TestInfo, name: string) {
  const button = page.getByRole("button", { name: L(locale, "report.download") });
  await expect(button).toBeEnabled();
  const wait = page.waitForEvent("download");
  const t0 = Date.now();
  await button.click();
  const dl = await wait;
  const ms = Date.now() - t0;
  expect(dl.suggestedFilename()).toMatch(/^doctor-report-\d{4}-\d{2}-\d{2}\.pdf$/);
  const file = info.outputPath(`${name}.pdf`);
  await dl.saveAs(file);
  const bytes = new Uint8Array(readFileSync(file));
  return { bytes, ms, file };
}

export async function expectOneA4Page(bytes: Uint8Array) {
  const doc = await PDFDocument.load(bytes);
  expect(doc.getPageCount()).toBe(1);
  const { width, height } = doc.getPage(0).getSize();
  expect([Math.round(width * 100) / 100, Math.round(height * 100) / 100]).toEqual([595.28, 841.89]);
}

/** Poppler text layer (CI installs poppler-utils). */
export function pdfText(file: string): string {
  return execFileSync("pdftotext", ["-enc", "UTF-8", file, "-"], { encoding: "utf8" });
}

/** When PDF_PREVIEW_DIR is set, renders the downloaded PDF to PNG for the founder's visual audit (M3-D10). */
export function maybeRenderPreview(file: string, name: string) {
  const dir = process.env.PDF_PREVIEW_DIR;
  if (!dir) return;
  const out = fileURLToPath(new URL(`../../../${dir}/`, import.meta.url));
  mkdirSync(out, { recursive: true });
  writeFileSync(`${out}${name}.pdf`, readFileSync(file));
  execFileSync("pdftoppm", ["-png", "-r", "110", "-singlefile", file, `${out}${name}`]);
  // G3-6 (screen part): the page is drawn in grayscale only, so a grayscale render is byte-identical to the colour one.
  execFileSync("pdftoppm", ["-png", "-r", "110", "-gray", "-singlefile", file, `${file}-grayscale`]);
  if (!readFileSync(`${out}${name}.png`).equals(readFileSync(`${file}-grayscale.png`))) throw new Error(`${name}: grayscale render differs from colour render`);
}
