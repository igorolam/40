/**
 * Offline license MINTING (ADR-006, M5-D2). Used only by the license Worker and the founder-run CLI
 * (`scripts/issue-license.ts`); exported as `@app/core/license-sign`, never from the package barrel, so the web-app
 * cannot import it. Pure: @noble/ed25519 + injected randomness. Every token is verified against the derived public key
 * before it is returned (fail closed). Private keys are passed in by the caller and never stored or logged here.
 */
import * as ed from "@noble/ed25519";
import { sha512 } from "@noble/hashes/sha2.js";
import { z } from "zod";
import { decodeBase64, encodeBase64, encodeBase64Url, utf8Encode } from "./base64.ts";
import type { CivilDate } from "./civilDate.ts";
import { canonicalLicensePayload, verifyLicenseToken, type LicensePayload } from "./licenseVerify.ts";
import { CivilDateSchema } from "./schema.ts";

/** `kid`s minted by tooling: lowercase letters, digits and hyphens, starting with a letter or digit, max 32 chars. */
const KID = /^[a-z0-9][a-z0-9-]{0,31}$/;
export const isIssuableKid = (kid: string): boolean => KID.test(kid);

const MintPayloadSchema = z.strictObject({
  v: z.literal(1),
  kid: z.string().regex(KID),
  tier: z.enum(["paid", "open_door"]),
  issuedAt: CivilDateSchema,
});

const fail = (msg: string): never => {
  throw new Error(`[license-sign] ${msg}`);
};

function ensureSha512(): void {
  if (!ed.hashes.sha512) ed.hashes.sha512 = sha512;
}

export interface LicenseKeyPairB64 {
  /** 32-byte Ed25519 seed (the private key), standard base64. SECRET. */
  readonly secretKeyB64: string;
  /** 32-byte Ed25519 public key, standard base64 (the value for `BUNDLED_PUBLIC_KEYS[kid]`). */
  readonly publicKeyB64: string;
}

/** Platform CSPRNG via globalThis (pure core: no DOM/Node typings; Node >= 19, browsers and workerd all expose it). */
function platformRandom(n: number): Uint8Array {
  const c = (globalThis as { crypto?: { getRandomValues<T extends Uint8Array>(a: T): T } }).crypto;
  if (!c) return fail("no Web Crypto random source available; pass one explicitly");
  return c.getRandomValues(new Uint8Array(n));
}

export function generateLicenseKeyPair(random: (n: number) => Uint8Array = platformRandom): LicenseKeyPairB64 {
  const sk = random(32);
  if (sk.length !== 32) fail("random source must return 32 bytes");
  return { secretKeyB64: encodeBase64(sk), publicKeyB64: publicKeyFromSecretKey(sk) };
}

/** Parses a base64 32-byte Ed25519 seed (surrounding whitespace tolerated). */
export function parseSecretKey(b64: string): Uint8Array {
  let bytes: Uint8Array;
  try {
    bytes = decodeBase64(b64.trim());
  } catch {
    return fail("secret key is not valid base64");
  }
  if (bytes.length !== 32) fail(`secret key must be 32 bytes (got ${bytes.length})`);
  return bytes;
}

export function publicKeyFromSecretKey(secretKey: Uint8Array): string {
  if (secretKey.length !== 32) fail("secret key must be 32 bytes");
  ensureSha512();
  return encodeBase64(ed.getPublicKey(secretKey));
}

/** Mints `base64url(canonicalPayload).base64url(signature)` and verifies it before returning. */
export function signLicenseToken(payload: LicensePayload, secretKey: Uint8Array): string {
  const parsed = MintPayloadSchema.safeParse(payload);
  if (!parsed.success) fail(`invalid payload: ${parsed.error.issues.map((i) => i.path.join(".") || "(root)").join(", ")}`);
  if (secretKey.length !== 32) fail("secret key must be 32 bytes");
  ensureSha512();
  const p = parsed.data as LicensePayload;
  const bytes = utf8Encode(canonicalLicensePayload(p));
  const token = `${encodeBase64Url(bytes)}.${encodeBase64Url(ed.sign(bytes, secretKey))}`;
  const check = verifyLicenseToken(token, { [p.kid]: publicKeyFromSecretKey(secretKey) });
  if (!check.ok) fail(`self-verification failed (${check.reason})`);
  return token;
}

const pad = (n: number, w: number) => String(n).padStart(w, "0");

/** Civil date from UTC calendar fields (the Worker and the CLI issue dates in UTC). Never `toISOString().slice`. */
export function civilDateUtc(instant: Date): CivilDate {
  return `${pad(instant.getUTCFullYear(), 4)}-${pad(instant.getUTCMonth() + 1, 2)}-${pad(instant.getUTCDate(), 2)}` as CivilDate;
}
