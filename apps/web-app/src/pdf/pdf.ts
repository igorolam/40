/**
 * Lazy entry of the PDF engine (ADR-004, M3-D6). Only the Report screen imports this module, through a dynamic
 * `import()`, so pdf-lib, fontkit, bidi-js and the Heebo TTF subset stay out of the initial boot bundle and are
 * budgeted separately (`.size-limit.json`, chunk `assets/pdf-*.js` + `assets/*.ttf`).
 *
 * The fonts are same-origin, hashed build assets (precached by the service worker, so generation works offline);
 * they are read with a same-origin `fetch` (CSP `connect-src 'self'`). The PDF itself is handed back as a Blob for
 * an `<a download>` click: no `fetch(blob:)`, no new CSP sources.
 */
import type { ReportModel } from "@app/core";
import regularUrl from "../../../../assets/fonts/heebo/Heebo-Regular-subset.ttf?url";
import boldUrl from "../../../../assets/fonts/heebo/Heebo-Bold-subset.ttf?url";
import { renderReportPdf, type PdfFonts } from "./renderReportPdf.ts";

let fontsPromise: Promise<PdfFonts> | null = null;

async function readFont(url: string): Promise<Uint8Array> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`font ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}

/** Starts (once) reading both font files; a failure is not cached, so the next attempt retries. */
export function preloadFonts(): Promise<PdfFonts> {
  fontsPromise ??= Promise.all([readFont(regularUrl), readFont(boldUrl)]).then(
    ([regular, bold]) => ({ regular, bold }),
    (e: unknown) => {
      fontsPromise = null;
      throw e;
    },
  );
  return fontsPromise;
}

export async function generateReportPdf(model: ReportModel): Promise<Blob> {
  const out = await renderReportPdf(model, await preloadFonts());
  return new Blob([out.bytes as Uint8Array<ArrayBuffer>], { type: "application/pdf" });
}
