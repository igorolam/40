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
  byCreatedAt,
  compareCivil,
  isCivilDate,
  nextLastSeenAt,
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

/** Full-profile save. `lastSeenAt` is monotonic here too (ADR-006): a stale save can never move it backwards. */
export async function saveProfile(db: VaultDb, profile: UserProfile): Promise<void> {
  const v = validate(UserProfileSchema, profile);
  await db.transaction("rw", db.profile, async () => {
    const cur = await db.profile.get(v.id);
    await db.profile.put(cur ? { ...v, lastSeenAt: nextLastSeenAt(cur.lastSeenAt, new Date(Date.parse(v.lastSeenAt))) } : v);
  });
}

/**
 * Transactional read-modify-write of the stored profile (M4: PIN, license, lastSeenAt touches) so a concurrent
 * writer's fields are never clobbered by a stale in-memory copy. Returns the new profile, or null if none exists.
 */
export async function patchProfile(db: VaultDb, fn: (current: UserProfile) => UserProfile): Promise<UserProfile | null> {
  return db.transaction("rw", db.profile, async () => {
    const cur = await db.profile.get("singleton");
    if (!cur) return null;
    const next = validate(UserProfileSchema, fn(cur));
    const merged = { ...next, lastSeenAt: nextLastSeenAt(cur.lastSeenAt, new Date(Date.parse(next.lastSeenAt))) };
    await db.profile.put(merged);
    return merged;
  });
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

export async function getCheckIn(db: VaultDb, date: string): Promise<DailyCheckIn | null> {
  return (await db.checkIns.get(date)) ?? null;
}

export async function listRegimenItems(db: VaultDb): Promise<HrtRegimenItem[]> {
  return db.regimenItems.toArray();
}

/** The full append-only log, in creation order. */
export async function listDoseEvents(db: VaultDb): Promise<DoseChangeEvent[]> {
  return (await db.doseEvents.toArray()).sort(byCreatedAt);
}

/** New product + its `initiated` event in ONE transaction: either both are stored or neither. */
export async function addRegimenItemWithEvent(db: VaultDb, item: HrtRegimenItem, initial: DoseChangeEvent): Promise<void> {
  const i = validate(HrtRegimenItemSchema, item);
  const e = validate(DoseChangeEventSchema, initial);
  if (e.regimenItemId !== i.id) throw new ValidationError([`initial event must reference item '${i.id}'`]);
  await db.transaction("rw", db.regimenItems, db.doseEvents, async () => {
    if (await db.regimenItems.get(i.id)) throw new ValidationError([`regimen item '${i.id}' already exists`]);
    if (await db.doseEvents.get(e.id)) throw new DuplicateEventError(e.id);
    await db.regimenItems.add(i);
    await db.doseEvents.add(e);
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

/** Check-ins with `from <= date <= to` (civil dates, inclusive), oldest first — the Doctor Report period. */
export async function listCheckInsBetween(db: VaultDb, from: string, to: string): Promise<DailyCheckIn[]> {
  if (!isCivilDate(from) || !isCivilDate(to)) throw new RangeError(`invalid civil date range ${from}..${to}`);
  if (compareCivil(from, to) > 0) throw new RangeError(`inverted range ${from}..${to}`);
  return db.checkIns.where("date").between(from, to, true, true).toArray();
}
