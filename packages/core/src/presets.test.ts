import { describe, expect, it } from "vitest";
import {
  applyPreset,
  CONTRACEPTION_PRESETS,
  defaultRouteForForm,
  defaultUnitForForm,
  HRT_PRESETS,
  LOCAL_VAGINAL_PRESETS,
  NON_HORMONAL_PRESETS,
  ALL_PRESETS,
  REGIMEN_PRESET_GROUPS,
} from "./presets.ts";

const names = (l: readonly { name: string }[]) => l.map((p) => p.name);

describe("presets (FD-5 separation)", () => {
  it("HRT_PRESETS are exactly the systemic list", () => {
    expect(names(HRT_PRESETS)).toEqual([
      "אוורל קונטי", "אוורל 50", "אסטרוג'ל", "אסטרופם", "אנג'ליק", "ליוויאל", "פמוסטון קונטי", "אוטרוגסטן", "פרימולוט נור",
      "Oestrogel", "Evorel", "Utrogestan",
    ]);
  });
  it("LOCAL_VAGINAL / NON_HORMONAL / CONTRACEPTION lists", () => {
    expect(names(LOCAL_VAGINAL_PRESETS)).toEqual(["וגיפם", "אובסטין", "אינטרא רוזה"]);
    expect(names(NON_HORMONAL_PRESETS)).toEqual(["ויאוזה"]);
    expect(names(CONTRACEPTION_PRESETS)).toEqual(["יאז", "גנרה", "נוברינג", "מירנה"]);
    expect(CONTRACEPTION_PRESETS.find((p) => p.name === "מירנה")?.dualUse).toBe(true);
  });
  it("lists are disjoint and ids unique; every mapping is clinician_verification_pending", () => {
    const all = ALL_PRESETS;
    expect(new Set(all.map((p) => p.name)).size).toBe(all.length);
    expect(new Set(all.map((p) => p.id)).size).toBe(all.length);
    for (const p of all) expect(p.verificationStatus).toBe("clinician_verification_pending");
    for (const p of HRT_PRESETS) expect(p.list).toBe("hrt");
    for (const p of LOCAL_VAGINAL_PRESETS) expect(p.list).toBe("local_vaginal");
    for (const p of NON_HORMONAL_PRESETS) expect(p.list).toBe("non_hormonal");
    for (const p of CONTRACEPTION_PRESETS) expect(p.list).toBe("contraception");
  });
  it("the regimen wizard never offers contraception presets (they belong to the profile field)", () => {
    expect(REGIMEN_PRESET_GROUPS.map((g) => g.list)).toEqual(["hrt", "local_vaginal", "non_hormonal"]);
    const offered = REGIMEN_PRESET_GROUPS.flatMap((g) => g.presets.map((p) => p.name));
    for (const c of CONTRACEPTION_PRESETS) expect(offered).not.toContain(c.name);
  });
  it("presets carry no category and no active ingredient (name/form only)", () => {
    for (const p of ALL_PRESETS) {
      expect(Object.keys(p).sort()).toEqual(expect.arrayContaining(["id", "list", "name", "verificationStatus"]));
      expect(p).not.toHaveProperty("category");
      expect(p).not.toHaveProperty("ingredient");
    }
  });
  it("applyPreset prefills name and form only; category stays as the user set it", () => {
    const draft = { brandOrName: "", category: "testosterone" as const, form: "cream" as const, extra: 1 };
    const oest = HRT_PRESETS.find((p) => p.name === "Oestrogel")!;
    expect(applyPreset(draft, oest)).toEqual({ brandOrName: "Oestrogel", category: "testosterone", form: "gel", extra: 1 });
    const noCat = { brandOrName: "x", form: "tablet" as const };
    const ovestin = LOCAL_VAGINAL_PRESETS.find((p) => p.name === "אובסטין")!;
    expect(ovestin.form).toBeUndefined(); // ambiguous product form: not prefilled
    expect(applyPreset(noCat, ovestin)).toEqual({ brandOrName: "אובסטין", form: "tablet" });
    expect(draft.brandOrName).toBe(""); // immutable
  });
  it("form defaults for route and unit (editable defaults, not advice)", () => {
    expect(defaultRouteForForm("gel")).toBe("transdermal");
    expect(defaultRouteForForm("patch")).toBe("transdermal");
    expect(defaultRouteForForm("spray")).toBe("transdermal");
    expect(defaultRouteForForm("sachet")).toBe("transdermal");
    expect(defaultRouteForForm("tablet")).toBe("oral");
    expect(defaultRouteForForm("capsule")).toBe("oral");
    expect(defaultRouteForForm("pessary")).toBe("vaginal");
    expect(defaultRouteForForm("ring")).toBe("vaginal");
    expect(defaultRouteForForm("cream")).toBe("other");
    expect(defaultRouteForForm("ius")).toBe("other");
    expect(defaultRouteForForm("other")).toBe("other");
    expect(defaultUnitForForm("gel")).toBe("pump");
    expect(defaultUnitForForm("patch")).toBe("patch_mcg_24h");
    expect(defaultUnitForForm("sachet")).toBe("sachet");
    expect(defaultUnitForForm("spray")).toBe("spray");
    expect(defaultUnitForForm("tablet")).toBe("mg");
    expect(defaultUnitForForm("capsule")).toBe("mg");
    expect(defaultUnitForForm("cream")).toBe("tube_fraction");
    expect(defaultUnitForForm("pessary")).toBe("other");
    expect(defaultUnitForForm("ring")).toBe("other");
    expect(defaultUnitForForm("ius")).toBe("other");
    expect(defaultUnitForForm("other")).toBe("other");
  });
});
