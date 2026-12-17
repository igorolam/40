/**
 * Trial & license status (ADR-006, SDD §8). Elapsed trial days are measured from max(now, lastSeenAt), so
 * moving the device clock back cannot extend the 14-day trial. Licensed status is trusted only with a
 * token that verifies (verification injected).
 */
import { civilDateFromLocal, diffDays, minCivil, type CivilDate } from "./civilDate.ts";
import type { ExportProfile, UserProfile } from "./schema.ts";

export const TRIAL_DAYS = 14;
export type LicenseStatus = UserProfile["licenseStatus"];
export type LicenseValidator = (token: string) => boolean;

function ms(iso: string | undefined): number {
  const t = iso === undefined ? Number.NaN : Date.parse(iso);
  return Number.isNaN(t) ? Number.NEGATIVE_INFINITY : t;
}

/** Monotonic: never moves backwards. Unparseable previous values are replaced by `now`. */
export function nextLastSeenAt(previous: string | undefined, now: Date): string {
  return ms(previous) > now.getTime() ? previous! : now.toISOString();
}

export function trialElapsedDays(trialStartedAt: CivilDate, lastSeenAt: string, now: Date): number {
  const effective = new Date(Math.max(now.getTime(), ms(lastSeenAt)));
  return Math.max(0, diffDays(trialStartedAt, civilDateFromLocal(effective)));
}

export function resolveLicenseStatus(
  profile: Pick<UserProfile, "trialStartedAt" | "lastSeenAt" | "licenseStatus" | "licenseToken">,
  now: Date,
  isLicenseValid: LicenseValidator,
): LicenseStatus {
  const licensed = profile.licenseStatus === "licensed_paid" || profile.licenseStatus === "licensed_open_door";
  if (licensed && profile.licenseToken !== undefined && isLicenseValid(profile.licenseToken)) return profile.licenseStatus;
  return trialElapsedDays(profile.trialStartedAt, profile.lastSeenAt, now) < TRIAL_DAYS ? "trial" : "trial_expired";
}

/**
 * `.enc` restore merge (M1-D4): imported data wins, except
 *  - trialStartedAt = earliest of both; lastSeenAt = latest of both and now;
 *  - an active, VALID device license (status + token) is preserved; imports carry no token, so an imported
 *    "licensed" claim is never trusted;
 *  - the device PIN (pinHash) stays with the device.
 */
export function mergeProfileOnRestore(existing: UserProfile | null, imported: ExportProfile, now: Date, isLicenseValid: LicenseValidator): UserProfile {
  const trialStartedAt = existing ? minCivil(existing.trialStartedAt, imported.trialStartedAt) : imported.trialStartedAt;
  const lastSeenAt = nextLastSeenAt(existing ? nextLastSeenAt(existing.lastSeenAt, new Date(ms(imported.lastSeenAt))) : imported.lastSeenAt, now);
  const keepLicense =
    existing !== null &&
    existing.licenseToken !== undefined &&
    (existing.licenseStatus === "licensed_paid" || existing.licenseStatus === "licensed_open_door") &&
    isLicenseValid(existing.licenseToken);
  const merged: UserProfile = { ...imported, trialStartedAt, lastSeenAt, licenseStatus: "trial" };
  if (keepLicense) {
    merged.licenseToken = existing.licenseToken;
    merged.licenseStatus = existing.licenseStatus;
  } else {
    merged.licenseStatus = resolveLicenseStatus(merged, now, isLicenseValid);
  }
  if (existing?.pinHash !== undefined) merged.pinHash = existing.pinHash;
  return merged;
}
