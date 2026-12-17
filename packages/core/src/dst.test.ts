import { describe, expect, it } from "vitest";
import { addDays, civilDateFromLocal, diffDays, type CivilDate } from "./civilDate.ts";

const HOUR_MS = 3_600_000; // instant stepping for the probe only; civil math never uses ms

/**
 * Walk every hour (as absolute instants) across a window and map each instant to its LOCAL civil date.
 * In any TZ, the sequence of civil dates must be non-decreasing, step by exactly one day, never skip
 * and never revisit an earlier date (no shift / duplicate).
 */
function walk(startUtcMs: number, hours: number): CivilDate[] {
  const seq: CivilDate[] = [];
  for (let h = 0; h <= hours; h++) seq.push(civilDateFromLocal(new Date(startUtcMs + h * HOUR_MS)));
  return seq;
}
function assertMonotoneGapFree(seq: CivilDate[]) {
  const distinct = seq.filter((d, i) => i === 0 || d !== seq[i - 1]);
  for (let i = 1; i < distinct.length; i++) expect(diffDays(distinct[i - 1]!, distinct[i]!)).toBe(1);
  expect(new Set(distinct).size).toBe(distinct.length);
}

describe("dst: Israel transitions never shift or duplicate civil dates", () => {
  it("dst: spring-forward window (2026-03-27, Asia/Jerusalem) — current TZ", () => {
    assertMonotoneGapFree(walk(Date.UTC(2026, 2, 24, 0), 24 * 7));
  });
  it("dst: fall-back window (2026-10-25, Asia/Jerusalem) — current TZ", () => {
    assertMonotoneGapFree(walk(Date.UTC(2026, 9, 22, 0), 24 * 7));
  });
  it("dst: 2025 and 2027 transitions as well", () => {
    assertMonotoneGapFree(walk(Date.UTC(2025, 2, 25, 0), 24 * 6));
    assertMonotoneGapFree(walk(Date.UTC(2025, 9, 24, 0), 24 * 6));
    assertMonotoneGapFree(walk(Date.UTC(2027, 2, 24, 0), 24 * 6));
    assertMonotoneGapFree(walk(Date.UTC(2027, 9, 29, 0), 24 * 6));
  });
  it("dst: local wall-clock construction maps to the same civil date on transition days", () => {
    for (let h = 0; h < 24; h++) {
      expect(civilDateFromLocal(new Date(2026, 2, 27, h, 30))).toBe("2026-03-27");
      expect(civilDateFromLocal(new Date(2026, 9, 25, h, 30))).toBe("2026-10-25");
    }
  });
  it("dst: civil arithmetic across transitions is exact (integer days)", () => {
    expect(addDays("2026-03-26" as CivilDate, 1)).toBe("2026-03-27");
    expect(addDays("2026-03-27" as CivilDate, 1)).toBe("2026-03-28");
    expect(addDays("2026-10-24" as CivilDate, 1)).toBe("2026-10-25");
    expect(addDays("2026-10-25" as CivilDate, 1)).toBe("2026-10-26");
    expect(diffDays("2026-03-01" as CivilDate, "2026-11-01" as CivilDate)).toBe(245);
  });
  it("dst: reports the TZ the suite ran under (TZ matrix evidence)", () => {
    const tz = new Intl.DateTimeFormat().resolvedOptions().timeZone;
    const expected = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.["EXPECT_TZ"];
    if (expected) expect(tz).toBe(expected);
    expect(typeof tz).toBe("string");
  });
});
