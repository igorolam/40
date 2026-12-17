import { describe, expect, it } from "vitest";
import { auditCopy } from "./copyAudit.ts";
import { messages } from "./i18n/index.ts";
import { buildReportModel, reportPlainText } from "./reportModel.ts";
import { DailyCheckInSchema, DoseChangeEventSchema, HrtRegimenItemSchema } from "./schema.ts";
import { SAMPLE_TODAY, sampleReportInput, sampleReportModels } from "./sampleReport.ts";

describe("sample report (landing preview, M5-D3): synthetic, deterministic, schema-valid", () => {
  it.each(["he", "en"] as const)("sample: %s data passes the strict domain schemas", (l) => {
    const input = sampleReportInput(l);
    expect(input.today).toBe(SAMPLE_TODAY);
    for (const i of input.items) expect(HrtRegimenItemSchema.safeParse(i).success, JSON.stringify(i)).toBe(true);
    for (const e of input.events) expect(DoseChangeEventSchema.safeParse(e).success, JSON.stringify(e)).toBe(true);
    for (const c of input.checkIns) expect(DailyCheckInSchema.safeParse(c).success, JSON.stringify(c)).toBe(true);
    expect(input.checkIns.length).toBeGreaterThanOrEqual(80);
  });
  it("sample: deterministic (two builds are deep-equal)", () => {
    expect(sampleReportInput("he")).toEqual(sampleReportInput("he"));
    expect(sampleReportModels()).toEqual(sampleReportModels());
  });
  it("sample: showcases a 1.5-pump gel, a twice-weekly 50 mcg/24h patch and a progestogen", () => {
    const en = reportPlainText(buildReportModel(sampleReportInput("en")));
    expect(en).toMatch(/Oestrogel — .*1\.5 pumps/);
    expect(en).toMatch(/Evorel 50 — .*50 mcg\/24h.*Patch.*Twice weekly/);
    expect(en).toMatch(/Utrogestan — .*100 mg/);
    const he = reportPlainText(buildReportModel(sampleReportInput("he")));
    expect(he).toContain("1.5");
    expect(he).toContain("mcg/24h");
    expect(he).toMatch(/[\u0590-\u05FF]/);
  });
  it.each(["he", "en"] as const)("sample: %s bleeding table maps logged bleeding to the cited window labels (BMS mapping)", (l) => {
    const m = buildReportModel(sampleReportInput(l));
    const bleeding = m.sections.find((s) => s.id === "bleeding")!;
    const table = bleeding.blocks.find((b) => b.kind === "table");
    expect(table).toBeDefined();
    const text = reportPlainText(m);
    const windowLabels = ["clinical.window.initiation.within", "clinical.window.change.within"].map((k) => messages[l][k as keyof (typeof messages)["en"]].split("{")[0]!.trim());
    expect(windowLabels.some((w) => text.includes(w))).toBe(true);
    expect(text).toContain(messages[l]["clinical.safetyFooter"]);
    expect(text).toContain(messages[l]["clinical.disclaimer"]);
  });
  it("sample: models for both locales, right direction", () => {
    const { he, en } = sampleReportModels();
    expect([he.locale, he.dir, en.locale, en.dir]).toEqual(["he", "rtl", "en", "ltr"]);
  });
  it.each(["he", "en"] as const)("sample: %s report text passes the copy audit", (l) => {
    expect(auditCopy(reportPlainText(buildReportModel(sampleReportInput(l))), l)).toEqual([]);
  });
});
