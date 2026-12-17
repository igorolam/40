import { z } from "zod";
import { describe, expect, it } from "vitest";
import {
  CivilDateSchema,
  DailyCheckInSchema,
  DoseChangeEventSchema,
  DoseSnapshotSchema,
  EXPORT_FORMAT,
  ExportPayloadSchema,
  HrtRegimenItemSchema,
  CYCLICAL_MODES,
  parseExportPayload,
  REGIMEN_CATEGORIES,
  SCHEMA_VERSION,
  UserProfileSchema,
  type DoseChangeEvent,
  type ExportPayload,
} from "./schema.ts";
import { makeCheckIn, makeEvent, makeItem, makeProfile, snap } from "./testing/fixtures.ts";

describe("schema: primitives", () => {
  it("CivilDateSchema", () => {
    expect(CivilDateSchema.safeParse("2026-02-28").success).toBe(true);
    expect(CivilDateSchema.safeParse("2026-02-29").success).toBe(false);
    expect(CivilDateSchema.safeParse(20260228).success).toBe(false);
  });
  it("dose: DoseSnapshot keeps exact integer rationals (3/2 pumps, 1/8, 1/10 tube)", () => {
    for (const [n, d] of [[3, 2], [1, 8], [1, 10], [50, 1]] as const) {
      const s = snap(n, d);
      const parsed = DoseSnapshotSchema.parse(JSON.parse(JSON.stringify(s)));
      expect(parsed).toEqual(s);
    }
  });
  it.each([
    ["float numerator", { doseNumerator: 1.5, doseDenominator: 1 }],
    ["zero denominator", { doseDenominator: 0 }],
    ["negative denominator", { doseNumerator: -3, doseDenominator: -2 }],
    ["unreduced 6/4", { doseNumerator: 6, doseDenominator: 4 }],
    ["zero dose", { doseNumerator: 0, doseDenominator: 1 }],
    ["huge numerator", { doseNumerator: 100_001, doseDenominator: 1 }],
    ["huge denominator", { doseNumerator: 1, doseDenominator: 1001 }],
    ["unknown unit", { doseUnit: "ml" }],
    ["extra key", { extra: true }],
  ])("dose: DoseSnapshot rejects %s", (_l, patch) => {
    expect(DoseSnapshotSchema.safeParse({ ...snap(3, 2), ...patch }).success).toBe(false);
  });
});

describe("schema: DoseChangeEvent", () => {
  it("accepts initiated with snapshot and stopped without", () => {
    expect(DoseChangeEventSchema.safeParse(makeEvent({ id: "e1" })).success).toBe(true);
    const stopped: Record<string, unknown> = { ...makeEvent({ id: "e2", changeType: "stopped" }) };
    delete stopped["snapshot"];
    expect(DoseChangeEventSchema.safeParse(stopped).success).toBe(true);
  });
  it("rejects stopped with snapshot, non-stopped without snapshot", () => {
    expect(DoseChangeEventSchema.safeParse(makeEvent({ id: "e2", changeType: "stopped" })).success).toBe(false);
    const noSnap: Record<string, unknown> = { ...makeEvent({ id: "e3" }) };
    delete noSnap["snapshot"];
    expect(DoseChangeEventSchema.safeParse(noSnap).success).toBe(false);
  });
  it("voider carries no snapshot; cannot both void and correct; cannot reference itself", () => {
    const voider: Record<string, unknown> = { ...makeEvent({ id: "v1", voidsEventId: "e1", changeType: "stopped" }) };
    delete voider["snapshot"];
    expect(DoseChangeEventSchema.safeParse(voider).success).toBe(true);
    expect(DoseChangeEventSchema.safeParse(makeEvent({ id: "v2", voidsEventId: "e1" })).success).toBe(false);
    expect(DoseChangeEventSchema.safeParse(makeEvent({ id: "c1", voidsEventId: "e1", correctsEventId: "e1" })).success).toBe(false);
    expect(DoseChangeEventSchema.safeParse(makeEvent({ id: "c2", correctsEventId: "c2" })).success).toBe(false);
    const selfVoid: Record<string, unknown> = { ...voider, id: "v1", voidsEventId: "v1" };
    expect(DoseChangeEventSchema.safeParse(selfVoid).success).toBe(false);
  });
  it("rejects bad timestamps, unknown keys, long notes", () => {
    expect(DoseChangeEventSchema.safeParse({ ...makeEvent({ id: "e" }), createdAt: "yesterday" }).success).toBe(false);
    expect(DoseChangeEventSchema.safeParse({ ...makeEvent({ id: "e" }), surprise: 1 }).success).toBe(false);
    expect(DoseChangeEventSchema.safeParse({ ...makeEvent({ id: "e" }), note: "a".repeat(281) }).success).toBe(false);
    expect(DoseChangeEventSchema.safeParse({ ...makeEvent({ id: "e" }), note: "👩‍👩‍👧‍👦".repeat(280) }).success).toBe(true);
    expect(DoseChangeEventSchema.safeParse({ ...makeEvent({ id: "" }) }).success).toBe(false);
  });
});

describe("schema: CSP compatibility (ADR-001)", () => {
  it("Zod runs jitless: no `new Function` probe under script-src 'self'", () => {
    expect(z.config().jitless).toBe(true);
  });
});

describe("schema: regimen item / profile / check-in", () => {
  it("FD-5 categories incl. local_vaginal and non_hormonal", () => {
    expect(REGIMEN_CATEGORIES).toEqual(["estrogen", "progestogen", "testosterone", "local_vaginal", "non_hormonal", "supplement", "other"]);
    for (const category of REGIMEN_CATEGORIES) expect(HrtRegimenItemSchema.safeParse(makeItem({ id: "i", category })).success).toBe(true);
    expect(HrtRegimenItemSchema.safeParse(makeItem({ id: "i", category: "contraceptive" as never })).success).toBe(false);
  });
  it("regimen item bounds", () => {
    expect(HrtRegimenItemSchema.safeParse({ ...makeItem({ id: "i" }), patchDays: [0, 3] }).success).toBe(true);
    expect(HrtRegimenItemSchema.safeParse({ ...makeItem({ id: "i" }), patchDays: [3, 3] }).success).toBe(false);
    expect(HrtRegimenItemSchema.safeParse({ ...makeItem({ id: "i" }), patchDays: [0, 7] }).success).toBe(false);
    expect(HrtRegimenItemSchema.safeParse({ ...makeItem({ id: "i" }), cyclicalStartDay: 0 }).success).toBe(false);
    expect(HrtRegimenItemSchema.safeParse({ ...makeItem({ id: "i" }), cyclicalDurationDays: 29 }).success).toBe(false);
    expect(HrtRegimenItemSchema.safeParse({ ...makeItem({ id: "i" }), brandOrName: "" }).success).toBe(false);
    expect(HrtRegimenItemSchema.safeParse({ ...makeItem({ id: "i" }), lastPatchSite: "abdomen_left" }).success).toBe(true);
    expect(HrtRegimenItemSchema.safeParse({ ...makeItem({ id: "i" }), lastPatchSite: "arm" }).success).toBe(false);
  });
  it("M2 additive: cyclicalMode is optional and limited to calendar_days | cycle_days", () => {
    expect(CYCLICAL_MODES).toEqual(["calendar_days", "cycle_days"]);
    expect(HrtRegimenItemSchema.safeParse(makeItem({ id: "i" })).success).toBe(true);
    for (const cyclicalMode of CYCLICAL_MODES) expect(HrtRegimenItemSchema.safeParse({ ...makeItem({ id: "i" }), cyclicalMode }).success).toBe(true);
    expect(HrtRegimenItemSchema.safeParse({ ...makeItem({ id: "i" }), cyclicalMode: "lunar" }).success).toBe(false);
  });
  it("profile: max 3 tracked symptoms, max 3 questions, strict", () => {
    expect(UserProfileSchema.safeParse(makeProfile()).success).toBe(true);
    expect(UserProfileSchema.safeParse({ ...makeProfile(), trackedSymptomIds: ["a", "b", "c", "d"] }).success).toBe(false);
    expect(UserProfileSchema.safeParse({ ...makeProfile(), doctorQuestions: ["1", "2", "3", "4"] }).success).toBe(false);
    expect(UserProfileSchema.safeParse({ ...makeProfile(), hasUterus: "unsure" }).success).toBe(true);
    expect(UserProfileSchema.safeParse({ ...makeProfile(), hasUterus: "maybe" }).success).toBe(false);
    expect(UserProfileSchema.safeParse({ ...makeProfile(), id: "other" }).success).toBe(false);
    expect(UserProfileSchema.safeParse({ ...makeProfile(), birthYear: 1899 }).success).toBe(false);
    expect(UserProfileSchema.safeParse({ ...makeProfile(), unknownField: 1 }).success).toBe(false);
  });
  it("grapheme: check-in freeNote 280 accepted / 281 rejected", () => {
    expect(DailyCheckInSchema.safeParse({ ...makeCheckIn("2026-01-01"), freeNote: "שָׁ".repeat(280) }).success).toBe(true);
    expect(DailyCheckInSchema.safeParse({ ...makeCheckIn("2026-01-01"), freeNote: "שָׁ".repeat(281) }).success).toBe(false);
  });
  it("check-in: severities 0..3 only; bleeding strict", () => {
    expect(DailyCheckInSchema.safeParse({ ...makeCheckIn("2026-01-01"), symptoms: { hot_flush: 4 } }).success).toBe(false);
    expect(DailyCheckInSchema.safeParse({ ...makeCheckIn("2026-01-01"), symptoms: { hot_flush: 1.5 } }).success).toBe(false);
    expect(DailyCheckInSchema.safeParse({ ...makeCheckIn("2026-01-01"), bleeding: { intensity: "spotting", extra: 1 } }).success).toBe(false);
    expect(DailyCheckInSchema.safeParse({ ...makeCheckIn("2026-01-01"), nightWakingsCount: -1 }).success).toBe(false);
    expect(DailyCheckInSchema.safeParse({ ...makeCheckIn("2026-01-01"), bleeding: { intensity: "heavy", clots: true, pain: 3 } }).success).toBe(true);
  });
});

function payload(over: Partial<ExportPayload> = {}): ExportPayload {
  const item = makeItem({ id: "est" });
  const e1 = makeEvent({ id: "e1", regimenItemId: "est" });
  return {
    format: EXPORT_FORMAT,
    schemaVersion: SCHEMA_VERSION,
    exportedAt: "2026-12-17T10:00:00.000Z",
    profile: (() => {
      const { pinHash: _p, licenseToken: _l, ...rest } = makeProfile();
      return rest;
    })(),
    regimenItems: [item],
    doseEvents: [e1],
    checkIns: [makeCheckIn("2026-01-02", { adherence: [{ regimenItemId: "est", status: "taken" }] })],
    ...over,
  };
}

describe("schema: export payload (strict + referential integrity)", () => {
  it("accepts a valid payload", () => {
    const r = parseExportPayload(JSON.parse(JSON.stringify(payload())));
    expect(r.ok).toBe(true);
  });
  it("rejects pinHash / licenseToken inside an import (strict)", () => {
    const p = payload();
    expect(ExportPayloadSchema.safeParse({ ...p, profile: { ...p.profile, pinHash: "x" } }).success).toBe(false);
    expect(ExportPayloadSchema.safeParse({ ...p, profile: { ...p.profile, licenseToken: "x" } }).success).toBe(false);
  });
  it("rejects unknown format / future schemaVersion", () => {
    expect(parseExportPayload({ ...payload(), format: "other" })).toMatchObject({ ok: false, code: "invalid" });
    expect(parseExportPayload({ ...payload(), schemaVersion: 2 })).toMatchObject({ ok: false, code: "unsupported_version" });
    expect(parseExportPayload(null)).toMatchObject({ ok: false, code: "invalid" });
    expect(parseExportPayload("x")).toMatchObject({ ok: false, code: "invalid" });
  });
  const bad: Array<[string, (p: ExportPayload) => ExportPayload]> = [
    ["duplicate regimen item ids", (p) => ({ ...p, regimenItems: [...p.regimenItems, ...p.regimenItems] })],
    ["duplicate event ids", (p) => ({ ...p, doseEvents: [...p.doseEvents, ...p.doseEvents] })],
    ["duplicate check-in dates", (p) => ({ ...p, checkIns: [...p.checkIns, ...p.checkIns] })],
    ["event references unknown item", (p) => ({ ...p, doseEvents: [makeEvent({ id: "x", regimenItemId: "nope" })] })],
    ["adherence references unknown item", (p) => ({ ...p, checkIns: [makeCheckIn("2026-01-03", { adherence: [{ regimenItemId: "nope", status: "taken" }] })] })],
    ["void references unknown event", (p) => ({ ...p, doseEvents: [...p.doseEvents, voider("v", "zzz", "2026-01-02T00:00:00.000Z")] })],
    ["void references a later event", (p) => ({ ...p, doseEvents: [...p.doseEvents, voider("v", "e1", "2025-01-01T00:00:00.000Z")] })],
    ["correction across regimen items", (p) => ({
      ...p,
      regimenItems: [...p.regimenItems, makeItem({ id: "pro", category: "progestogen" })],
      doseEvents: [...p.doseEvents, makeEvent({ id: "c", regimenItemId: "pro", correctsEventId: "e1", createdAt: "2026-02-01T00:00:00.000Z" })],
    })],
    ["correcting a voider", (p) => ({
      ...p,
      doseEvents: [...p.doseEvents, voider("v", "e1", "2026-01-05T00:00:00.000Z"), makeEvent({ id: "c", correctsEventId: "v", createdAt: "2026-01-06T00:00:00.000Z" })],
    })],
    ["two live references to the same target", (p) => ({
      ...p,
      doseEvents: [...p.doseEvents, voider("v1", "e1", "2026-01-05T00:00:00.000Z"), voider("v2", "e1", "2026-01-06T00:00:00.000Z")],
    })],
  ];
  it.each(bad)("rejects %s", (_l, mut) => {
    expect(parseExportPayload(JSON.parse(JSON.stringify(mut(payload()))))).toMatchObject({ ok: false, code: "invalid" });
  });
  it("allows void-of-void (undo) and correction chains", () => {
    const p = payload({
      doseEvents: [
        makeEvent({ id: "e1" }),
        voider("v1", "e1", "2026-01-05T00:00:00.000Z"),
        voider("v2", "v1", "2026-01-06T00:00:00.000Z"),
        makeEvent({ id: "c1", correctsEventId: "e1", createdAt: "2026-01-07T00:00:00.000Z" }),
        makeEvent({ id: "c2", correctsEventId: "c1", createdAt: "2026-01-08T00:00:00.000Z" }),
      ],
    });
    expect(parseExportPayload(p).ok).toBe(true);
  });
  it("null profile is allowed (fresh vault)", () => expect(parseExportPayload({ ...payload(), profile: null }).ok).toBe(true));
});

function voider(id: string, target: string, createdAt: string): DoseChangeEvent {
  const { snapshot: _s, ...rest } = makeEvent({ id, voidsEventId: target, changeType: "stopped", createdAt });
  return rest;
}
