/**
 * Emergency read for the VersionError recovery screen (SDD §6, M4-D5): opens the database WITHOUT a version (so no
 * upgrade/downgrade can be refused) and reads whatever exported tables exist. Read-only, unvalidated, best-effort —
 * the result is only ever exported through the redacting `buildExportPayload`.
 */
import type { DailyCheckIn, DoseChangeEvent, HrtRegimenItem, UserProfile, VaultSnapshot } from "@app/core";
import { DB_NAME } from "./db.ts";

const STORES = ["profile", "regimenItems", "doseEvents", "checkIns"] as const;

export async function readRawSnapshot(o: { indexedDB?: IDBFactory; name?: string } = {}): Promise<VaultSnapshot> {
  const factory = o.indexedDB ?? indexedDB;
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const r = factory.open(o.name ?? DB_NAME);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error ?? new Error("open failed"));
  });
  try {
    const present = STORES.filter((s) => db.objectStoreNames.contains(s));
    const rows: Record<string, unknown[]> = { profile: [], regimenItems: [], doseEvents: [], checkIns: [] };
    if (present.length > 0) {
      const tx = db.transaction(present, "readonly");
      await Promise.all(
        present.map(
          (s) =>
            new Promise<void>((resolve, reject) => {
              const q = tx.objectStore(s).getAll();
              q.onsuccess = () => ((rows[s] = q.result as unknown[]), resolve());
              q.onerror = () => reject(q.error ?? new Error("read failed"));
            }),
        ),
      );
    }
    const profile = (rows.profile ?? []).find((p) => (p as { id?: unknown }).id === "singleton");
    return {
      profile: (profile as UserProfile | undefined) ?? null,
      regimenItems: rows.regimenItems as HrtRegimenItem[],
      doseEvents: rows.doseEvents as DoseChangeEvent[],
      checkIns: rows.checkIns as DailyCheckIn[],
    };
  } finally {
    db.close();
  }
}
