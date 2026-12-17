/**
 * M5-D2 agent call 2: ONE ephemeral Ed25519 key per Playwright run, generated in memory and never written to disk.
 * playwright.config.ts calls this in the main process before workers spawn, so every worker inherits the same seed
 * through process.env. Only the PUBLIC key reaches the staging web-app build (STAGING_EXTRA_LICENSE_KEYS, `e2e-` kid);
 * the seed goes to the local Worker (Miniflare) as its signing key. Nothing here is a production secret.
 */
import { generateLicenseKeyPair, parseSecretKey, publicKeyFromSecretKey } from "@app/core/license-sign";

export const E2E_LICENSE_KID = "e2e-purchase-flow";

export function e2eLicenseKey(): { kid: string; secretKeyB64: string; publicKeyB64: string } {
  if (!process.env.E2E_LICENSE_SEED_B64) process.env.E2E_LICENSE_SEED_B64 = generateLicenseKeyPair().secretKeyB64;
  const secretKeyB64 = process.env.E2E_LICENSE_SEED_B64;
  return { kid: E2E_LICENSE_KID, secretKeyB64, publicKeyB64: publicKeyFromSecretKey(parseSecretKey(secretKeyB64)) };
}

/** Value for the staging build's STAGING_EXTRA_LICENSE_KEYS (public key only). */
export function stagingExtraLicenseKeys(): string {
  const k = e2eLicenseKey();
  return JSON.stringify({ [k.kid]: k.publicKeyB64 });
}
