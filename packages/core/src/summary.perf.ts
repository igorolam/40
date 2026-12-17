import { describe, expect, it } from "vitest";
import { addDays, type CivilDate } from "./civilDate.ts";
import { summarize } from "./clinicalEngine.ts";
import type { DailyCheckIn, DoseChangeEvent, HrtRegimenItem } from "./schema.ts";

/** G1-18: 500-day clinical summary, median of 30 runs < 50 ms. */
const START = "2025-01-01" as CivilDate;
const DAYS = 500;
const RUNS = 30;

function seed() {
  const items: HrtRegimenItem[] = [
    { id: "est", category: "estrogen", brandOrName: "Oestrogel" },
    { id: "pro", category: "progestogen", brandOrName: "Utrogestan", cyclicalStartDay: 15, cyclicalDurationDays: 12 },
    { id: "tst", category: "testosterone", brandOrName: "Testogel" },
  ];
  const events: DoseChangeEvent[] = [];
  let n = 0;
  for (let d = 0; d < DAYS; d += 25) {
    const item = items[n % items.length]!;
    events.push({
      id: `e${n}`,
      regimenItemId: item.id,
      effectiveDate: addDays(START, d),
      changeType: d === 0 || n < 3 ? "initiated" : "dose_changed",
      snapshot: { doseNumerator: 1 + (n % 4), doseDenominator: 2, doseUnit: "pump", form: "gel", route: "transdermal", scheduleType: item.id === "pro" ? "cyclical" : "daily" },
      createdAt: new Date(Date.UTC(2025, 0, 1 + d)).toISOString(),
    });
    n++;
  }
  const checkIns: DailyCheckIn[] = [];
  for (let d = 0; d < DAYS; d++) {
    checkIns.push({
      date: addDays(START, d),
      symptoms: { hot_flush: (d % 4) as 0 | 1 | 2 | 3, sleep: ((d + 1) % 4) as 0 | 1 | 2 | 3, mood: ((d + 2) % 4) as 0 | 1 | 2 | 3 },
      nightWakingsCount: d % 5,
      wokeAround3am: d % 3 === 0,
      bleeding: { intensity: d % 9 === 0 ? "spotting" : d % 13 === 0 ? "light" : "none" },
      adherence: items.map((it, i) => ({ regimenItemId: it.id, status: (d + i) % 17 === 0 ? "missed" : "taken" })),
      updatedAt: new Date(Date.UTC(2025, 0, 1 + d, 20)).toISOString(),
    });
  }
  return { items, events, checkIns };
}

describe("bench: 500-day summary", () => {
  it(`bench: median of ${RUNS} runs < 50 ms`, () => {
    const { items, events, checkIns } = seed();
    const input = { profile: { hasUterus: true, trackedSymptomIds: ["hot_flush", "sleep", "mood"] }, items, events, checkIns, from: START, to: addDays(START, DAYS - 1) };
    summarize(input); // warm-up (JIT)
    const times: number[] = [];
    for (let i = 0; i < RUNS; i++) {
      const t0 = performance.now();
      const s = summarize(input);
      times.push(performance.now() - t0);
      expect(s.period.days).toBe(DAYS);
    }
    times.sort((a, b) => a - b);
    const median = (times[RUNS / 2 - 1]! + times[RUNS / 2]!) / 2;
    console.log(`[G1-18] 500-day summary: median ${median.toFixed(3)} ms, min ${times[0]!.toFixed(3)} ms, max ${times[RUNS - 1]!.toFixed(3)} ms over ${RUNS} runs`);
    expect(median).toBeLessThan(50);
  });
});
