/**
 * Lazy chunk (M4-D2): everything that pulls `@noble/ed25519` + SHA-512. Loaded only when a token must be checked
 * (fragment on boot, pasted key, or a stored license to re-verify).
 */
import { activateLicense, verifyLicenseToken, type ActivationResult, type UserProfile } from "@app/core";
import { LICENSE_KEYS } from "./keys.ts";

export const isLicenseValid = (token: string): boolean => verifyLicenseToken(token, LICENSE_KEYS).ok;
export const activate = (profile: UserProfile, input: string): ActivationResult => activateLicense(profile, input, LICENSE_KEYS);
