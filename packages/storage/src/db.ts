/**
 * Dexie layer (ADR-002, SDD §6). DB name is brand-independent. Schema changes are ADDITIVE ONLY
 * (expand/contract): `assertAdditive` refuses any version list that drops a store, changes a primary key
 * or drops an index, so a < 60 s hosting rollback can never meet a VersionError caused by a contract step.
 */
import { Dexie, type Table } from "dexie";
import type { DailyCheckIn, DoseChangeEvent, HrtRegimenItem, UserProfile } from "@app/core";

export const DB_NAME = "local-health-vault";

export interface DbVersionSpec {
  readonly version: number;
  readonly stores: Readonly<Record<string, string | null>>;
}

export const DB_VERSIONS: readonly DbVersionSpec[] = Object.freeze([
  {
    version: 1,
    stores: {
      profile: "id",
      regimenItems: "id, category",
      doseEvents: "id, regimenItemId, effectiveDate",
      checkIns: "date",
      meta: "key",
    },
  },
]);

export interface MetaRow {
  key: string;
  value: unknown;
}

export class VaultDb extends Dexie {
  declare profile: Table<UserProfile, string>;
  declare regimenItems: Table<HrtRegimenItem, string>;
  declare doseEvents: Table<DoseChangeEvent, string>;
  declare checkIns: Table<DailyCheckIn, string>;
  declare meta: Table<MetaRow, string>;
}

export function assertAdditive(versions: readonly DbVersionSpec[]): void {
  if (versions.length === 0) throw new Error("schema: at least one version is required");
  const state = new Map<string, { pk: string; indexes: Set<string> }>();
  let prev = 0;
  for (const v of versions) {
    if (v.version <= prev) throw new Error(`schema: versions must be strictly increasing (${v.version} after ${prev})`);
    prev = v.version;
    for (const [table, spec] of Object.entries(v.stores)) {
      if (spec === null) throw new Error(`schema: version ${v.version} removes store '${table}' (contract step not allowed)`);
      const [pk = "", ...rest] = spec.split(",").map((s) => s.trim());
      const indexes = new Set(rest.filter((s) => s !== ""));
      const old = state.get(table);
      if (old) {
        if (old.pk !== pk) throw new Error(`schema: version ${v.version} changes primary key of '${table}'`);
        for (const idx of old.indexes) if (!indexes.has(idx)) throw new Error(`schema: version ${v.version} drops index '${idx}' of '${table}'`);
      }
      state.set(table, { pk, indexes });
    }
  }
}

export interface OpenOptions {
  readonly name?: string;
  readonly versions?: readonly DbVersionSpec[];
  /** Injected IndexedDB (fake-indexeddb in unit tests); defaults to the browser globals. */
  readonly deps?: { readonly indexedDB: IDBFactory; readonly IDBKeyRange: typeof IDBKeyRange };
  /** A newer tab upgraded the schema: this connection is closed; the UI should prompt a reload. */
  readonly onVersionChange?: () => void;
}

export function openVaultDb(opts: OpenOptions = {}): VaultDb {
  const versions = opts.versions ?? DB_VERSIONS;
  assertAdditive(versions);
  const db = new VaultDb(opts.name ?? DB_NAME, opts.deps ? { indexedDB: opts.deps.indexedDB, IDBKeyRange: opts.deps.IDBKeyRange } : undefined);
  for (const v of versions) db.version(v.version).stores({ ...v.stores });
  db.on("versionchange", () => {
    db.close();
    opts.onVersionChange?.();
    return false;
  });
  return db;
}

export type StorageErrorKind = "version" | "quota" | "other";

/** Maps raw/Dexie errors to the calm recovery flows (VersionError screen, quota message). */
export function classifyStorageError(e: unknown): StorageErrorKind {
  if (typeof e !== "object" || e === null) return "other";
  const names = [(e as { name?: unknown }).name, (e as { inner?: { name?: unknown } }).inner?.name];
  if (names.includes("QuotaExceededError")) return "quota";
  if (names.includes("VersionError")) return "version";
  return "other";
}
