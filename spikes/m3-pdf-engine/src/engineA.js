// THROWAWAY spike — Candidate A: pdf-lib + @pdf-lib/fontkit + bidi-js.
// Pipeline per paragraph: logical text -> greedy line breaking on LOGICAL order (width is order-independent)
// -> per line: UAX#9 levels (bidi-js) -> mirror brackets in RTL runs -> reverse segments -> draw visual string.
import { PDFDocument, rgb } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import bidiFactory from "bidi-js";
import { A4 } from "./fixture.js";

const bidi = bidiFactory();

// fontkit auto-detects the script of every string it lays out and REVERSES the glyphs when the script is
// RTL (Hebrew). pdf-lib passes no direction, so a pre-reordered visual line would be reversed twice.
// Wrapping the public `registerFontkit` object pins direction to 'ltr' => "visual order in, glyphs out".
const ltrFontkit = (pinLtr) => ({
  create(buf, name) {
    const f = fontkit.create(buf, name);
    if (pinLtr) {
      const layout = f.layout.bind(f);
      f.layout = (s, features) => layout(s, features, undefined, undefined, "ltr");
    }
    return f;
  },
});

// Explicit directional formatting characters (LRI/RLI/FSI/PDI, LRE..PDF, LRM/RLM/ALM) carry no glyph:
// they steer UAX#9 and are removed AFTER reordering (UAX#9 L1/X9) so fontkit never draws .notdef boxes.
const BIDI_CONTROLS = /[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/g;

export function toVisual(line, base) {
  const res = bidi.getEmbeddingLevels(line, base);
  const chars = line.split("");
  // NOTE: getMirroredCharactersMap takes the raw `levels` array, getReorderSegments takes the result object.
  for (const [i, ch] of bidi.getMirroredCharactersMap(line, res.levels)) chars[i] = ch;
  for (const [s, e] of bidi.getReorderSegments(line, res)) {
    const seg = chars.slice(s, e + 1).reverse();
    chars.splice(s, e - s + 1, ...seg);
  }
  return chars.join("").replace(BIDI_CONTROLS, "");
}

function wrap(text, font, size, maxWidth) {
  const words = text.split(" ");
  const lines = [];
  let cur = "";
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (cur && font.widthOfTextAtSize(next, size) > maxWidth) {
      lines.push(cur);
      cur = w;
    } else cur = next;
  }
  if (cur) lines.push(cur);
  return lines;
}

export async function renderA(report, fonts, opts = {}) {
  const rtl = report.lang === "he";
  const base = rtl ? "rtl" : "ltr";
  const doc = await PDFDocument.create();
  doc.registerFontkit(ltrFontkit(opts.pinLtr !== false));
  doc.setTitle(report.title);
  doc.setLanguage(rtl ? "he-IL" : "en");
  const regular = await doc.embedFont(fonts.regular, { subset: true });
  const bold = await doc.embedFont(fonts.bold, { subset: true });
  const page = doc.addPage([A4.width, A4.height]);
  const M = 40;
  const W = A4.width - 2 * M;
  const ink = rgb(0.1, 0.1, 0.1);
  const muted = rgb(0.33, 0.33, 0.33);
  let y = A4.height - M;

  // Draw one logical paragraph inside [x0, x0+w], aligned to the start edge of `base`.
  const para = (text, { font = regular, size = 9.5, x0 = M, w = W, color = ink, lead = 1.35 } = {}) => {
    const lines = wrap(text, font, size, w);
    for (const l of lines) {
      y -= size * lead;
      const vis = toVisual(l, base);
      const lw = font.widthOfTextAtSize(vis, size);
      page.drawText(vis, { x: rtl ? x0 + w - lw : x0, y, size, font, color });
    }
    return lines.length;
  };

  // Table: columns are listed in LOGICAL order; in RTL the first column sits at the right edge.
  const table = (head, rows, fr) => {
    const total = fr.reduce((a, b) => a + b, 0);
    const widths = fr.map((f) => (W * f) / total);
    const colX = [];
    let acc = 0;
    for (const cw of widths) {
      colX.push(rtl ? M + W - acc - cw : M + acc);
      acc += cw;
    }
    const pad = 3;
    const row = (cells, font, size) => {
      const top = y;
      let minY = y;
      cells.forEach((c, i) => {
        y = top;
        para(String(c), { font, size, x0: colX[i] + pad, w: widths[i] - 2 * pad, lead: 1.3 });
        minY = Math.min(minY, y);
      });
      y = minY - 3;
      page.drawLine({ start: { x: M, y: y }, end: { x: M + W, y: y }, thickness: 0.4, color: muted });
    };
    row(head, bold, 8.5);
    for (const r of rows) row(r, regular, 8.5);
  };

  para(report.title, { font: bold, size: 15 });
  para(report.period, { size: 9, color: muted });
  y -= 4;
  para(report.intro);
  y -= 6;
  para(report.symptomsTitle, { font: bold, size: 11 });
  table(report.symptomsHead, report.symptoms, [3, 2, 2, 1]);
  y -= 6;
  para(report.regimenTitle, { font: bold, size: 11 });
  for (const r of report.regimen) para(`• ${r}`);
  para(report.doseEventsLine, { color: muted });
  y -= 6;
  para(report.bleedingTitle, { font: bold, size: 11 });
  table(report.bleedingHead, report.bleeding, [2, 1.3, 1.1, 5]);
  y -= 6;
  para(report.adherence);
  // Disclaimer + safety footer pinned to the bottom of the page.
  const yBody = y;
  y = M + 34;
  page.drawLine({ start: { x: M, y: y + 4 }, end: { x: M + W, y: y + 4 }, thickness: 0.6, color: muted });
  para(report.disclaimer, { size: 8.5, color: muted });
  para(report.safetyFooter, { font: bold, size: 8.5 });
  const bytes = await doc.save();
  return { bytes, overflow: yBody < M + 44 };
}
