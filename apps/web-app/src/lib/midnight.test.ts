import { describe, expect, it } from "vitest";
import { msUntilNextLocalMidnight } from "./midnight.ts";

describe("midnight rollover timer (local calendar getters, no +86_400_000)", () => {
  it("23:59:30 local -> 30 s", () => {
    expect(msUntilNextLocalMidnight(new Date(2026, 11, 17, 23, 59, 30))).toBe(30_000);
  });
  it("00:00:00 local -> a full local day later (> 0)", () => {
    const ms = msUntilNextLocalMidnight(new Date(2026, 11, 17, 0, 0, 0));
    expect(ms).toBeGreaterThan(22 * 3_600_000);
    expect(ms).toBeLessThanOrEqual(25 * 3_600_000);
  });
  it("month and year boundaries", () => {
    expect(msUntilNextLocalMidnight(new Date(2026, 11, 31, 23, 0, 0))).toBe(3_600_000);
    expect(msUntilNextLocalMidnight(new Date(2027, 1, 28, 23, 59, 59, 500))).toBe(500);
  });
});
