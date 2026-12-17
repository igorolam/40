import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { add, compare, equals, formatRational, isReduced, mul, parseRational, rational, sub, sum, ZERO, type Rational } from "./rational.ts";

const r = (n: number, d: number): Rational => rational(n, d);

describe("dose: rational construction", () => {
  it("dose: reduces and normalizes sign", () => {
    expect(r(3, 2)).toEqual({ num: 3, den: 2 });
    expect(r(6, 4)).toEqual({ num: 3, den: 2 });
    expect(r(-6, 4)).toEqual({ num: -3, den: 2 });
    expect(r(6, -4)).toEqual({ num: -3, den: 2 });
    expect(r(-6, -4)).toEqual({ num: 3, den: 2 });
    expect(r(0, 5)).toEqual({ num: 0, den: 1 });
    expect(r(0, -5)).toEqual({ num: 0, den: 1 });
    expect(r(5, 1)).toEqual({ num: 5, den: 1 });
    expect(ZERO).toEqual({ num: 0, den: 1 });
  });
  it.each([
    [1, 0], [1.5, 2], [1, 2.5], [Number.NaN, 1], [1, Number.POSITIVE_INFINITY], [Number.MAX_SAFE_INTEGER + 1, 1], [1, Number.MAX_SAFE_INTEGER + 1],
  ])("dose: rejects %p/%p", (n, d) => expect(() => r(n, d)).toThrow(RangeError));
  it("dose: isReduced", () => {
    expect(isReduced({ num: 3, den: 2 })).toBe(true);
    expect(isReduced({ num: 6, den: 4 })).toBe(false);
    expect(isReduced({ num: 3, den: -2 })).toBe(false);
    expect(isReduced({ num: 0, den: 1 })).toBe(true);
    expect(isReduced({ num: 0, den: 2 })).toBe(false);
    expect(isReduced({ num: 1.5, den: 2 })).toBe(false);
    expect(isReduced({ num: 1, den: 0 })).toBe(false);
  });
});

describe("dose: exact arithmetic (3/2 pumps, 1/8 and 1/10 tube)", () => {
  it("dose: 3/2 pumps + 3/2 pumps = 3 pumps exactly", () => expect(add(r(3, 2), r(3, 2))).toEqual({ num: 3, den: 1 }));
  it("dose: 1/8 + 1/10 tube = 9/40 exactly (float would be 0.225000...)", () => expect(add(r(1, 8), r(1, 10))).toEqual({ num: 9, den: 40 }));
  it("dose: ten 1/10 tubes sum to exactly 1 (floats give 0.9999999999999999)", () => {
    expect(sum(Array.from({ length: 10 }, () => r(1, 10)))).toEqual({ num: 1, den: 1 });
    expect(sum([])).toEqual(ZERO);
  });
  it("dose: 30 days of 1/8 tube = 15/4", () => expect(sum(Array.from({ length: 30 }, () => r(1, 8)))).toEqual({ num: 15, den: 4 }));
  it("dose: sub / mul", () => {
    expect(sub(r(3, 2), r(1, 2))).toEqual({ num: 1, den: 1 });
    expect(sub(r(1, 8), r(1, 4))).toEqual({ num: -1, den: 8 });
    expect(mul(r(3, 2), r(2, 3))).toEqual({ num: 1, den: 1 });
    expect(mul(r(1, 8), r(7, 1))).toEqual({ num: 7, den: 8 });
  });
  it("dose: compare / equals", () => {
    expect(compare(r(1, 8), r(1, 10))).toBe(1);
    expect(compare(r(1, 10), r(1, 8))).toBe(-1);
    expect(compare(r(2, 4), r(1, 2))).toBe(0);
    expect(equals(r(2, 4), r(1, 2))).toBe(true);
    expect(equals(r(1, 3), r(1, 2))).toBe(false);
    expect(equals({ num: 2, den: 4 }, { num: 1, den: 2 })).toBe(true);
  });
  it("dose: overflow is refused, never silently rounded", () => {
    const big = r(Number.MAX_SAFE_INTEGER, 1);
    expect(() => add(big, r(1, 1))).toThrow(RangeError);
    expect(() => mul(big, r(2, 1))).toThrow(RangeError);
    expect(() => add(r(1, 94906267), r(1, 94906269))).toThrow(RangeError);
  });
  it("dose: format and parse", () => {
    expect(formatRational(r(3, 2))).toBe("3/2");
    expect(formatRational(r(4, 2))).toBe("2");
    expect(formatRational(r(-1, 8))).toBe("-1/8");
    expect(parseRational("3/2")).toEqual({ num: 3, den: 2 });
    expect(parseRational("6/4")).toEqual({ num: 3, den: 2 });
    expect(parseRational("2")).toEqual({ num: 2, den: 1 });
    expect(parseRational("-1/8")).toEqual({ num: -1, den: 8 });
    for (const bad of ["", "1.5", "1/0", "a/b", "1//2", "1/2/3", " 1/2", "1/ 2", "1/-2", "+1/2", "0x10"]) {
      expect(() => parseRational(bad), bad).toThrow(RangeError);
    }
  });
  it("dose property: addition is exact, commutative and associative", () => {
    const arb = fc.record({ n: fc.integer({ min: -1000, max: 1000 }), d: fc.integer({ min: 1, max: 1000 }) }).map(({ n, d }) => r(n, d));
    fc.assert(
      fc.property(arb, arb, arb, (a, b, c) => {
        expect(add(a, b)).toEqual(add(b, a));
        expect(add(add(a, b), c)).toEqual(add(a, add(b, c)));
        expect(sub(add(a, b), b)).toEqual(a);
        expect(isReduced(add(a, b))).toBe(true);
      }),
      { numRuns: 1000 },
    );
  });
});

describe("dose: mutation-hardening (boundaries & messages)", () => {
  const MAX = Number.MAX_SAFE_INTEGER;
  it("dose: exact safe-integer limits are accepted on both signs and in the denominator", () => {
    expect(r(-MAX, 1)).toEqual({ num: -MAX, den: 1 });
    expect(r(MAX, 1)).toEqual({ num: MAX, den: 1 });
    expect(r(1, MAX)).toEqual({ num: 1, den: MAX });
  });
  it("dose: negative overflow is refused", () => {
    expect(() => sub(r(-MAX, 1), r(1, 1))).toThrow(/rational overflow/);
    expect(() => add(r(MAX, 1), r(1, 1))).toThrow(/rational overflow/);
  });
  it("dose: error messages are specific", () => {
    expect(() => r(1, 0)).toThrow(/zero denominator/);
    expect(() => r(1.5, 2)).toThrow(/safe integers/);
    expect(() => r(1, 2.5)).toThrow(/safe integers/);
    expect(() => parseRational("x")).toThrow(/invalid rational: "x"/);
  });
  it("dose: multi-digit numerators and denominators parse", () => {
    expect(parseRational("12/35")).toEqual({ num: 12, den: 35 });
    expect(parseRational("-120")).toEqual({ num: -120, den: 1 });
  });
  it("dose: gcd handles negative numerators", () => {
    expect(r(-4, 6)).toEqual({ num: -2, den: 3 });
  });
});
