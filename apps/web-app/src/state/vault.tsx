/**
 * Vault state for the UI: one Dexie connection (ADR-002), the profile, regimen items and the append-only
 * event log. Storage failures become calm states, never crashes (SDD §6):
 *  - open failure (VersionError or other) -> recovery screen, nothing deleted;
 *  - `versionchange` from a newer tab -> connection closed + reload prompt;
 *  - `QuotaExceededError` on a write -> calm notice; committed data untouched.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { nextLastSeenAt, type DailyCheckIn, type DoseChangeEvent, type HrtRegimenItem, type UserProfile } from "@app/core";
import {
  addRegimenItemWithEvent,
  appendDoseEvent,
  classifyStorageError,
  getCheckIn,
  getProfile,
  listCheckInsBetween,
  listDoseEvents,
  listRegimenItems,
  openVaultDb,
  putCheckIn,
  saveProfile as repoSaveProfile,
  updateRegimenItem,
  type VaultDb,
} from "@app/storage";

export type StorageIssue = "quota" | "other" | null;

export interface Vault {
  readonly status: "loading" | "ready" | "recovery";
  readonly profile: UserProfile | null;
  readonly items: readonly HrtRegimenItem[];
  readonly events: readonly DoseChangeEvent[];
  readonly versionChanged: boolean;
  readonly storageIssue: StorageIssue;
  saveProfile(p: UserProfile): Promise<boolean>;
  addItem(item: HrtRegimenItem, initial: DoseChangeEvent): Promise<boolean>;
  updateItem(item: HrtRegimenItem): Promise<boolean>;
  appendEvent(e: DoseChangeEvent): Promise<boolean>;
  loadCheckIn(date: string): Promise<DailyCheckIn | null>;
  /** Check-ins with `from <= date <= to` (civil keys), sorted by date. Empty if the database is not open. */
  loadCheckInsBetween(from: string, to: string): Promise<DailyCheckIn[]>;
  /** Throws on failure (the autosaver keeps the value and retries). */
  saveCheckIn(c: DailyCheckIn): Promise<void>;
  reportIssue(e: unknown): void;
  clearIssue(): void;
}

const VaultContext = createContext<Vault | null>(null);

export function useVault(): Vault {
  const v = useContext(VaultContext);
  if (!v) throw new Error("useVault outside VaultProvider");
  return v;
}

export function VaultProvider({ children }: { children: ReactNode }) {
  const dbRef = useRef<VaultDb | null>(null);
  const [status, setStatus] = useState<Vault["status"]>("loading");
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [items, setItems] = useState<readonly HrtRegimenItem[]>([]);
  const [events, setEvents] = useState<readonly DoseChangeEvent[]>([]);
  const [versionChanged, setVersionChanged] = useState(false);
  const [storageIssue, setStorageIssue] = useState<StorageIssue>(null);

  const refresh = useCallback(async () => {
    const db = dbRef.current;
    if (!db) return;
    const [p, i, e] = await Promise.all([getProfile(db), listRegimenItems(db), listDoseEvents(db)]);
    setProfile(p);
    setItems(i);
    setEvents(e);
  }, []);

  useEffect(() => {
    const db = openVaultDb({ onVersionChange: () => setVersionChanged(true) });
    dbRef.current = db;
    let cancelled = false;
    (async () => {
      try {
        await db.open();
        const p = await getProfile(db);
        if (p) {
          try {
            await repoSaveProfile(db, { ...p, lastSeenAt: nextLastSeenAt(p.lastSeenAt, new Date()) }); // ADR-006 monotonic
          } catch {
            /* a full disk must not block opening the journal */
          }
        }
        if (cancelled) return;
        await refresh();
        setStatus("ready");
      } catch {
        if (!cancelled) setStatus("recovery");
      }
    })();
    return () => {
      cancelled = true;
      db.close();
    };
  }, [refresh]);

  const reportIssue = useCallback((e: unknown) => setStorageIssue(classifyStorageError(e) === "quota" ? "quota" : "other"), []);
  const clearIssue = useCallback(() => setStorageIssue(null), []);
  // Stable identities: the Today autosaver captures these once.
  const loadCheckIn = useCallback(async (date: string) => (dbRef.current ? getCheckIn(dbRef.current, date) : null), []);
  const loadCheckInsBetween = useCallback(async (from: string, to: string) => (dbRef.current ? listCheckInsBetween(dbRef.current, from, to) : []), []);
  const saveCheckIn = useCallback(async (c: DailyCheckIn) => {
    if (!dbRef.current) throw new Error("database not open");
    await putCheckIn(dbRef.current, c);
  }, []);

  const guarded = useCallback(
    async (op: (db: VaultDb) => Promise<void>): Promise<boolean> => {
      const db = dbRef.current;
      if (!db) return false;
      try {
        await op(db);
        setStorageIssue(null);
        await refresh();
        return true;
      } catch (e) {
        reportIssue(e);
        return false;
      }
    },
    [refresh, reportIssue],
  );

  const value = useMemo<Vault>(
    () => ({
      status,
      profile,
      items,
      events,
      versionChanged,
      storageIssue,
      saveProfile: (p) => guarded((db) => repoSaveProfile(db, p)),
      addItem: (item, initial) => guarded((db) => addRegimenItemWithEvent(db, item, initial)),
      updateItem: (item) => guarded((db) => updateRegimenItem(db, item)),
      appendEvent: (e) => guarded((db) => appendDoseEvent(db, e)),
      loadCheckIn,
      loadCheckInsBetween,
      saveCheckIn,
      reportIssue,
      clearIssue,
    }),
    [status, profile, items, events, versionChanged, storageIssue, guarded, reportIssue, clearIssue, loadCheckIn, loadCheckInsBetween, saveCheckIn],
  );
  return <VaultContext.Provider value={value}>{children}</VaultContext.Provider>;
}
