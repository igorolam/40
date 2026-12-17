/**
 * Zod schemas for every persisted / imported shape (schemaVersion 1, SDD §3). All objects are `.strict()`.
 * Types are inferred from the schemas so validation and typing can never drift apart.
 */
import { z } from "zod";
import { isCivilDate, type CivilDate } from "./civilDate.ts";
import { isReduced } from "./rational.ts";
import { FREE_NOTE_MAX_GRAPHEMES, isWithinGraphemeLimit } from "./text.ts";

// ADR-001: the app's CSP is `script-src 'self'` (no 'unsafe-eval'). Zod 4's JIT probes `new Function`, which a
// strict CSP reports as a violation even when the throw is caught. Run Zod jitless everywhere (perf-only trade-off).
z.config({ jitless: true });

export const SCHEMA_VERSION = 1 as const;
export const EXPORT_FORMAT = "local-health-vault-export" as const;

const graphemes = (max: number) => z.string().refine((s) => isWithinGraphemeLimit(s, max), { message: `max ${max} grapheme clusters` });
const id = z.string().min(1).max(64);
const isoInstant = z.iso.datetime({ offset: true });

export const CivilDateSchema = z.string().refine(isCivilDate, { message: "invalid civil date (YYYY-MM-DD)" }).transform((s) => s as CivilDate);

export const DOSE_UNITS = ["pump", "patch_mcg_24h", "sachet", "spray", "mg", "tube_fraction", "other"] as const;
export const DOSE_FORMS = ["gel", "patch", "sachet", "spray", "tablet", "capsule", "cream", "pessary", "ring", "ius", "other"] as const;
export const ROUTES = ["transdermal", "oral", "vaginal", "other"] as const;
export const SCHEDULE_TYPES = ["daily", "twice_weekly", "cyclical", "continuous", "as_needed", "other"] as const;
export const CHANGE_TYPES = ["initiated", "dose_changed", "form_changed", "stopped"] as const;
/** FD-5: `local_vaginal` and `non_hormonal` are distinct from systemic estrogen/progestogen. */
export const REGIMEN_CATEGORIES = ["estrogen", "progestogen", "testosterone", "local_vaginal", "non_hormonal", "supplement", "other"] as const;
/** M2 additive: how cyclical start/duration days are counted (absent = calendar_days, M1 semantics). */
export const CYCLICAL_MODES = ["calendar_days", "cycle_days"] as const;
export const PATCH_SITES = ["abdomen_left", "abdomen_right", "buttock_left", "buttock_right", "thigh_left", "thigh_right"] as const;
export const LICENSE_STATUSES = ["trial", "trial_expired", "licensed_paid", "licensed_open_door"] as const;
export const BLEEDING_INTENSITIES = ["none", "spotting", "light", "medium", "heavy"] as const;
export const ADHERENCE_STATUSES = ["taken", "missed", "late", "patch_fell"] as const;

export const DoseSnapshotSchema = z
  .strictObject({
    doseNumerator: z.int().min(1).max(100_000),
    doseDenominator: z.int().min(1).max(1000),
    doseUnit: z.enum(DOSE_UNITS),
    form: z.enum(DOSE_FORMS),
    route: z.enum(ROUTES),
    scheduleType: z.enum(SCHEDULE_TYPES),
  })
  .refine((s) => isReduced({ num: s.doseNumerator, den: s.doseDenominator }), { message: "dose must be a reduced fraction" });
export type DoseSnapshot = z.infer<typeof DoseSnapshotSchema>;

export const DoseChangeEventSchema = z
  .strictObject({
    id,
    regimenItemId: id,
    effectiveDate: CivilDateSchema,
    changeType: z.enum(CHANGE_TYPES),
    snapshot: DoseSnapshotSchema.optional(),
    correctsEventId: id.optional(),
    voidsEventId: id.optional(),
    note: graphemes(FREE_NOTE_MAX_GRAPHEMES).optional(),
    createdAt: isoInstant,
  })
  .superRefine((e, ctx) => {
    const issue = (message: string) => ctx.addIssue({ code: "custom", message });
    if (e.voidsEventId !== undefined && e.correctsEventId !== undefined) issue("an event cannot both void and correct");
    if (e.voidsEventId === e.id || e.correctsEventId === e.id) issue("an event cannot reference itself");
    if (e.voidsEventId !== undefined) {
      if (e.snapshot !== undefined) issue("a void event carries no snapshot");
    } else if (e.changeType === "stopped") {
      if (e.snapshot !== undefined) issue("'stopped' carries no snapshot");
    } else if (e.snapshot === undefined) {
      issue(`'${e.changeType}' requires a snapshot`);
    }
  });
export type DoseChangeEvent = z.infer<typeof DoseChangeEventSchema>;

export const HrtRegimenItemSchema = z.strictObject({
  id,
  category: z.enum(REGIMEN_CATEGORIES),
  brandOrName: graphemes(80).pipe(z.string().min(1)),
  patchDays: z
    .tuple([z.int().min(0).max(6), z.int().min(0).max(6)])
    .refine(([a, b]) => a !== b, { message: "patch days must differ" })
    .optional(),
  lastPatchSite: z.enum(PATCH_SITES).optional(),
  cyclicalStartDay: z.int().min(1).max(28).optional(),
  cyclicalDurationDays: z.int().min(1).max(28).optional(),
  cyclicalMode: z.enum(CYCLICAL_MODES).optional(),
});
export type HrtRegimenItem = z.infer<typeof HrtRegimenItemSchema>;
export type RegimenCategory = HrtRegimenItem["category"];

const ProfileShape = {
  id: z.literal("singleton"),
  locale: z.enum(["he", "en"]),
  birthYear: z.int().min(1900).max(2100).optional(),
  hasUterus: z.union([z.boolean(), z.literal("unsure")]).optional(),
  hormonalContraception: graphemes(80).optional(),
  lastMenstrualPeriod: CivilDateSchema.optional(),
  priorLabNotes: graphemes(1000).optional(),
  trackedSymptomIds: z.array(id).max(3),
  otherMedsAndHistory: graphemes(1000).optional(),
  doctorQuestions: z.array(graphemes(FREE_NOTE_MAX_GRAPHEMES)).max(3),
  isOnHrt: z.boolean(),
  trialStartedAt: CivilDateSchema,
  lastSeenAt: isoInstant,
  licenseStatus: z.enum(LICENSE_STATUSES),
};
export const UserProfileSchema = z.strictObject({
  ...ProfileShape,
  licenseToken: z.string().min(1).max(1024).optional(),
  pinHash: z.string().min(1).max(512).optional(),
});
export type UserProfile = z.infer<typeof UserProfileSchema>;
/** Export/import profile: `pinHash` and `licenseToken` cannot even be represented (ADR-003). */
export const ExportProfileSchema = z.strictObject(ProfileShape);
export type ExportProfile = z.infer<typeof ExportProfileSchema>;

const severity = z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]);
export const DailyCheckInSchema = z.strictObject({
  date: CivilDateSchema,
  symptoms: z.record(id, severity),
  nightWakingsCount: z.int().min(0).max(30).optional(),
  wokeAround3am: z.boolean().optional(),
  bleeding: z.strictObject({
    intensity: z.enum(BLEEDING_INTENSITIES),
    clots: z.boolean().optional(),
    pain: severity.optional(),
  }),
  adherence: z.array(
    z.strictObject({ regimenItemId: id, status: z.enum(ADHERENCE_STATUSES), patchSiteUsed: z.enum(PATCH_SITES).optional() }),
  ),
  freeNote: graphemes(FREE_NOTE_MAX_GRAPHEMES).optional(),
  updatedAt: isoInstant,
});
export type DailyCheckIn = z.infer<typeof DailyCheckInSchema>;

/** Referential integrity of an event log (append-only audit semantics, see regimen.ts). */
export function eventLogIssues(events: readonly DoseChangeEvent[], itemIds: ReadonlySet<string>): string[] {
  const issues: string[] = [];
  const byId = new Map<string, DoseChangeEvent>();
  for (const e of events) {
    if (byId.has(e.id)) issues.push(`duplicate event id '${e.id}'`);
    byId.set(e.id, e);
    if (!itemIds.has(e.regimenItemId)) issues.push(`event '${e.id}' references unknown regimen item`);
  }
  const voided = new Set(events.filter((e) => e.voidsEventId !== undefined).map((e) => e.voidsEventId));
  const liveRefs = new Map<string, number>();
  for (const e of events) {
    const target = e.voidsEventId ?? e.correctsEventId;
    if (target === undefined) continue;
    const t = byId.get(target);
    if (!t) {
      issues.push(`event '${e.id}' references unknown event '${target}'`);
      continue;
    }
    if (t.createdAt >= e.createdAt) issues.push(`event '${e.id}' must be created after its target '${target}'`);
    if (e.correctsEventId !== undefined) {
      if (t.voidsEventId !== undefined) issues.push(`event '${e.id}' cannot correct a void event`);
      if (t.regimenItemId !== e.regimenItemId) issues.push(`correction '${e.id}' changes regimen item`);
    }
    if (!voided.has(e.id)) liveRefs.set(target, (liveRefs.get(target) ?? 0) + 1);
  }
  for (const [target, n] of liveRefs) if (n > 1) issues.push(`event '${target}' has ${n} live void/correct references`);
  return issues;
}

export const ExportPayloadSchema = z
  .strictObject({
    format: z.literal(EXPORT_FORMAT),
    schemaVersion: z.literal(SCHEMA_VERSION),
    exportedAt: isoInstant,
    profile: ExportProfileSchema.nullable(),
    regimenItems: z.array(HrtRegimenItemSchema),
    doseEvents: z.array(DoseChangeEventSchema),
    checkIns: z.array(DailyCheckInSchema),
  })
  .superRefine((p, ctx) => {
    const issue = (message: string) => ctx.addIssue({ code: "custom", message });
    const itemIds = new Set(p.regimenItems.map((i) => i.id));
    if (itemIds.size !== p.regimenItems.length) issue("duplicate regimen item ids");
    const dates = new Set(p.checkIns.map((c) => c.date));
    if (dates.size !== p.checkIns.length) issue("duplicate check-in dates");
    for (const c of p.checkIns) for (const a of c.adherence) if (!itemIds.has(a.regimenItemId)) issue(`check-in ${c.date} references unknown item`);
    for (const m of eventLogIssues(p.doseEvents, itemIds)) issue(m);
  });
export type ExportPayload = z.infer<typeof ExportPayloadSchema>;

export type ParseResult = { ok: true; payload: ExportPayload } | { ok: false; code: "invalid" | "unsupported_version"; issues: string[] };

/**
 * Import gate: format check -> version dispatch (migrations of payloads live here; only v1 exists) -> Zod `.strict()`.
 */
export function parseExportPayload(raw: unknown): ParseResult {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return { ok: false, code: "invalid", issues: ["not an object"] };
  const version = (raw as Record<string, unknown>)["schemaVersion"];
  if (typeof version === "number" && version > SCHEMA_VERSION) return { ok: false, code: "unsupported_version", issues: [`schemaVersion ${version}`] };
  const parsed = ExportPayloadSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, code: "invalid", issues: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`) };
  return { ok: true, payload: parsed.data };
}
