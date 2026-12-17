/**
 * Static site generation (M5-D3, agent call 9). Runs after the client build (`vite build`), as an SSR bundle:
 * writes every page as plain HTML (no hydration), the 404 page, and the two sample PDFs rendered by the app's own
 * A4 renderer from the synthetic core sample (so the landing sample IS the product's report).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { sampleReportModels } from "@app/core/sample";
import { renderReportPdf } from "@app/web-app/pdf";
import { LOCALES, PAGES, routeFor, type Locale } from "./content.ts";
import { Document, HomePage, LegalPage, NotFoundPage, type Assets } from "./site.tsx";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIST = path.join(ROOT, "dist");
const FONTS = path.resolve(ROOT, "../../assets/fonts/heebo");

function readAssets(): Assets {
  const manifestPath = path.join(DIST, ".vite", "manifest.json");
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as Record<string, { file: string; css?: string[] }>;
  const entry = manifest["src/client.ts"];
  if (!entry) throw new Error("[prerender] client entry missing from the Vite manifest");
  fs.rmSync(path.join(DIST, ".vite"), { recursive: true, force: true });
  const fonts = fs.readdirSync(path.join(DIST, "assets")).filter((f) => f.endsWith(".woff2"));
  const pick = (needle: string) => {
    const f = fonts.find((x) => x.startsWith(needle));
    if (!f) throw new Error(`[prerender] font ${needle} not emitted`);
    return `/assets/${f}`;
  };
  return {
    js: `/${entry.file}`,
    css: (entry.css ?? []).map((c) => `/${c}`),
    preloadFonts: { he: [pick("heebo-hebrew-700-normal"), pick("heebo-hebrew-400-normal")], en: [pick("heebo-latin-700-normal"), pick("heebo-latin-400-normal")] },
  };
}

function write(route: string, el: ReactElement): void {
  const file = route.endsWith("/") ? path.join(DIST, route, "index.html") : path.join(DIST, route);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `<!doctype html>\n${renderToStaticMarkup(el)}\n`);
}

async function main(): Promise<void> {
  const assets = readAssets();
  const samples = sampleReportModels();
  for (const l of LOCALES) {
    for (const p of PAGES) {
      write(
        routeFor(l, p),
        <Document l={l} page={p} assets={assets}>
          {p === "home" ? <HomePage l={l} samples={samples} /> : <LegalPage l={l} page={p} />}
        </Document>,
      );
    }
  }
  write(
    "404.html",
    <Document l="he" page="home" assets={assets} meta={{ title: "הדף לא נמצא · Page not found", description: "הדף שחיפשת לא נמצא באתר. אפשר לחזור לעמוד הבית ולהמשיך משם. The page you were looking for was not found." }}>
      <NotFoundPage />
    </Document>,
  );
  const fonts = { regular: new Uint8Array(fs.readFileSync(path.join(FONTS, "Heebo-Regular-subset.ttf"))), bold: new Uint8Array(fs.readFileSync(path.join(FONTS, "Heebo-Bold-subset.ttf"))) };
  fs.mkdirSync(path.join(DIST, "sample"), { recursive: true });
  for (const l of ["he", "en"] as const satisfies readonly Locale[]) {
    const r = await renderReportPdf(samples[l], fonts);
    if (r.overflow || r.missingGlyphs.length > 0) throw new Error(`[prerender] sample PDF (${l}) overflow=${r.overflow} missing=${r.missingGlyphs.join("")}`);
    fs.writeFileSync(path.join(DIST, "sample", `sample-report-${l}.pdf`), r.bytes);
  }
  console.log(`[prerender] ${LOCALES.length * PAGES.length} pages + 404 + 2 sample PDFs -> ${path.relative(process.cwd(), DIST)}`);
}

main().catch((e: unknown) => {
  console.error(e);
  process.exit(1);
});
