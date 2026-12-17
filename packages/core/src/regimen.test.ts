import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { appendEvent, deriveItemState, eventStatuses, stateEvents } from "./regimen.ts";
import { cd, makeEvent, makeStop, makeVoid, snap } from "./testing/fixtures.ts";

describe("events: event-sourced regimen", () => {
  it("events: no events -> not_started", () => {
    expect(deriveItemState([], "est")).toEqual({ status: "not_started" });
  });
  it("events: derived current dose equals last non-voided event", () => {
    const log = [
      makeEvent({ id: "a", effectiveDate: cd("2026-01-01"), snapshot: snap(1, 1), createdAt: "2026-01-01T00:00:00.000Z" }),
      makeEvent({ id: "b", effectiveDate: cd("2026-02-01"), changeType: "dose_changed", snapshot: snap(3, 2), createdAt: "2026-02-01T00:00:00.000Z" }),
      makeEvent({ id: "c", effectiveDate: cd("2026-03-01"), changeType: "dose_changed", snapshot: snap(2, 1), createdAt: "2026-03-01T00:00:00.000Z" }),
    ];
    expect(deriveItemState(log, "est")).toEqual({ status: "active", snapshot: snap(2, 1), since: "2026-03-01", lastEventId: "c" });
    const voided = appendEvent(log, makeVoid("v", "c", "2026-03-02T00:00:00.000Z"));
    expect(deriveItemState(voided, "est")).toEqual({ status: "active", snapshot: snap(3, 2), since: "2026-02-01", lastEventId: "b" });
  });
  it("events: asOf date ignores future-dated events", () => {
    const log = [
      makeEvent({ id: "a", effectiveDate: cd("2026-01-01"), snapshot: snap(1, 1), createdAt: "2026-01-01T00:00:00.000Z" }),
      makeEvent({ id: "b", effectiveDate: cd("2026-02-01"), changeType: "dose_changed", snapshot: snap(3, 2), createdAt: "2026-01-02T00:00:00.000Z" }),
    ];
    expect(deriveItemState(log, "est", cd("2026-01-31"))).toMatchObject({ status: "active", snapshot: snap(1, 1) });
    expect(deriveItemState(log, "est", cd("2026-02-01"))).toMatchObject({ status: "active", snapshot: snap(3, 2) });
    expect(deriveItemState(log, "est", cd("2025-12-31"))).toEqual({ status: "not_started" });
  });
  it("events: ordering by effectiveDate then createdAt (back-dated entry)", () => {
    const log = [
      makeEvent({ id: "late", effectiveDate: cd("2026-03-01"), changeType: "dose_changed", snapshot: snap(2, 1), createdAt: "2026-01-01T00:00:00.000Z" }),
      makeEvent({ id: "backdated", effectiveDate: cd("2026-02-01"), changeType: "dose_changed", snapshot: snap(5, 4), createdAt: "2026-04-01T00:00:00.000Z" }),
      makeEvent({ id: "sameDayFirst", effectiveDate: cd("2026-03-01"), changeType: "dose_changed", snapshot: snap(7, 4), createdAt: "2025-12-01T00:00:00.000Z" }),
    ];
    expect(stateEvents(log, "est").map((e) => e.id)).toEqual(["backdated", "sameDayFirst", "late"]);
    expect(deriveItemState(log, "est")).toMatchObject({ snapshot: snap(2, 1), lastEventId: "late" });
  });
  it("events: voidsEventId removes the target from the fold", () => {
    const log = [makeEvent({ id: "a", createdAt: "2026-01-01T00:00:00.000Z" }), makeVoid("v", "a", "2026-01-02T00:00:00.000Z")];
    expect(deriveItemState(log, "est")).toEqual({ status: "not_started" });
    expect(eventStatuses(log).get("a")).toBe("voided");
    expect(eventStatuses(log).get("v")).toBe("active");
  });
  it("events: void of a void restores the original (undo)", () => {
    const log = [
      makeEvent({ id: "a", createdAt: "2026-01-01T00:00:00.000Z" }),
      makeVoid("v1", "a", "2026-01-02T00:00:00.000Z"),
      makeVoid("v2", "v1", "2026-01-03T00:00:00.000Z"),
    ];
    expect(eventStatuses(log).get("a")).toBe("active");
    expect(eventStatuses(log).get("v1")).toBe("voided");
    expect(deriveItemState(log, "est")).toMatchObject({ status: "active", lastEventId: "a" });
  });
  it("events: correctsEventId replaces the target (including its date)", () => {
    const log = [
      makeEvent({ id: "a", effectiveDate: cd("2026-01-10"), snapshot: snap(15, 1), createdAt: "2026-01-10T00:00:00.000Z" }),
      makeEvent({ id: "fix", effectiveDate: cd("2026-01-01"), snapshot: snap(3, 2), correctsEventId: "a", createdAt: "2026-01-11T00:00:00.000Z" }),
    ];
    expect(eventStatuses(log).get("a")).toBe("superseded");
    expect(stateEvents(log, "est").map((e) => e.id)).toEqual(["fix"]);
    expect(deriveItemState(log, "est")).toEqual({ status: "active", snapshot: snap(3, 2), since: "2026-01-01", lastEventId: "fix" });
  });
  it("events: correction chain keeps only the newest; voiding a correction restores its target", () => {
    const base = [
      makeEvent({ id: "a", snapshot: snap(1, 1), createdAt: "2026-01-01T00:00:00.000Z" }),
      makeEvent({ id: "c1", snapshot: snap(2, 1), correctsEventId: "a", createdAt: "2026-01-02T00:00:00.000Z" }),
      makeEvent({ id: "c2", snapshot: snap(3, 1), correctsEventId: "c1", createdAt: "2026-01-03T00:00:00.000Z" }),
    ];
    expect(stateEvents(base, "est").map((e) => e.id)).toEqual(["c2"]);
    expect([...eventStatuses(base).values()]).toEqual(["superseded", "superseded", "active"]);
    const undo = appendEvent(base, makeVoid("v", "c2", "2026-01-04T00:00:00.000Z"));
    expect(stateEvents(undo, "est").map((e) => e.id)).toEqual(["c1"]);
    const undoAll = appendEvent(undo, makeVoid("v2", "c1", "2026-01-05T00:00:00.000Z"));
    expect(stateEvents(undoAll, "est").map((e) => e.id)).toEqual(["a"]);
  });
  it("events: stopped -> status stopped with since date", () => {
    const log = [makeEvent({ id: "a", createdAt: "2026-01-01T00:00:00.000Z" }), makeStop("s", "2026-05-01", "2026-05-01T00:00:00.000Z")];
    expect(deriveItemState(log, "est")).toEqual({ status: "stopped", since: "2026-05-01", lastEventId: "s" });
  });
  it("events: other items' events are ignored", () => {
    const log = [makeEvent({ id: "a", regimenItemId: "pro", createdAt: "2026-01-01T00:00:00.000Z" })];
    expect(deriveItemState(log, "est")).toEqual({ status: "not_started" });
  });
  it("events: appendEvent is append-only (new array, original untouched, duplicate id refused)", () => {
    const log = [makeEvent({ id: "a" })];
    const next = appendEvent(log, makeEvent({ id: "b" }));
    expect(log).toHaveLength(1);
    expect(next).toHaveLength(2);
    expect(next[0]).toBe(log[0]);
    expect(() => appendEvent(next, makeEvent({ id: "a" }))).toThrow(/duplicate/);
  });
  it("events property: history length never decreases and the fold never mutates the log", () => {
    const arbOp = fc.oneof(
      fc.record({ kind: fc.constant("change" as const), num: fc.integer({ min: 1, max: 20 }), day: fc.integer({ min: 1, max: 28 }) }),
      fc.record({ kind: fc.constant("void" as const), pick: fc.nat() }),
      fc.record({ kind: fc.constant("correct" as const), pick: fc.nat(), num: fc.integer({ min: 1, max: 20 }) }),
      fc.record({ kind: fc.constant("stop" as const), day: fc.integer({ min: 1, max: 28 }) }),
    );
    fc.assert(
      fc.property(fc.array(arbOp, { maxLength: 30 }), (ops) => {
        let log: ReturnType<typeof appendEvent> = [];
        ops.forEach((op, i) => {
          const createdAt = `2026-01-01T00:${String(Math.floor(i / 60)).padStart(2, "0")}:${String(i % 60).padStart(2, "0")}.000Z`;
          const live = log.filter((e) => eventStatuses(log).get(e.id) === "active" && !e.voidsEventId);
          let ev;
          if (op.kind === "change") ev = makeEvent({ id: `e${i}`, changeType: "dose_changed", effectiveDate: cd(`2026-02-${String(op.day).padStart(2, "0")}`), snapshot: snap(op.num, 1), createdAt });
          else if (op.kind === "stop") ev = makeStop(`e${i}`, `2026-02-${String(op.day).padStart(2, "0")}`, createdAt);
          else if (live.length === 0) return;
          else if (op.kind === "void") ev = makeVoid(`e${i}`, live[op.pick % live.length]!.id, createdAt);
          else {
            const target = live[op.pick % live.length]!;
            if (target.changeType === "stopped") return;
            ev = makeEvent({ id: `e${i}`, correctsEventId: target.id, snapshot: snap(op.num, 1), effectiveDate: target.effectiveDate, createdAt });
          }
          const before = JSON.stringify(log);
          const next = appendEvent(log, ev);
          deriveItemState(next, "est");
          expect(JSON.stringify(log)).toBe(before);
          expect(next.length).toBe(log.length + 1);
          log = next;
        });
        const state = deriveItemState(log, "est");
        const live = stateEvents(log, "est");
        const last = live[live.length - 1];
        if (!last) expect(state).toEqual({ status: "not_started" });
        else expect(state).toMatchObject({ lastEventId: last.id, since: last.effectiveDate });
      }),
      { numRuns: 300 },
    );
  });
});
