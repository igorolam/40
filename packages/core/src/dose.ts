/**
 * Dose steppers, exact text parsing and display formatting (CLAUDE.md rule 5: integer rationals only).
 * Strength lists are UI conveniences reflecting common product strengths — never dose advice.
 */
import { messages, pluralCategory } from "./i18n/index.ts";
import type { Locale } from "./locale.ts";
import { add, compare, formatRational, mul, rational, type Rational } from "./rational.ts";
import type { DoseSnapshot } from "./schema.ts";
import type { DoseUnit } from "./presets.ts";

export interface DoseUnitProfile {
  /** Arithmetic step (null when the unit moves through `choices`). */
  readonly step: Rational | null;
  readonly choices: readonly Rational[] | null;
  readonly min: Rational;
  /** Default amount when the unit is first chosen. */
  readonly initial: Rational;
}

const r = rational;
const half = r(1, 2);
export const DOSE_UNIT_PROFILES: Readonly<Record<DoseUnit, DoseUnitProfile>> = Object.freeze({
  pump: { step: half, choices: null, min: half, initial: r(1, 1) },
  sachet: { step: half, choices: null, min: half, initial: r(1, 1) },
  spray: { step: r(1, 1), choices: null, min: r(1, 1), initial: r(1, 1) },
  mg: { step: half, choices: null, min: half, initial: r(1, 1) },
  other: { step: half, choices: null, min: half, initial: r(1, 1) },
  patch_mcg_24h: { step: null, choices: [r(25, 1), r(75, 2), r(50, 1), r(75, 1), r(100, 1)], min: r(25, 1), initial: r(50, 1) },
  tube_fraction: { step: null, choices: [r(1, 10), r(1, 8), r(1, 4), r(1, 2), r(1, 1)], min: r(1, 10), initial: r(1, 8) },
});

/** One stepper tap. Never goes below the unit minimum; choice lists move to the neighbouring choice. */
export function stepDose(unit: DoseUnit, current: Rational, dir: 1 | -1): Rational {
  const prof = DOSE_UNIT_PROFILES[unit];
  if (prof.choices) {
    const next = dir === 1 ? prof.choices.find((c) => compare(c, current) > 0) : [...prof.choices].reverse().find((c) => compare(c, current) < 0);
    return next ?? current;
  }
  const next = add(current, mul(prof.step!, r(dir, 1)));
  return compare(next, prof.min) < 0 ? prof.min : next;
}

const MAX_NUM = 100_000;
const MAX_DEN = 1000;
const DECIMAL = /^(\d*)(?:[.,](\d{1,6}))?$/;
const FRACTION = /^(\d{1,6})\/(\d{1,6})$/;

/** Parses "1.5", "1,5", "3/2", ".5" exactly (string digits -> integers). Returns null if invalid or out of bounds. */
export function parseDoseInput(text: string): Rational | null {
  const s = text.trim();
  let out: Rational;
  const f = FRACTION.exec(s);
  if (f) {
    const den = Number(f[2]);
    if (den === 0) return null;
    out = r(Number(f[1]), den);
  } else {
    const d = DECIMAL.exec(s);
    if (!d || (d[1] === "" && d[2] === undefined) || d[1]!.length > 6) return null;
    const frac = d[2] ?? "";
    out = r(Number(`${d[1] || "0"}${frac}`), 10 ** frac.length);
  }
  if (out.num <= 0 || out.num > MAX_NUM || out.den > MAX_DEN) return null;
  return out;
}

/** Terminating decimals render as decimals ("1.5", "37.5"); others and tube fractions as "a/b". */
export function formatDoseAmount(v: Rational, unit: DoseUnit): string {
  if (unit === "tube_fraction" || v.den === 1) return formatRational(v);
  let d = v.den;
  let k2 = 0;
  let k5 = 0;
  while (d % 2 === 0) {
    d /= 2;
    k2++;
  }
  while (d % 5 === 0) {
    d /= 5;
    k5++;
  }
  if (d !== 1) return formatRational(v);
  const k = Math.max(k2, k5);
  const digits = ((BigInt(v.num) * 10n ** BigInt(k)) / BigInt(v.den)).toString().padStart(k + 1, "0");
  return `${digits.slice(0, -k)}.${digits.slice(-k)}`;
}

export const snapshotDose = (s: DoseSnapshot): Rational => r(s.doseNumerator, s.doseDenominator);

export interface FormattedDose {
  readonly amount: string;
  readonly unit: string;
  /** Latin unit token (mg, mcg/24h): render amount + unit together inside `<bdi dir="ltr">`. */
  readonly latin: boolean;
}

const LATIN_UNITS: Partial<Record<DoseUnit, string>> = { mg: "mg", patch_mcg_24h: "mcg/24h" };

export function formatDose(locale: Locale, s: DoseSnapshot): FormattedDose {
  const v = snapshotDose(s);
  const amount = formatDoseAmount(v, s.doseUnit);
  const latin = LATIN_UNITS[s.doseUnit];
  if (latin !== undefined) return { amount, unit: latin, latin: true };
  const m = messages[locale];
  if (s.doseUnit === "tube_fraction") return { amount, unit: m["unit.tube_fraction"], latin: false };
  const cat = v.den === 1 ? pluralCategory(locale, v.num) : "other";
  const unit = s.doseUnit as "pump" | "sachet" | "spray" | "other";
  return { amount, unit: m[`unit.${unit}.${cat}`], latin: false };
}
