import { describe, expect, it } from "vitest";
import { DailyCheckInSchema } from "./schema.ts";
import { cd } from "./testing/fixtures.ts";
import { emptyCheckIn, withAdherence, withAllTaken, withBleeding, withNightWakings, withNote, withSeverity, withWoke3am, withoutSymptom } from "./checkIn.ts";

const NOW = "2026-12-17T20:00:00.000Z";

describe("check-in draft helpers (pure, immutable, always schema-valid)", () => {
  const base = emptyCheckIn(cd("2026-12-17"), NOW);
  it("empty draft: no symptoms, bleeding 'none' (visible default), no adherence", () => {
    expect(base).toEqual({ date: "2026-12-17", symptoms: {}, bleeding: { intensity: "none" }, adherence: [], updatedAt: NOW });
    expect(DailyCheckInSchema.safeParse(base).success).toBe(true);
  });
  it("withSeverity sets 0-3 without mutating; withoutSymptom removes", () => {
    const a = withSeverity(base, "fatigue", 2);
    expect(a.symptoms).toEqual({ fatigue: 2 });
    expect(base.symptoms).toEqual({});
    expect(withSeverity(a, "fatigue", 0).symptoms).toEqual({ fatigue: 0 });
    expect(withoutSymptom(a, "fatigue").symptoms).toEqual({});
    expect(withoutSymptom(a, "absent")).toBe(a);
  });
  it("withBleeding: 'none' clears clots/pain; other intensities keep details", () => {
    const b = withBleeding(base, "medium", { clots: true, pain: 2 });
    expect(b.bleeding).toEqual({ intensity: "medium", clots: true, pain: 2 });
    const c = withBleeding(b, "light");
    expect(c.bleeding).toEqual({ intensity: "light", clots: true, pain: 2 });
    expect(withBleeding(c, "light", { clots: false }).bleeding).toEqual({ intensity: "light", clots: false, pain: 2 });
    expect(withBleeding(b, "none").bleeding).toEqual({ intensity: "none" });
    expect(withBleeding(base, "spotting").bleeding).toEqual({ intensity: "spotting" });
  });
  it("withAdherence replaces the entry for an item; withAllTaken marks every given item", () => {
    const a = withAdherence(base, "gel", "missed");
    expect(a.adherence).toEqual([{ regimenItemId: "gel", status: "missed" }]);
    const b = withAdherence(a, "gel", "late");
    expect(b.adherence).toEqual([{ regimenItemId: "gel", status: "late" }]);
    const c = withAdherence(b, "patch", "taken", "thigh_left");
    expect(c.adherence).toEqual([{ regimenItemId: "gel", status: "late" }, { regimenItemId: "patch", status: "taken", patchSiteUsed: "thigh_left" }]);
    const d = withAllTaken(c, [{ id: "gel" }, { id: "patch", site: "abdomen_right" }, { id: "util" }]);
    expect(d.adherence).toEqual([
      { regimenItemId: "gel", status: "taken" },
      { regimenItemId: "patch", status: "taken", patchSiteUsed: "abdomen_right" },
      { regimenItemId: "util", status: "taken" },
    ]);
    expect(DailyCheckInSchema.safeParse(d).success).toBe(true);
  });
  it("night wakings clamp to 0..30 integers; woke-around-3am toggles", () => {
    expect(withNightWakings(base, 2).nightWakingsCount).toBe(2);
    expect(withNightWakings(base, -1).nightWakingsCount).toBe(0);
    expect(withNightWakings(base, 31).nightWakingsCount).toBe(30);
    expect(withNightWakings(base, 1.7).nightWakingsCount).toBe(1);
    expect(withWoke3am(base, true).wokeAround3am).toBe(true);
  });
  it("withNote: empty removes the field; over 280 graphemes is refused (unchanged)", () => {
    const n = withNote(base, "שלום 🙂");
    expect(n.freeNote).toBe("שלום 🙂");
    expect("freeNote" in withNote(n, "")).toBe(false);
    expect(withNote(base, "👩🏽‍⚕️".repeat(280)).freeNote).toBe("👩🏽‍⚕️".repeat(280));
    expect(withNote(base, "x".repeat(281))).toBe(base);
  });
});
