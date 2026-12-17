/**
 * Offline license verification (ADR-006, SDD §8). Token = base64url(canonicalPayload) "." base64url(signature).
 * Fails closed: unknown kid, non-canonical bytes, invalid payload, bad signature or malformed input -> rejected.
 */
import * as ed from "@noble/ed25519";
import { sha512 } from "@noble/hashes/sha2.js";
import { z } from "zod";
import { decodeBase64, decodeBase64Url, utf8Decode } from "./base64.ts";
import { canonicalJson } from "./canonical.ts";
import { CivilDateSchema } from "./schema.ts";

export const MAX_TOKEN_LENGTH = 1024;

/**
 * Bundled verification keys by `kid`. Intentionally EMPTY until the M5 key ceremony (private keys never in Git):
 * every token is rejected by default.
 */
export const BUNDLED_PUBLIC_KEYS: Readonly<Record<string, string>> = Object.freeze({});

const LicensePayloadSchema = z.strictObject({
  v: z.literal(1),
  kid: z.string().min(1).max(32),
  tier: z.enum(["paid", "open_door"]),
  issuedAt: CivilDateSchema,
});
export type LicensePayload = z.infer<typeof LicensePayloadSchema>;

export type LicenseResult =
  | { ok: true; payload: LicensePayload }
  | { ok: false; reason: "malformed" | "non_canonical" | "invalid_payload" | "unknown_kid" | "bad_signature" };

export function canonicalLicensePayload(p: LicensePayload): string {
  return canonicalJson(p);
}

/** Synchronous verify needs a SHA-512 implementation; installed lazily so importing core has no side effects. */
function ensureSha512(): void {
  if (!ed.hashes.sha512) ed.hashes.sha512 = sha512;
}

export function verifyLicenseToken(token: string, publicKeys: Readonly<Record<string, string>> = BUNDLED_PUBLIC_KEYS): LicenseResult {
  if (token.length > MAX_TOKEN_LENGTH) return { ok: false, reason: "malformed" };
  const parts = token.split(".");
  if (parts.length !== 2) return { ok: false, reason: "malformed" };
  let payloadBytes: Uint8Array;
  let signature: Uint8Array;
  let raw: unknown;
  try {
    payloadBytes = decodeBase64Url(parts[0]!);
    signature = decodeBase64Url(parts[1]!);
    raw = JSON.parse(utf8Decode(payloadBytes));
  } catch {
    return { ok: false, reason: "malformed" };
  }
  if (signature.length !== 64) return { ok: false, reason: "malformed" };
  const parsed = LicensePayloadSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, reason: "invalid_payload" };
  if (canonicalLicensePayload(parsed.data) !== utf8Decode(payloadBytes)) return { ok: false, reason: "non_canonical" };
  if (!Object.prototype.hasOwnProperty.call(publicKeys, parsed.data.kid)) return { ok: false, reason: "unknown_kid" };
  try {
    ensureSha512();
    const pk = decodeBase64(publicKeys[parsed.data.kid]!);
    if (pk.length !== 32 || !ed.verify(signature, payloadBytes, pk)) return { ok: false, reason: "bad_signature" };
  } catch {
    return { ok: false, reason: "bad_signature" };
  }
  return { ok: true, payload: parsed.data };
}

const FRAGMENT = /^#license=([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/;

/** Activation is fragment-only (`#license=<token>`); query strings and other fragment shapes are ignored. */
export function extractLicenseFromFragment(hash: string): string | null {
  const m = FRAGMENT.exec(hash);
  return m && m[1]!.length <= MAX_TOKEN_LENGTH ? m[1]! : null;
}
