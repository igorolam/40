import { describe, expect, it } from "vitest";
import { cd, makeEvent, makeItem, makeStop, snap } from "./testing/fixtures.ts";
import { dueItemsOn, isPatchChangeDay, nextPatchSite, suggestPatchDays, weekdayOf, cyclicalOnDay } from "./schedule.ts";

describe("weekdayOf (integer civil-day math)", () => {
  it.each([
    ["1970-01-01", 4], ["2026-12-17", 4], ["2026-12-20", 0], ["2026-12-19", 6], ["2000-02-29", 2], ["1969-12-31", 3], ["1900-01-01", 1],
  ])("%s -> %i", (d, w) => expect(weekdayOf(cd(d))).toBe(w));
});

describe("twice-weekly patch (3.5-day schedule)", () => {
  it("suggests the second change day 3 days later (alternating 3 / 4 days)", () => {
    expect(suggestPatchDays(1)).toEqual([1, 4]); // Mon / Thu
    expect(suggestPatchDays(0)).toEqual([0, 3]);
    expect(suggestPatchDays(5)).toEqual([5, 1]);
    expect(suggestPatchDays(6)).toEqual([6, 2]);
  });
  it("6-site rotation suggestion cycles through every site", () => {
    expect(nextPatchSite(undefined)).toBe("abdomen_left");
    const seen = new Set<string>();
    let s = nextPatchSite(undefined);
    for (let i = 0; i < 6; i++) { seen.add(s); s = nextPatchSite(s); }
    expect(seen.size).toBe(6);
    expect(s).toBe("abdomen_left");
    expect(nextPatchSite("thigh_right")).toBe("abdomen_left");
    expect(nextPatchSite("abdomen_left")).toBe("abdomen_right");
  });
  it("isPatchChangeDay uses patchDays; items without patchDays are not restricted", () => {
    const item = makeItem({ id: "p", patchDays: [1, 4] });
    expect(isPatchChangeDay(item, cd("2026-12-14"))).toBe(true); // Monday
    expect(isPatchChangeDay(item, cd("2026-12-17"))).toBe(true); // Thursday
    expect(isPatchChangeDay(item, cd("2026-12-15"))).toBe(false);
    expect(isPatchChangeDay(makeItem({ id: "q" }), cd("2026-12-15"))).toBe(true);
  });
});

describe("cyclicalOnDay (calendar_days vs cycle_days)", () => {
  it("calendar_days: on for [start, start+duration) of each calendar month", () => {
    const item = makeItem({ id: "c", category: "progestogen", cyclicalStartDay: 15, cyclicalDurationDays: 14, cyclicalMode: "calendar_days" });
    expect(cyclicalOnDay(item, cd("2026-12-14"))).toBe(false);
    expect(cyclicalOnDay(item, cd("2026-12-15"))).toBe(true);
    expect(cyclicalOnDay(item, cd("2026-12-28"))).toBe(true);
    expect(cyclicalOnDay(item, cd("2026-12-29"))).toBe(false);
  });
  it("missing mode means calendar_days (M1 semantics)", () => {
    const item = makeItem({ id: "c", category: "progestogen", cyclicalStartDay: 1, cyclicalDurationDays: 12 });
    expect(cyclicalOnDay(item, cd("2026-12-12"))).toBe(true);
    expect(cyclicalOnDay(item, cd("2026-12-13"))).toBe(false);
  });
  it("cycle_days or incomplete settings: unknown (null) — never guessed", () => {
    expect(cyclicalOnDay(makeItem({ id: "c", cyclicalStartDay: 14, cyclicalDurationDays: 14, cyclicalMode: "cycle_days" }), cd("2026-12-01"))).toBeNull();
    expect(cyclicalOnDay(makeItem({ id: "c", cyclicalStartDay: 14 }), cd("2026-12-01"))).toBeNull();
    expect(cyclicalOnDay(makeItem({ id: "c", cyclicalDurationDays: 14 }), cd("2026-12-01"))).toBeNull();
  });
});

describe("dueItemsOn", () => {
  const items = [
    makeItem({ id: "gel" }),
    makeItem({ id: "patch", patchDays: [1, 4] }),
    makeItem({ id: "cyc", category: "progestogen", cyclicalStartDay: 15, cyclicalDurationDays: 14 }),
    makeItem({ id: "cyc2", category: "progestogen", cyclicalStartDay: 15, cyclicalDurationDays: 14, cyclicalMode: "cycle_days" }),
    makeItem({ id: "stopped" }),
    makeItem({ id: "future" }),
    makeItem({ id: "never" }),
  ];
  const events = [
    makeEvent({ id: "e1", regimenItemId: "gel", effectiveDate: cd("2026-12-01") }),
    makeEvent({ id: "e2", regimenItemId: "patch", effectiveDate: cd("2026-12-01"), snapshot: snap(50, 1, { doseUnit: "patch_mcg_24h", form: "patch", scheduleType: "twice_weekly" }) }),
    makeEvent({ id: "e3", regimenItemId: "cyc", effectiveDate: cd("2026-12-01"), snapshot: snap(200, 1, { doseUnit: "mg", form: "capsule", route: "oral", scheduleType: "cyclical" }) }),
    makeEvent({ id: "e3b", regimenItemId: "cyc2", effectiveDate: cd("2026-12-01"), snapshot: snap(200, 1, { doseUnit: "mg", form: "capsule", route: "oral", scheduleType: "cyclical" }) }),
    makeEvent({ id: "e4", regimenItemId: "stopped", effectiveDate: cd("2026-12-01") }),
    makeStop("e5", "2026-12-10", "2026-12-10T08:00:00.000Z", "stopped"),
    makeEvent({ id: "e6", regimenItemId: "future", effectiveDate: cd("2026-12-31") }),
  ];
  it("Thursday 2026-12-17: gel, patch (change day), cyclical on-phase, cycle_days item; not stopped/future/never", () => {
    expect(dueItemsOn({ items, events }, cd("2026-12-17")).map((i) => i.id)).toEqual(["gel", "patch", "cyc", "cyc2"]);
  });
  it("Wednesday 2026-12-02: not a patch day and cyclical off-phase (the later-stopped item is still active then)", () => {
    expect(dueItemsOn({ items, events }, cd("2026-12-02")).map((i) => i.id)).toEqual(["gel", "cyc2", "stopped"]);
  });
  it("twice-weekly patch without patchDays is shown every day", () => {
    const it2 = [makeItem({ id: "patch" })];
    expect(dueItemsOn({ items: it2, events: [events[1]!] }, cd("2026-12-02")).map((i) => i.id)).toEqual(["patch"]);
  });
});
