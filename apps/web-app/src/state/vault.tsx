/**
 * Vault state for the UI: one Dexie connection (ADR-002), the profile, regimen items and the append-only
 * event log. Storage failures become calm states, never crashes (SDD §6):
 *  - open failure (VersionError or other) -> recovery screen, nothing deleted;
 *  - `versionchange` from a newer tab -> connection closed + reload prompt;
 *  - `QuotaExceededError` on a write -> calm notice; committed data untouched.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { hashPin, nextLastSeenAt, resolveLicenseStatus, type DailyCheckIn, type DoseChangeEvent, type HrtRegimenItem, type LicenseStatus, type UserProfile } from "@app/core";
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
  patchProfile,
  putCheckIn,
  saveProfile as repoSaveProfile,
  updateRegimenItem,
  type VaultDb,
} from "@app/storage";

export type StorageIssue = "quota" | "other" | null;
export type LicenseNotice = "activated" | "invalid" | null;

/** Lazy ed25519 chunk (M4-D2): never part of the boot bundle. */
const loadVerifier = () => import("../license/verify.ts");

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
  /** Effective status now (trial clock from max(now, lastSeenAt); a stored license counts until proven invalid). */
  readonly licenseStatus: LicenseStatus | null;
  readonly licenseNotice: LicenseNotice;
  clearLicenseNotice(): void;
  /** Verifies a pasted key / activation link offline and stores it. */
  activateLicense(input: string): Promise<boolean>;
  setPin(pin: string): Promise<boolean>;
  clearPin(): Promise<boolean>;
  /** The open database (for the lazy Vault chunk: exports, restore, backup metadata). */
  getDb(): VaultDb | null;
  /** Re-reads profile, items and events (after a restore). */
  refresh(): Promise<void>;
}

const VaultContext = createContext<Vault | null>(null);

export function useVault(): Vault {
  const v = useContext(VaultContext);
  if (!v) throw new Error("useVault outside VaultProvider");
  return v;
}

export function VaultProvider({ children, pendingLicense = null }: { children: ReactNode; pendingLicense?: string | null }) {
  const dbRef = useRef<VaultDb | null>(null);
  const [status, setStatus] = useState<Vault["status"]>("loading");
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [items, setItems] = useState<readonly HrtRegimenItem[]>([]);
  const [events, setEvents] = useState<readonly DoseChangeEvent[]>([]);
  const [versionChanged, setVersionChanged] = useState(false);
  const [storageIssue, setStorageIssue] = useState<StorageIssue>(null);
  const [licenseNotice, setLicenseNotice] = useState<LicenseNotice>(null);
  const [storedLicenseValid, setStoredLicenseValid] = useState<boolean | null>(null);
  const pending = useRef<string | null>(pendingLicense);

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
        try {
          await touch(db); // ADR-006: monotonic lastSeenAt + resolved trial status on every app open
        } catch {
          /* a full disk must not block opening the journal */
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

  // Re-verify a stored license in the lazy chunk; an invalid one is downgraded and persisted.
  const storedToken = profile?.licenseToken;
  useEffect(() => {
    if (status !== "ready" || storedToken === undefined) return;
    let cancelled = false;
    void loadVerifier().then(async ({ isLicenseValid }) => {
      const ok = isLicenseValid(storedToken);
      if (cancelled) return;
      setStoredLicenseValid(ok);
      if (!ok && dbRef.current) {
        await patchProfile(dbRef.current, ({ licenseToken: _t, ...rest }) => ({ ...rest, licenseStatus: resolveLicenseStatus({ ...rest, licenseStatus: "trial" }, new Date(), () => false) })).catch(() => undefined);
        await refresh();
      }
    });
    return () => {
      cancelled = true;
    };
  }, [status, storedToken, refresh]);

  // Returning to the app also advances lastSeenAt (and re-resolves the trial status).
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible" && dbRef.current) void touch(dbRef.current).then(refresh, () => undefined);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [refresh]);

  const activateLicense = useCallback(
    async (input: string): Promise<boolean> => {
      const db = dbRef.current;
      if (!db) return false;
      try {
        const { activate } = await loadVerifier();
        let ok = false;
        await patchProfile(db, (cur) => {
          const r = activate(cur, input);
          ok = r.ok;
          return r.ok ? r.profile : cur;
        });
        setLicenseNotice(ok ? "activated" : "invalid");
        if (ok) setStoredLicenseValid(true);
        await refresh();
        return ok;
      } catch (e) {
        setStorageIssue(classifyStorageError(e) === "quota" ? "quota" : "other");
        return false;
      }
    },
    [refresh],
  );

  // A `#license=` fragment captured on boot is applied once a profile exists (right away, or after onboarding).
  const hasProfile = profile !== null;
  useEffect(() => {
    if (status !== "ready" || !hasProfile || pending.current === null) return;
    const token = pending.current;
    pending.current = null;
    void activateLicense(token);
  }, [status, hasProfile, activateLicense]);

  const getDb = useCallback(() => dbRef.current, []);
  const reportIssue = useCallback((e: unknown) => setStorageIssue(classifyStorageError(e) === "quota" ? "quota" : "other"), []);
  const clearIssue = useCallback(() => setStorageIssue(null), []);
  // Stable identities: the Today autosaver captures these once.
  const loadCheckIn = useCallback(async (date: string) => (dbRef.current ? getCheckIn(dbRef.current, date) : null), []);
  const loadCheckInsBetween = useCallback(async (from: string, to: string) => (dbRef.current ? listCheckInsBetween(dbRef.current, from, to) : []), []);
  const saveCheckIn = useCallback(async (c: DailyCheckIn) => {
    const db = dbRef.current;
    if (!db) throw new Error("database not open");
    await putCheckIn(db, c);
    void touch(db).catch(() => undefined); // a check-in is also "seen" (ADR-006)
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
      licenseStatus: profile ? resolveLicenseStatus(profile, new Date(), () => storedLicenseValid !== false) : null,
      licenseNotice,
      clearLicenseNotice: () => setLicenseNotice(null),
      activateLicense,
      setPin: (pin) => guarded((db) => setPinHash(db, pin)),
      clearPin: () => guarded(async (db) => void (await patchProfile(db, ({ pinHash: _h, ...rest }) => rest))),
      getDb,
      refresh,
    }),
    [status, profile, items, events, versionChanged, storageIssue, guarded, reportIssue, clearIssue, loadCheckIn, loadCheckInsBetween, saveCheckIn, licenseNotice, storedLicenseValid, activateLicense, refresh, getDb],
  );
  return <VaultContext.Provider value={value}>{children}</VaultContext.Provider>;
}

/** Monotonic lastSeenAt + persisted trial status (a stored license is kept until the lazy verifier says otherwise). */
async function touch(db: VaultDb): Promise<void> {
  const now = new Date();
  await patchProfile(db, (p) => {
    const lastSeenAt = nextLastSeenAt(p.lastSeenAt, now);
    const next = { ...p, lastSeenAt };
    return { ...next, licenseStatus: resolveLicenseStatus(next, now, () => true) };
  });
}

async function setPinHash(db: VaultDb, pin: string): Promise<void> {
  const h = await hashPin(pin, crypto);
  await patchProfile(db, (p) => ({ ...p, pinHash: h }));
}
