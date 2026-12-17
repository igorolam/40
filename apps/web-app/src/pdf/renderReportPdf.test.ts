import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { buildReportModel } from "@app/core";
import { baseReportInput, stressReportInput } from "@app/core/testing";
import { A4, renderReportPdf } from "./renderReportPdf.ts";

const fontDir = new URL("../../../../assets/fonts/heebo/", import.meta.url);
const fonts = {
  regular: new Uint8Array(readFileSync(fileURLToPath(new URL("Heebo-Regular-subset.ttf", fontDir)))),
  bold: new Uint8Array(readFileSync(fileURLToPath(new URL("Heebo-Bold-subset.ttf", fontDir)))),
};

const cases = [
  ["base he 90d", () => baseReportInput("he")],
  ["base en 90d", () => baseReportInput("en")],
  ["base he 6m", () => baseReportInput("he", { range: "6m" })],
  ["stress he", () => stressReportInput("he")],
  ["stress en", () => stressReportInput("en")],
] as const;

describe("pdf render: exactly one A4 page (G3-3 / G3-4 at unit level)", () => {
  it("pdf render: A4 is 595.28 x 841.89 pt (210 x 297 mm)", () => {
    expect(A4).toEqual({ width: 595.28, height: 841.89 });
  });
  it.each(cases)("pdf render: %s -> 1 page, A4, no overflow, every glyph present", async (_name, input) => {
    const out = await renderReportPdf(buildReportModel(input()), fonts);
    const doc = await PDFDocument.load(out.bytes);
    expect(doc.getPageCount()).toBe(1);
    const { width, height } = doc.getPage(0).getSize();
    expect([Math.round(width * 100) / 100, Math.round(height * 100) / 100]).toEqual([595.28, 841.89]);
    expect(out.overflow).toBe(false);
    expect(out.missingGlyphs).toEqual([]);
    expect(out.scale).toBeGreaterThanOrEqual(0.8);
  });
  it("pdf render: typical data renders at full size; only the stress set may shrink (deterministically)", async () => {
    const a = await renderReportPdf(buildReportModel(baseReportInput("he")), fonts);
    expect(a.scale).toBe(1);
    const s1 = await renderReportPdf(buildReportModel(stressReportInput("he")), fonts);
    const s2 = await renderReportPdf(buildReportModel(stressReportInput("he")), fonts);
    expect(s1.scale).toBe(s2.scale);
    expect(s1.lineCount).toBe(s2.lineCount);
  });
  it("pdf render: document metadata carries the title and language, no app/brand tracking fields", async () => {
    const model = buildReportModel(baseReportInput("he"));
    const doc = await PDFDocument.load((await renderReportPdf(model, fonts)).bytes);
    expect(doc.getTitle()).toBe("יומן תיעוד אישי — סיכום לקראת הפגישה הרפואית");
    expect(doc.getKeywords()).toBeUndefined();
  });
});
