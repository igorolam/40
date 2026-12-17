/** Device-local vault metadata in the `meta` table (never exported): last backup + latest entry time (G4-4). */
import { CivilDateSchema, type LastBackup } from "@app/core";
import { z } from "zod";
import type { VaultDb } from "./db.ts";
import { ValidationError } from "./repo.ts";

const LastBackupSchema = z.strictObject({ on: CivilDateSchema, at: z.iso.datetime() });
const KEY = "lastBackup";

export async function getLastBackup(db: VaultDb): Promise<LastBackup | null> {
  const row = await db.meta.get(KEY);
  const r = LastBackupSchema.safeParse(row?.value);
  return r.success ? r.data : null;
}

export async function setLastBackup(db: VaultDb, value: LastBackup): Promise<void> {
  const r = LastBackupSchema.safeParse(value);
  if (!r.success) throw new ValidationError(r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`));
  await db.meta.put({ key: KEY, value: r.data });
}

/** Latest write time over check-ins (`updatedAt`) and dose events (`createdAt`); null when the journal is empty. */
export async function getLatestEntryAt(db: VaultDb): Promise<string | null> {
  return db.transaction("r", [db.checkIns, db.doseEvents], async () => {
    let best: string | null = null;
    const consider = (s: string) => {
      if (best === null || Date.parse(s) > Date.parse(best)) best = s;
    };
    await db.checkIns.each((c) => consider(c.updatedAt));
    await db.doseEvents.each((e) => consider(e.createdAt));
    return best;
  });
}
