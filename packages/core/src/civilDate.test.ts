import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  addDays,
  civilDateFromLocal,
  compareCivil,
  dayOfMonth,
  daysInMonth,
  diffDays,
  fromDayNumber,
  isCivilDate,
  isLeapYear,
  maxCivil,
  minCivil,
  parseCivilDate,
  toDayNumber,
  type CivilDate,
} from "./civilDate.ts";

const civil = (y: number, m: number, d: number) =>
  `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}` as CivilDate;

/** Arbitrary civil date in 1900..2100 built from (y, m, d) — independent of the code under test. */
const arbCivil = fc
  .record({ y: fc.integer({ min: 1900, max: 2100 }), m: fc.integer({ min: 1, max: 12 }), d: fc.integer({ min: 1, max: 31 }) })
  .filter(({ y, m, d }) => d <= [31, (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1]!)
  .map(({ y, m, d }) => civil(y, m, d));

describe("civilDate validation", () => {
  it.each(["2026-01-01", "2024-02-29", "2000-02-29", "1900-12-31", "0001-01-01", "9999-12-31"])("accepts %s", (s) => {
    expect(isCivilDate(s)).toBe(true);
    expect(parseCivilDate(s)).toBe(s);
  });
  it.each([
    "2026-1-01", "2026-01-1", "26-01-01", "2026/01/01", "2026-01-01T00:00", " 2026-01-01", "2026-01-01 ",
    "2026-00-10", "2026-13-01", "2026-01-00", "2026-01-32", "2026-02-29", "1900-02-29", "2100-02-29",
    "2026-04-31", "2026-06-31", "2026-09-31", "2026-11-31", "0000-01-01", "", "abcd-ef-gh", "２０２６-01-01",
  ])("rejects %j", (s) => {
    expect(isCivilDate(s)).toBe(false);
    expect(() => parseCivilDate(s)).toThrow(RangeError);
  });
  it("rejects non-strings", () => {
    expect(isCivilDate(20260101)).toBe(false);
    expect(isCivilDate(null)).toBe(false);
    expect(isCivilDate(undefined)).toBe(false);
  });
  it("leap-year rule", () => {
    expect([1900, 2000, 2024, 2026, 2100, 2400].map(isLeapYear)).toEqual([false, true, true, false, false, true]);
  });
  it("daysInMonth for all months", () => {
    expect(Array.from({ length: 12 }, (_, i) => daysInMonth(2026, i + 1))).toEqual([31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]);
    expect(daysInMonth(2024, 2)).toBe(29);
    expect(() => daysInMonth(2026, 0)).toThrow(RangeError);
    expect(() => daysInMonth(2026, 13)).toThrow(RangeError);
  });
});

describe("civilDate integer day math", () => {
  it("epoch anchors", () => {
    expect(toDayNumber(civil(1970, 1, 1))).toBe(0);
    expect(toDayNumber(civil(1970, 1, 2))).toBe(1);
    expect(toDayNumber(civil(1969, 12, 31))).toBe(-1);
    expect(toDayNumber(civil(2000, 3, 1))).toBe(11017);
    expect(toDayNumber(civil(2026, 12, 17))).toBe(20804);
    expect(toDayNumber(civil(1900, 1, 1))).toBe(-25567);
    expect(toDayNumber(civil(2100, 12, 31))).toBe(47846);
    expect(toDayNumber(civil(1, 1, 1))).toBe(-719162);
    expect(toDayNumber(civil(9999, 12, 31))).toBe(2932896);
  });
  it("fromDayNumber anchors and bounds", () => {
    expect(fromDayNumber(0)).toBe("1970-01-01");
    expect(fromDayNumber(-1)).toBe("1969-12-31");
    expect(fromDayNumber(11016)).toBe("2000-02-29");
    expect(fromDayNumber(-719162)).toBe("0001-01-01");
    expect(fromDayNumber(2932896)).toBe("9999-12-31");
    expect(() => fromDayNumber(-719163)).toThrow(RangeError);
    expect(() => fromDayNumber(2932897)).toThrow(RangeError);
    expect(() => fromDayNumber(1.5)).toThrow(RangeError);
    expect(() => fromDayNumber(Number.NaN)).toThrow(RangeError);
  });
  it("addDays across month/year/leap boundaries", () => {
    expect(addDays(civil(2026, 1, 31), 1)).toBe("2026-02-01");
    expect(addDays(civil(2026, 2, 28), 1)).toBe("2026-03-01");
    expect(addDays(civil(2024, 2, 28), 1)).toBe("2024-02-29");
    expect(addDays(civil(2026, 12, 31), 1)).toBe("2027-01-01");
    expect(addDays(civil(2027, 1, 1), -1)).toBe("2026-12-31");
    expect(addDays(civil(2026, 1, 1), 0)).toBe("2026-01-01");
    expect(addDays(civil(2026, 1, 1), 90)).toBe("2026-04-01");
    expect(addDays(civil(2026, 1, 1), 180)).toBe("2026-06-30");
    expect(() => addDays(civil(2026, 1, 1), 0.5)).toThrow(RangeError);
  });
  it("diffDays is to - from", () => {
    expect(diffDays(civil(2026, 1, 1), civil(2026, 4, 1))).toBe(90);
    expect(diffDays(civil(2026, 4, 1), civil(2026, 1, 1))).toBe(-90);
    expect(diffDays(civil(2024, 1, 1), civil(2025, 1, 1))).toBe(366);
  });
  it("compare/min/max", () => {
    expect(compareCivil(civil(2026, 1, 1), civil(2026, 1, 2))).toBe(-1);
    expect(compareCivil(civil(2026, 1, 2), civil(2026, 1, 1))).toBe(1);
    expect(compareCivil(civil(2026, 1, 2), civil(2026, 1, 2))).toBe(0);
    expect(minCivil(civil(2026, 5, 1), civil(2025, 5, 1))).toBe("2025-05-01");
    expect(minCivil(civil(2025, 5, 1), civil(2026, 5, 1))).toBe("2025-05-01");
    expect(maxCivil(civil(2026, 5, 1), civil(2025, 5, 1))).toBe("2026-05-01");
    expect(maxCivil(civil(2025, 5, 1), civil(2026, 5, 1))).toBe("2026-05-01");
  });
  it("dayOfMonth", () => {
    expect(dayOfMonth(civil(2026, 3, 27))).toBe(27);
    expect(dayOfMonth(civil(2026, 3, 1))).toBe(1);
  });
});

describe("civilDate property (fast-check, 1900..2100)", () => {
  it("property: addDays(d, n) then diffDays round-trips", () => {
    fc.assert(
      fc.property(arbCivil, fc.integer({ min: -40_000, max: 40_000 }), (d, n) => {
        const e = addDays(d, n);
        expect(isCivilDate(e)).toBe(true);
        expect(diffDays(d, e)).toBe(n);
        expect(addDays(e, -n)).toBe(d);
      }),
      { numRuns: 2000 },
    );
  });
  it("property: toDayNumber/fromDayNumber are inverse", () => {
    fc.assert(fc.property(arbCivil, (d) => {
      expect(fromDayNumber(toDayNumber(d))).toBe(d);
    }), { numRuns: 2000 });
  });
  it("property: ordering preserved (string order == day-number order == compareCivil)", () => {
    fc.assert(
      fc.property(arbCivil, arbCivil, (a, b) => {
        const byNum = Math.sign(toDayNumber(a) - toDayNumber(b));
        const byStr = a < b ? -1 : a > b ? 1 : 0;
        expect(compareCivil(a, b)).toBe(byNum);
        expect(byStr).toBe(byNum);
      }),
      { numRuns: 2000 },
    );
  });
  it("property: consecutive days are exactly 1 apart and each is valid", () => {
    fc.assert(
      fc.property(arbCivil, (d) => {
        const next = addDays(d, 1);
        expect(toDayNumber(next) - toDayNumber(d)).toBe(1);
        expect(next > d).toBe(true);
      }),
      { numRuns: 2000 },
    );
  });
  it("property: full 1900..2100 walk is gap-free and matches an independent calendar", () => {
    let d = civil(1900, 1, 1);
    let count = 0;
    for (let y = 1900; y <= 2100; y++)
      for (let m = 1; m <= 12; m++)
        for (let day = 1; day <= daysInMonth(y, m); day++) {
          expect(d).toBe(civil(y, m, day));
          d = addDays(d, 1);
          count++;
        }
    expect(count).toBe(73414);
    expect(d).toBe("2101-01-01");
  });
});

describe("civilDate local 'today' (TZ-independent construction)", () => {
  it("uses local calendar getters", () => {
    expect(civilDateFromLocal(new Date(2026, 0, 2, 0, 30))).toBe("2026-01-02");
    expect(civilDateFromLocal(new Date(2026, 0, 1, 23, 59, 59, 999))).toBe("2026-01-01");
    expect(civilDateFromLocal(new Date(2024, 1, 29, 12))).toBe("2024-02-29");
  });
  it("rejects invalid Date", () => {
    expect(() => civilDateFromLocal(new Date(Number.NaN))).toThrow(RangeError);
  });
});

describe("civilDate: mutation-hardening (messages & non-string inputs)", () => {
  it("non-strings whose toString() looks like a date are still rejected", () => {
    expect(isCivilDate(["2026-01-01"])).toBe(false);
    expect(isCivilDate({ toString: () => "2026-01-01" })).toBe(false);
  });
  it("toDayNumber refuses invalid input directly", () => {
    expect(() => toDayNumber("2026-02-30" as CivilDate)).toThrow(/invalid civil date: "2026-02-30"/);
  });
  it("error messages are specific", () => {
    expect(() => daysInMonth(2026, 13)).toThrow(/month out of range: 13/);
    expect(() => parseCivilDate("x")).toThrow(/invalid civil date: "x"/);
    expect(() => fromDayNumber(1.5)).toThrow(/day number out of range: 1.5/);
    expect(() => addDays(civil(2026, 1, 1), 0.5)).toThrow(/non-integer day offset: 0.5/);
    expect(() => civilDateFromLocal(new Date(Number.NaN))).toThrow(/invalid Date/);
  });
});
