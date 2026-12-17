import { z } from "zod";

export const GATE_STATUSES = ["pending", "passed", "failed", "manual_pending_m6"] as const;
const SHA = /^[0-9a-f]{7,40}$/;

export const EvidenceSchema = z
  .object({
    commitSha: z.string().regex(SHA).nullable(),
    ciRunUrl: z.url().nullable(),
    verifiedAt: z.iso.datetime({ offset: true }).nullable(),
    notes: z.string().optional(),
    /** Honest scope of the evidence: engines actually run vs. those only CI can run. */
    engines: z.object({ verified: z.array(z.string()), pendingCi: z.array(z.string()) }).strict().optional(),
  })
  .strict();

export const GateSchema = z
  .object({
    id: z.string().regex(/^G\d+-\d+$/),
    check: z.string().min(1),
    command: z.string().min(1),
    status: z.enum(GATE_STATUSES),
    passed: z.boolean(),
    evidence: EvidenceSchema,
  })
  .strict()
  .superRefine((g, ctx) => {
    if (g.passed !== (g.status === "passed")) {
      ctx.addIssue({ code: "custom", message: `${g.id}: passed:${g.passed} contradicts status:'${g.status}'` });
    }
    if (g.passed && (!g.evidence.commitSha || !g.evidence.verifiedAt)) {
      ctx.addIssue({ code: "custom", message: `${g.id}: passed:true requires evidence.commitSha and evidence.verifiedAt` });
    }
    if (!g.passed && (g.evidence.commitSha || g.evidence.verifiedAt) && g.status === "pending") {
      ctx.addIssue({ code: "custom", message: `${g.id}: pending gate must not carry evidence` });
    }
  });

export const MILESTONE_STATUSES = ["pending", "in_progress", "failed", "ci_pending", "passed"] as const;
export type MilestoneStatus = (typeof MILESTONE_STATUSES)[number];

export const MilestoneSchema = z
  .object({
    id: z.string().regex(/^M\d+$/),
    title: z.string().min(1),
    status: z.enum(MILESTONE_STATUSES),
    gates: z.array(GateSchema).min(1),
  })
  .strict();

export const StateSchema = z
  .object({
    schemaVersion: z.literal(1),
    activeMilestone: z.string().regex(/^M\d+$/),
    milestoneStatusRule: z.string(),
    milestones: z.array(MilestoneSchema).min(1),
  })
  .strict();

export type State = z.infer<typeof StateSchema>;
type Milestone = State["milestones"][number];

/** Milestone status is derived, never trusted (CLAUDE.md rule 9). */
export function deriveMilestoneStatus(m: Milestone): MilestoneStatus {
  if (m.gates.some((g) => g.status === "failed")) return "failed";
  if (m.gates.every((g) => g.status === "passed")) {
    return m.gates.some((g) => (g.evidence.engines?.pendingCi.length ?? 0) > 0) ? "ci_pending" : "passed";
  }
  return m.gates.some((g) => g.status === "passed") ? "in_progress" : "pending";
}

export function validateState(input: unknown): { ok: true; state: State } | { ok: false; errors: string[] } {
  const parsed = StateSchema.safeParse(input);
  if (!parsed.success) return { ok: false, errors: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`) };
  const s = parsed.data;
  const errors: string[] = [];
  const ids = s.milestones.map((m) => m.id);
  if (new Set(ids).size !== ids.length) errors.push("duplicate milestone ids");
  const activeIdx = ids.indexOf(s.activeMilestone);
  if (activeIdx < 0) errors.push(`activeMilestone '${s.activeMilestone}' not found`);
  const gateIds = s.milestones.flatMap((m) => m.gates.map((g) => g.id));
  if (new Set(gateIds).size !== gateIds.length) errors.push("duplicate gate ids");
  s.milestones.forEach((m, i) => {
    const derived = deriveMilestoneStatus(m);
    if (m.status !== derived) errors.push(`${m.id}: stored status '${m.status}' != derived '${derived}'`);
    if (activeIdx >= 0 && i > activeIdx && m.gates.some((g) => g.passed)) {
      errors.push(`${m.id}: scope lock — gates passed beyond activeMilestone ${s.activeMilestone}`);
    }
    for (const g of m.gates) if (!g.id.startsWith(`G${m.id.slice(1)}-`)) errors.push(`${g.id}: gate id does not belong to ${m.id}`);
  });
  return errors.length ? { ok: false, errors } : { ok: true, state: s };
}
