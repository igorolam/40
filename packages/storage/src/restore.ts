/**
 * Atomic `.enc` restore (ADR-003, SDD §7): every check (size, decrypt, Zod `.strict()`, integrity) runs
 * BEFORE the database is touched; the replace itself is a single Dexie transaction, so any failure leaves
 * IndexedDB exactly as it was.
 */
import { mergeProfileOnRestore, prepareRestore, UserProfileSchema, type LicenseValidator, type VaultCrypto, type VaultErrorCode, type VaultPolicy } from "@app/core";
import type { VaultDb } from "./db.ts";

export interface RestoreOptions {
  readonly now: Date;
  readonly isLicenseValid: LicenseValidator;
  readonly policy?: VaultPolicy;
}

export type RestoreOutcome =
  | { ok: true; counts: { regimenItems: number; doseEvents: number; checkIns: number } }
  | { ok: false; code: VaultErrorCode | "invalid" | "unsupported_version" | "commit_failed" };

export async function restoreFromEnc(db: VaultDb, envelope: string, password: string, c: VaultCrypto, opts: RestoreOptions): Promise<RestoreOutcome> {
  const decoded = await prepareRestore(envelope, password, c, opts.policy);
  if (!decoded.ok) return decoded;
  const p = decoded.payload;
  try {
    await db.transaction("rw", [db.profile, db.regimenItems, db.doseEvents, db.checkIns], async () => {
      const existing = (await db.profile.get("singleton")) ?? null;
      const profile = p.profile ? UserProfileSchema.parse(mergeProfileOnRestore(existing, p.profile, opts.now, opts.isLicenseValid)) : existing;
      await Promise.all([db.profile.clear(), db.regimenItems.clear(), db.doseEvents.clear(), db.checkIns.clear()]);
      if (profile) await db.profile.add(profile);
      await db.regimenItems.bulkAdd(p.regimenItems);
      await db.doseEvents.bulkAdd(p.doseEvents);
      await db.checkIns.bulkAdd(p.checkIns);
    });
  } catch {
    return { ok: false, code: "commit_failed" };
  }
  return { ok: true, counts: { regimenItems: p.regimenItems.length, doseEvents: p.doseEvents.length, checkIns: p.checkIns.length } };
}
