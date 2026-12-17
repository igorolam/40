/**
 * `#license=<token>` fragment parsing (ADR-006). Dependency-free on purpose: the web-app entry module uses it on boot,
 * while signature verification (`licenseVerify.ts`, @noble/ed25519) stays in a lazy chunk (M4-D2).
 */
export const MAX_TOKEN_LENGTH = 1024;

const FRAGMENT = /^#license=([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/;

/** Activation is fragment-only (`#license=<token>`); query strings and other fragment shapes are ignored. */
export function extractLicenseFromFragment(hash: string): string | null {
  const m = FRAGMENT.exec(hash);
  return m && m[1]!.length <= MAX_TOKEN_LENGTH ? m[1]! : null;
}
