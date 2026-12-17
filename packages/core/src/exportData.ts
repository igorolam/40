/**
 * Export & restore decoding (ADR-003). `pinHash` and `licenseToken` are stripped at the type level: the
 * ExportPayload profile schema cannot represent them, and the licensed status is neutralised (a license is
 * only ever proven by its token, which never leaves the device).
 */
import { decryptVault, encryptVault, VaultError, type VaultCrypto, type VaultErrorCode, type VaultPolicy } from "./cryptoVault.ts";
import { EXPORT_FORMAT, parseExportPayload, SCHEMA_VERSION, type DailyCheckIn, type DoseChangeEvent, type ExportPayload, type HrtRegimenItem, type UserProfile } from "./schema.ts";

export interface VaultSnapshot {
  readonly profile: UserProfile | null;
  readonly regimenItems: readonly HrtRegimenItem[];
  readonly doseEvents: readonly DoseChangeEvent[];
  readonly checkIns: readonly DailyCheckIn[];
}

export function buildExportPayload(s: VaultSnapshot, exportedAt: string): ExportPayload {
  let profile: ExportPayload["profile"] = null;
  if (s.profile) {
    const { pinHash: _pin, licenseToken: _token, ...rest } = s.profile;
    profile = { ...rest, licenseStatus: "trial" };
  }
  return {
    format: EXPORT_FORMAT,
    schemaVersion: SCHEMA_VERSION,
    exportedAt,
    profile,
    regimenItems: [...s.regimenItems],
    doseEvents: [...s.doseEvents],
    checkIns: [...s.checkIns],
  };
}

export function exportJson(s: VaultSnapshot, exportedAt: string): string {
  return JSON.stringify(buildExportPayload(s, exportedAt));
}

export function exportEnc(s: VaultSnapshot, exportedAt: string, password: string, c: VaultCrypto, policy?: VaultPolicy): Promise<string> {
  return encryptVault(exportJson(s, exportedAt), password, c, policy);
}

export type RestoreDecodeResult =
  | { ok: true; payload: ExportPayload }
  | { ok: false; code: VaultErrorCode | "invalid" | "unsupported_version" };

/** decrypt (size-capped) -> JSON -> Zod `.strict()` + integrity -> version dispatch. Touches no storage. */
export async function prepareRestore(envelope: string, password: string, c: VaultCrypto, policy?: VaultPolicy): Promise<RestoreDecodeResult> {
  let plaintext: string;
  try {
    plaintext = await decryptVault(envelope, password, c, policy);
  } catch (e) {
    if (e instanceof VaultError) return { ok: false, code: e.code };
    throw e;
  }
  let raw: unknown;
  try {
    raw = JSON.parse(plaintext);
  } catch {
    return { ok: false, code: "invalid" };
  }
  const parsed = parseExportPayload(raw);
  return parsed.ok ? parsed : { ok: false, code: parsed.code };
}
