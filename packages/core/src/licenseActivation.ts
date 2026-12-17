/**
 * Manual / fragment license activation (ADR-006, G4-7): verify offline, then return the profile with the token and
 * the licensed status. Accepts a bare token or a pasted activation link (`…#license=<token>`, fragment only).
 */
import { extractLicenseFromFragment, verifyLicenseToken, type LicenseResult } from "./licenseVerify.ts";
import type { UserProfile } from "./schema.ts";

export type ActivationResult =
  | { ok: true; tier: "paid" | "open_door"; profile: UserProfile }
  | { ok: false; reason: Extract<LicenseResult, { ok: false }>["reason"] };

function tokenFromInput(input: string): string {
  const s = input.trim();
  const at = s.indexOf("#license=");
  return at >= 0 ? (extractLicenseFromFragment(s.slice(at)) ?? "") : s;
}

export function activateLicense(profile: UserProfile, input: string, publicKeys: Readonly<Record<string, string>>): ActivationResult {
  const token = tokenFromInput(input);
  const r = verifyLicenseToken(token, publicKeys);
  if (!r.ok) return r;
  const tier = r.payload.tier;
  return { ok: true, tier, profile: { ...profile, licenseToken: token, licenseStatus: tier === "paid" ? "licensed_paid" : "licensed_open_door" } };
}
