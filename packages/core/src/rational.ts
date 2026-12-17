/**
 * Exact dose arithmetic over integer rationals (CLAUDE.md rule 5): 3/2 pumps, 1/8 or 1/10 tube.
 * Results are always reduced with a positive denominator. Arithmetic is done in BigInt and refused
 * (RangeError) if the reduced result leaves the safe-integer range — never silently rounded.
 */
export interface Rational {
  readonly num: number;
  readonly den: number;
}

export const ZERO: Rational = Object.freeze({ num: 0, den: 1 });

function gcd(a: bigint, b: bigint): bigint {
  let x = a < 0n ? -a : a;
  let y = b;
  while (y !== 0n) [x, y] = [y, x % y];
  return x;
}

function fromBig(n: bigint, d: bigint): Rational {
  if (d === 0n) throw new RangeError("zero denominator");
  if (d < 0n) [n, d] = [-n, -d];
  const g = gcd(n, d); // gcd(0, d) === d, so zero reduces to 0/1
  const rn = n / g;
  const rd = d / g;
  const max = BigInt(Number.MAX_SAFE_INTEGER);
  if (rn > max || -rn > max || rd > max) throw new RangeError("rational overflow");
  return { num: Number(rn), den: Number(rd) };
}

function isSafeInt(v: number): boolean {
  return Number.isSafeInteger(v);
}

export function rational(num: number, den: number): Rational {
  if (!isSafeInt(num) || !isSafeInt(den)) throw new RangeError(`rational parts must be safe integers: ${num}/${den}`);
  return fromBig(BigInt(num), BigInt(den));
}

export function isReduced(r: Rational): boolean {
  if (!isSafeInt(r.num) || !isSafeInt(r.den) || r.den <= 0) return false;
  const reduced = rational(r.num, r.den);
  return reduced.num === r.num && reduced.den === r.den;
}

export function add(a: Rational, b: Rational): Rational {
  return fromBig(BigInt(a.num) * BigInt(b.den) + BigInt(b.num) * BigInt(a.den), BigInt(a.den) * BigInt(b.den));
}

export function sub(a: Rational, b: Rational): Rational {
  return add(a, { num: -b.num, den: b.den });
}

export function mul(a: Rational, b: Rational): Rational {
  return fromBig(BigInt(a.num) * BigInt(b.num), BigInt(a.den) * BigInt(b.den));
}

export function sum(values: readonly Rational[]): Rational {
  return values.reduce<Rational>((acc, v) => add(acc, v), ZERO);
}

export function compare(a: Rational, b: Rational): -1 | 0 | 1 {
  const l = BigInt(a.num) * BigInt(b.den);
  const r = BigInt(b.num) * BigInt(a.den);
  return l < r ? -1 : l > r ? 1 : 0;
}

export function equals(a: Rational, b: Rational): boolean {
  return compare(a, b) === 0;
}

export function formatRational(r: Rational): string {
  return r.den === 1 ? String(r.num) : `${r.num}/${r.den}`;
}

const RATIONAL_TEXT = /^(-?\d+)(?:\/(\d+))?$/;

export function parseRational(s: string): Rational {
  const m = RATIONAL_TEXT.exec(s);
  if (!m) throw new RangeError(`invalid rational: ${JSON.stringify(s)}`);
  return rational(Number(m[1]), m[2] === undefined ? 1 : Number(m[2]));
}
