import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AUTOSAVE_DEBOUNCE_MS, createAutosaver } from "./autosave.ts";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const deferred = () => {
  let resolve!: () => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<void>((res, rej) => ((resolve = res), (reject = rej)));
  return { promise, resolve, reject };
};

describe("autosave (G2-5: 200 ms debounce + immediate flush)", () => {
  it("debounce is 200 ms and only the latest value is written", async () => {
    expect(AUTOSAVE_DEBOUNCE_MS).toBe(200);
    const saved: number[] = [];
    const a = createAutosaver<number>({ save: async (v) => void saved.push(v) });
    a.schedule(1);
    await vi.advanceTimersByTimeAsync(150);
    a.schedule(2);
    await vi.advanceTimersByTimeAsync(199);
    expect(saved).toEqual([]);
    expect(a.hasPending()).toBe(true);
    await vi.advanceTimersByTimeAsync(1);
    expect(saved).toEqual([2]);
    expect(a.hasPending()).toBe(false);
  });
  it("flush writes immediately and cancels the timer (no double write)", async () => {
    const saved: number[] = [];
    const a = createAutosaver<number>({ save: async (v) => void saved.push(v) });
    a.schedule(7);
    await a.flush();
    expect(saved).toEqual([7]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(saved).toEqual([7]);
    await a.flush(); // nothing pending: no-op
    expect(saved).toEqual([7]);
  });
  it("writes are serialized in order even when a save is slow", async () => {
    const order: string[] = [];
    const gate = deferred();
    const a = createAutosaver<string>({
      save: async (v) => {
        order.push(`start ${v}`);
        if (v === "a") await gate.promise;
        order.push(`end ${v}`);
      },
    });
    a.schedule("a");
    const f1 = a.flush();
    a.schedule("b");
    const f2 = a.flush();
    await vi.advanceTimersByTimeAsync(0); // drain microtasks: "a" is in flight, "b" must wait
    expect(order).toEqual(["start a"]);
    gate.resolve();
    await Promise.all([f1, f2]);
    expect(order).toEqual(["start a", "end a", "start b", "end b"]);
  });
  it("on error: onError is called, the value stays pending and is retried on the next flush", async () => {
    const errors: unknown[] = [];
    let fail = true;
    const saved: number[] = [];
    const onSaved = vi.fn();
    const a = createAutosaver<number>({
      save: async (v) => {
        if (fail) throw Object.assign(new Error("full"), { name: "QuotaExceededError" });
        saved.push(v);
      },
      onError: (e) => errors.push(e),
      onSaved,
    });
    a.schedule(1);
    await a.flush();
    expect(errors).toHaveLength(1);
    expect(a.hasPending()).toBe(true);
    expect(onSaved).not.toHaveBeenCalled();
    fail = false;
    await a.flush();
    expect(saved).toEqual([1]);
    expect(onSaved).toHaveBeenCalledWith(1);
  });
  it("a newer value scheduled during a failing save wins over the failed one", async () => {
    const saved: number[] = [];
    let fail = true;
    const a = createAutosaver<number>({ save: async (v) => { if (fail) { fail = false; throw new Error("x"); } saved.push(v); } });
    a.schedule(1);
    const f = a.flush();
    a.schedule(2);
    await f;
    await a.flush();
    expect(saved).toEqual([2]);
  });
  it("dispose cancels the timer", async () => {
    const saved: number[] = [];
    const a = createAutosaver<number>({ save: async (v) => void saved.push(v) });
    a.schedule(1);
    a.dispose();
    await vi.advanceTimersByTimeAsync(500);
    expect(saved).toEqual([]);
  });
});
