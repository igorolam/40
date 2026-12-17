import { describe, expect, it } from "vitest";
import * as fc from "fast-check";
import { DOSE_UNIT_PROFILES, formatDose, formatDoseAmount, parseDoseInput, snapshotDose, stepDose } from "./dose.ts";
import { rational } from "./rational.ts";
import type { DoseSnapshot } from "./schema.ts";

const r = rational;
const snap = (num: number, den: number, doseUnit: DoseSnapshot["doseUnit"]): DoseSnapshot => ({
  doseNumerator: num, doseDenominator: den, doseUnit, form: "gel", route: "transdermal", scheduleType: "daily",
});

describe("dose steppers (exact rationals)", () => {
  it("gel pumps step by 1/2: 1 -> 3/2 -> 2, never below 1/2", () => {
    expect(stepDose("pump", r(1, 1), 1)).toEqual(r(3, 2));
    expect(stepDose("pump", r(3, 2), 1)).toEqual(r(2, 1));
    expect(stepDose("pump", r(1, 2), -1)).toEqual(r(1, 2));
    expect(stepDose("pump", r(1, 1), -1)).toEqual(r(1, 2));
  });
  it("testosterone tube fractions move through 1/10, 1/8, 1/4, 1/2, 1", () => {
    expect(DOSE_UNIT_PROFILES.tube_fraction.choices).toEqual([r(1, 10), r(1, 8), r(1, 4), r(1, 2), r(1, 1)]);
    expect(stepDose("tube_fraction", r(1, 10), 1)).toEqual(r(1, 8));
    expect(stepDose("tube_fraction", r(1, 8), 1)).toEqual(r(1, 4));
    expect(stepDose("tube_fraction", r(1, 8), -1)).toEqual(r(1, 10));
    expect(stepDose("tube_fraction", r(1, 10), -1)).toEqual(r(1, 10));
    expect(stepDose("tube_fraction", r(1, 1), 1)).toEqual(r(1, 1));
    // a custom value between choices snaps to the neighbour in the step direction
    expect(stepDose("tube_fraction", r(1, 5), 1)).toEqual(r(1, 4));
    expect(stepDose("tube_fraction", r(1, 5), -1)).toEqual(r(1, 8));
  });
  it("patch strengths (mcg/24h) include 37.5 = 75/2 exactly", () => {
    expect(stepDose("patch_mcg_24h", r(25, 1), 1)).toEqual(r(75, 2));
    expect(stepDose("patch_mcg_24h", r(75, 2), 1)).toEqual(r(50, 1));
    expect(stepDose("patch_mcg_24h", r(100, 1), 1)).toEqual(r(100, 1));
    expect(stepDose("patch_mcg_24h", r(25, 1), -1)).toEqual(r(25, 1));
  });
  it("other units: spray step 1, sachet/mg/other step 1/2", () => {
    expect(stepDose("spray", r(2, 1), 1)).toEqual(r(3, 1));
    expect(stepDose("spray", r(1, 1), -1)).toEqual(r(1, 1));
    expect(stepDose("sachet", r(1, 1), 1)).toEqual(r(3, 2));
    expect(stepDose("mg", r(100, 1), 1)).toEqual(r(201, 2));
    expect(stepDose("other", r(1, 2), -1)).toEqual(r(1, 2));
  });
  it("property: pump stepping up then down round-trips exactly", () => {
    fc.assert(fc.property(fc.integer({ min: 1, max: 200 }), (n) => {
      const start = r(n, 2);
      expect(stepDose("pump", stepDose("pump", start, 1), -1)).toEqual(start);
    }));
  });
});

describe("parseDoseInput (no floats)", () => {
  it.each([
    ["1.5", r(3, 2)], ["1,5", r(3, 2)], ["3/2", r(3, 2)], ["0.125", r(1, 8)], ["1/8", r(1, 8)], ["2/16", r(1, 8)],
    ["100", r(100, 1)], [" 37.5 ", r(75, 2)], ["0.1", r(1, 10)], [".5", r(1, 2)],
  ])("%j -> exact", (s, want) => expect(parseDoseInput(s)).toEqual(want));
  it.each(["", "0", "0/3", "-1", "1/0", "abc", "1.2.3", "1e3", "100001", "1/1001", "0.0001", "NaN", "1 /2"])("%j -> null", (s) => {
    expect(parseDoseInput(s)).toBeNull();
  });
});

describe("formatDoseAmount / formatDose", () => {
  it("terminating decimals render as decimals, others as fractions; tubes always as fractions", () => {
    expect(formatDoseAmount(r(3, 2), "pump")).toBe("1.5");
    expect(formatDoseAmount(r(75, 2), "patch_mcg_24h")).toBe("37.5");
    expect(formatDoseAmount(r(1, 8), "mg")).toBe("0.125");
    expect(formatDoseAmount(r(1, 3), "mg")).toBe("1/3");
    expect(formatDoseAmount(r(1, 8), "tube_fraction")).toBe("1/8");
    expect(formatDoseAmount(r(1, 1), "tube_fraction")).toBe("1");
    expect(formatDoseAmount(r(2, 1), "pump")).toBe("2");
    expect(formatDoseAmount(r(201, 2), "mg")).toBe("100.5");
    expect(formatDoseAmount(r(1, 20), "mg")).toBe("0.05");
  });
  it("snapshotDose reads the exact rational", () => {
    expect(snapshotDose(snap(3, 2, "pump"))).toEqual(r(3, 2));
  });
  it("units: plural-aware words vs Latin tokens (for <bdi dir=ltr>)", () => {
    expect(formatDose("en", snap(3, 2, "pump"))).toEqual({ amount: "1.5", unit: "pumps", latin: false });
    expect(formatDose("en", snap(1, 1, "pump"))).toEqual({ amount: "1", unit: "pump", latin: false });
    expect(formatDose("he", snap(3, 2, "pump"))).toEqual({ amount: "1.5", unit: "לחיצות", latin: false });
    expect(formatDose("he", snap(1, 1, "pump"))).toEqual({ amount: "1", unit: "לחיצה", latin: false });
    expect(formatDose("he", snap(2, 1, "pump"))).toEqual({ amount: "2", unit: "לחיצות", latin: false });
    expect(formatDose("he", snap(50, 1, "patch_mcg_24h"))).toEqual({ amount: "50", unit: "mcg/24h", latin: true });
    expect(formatDose("en", snap(100, 1, "mg"))).toEqual({ amount: "100", unit: "mg", latin: true });
    expect(formatDose("en", snap(1, 8, "tube_fraction"))).toEqual({ amount: "1/8", unit: "tube", latin: false });
    expect(formatDose("he", snap(1, 8, "tube_fraction"))).toEqual({ amount: "1/8", unit: "שפופרת", latin: false });
    expect(formatDose("en", snap(2, 1, "sachet")).unit).toBe("sachets");
    expect(formatDose("he", snap(1, 1, "spray")).unit).toBe("התזה");
    expect(formatDose("en", snap(1, 1, "other")).unit).toBe("unit");
  });
});
