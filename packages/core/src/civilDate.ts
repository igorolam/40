/**
 * Civil (calendar) dates as local `YYYY-MM-DD` keys with pure integer day arithmetic (CLAUDE.md rule 4).
 * Never `Date + 86_400_000`, never `toISOString().slice(0, 10)`.
 * Day numbers count days since 1970-01-01 in the proleptic Gregorian calendar
 * (H. Hinnant, "chrono-compatible low-level date algorithms").
 */
export type CivilDate = `${number}-${number}-${number}`;

const PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const MIN_DAY = -719_162; // 0001-01-01
const MAX_DAY = 2_932_896; // 9999-12-31
const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const;

export function isLeapYear(y: number): boolean {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

export function daysInMonth(y: number, m: number): number {
  if (!Number.isInteger(m) || m < 1 || m > 12) throw new RangeError(`month out of range: ${m}`);
  return m === 2 && isLeapYear(y) ? 29 : MONTH_DAYS[m - 1]!;
}

function parts(s: string): [number, number, number] | null {
  const match = PATTERN.exec(s);
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  if (y < 1 || m < 1 || m > 12 || d < 1 || d > daysInMonth(y, m)) return null;
  return [y, m, d];
}

export function isCivilDate(v: unknown): v is CivilDate {
  return typeof v === "string" && parts(v) !== null;
}

export function parseCivilDate(s: string): CivilDate {
  if (!isCivilDate(s)) throw new RangeError(`invalid civil date: ${JSON.stringify(s)}`);
  return s;
}

function format(y: number, m: number, d: number): CivilDate {
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}` as CivilDate;
}

export function toDayNumber(date: CivilDate): number {
  const p = parts(date);
  if (!p) throw new RangeError(`invalid civil date: ${JSON.stringify(date)}`);
  const [year, m, d] = p;
  const y = m <= 2 ? year - 1 : year;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * (m > 2 ? m - 3 : m + 9) + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146_097 + doe - 719_468;
}

export function fromDayNumber(n: number): CivilDate {
  if (!Number.isInteger(n) || n < MIN_DAY || n > MAX_DAY) throw new RangeError(`day number out of range: ${n}`);
  const z = n + 719_468;
  const era = Math.floor(z / 146_097);
  const doe = z - era * 146_097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36_524) - Math.floor(doe / 146_096)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp < 10 ? mp + 3 : mp - 9;
  return format(yoe + era * 400 + (m <= 2 ? 1 : 0), m, d);
}

export function addDays(date: CivilDate, n: number): CivilDate {
  if (!Number.isInteger(n)) throw new RangeError(`non-integer day offset: ${n}`);
  return fromDayNumber(toDayNumber(date) + n);
}

/** Signed number of days from `from` to `to`. */
export function diffDays(from: CivilDate, to: CivilDate): number {
  return toDayNumber(to) - toDayNumber(from);
}

export function compareCivil(a: CivilDate, b: CivilDate): -1 | 0 | 1 {
  const d = diffDays(b, a);
  return d < 0 ? -1 : d > 0 ? 1 : 0;
}

export function minCivil(a: CivilDate, b: CivilDate): CivilDate {
  return compareCivil(a, b) <= 0 ? a : b;
}

export function maxCivil(a: CivilDate, b: CivilDate): CivilDate {
  return compareCivil(a, b) >= 0 ? a : b;
}

export function dayOfMonth(date: CivilDate): number {
  return Number(date.slice(8, 10));
}

/** The LOCAL civil date of an instant, from local calendar getters (never via UTC/ISO strings). */
export function civilDateFromLocal(instant: Date): CivilDate {
  const y = instant.getFullYear();
  if (Number.isNaN(y)) throw new RangeError("invalid Date");
  return format(y, instant.getMonth() + 1, instant.getDate());
}
