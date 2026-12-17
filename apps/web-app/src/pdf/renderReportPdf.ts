/**
 * 1-page A4 PDF from the shared ReportModel (ADR-004). Lazy chunk only: imported by the Report screen on demand.
 *
 * 1-page guarantee, part 2 (fit): the model already caps rows/notes deterministically; here the page is laid out at
 * scale 1 and, only if the content would reach the pinned footer, re-laid out at the next smaller step of
 * FIT_SCALES. Same input + same fonts => same layout. `overflow` is true only if even the smallest step overflows
 * (unit + e2e tests assert it never does for the max-length stress dataset).
 */
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, rgb, type PDFFont, type PDFPage, type RGB } from "pdf-lib";
import { isolateLtrRuns, plainText, type ReportBlock, type ReportModel, type RichText } from "@app/core";
import { paragraphDirection, stripBidiControls, toVisual, type Direction } from "./bidiLine.ts";
import { ltrPinnedFontkit } from "./pinnedFontkit.ts";
import { wrapRichText } from "./wrap.ts";

export const A4 = Object.freeze({ width: 595.28, height: 841.89 });
export const FIT_SCALES = [1, 0.95, 0.9, 0.85, 0.8, 0.75] as const;
const MARGIN = 34;
const WIDTH = A4.width - 2 * MARGIN;
/** Grayscale-only palette: prints the same on a B&W printer (G3-6). */
const INK = rgb(0.08, 0.08, 0.08);
const MUTED = rgb(0.27, 0.27, 0.27);
const RULE = rgb(0.55, 0.55, 0.55);
const NOTE_MAX_LINES = 4;
const QUESTION_MAX_LINES = 3;
const LIST_ITEM_MAX_LINES = 2;
const CELL_MAX_LINES = 3;

export interface PdfFonts {
  readonly regular: Uint8Array;
  readonly bold: Uint8Array;
}
export interface PdfResult {
  readonly bytes: Uint8Array;
  readonly scale: number;
  readonly overflow: boolean;
  readonly lineCount: number;
  /** Characters the embedded font cannot draw (would print as empty boxes). */
  readonly missingGlyphs: readonly string[];
}

type Op = { kind: "text"; x: number; y: number; text: string; size: number; font: PDFFont; color: RGB } | { kind: "rule"; y: number; x0: number; x1: number; thickness: number };

interface Style {
  readonly font: PDFFont;
  readonly size: number;
  readonly color: RGB;
  readonly lead?: number;
  readonly maxLines?: number;
}

class Layout {
  readonly ops: Op[] = [];
  y = A4.height - MARGIN;
  constructor(
    private readonly fonts: { regular: PDFFont; bold: PDFFont },
    readonly dir: Direction,
    readonly k: number,
  ) {}

  get regular() {
    return this.fonts.regular;
  }
  get bold() {
    return this.fonts.bold;
  }

  /** Draws `rt` wrapped inside [x0, x0 + w], aligned to the start edge of its direction. Returns the lines drawn. */
  para(rt: RichText, st: Style, x0 = MARGIN, w = WIDTH, auto = false): number {
    const size = st.size * this.k;
    const measure = (s: string) => st.font.widthOfTextAtSize(stripBidiControls(s), size);
    const lines = wrapRichText(rt, { measure, maxWidth: w, ...(st.maxLines !== undefined ? { maxLines: st.maxLines } : {}) });
    const dir = auto ? paragraphDirection(plainText(rt), this.dir) : this.dir;
    for (const l of lines) {
      this.y -= size * (st.lead ?? 1.27);
      const vis = toVisual(l, dir);
      const lw = st.font.widthOfTextAtSize(vis, size);
      this.ops.push({ kind: "text", x: dir === "rtl" ? x0 + w - lw : x0, y: this.y, text: vis, size, font: st.font, color: st.color });
    }
    return lines.length;
  }

  gap(pt: number) {
    this.y -= pt * this.k;
  }

  rule(thickness = 0.5) {
    this.ops.push({ kind: "rule", y: this.y, x0: MARGIN, x1: MARGIN + WIDTH, thickness });
  }

  /** Columns are in LOGICAL order; in RTL the first column sits at the right edge. */
  table(head: readonly RichText[], rows: ReadonlyArray<readonly RichText[]>, fr: readonly number[]) {
    const total = fr.reduce((a, b) => a + b, 0);
    const widths = fr.map((f) => (WIDTH * f) / total);
    const xs: number[] = [];
    let acc = 0;
    for (const cw of widths) {
      xs.push(this.dir === "rtl" ? MARGIN + WIDTH - acc - cw : MARGIN + acc);
      acc += cw;
    }
    const pad = 2.5 * this.k;
    const row = (cells: readonly RichText[], font: PDFFont) => {
      const top = this.y;
      let bottom = top;
      cells.forEach((c, i) => {
        this.y = top;
        this.para(c, { font, size: 7.5, color: INK, lead: 1.22, maxLines: CELL_MAX_LINES }, xs[i]! + pad, widths[i]! - 2 * pad);
        bottom = Math.min(bottom, this.y);
      });
      this.y = bottom - 1.9 * this.k;
      this.ops.push({ kind: "rule", y: this.y, x0: MARGIN, x1: MARGIN + WIDTH, thickness: 0.3 });
    };
    row(head, this.bold);
    for (const r of rows) row(r, this.regular);
  }

  grid(items: readonly RichText[], columns: number) {
    const cw = WIDTH / columns;
    for (let i = 0; i < items.length; i += columns) {
      const top = this.y;
      let bottom = top;
      items.slice(i, i + columns).forEach((it, j) => {
        this.y = top;
        const x = this.dir === "rtl" ? MARGIN + WIDTH - (j + 1) * cw : MARGIN + j * cw;
        this.para(it, { font: this.regular, size: 7.8, color: INK, lead: 1.3 }, x, cw - 4);
        bottom = Math.min(bottom, this.y);
      });
      this.y = bottom;
    }
  }

  block(b: ReportBlock) {
    switch (b.kind) {
      case "para":
        this.para(b.text, { font: b.tone === "strong" ? this.bold : this.regular, size: 8, color: b.tone === "muted" ? MUTED : INK, ...(b.auto ? { maxLines: NOTE_MAX_LINES } : {}) }, MARGIN, WIDTH, b.auto === true);
        break;
      case "subheading":
        this.gap(1.5);
        this.para(b.text, { font: this.bold, size: 8.2, color: INK });
        break;
      case "fields": {
        const rt: RichText = b.rows.flatMap((r, i) => [...isolateLtrRuns(`${i ? "   ·   " : ""}${r.label}: `), ...r.value]);
        this.para(rt, { font: this.regular, size: 8, color: INK });
        break;
      }
      case "list":
        b.items.forEach((it, i) => {
          const marker = isolateLtrRuns(b.ordered ? `${i + 1}. ` : "• ");
          const auto = b.auto === true;
          this.para([...marker, ...it], { font: this.regular, size: 8, color: INK, maxLines: auto ? QUESTION_MAX_LINES : LIST_ITEM_MAX_LINES }, MARGIN, WIDTH, auto);
        });
        break;
      case "grid":
        this.grid(b.items, b.columns);
        break;
      case "table":
        this.gap(1.5);
        this.rule(0.3);
        this.table(b.head, b.rows, b.widths);
        break;
    }
  }
}

function layout(model: ReportModel, fonts: { regular: PDFFont; bold: PDFFont }, k: number) {
  const L = new Layout(fonts, model.dir, k);
  for (const [i, s] of model.sections.entries()) {
    if (i === 0) {
      L.para(s.title, { font: fonts.bold, size: 13.5, color: INK });
      L.gap(1);
    } else {
      L.gap(4.5);
      L.para(s.title, { font: fonts.bold, size: 9.8, color: INK });
      L.gap(1.5);
      L.rule(0.7);
      L.gap(0.5);
    }
    for (const b of s.blocks) L.block(b);
  }
  const contentBottom = L.y;
  // safety footer pinned to the bottom of the page
  const F = new Layout(fonts, model.dir, 1);
  F.y = MARGIN + 18;
  F.rule(0.7);
  F.para(model.safetyFooter, { font: fonts.bold, size: 8.4, color: INK });
  const footerTop = MARGIN + 18 + 6;
  return { ops: [...L.ops, ...F.ops], overflow: contentBottom < footerTop };
}

function draw(page: PDFPage, ops: readonly Op[]) {
  for (const op of ops) {
    if (op.kind === "text") page.drawText(op.text, { x: op.x, y: op.y, size: op.size, font: op.font, color: op.color });
    else page.drawLine({ start: { x: op.x0, y: op.y }, end: { x: op.x1, y: op.y }, thickness: op.thickness, color: RULE });
  }
}

export async function renderReportPdf(model: ReportModel, fontBytes: PdfFonts): Promise<PdfResult> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(ltrPinnedFontkit(fontkit));
  doc.setTitle(plainText(model.title));
  doc.setLanguage(model.locale === "he" ? "he-IL" : "en");
  const fonts = { regular: await doc.embedFont(fontBytes.regular, { subset: true }), bold: await doc.embedFont(fontBytes.bold, { subset: true }) };

  let chosen = layout(model, fonts, FIT_SCALES[0]);
  let scale: number = FIT_SCALES[0];
  for (const k of FIT_SCALES.slice(1)) {
    if (!chosen.overflow) break;
    chosen = layout(model, fonts, k);
    scale = k;
  }
  const page = doc.addPage([A4.width, A4.height]);
  draw(page, chosen.ops);

  const bold = new Set(fonts.bold.getCharacterSet());
  const charset = new Set(fonts.regular.getCharacterSet().filter((c) => bold.has(c)));
  const missing = new Set<string>();
  for (const op of chosen.ops) if (op.kind === "text") for (const ch of op.text) if (ch !== " " && !charset.has(ch.codePointAt(0)!)) missing.add(ch);

  return {
    bytes: await doc.save(),
    scale,
    overflow: chosen.overflow,
    lineCount: chosen.ops.filter((o) => o.kind === "text").length,
    missingGlyphs: [...missing],
  };
}
