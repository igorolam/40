import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { validateState } from "./stateSchema.ts";

const emptyEv = { commitSha: null, ciRunUrl: null, verifiedAt: null };
const gate = (over: Record<string, unknown> = {}) => ({ id: "G0-1", check: "c", command: "x", status: "pending", passed: false, evidence: { ...emptyEv }, ...over });
const state = (g: unknown, status = "pending", extra: unknown[] = []) => ({
  schemaVersion: 1, activeMilestone: "M0", milestoneStatusRule: "r",
  milestones: [{ id: "M0", title: "t", status, gates: [g] }, ...extra],
});

describe("G0-12 project-state validator", () => {
  it("accepts an untouched pending state", () => {
    expect(validateState(state(gate())).ok).toBe(true);
  });
  it("REJECTS passed:true with null evidence", () => {
    const r = validateState(state(gate({ status: "passed", passed: true }), "passed"));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.join()).toMatch(/requires evidence\.commitSha and evidence\.verifiedAt/);
  });
  it("REJECTS passed:true with commitSha but no verifiedAt (and vice versa)", () => {
    expect(validateState(state(gate({ status: "passed", passed: true, evidence: { ...emptyEv, commitSha: "abc1234" } }), "passed")).ok).toBe(false);
    expect(validateState(state(gate({ status: "passed", passed: true, evidence: { ...emptyEv, verifiedAt: "2026-12-17T10:00:00Z" } }), "passed")).ok).toBe(false);
  });
  it("accepts passed:true with commitSha + verifiedAt", () => {
    const ev = { ...emptyEv, commitSha: "abc1234", verifiedAt: "2026-12-17T10:00:00Z" };
    expect(validateState(state(gate({ status: "passed", passed: true, evidence: ev }), "passed")).ok).toBe(true);
  });
  it("REJECTS passed flag contradicting status", () => {
    expect(validateState(state(gate({ status: "pending", passed: true }))).ok).toBe(false);
    const ev = { ...emptyEv, commitSha: "abc1234", verifiedAt: "2026-12-17T10:00:00Z" };
    expect(validateState(state(gate({ status: "passed", passed: false, evidence: ev }))).ok).toBe(false);
  });
  it("REJECTS a hand-set milestone status that differs from the derived one", () => {
    expect(validateState(state(gate(), "passed")).ok).toBe(false);
  });
  it("derives ci_pending when evidence says CI-only engines are still outstanding", () => {
    const ev = { ...emptyEv, commitSha: "abc1234", verifiedAt: "2026-12-17T10:00:00Z", engines: { verified: ["chromium"], pendingCi: ["webkit"] } };
    const g = gate({ status: "passed", passed: true, evidence: ev });
    expect(validateState(state(g, "passed")).ok).toBe(false);
    expect(validateState(state(g, "ci_pending")).ok).toBe(true);
  });
  it("REJECTS unknown keys (.strict) and bad shas", () => {
    expect(validateState(state(gate({ extra: 1 }))).ok).toBe(false);
    expect(validateState(state(gate({ evidence: { ...emptyEv, commitSha: "not-a-sha" } }))).ok).toBe(false);
  });
  it("scope lock: REJECTS passed gates beyond the active milestone", () => {
    const ev = { ...emptyEv, commitSha: "abc1234", verifiedAt: "2026-12-17T10:00:00Z" };
    const m1 = { id: "M1", title: "t", status: "passed", gates: [gate({ id: "G1-1", status: "passed", passed: true, evidence: ev })] };
    expect(validateState(state(gate(), "pending", [m1])).ok).toBe(false);
  });
});

describe("repository docs/project-state.json", () => {
  it("is valid", () => {
    const real = JSON.parse(fs.readFileSync(new URL("../docs/project-state.json", import.meta.url), "utf8"));
    const r = validateState(real);
    expect(r.ok ? [] : r.errors).toEqual([]);
  });
});
