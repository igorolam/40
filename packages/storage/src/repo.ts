/** Validated writes (Zod on every input, CLAUDE.md rule 7). Dose events are append-only. */
import {
  DailyCheckInSchema,
  DoseChangeEventSchema,
  eventLogIssues,
  HrtRegimenItemSchema,
  UserProfileSchema,
  type DailyCheckIn,
  type DoseChangeEvent,
  type HrtRegimenItem,
  type UserProfile,
  type VaultSnapshot,
} from "@app/core";
import type { z } from "zod";
import type { VaultDb } from "./db.ts";

export class ValidationError extends Error {
  readonly issues: readonly string[];
  constructor(issues: readonly string[]) {
    super(`validation failed: ${issues.join("; ")}`);
    this.issues = issues;
    this.name = "ValidationError";
  }
}
export class DuplicateEventError extends Error {
  constructor(id: string) {
    super(`dose event '${id}' already exists (append-only log)`);
    this.name = "DuplicateEventError";
  }
}

function validate<S extends z.ZodType>(schema: S, value: unknown): z.output<S> {
  const r = schema.safeParse(value);
  if (!r.success) throw new ValidationError(r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`));
  return r.data;
}

export async function getProfile(db: VaultDb): Promise<UserProfile | null> {
  return (await db.profile.get("singleton")) ?? null;
}

export async function saveProfile(db: VaultDb, profile: UserProfile): Promise<void> {
  await db.profile.put(validate(UserProfileSchema, profile));
}

export async function addRegimenItem(db: VaultDb, item: HrtRegimenItem): Promise<void> {
  const v = validate(HrtRegimenItemSchema, item);
  await db.transaction("rw", db.regimenItems, async () => {
    if (await db.regimenItems.get(v.id)) throw new ValidationError([`regimen item '${v.id}' already exists`]);
    await db.regimenItems.add(v);
  });
}

/** Metadata only (name, category, patch/cyclical settings); doses live in the event log. */
export async function updateRegimenItem(db: VaultDb, item: HrtRegimenItem): Promise<void> {
  const v = validate(HrtRegimenItemSchema, item);
  await db.transaction("rw", db.regimenItems, async () => {
    if (!(await db.regimenItems.get(v.id))) throw new ValidationError([`regimen item '${v.id}' does not exist`]);
    await db.regimenItems.put(v);
  });
}

export async function appendDoseEvent(db: VaultDb, event: DoseChangeEvent): Promise<void> {
  const v = validate(DoseChangeEventSchema, event);
  await db.transaction("rw", db.regimenItems, db.doseEvents, async () => {
    if (await db.doseEvents.get(v.id)) throw new DuplicateEventError(v.id);
    const itemIds = new Set((await db.regimenItems.toCollection().primaryKeys()) as string[]);
    const issues = eventLogIssues([...(await db.doseEvents.toArray()), v], itemIds);
    if (issues.length > 0) throw new ValidationError(issues);
    await db.doseEvents.add(v);
  });
}

export async function putCheckIn(db: VaultDb, checkIn: DailyCheckIn): Promise<void> {
  const v = validate(DailyCheckInSchema, checkIn);
  await db.transaction("rw", db.regimenItems, db.checkIns, async () => {
    for (const a of v.adherence) {
      if (!(await db.regimenItems.get(a.regimenItemId))) throw new ValidationError([`unknown regimen item '${a.regimenItemId}'`]);
    }
    await db.checkIns.put(v);
  });
}

/** One read transaction over every exported table (consistent snapshot for exports). */
export async function readSnapshot(db: VaultDb): Promise<VaultSnapshot> {
  return db.transaction("r", [db.profile, db.regimenItems, db.doseEvents, db.checkIns], async () => ({
    profile: (await db.profile.get("singleton")) ?? null,
    regimenItems: await db.regimenItems.toArray(),
    doseEvents: await db.doseEvents.toArray(),
    checkIns: await db.checkIns.toArray(),
  }));
}
