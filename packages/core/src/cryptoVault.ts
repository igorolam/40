/**
 * `.enc` envelope (ADR-003, SDD §7): AES-256-GCM, PBKDF2-SHA256 (600k), header bound as AAD.
 * Web Crypto is INJECTED (structural `VaultCrypto`), so core has no browser/Node dependency (ADR-002).
 * Every failure is a typed `VaultError`; wrong password and tampering are indistinguishable (`auth_failed`).
 */
import { z } from "zod";
import { decodeBase64, encodeBase64, utf8Decode, utf8Encode } from "./base64.ts";
import { canonicalJson } from "./canonical.ts";

export const VAULT_MAGIC = "QLV1" as const;
export const VAULT_VERSION = 1 as const;
export const VAULT_KDF = "PBKDF2-SHA256" as const;
export const PBKDF2_ITERATIONS = 600_000;
export const MAX_PLAINTEXT_BYTES = 10 * 1024 * 1024;
const SALT_BYTES = 16;
const IV_BYTES = 12;
const TAG_BYTES = 16;

export interface VaultPolicy {
  readonly iterations: number;
  readonly minIterations: number;
  readonly maxIterations: number;
  readonly maxPlaintextBytes: number;
}
/** The only policy production code uses (M1-D5). Tests construct their own explicitly. */
export const PRODUCTION_VAULT_POLICY: VaultPolicy = Object.freeze({
  iterations: PBKDF2_ITERATIONS,
  minIterations: PBKDF2_ITERATIONS,
  maxIterations: 2_000_000,
  maxPlaintextBytes: MAX_PLAINTEXT_BYTES,
});

export type CryptoKeyHandle = object;
export interface SubtleLike {
  importKey(format: "raw", keyData: Uint8Array, algorithm: "PBKDF2", extractable: false, usages: readonly ["deriveKey"]): Promise<CryptoKeyHandle>;
  deriveKey(
    algorithm: { name: "PBKDF2"; salt: Uint8Array; iterations: number; hash: "SHA-256" },
    baseKey: CryptoKeyHandle,
    derivedKeyType: { name: "AES-GCM"; length: 256 },
    extractable: false,
    usages: readonly ["encrypt"] | readonly ["decrypt"],
  ): Promise<CryptoKeyHandle>;
  encrypt(algorithm: AesGcmParams, key: CryptoKeyHandle, data: Uint8Array): Promise<ArrayBuffer>;
  decrypt(algorithm: AesGcmParams, key: CryptoKeyHandle, data: Uint8Array): Promise<ArrayBuffer>;
}
interface AesGcmParams {
  name: "AES-GCM";
  iv: Uint8Array;
  additionalData: Uint8Array;
  tagLength: 128;
}
export interface VaultCrypto {
  getRandomValues<T extends Uint8Array>(array: T): T;
  readonly subtle: SubtleLike;
}

export interface VaultHeader {
  readonly magic: typeof VAULT_MAGIC;
  readonly version: typeof VAULT_VERSION;
  readonly kdf: typeof VAULT_KDF;
  readonly iterations: number;
  readonly saltB64: string;
  readonly ivB64: string;
}

export type VaultErrorCode =
  | "malformed"
  | "bad_magic"
  | "unsupported_version"
  | "unsupported_kdf"
  | "iterations_out_of_bounds"
  | "auth_failed"
  | "too_large"
  | "invalid_password";

export class VaultError extends Error {
  readonly code: VaultErrorCode;
  constructor(code: VaultErrorCode) {
    super(`vault: ${code}`);
    this.code = code;
    this.name = "VaultError";
  }
}

/** AAD = canonical (sorted-key) JSON of every header field except `ciphertextB64`. */
export function vaultAad(header: VaultHeader): Uint8Array<ArrayBuffer> {
  return utf8Encode(canonicalJson(header));
}

function assertIterations(n: number, policy: VaultPolicy): void {
  if (!Number.isInteger(n) || policy.minIterations < 1 || n < policy.minIterations || n > policy.maxIterations) {
    throw new VaultError("iterations_out_of_bounds");
  }
}

async function deriveKey(c: VaultCrypto, password: string, salt: Uint8Array, iterations: number, usage: "encrypt" | "decrypt") {
  const base = await c.subtle.importKey("raw", utf8Encode(password), "PBKDF2", false, ["deriveKey"]);
  return c.subtle.deriveKey({ name: "PBKDF2", salt, iterations, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, [usage]);
}

export async function encryptVault(plaintext: string, password: string, c: VaultCrypto, policy: VaultPolicy = PRODUCTION_VAULT_POLICY): Promise<string> {
  assertIterations(policy.iterations, policy);
  if (password.length === 0) throw new VaultError("invalid_password");
  const data = utf8Encode(plaintext);
  if (data.length > policy.maxPlaintextBytes) throw new VaultError("too_large");
  const salt = c.getRandomValues(new Uint8Array(SALT_BYTES));
  const iv = c.getRandomValues(new Uint8Array(IV_BYTES));
  const header: VaultHeader = {
    magic: VAULT_MAGIC,
    version: VAULT_VERSION,
    kdf: VAULT_KDF,
    iterations: policy.iterations,
    saltB64: encodeBase64(salt),
    ivB64: encodeBase64(iv),
  };
  const key = await deriveKey(c, password, salt, policy.iterations, "encrypt");
  const ct = await c.subtle.encrypt({ name: "AES-GCM", iv, additionalData: vaultAad(header), tagLength: 128 }, key, data);
  return JSON.stringify({ ...header, ciphertextB64: encodeBase64(new Uint8Array(ct)) });
}

const EnvelopeShape = z.strictObject({
  magic: z.string(),
  version: z.number(),
  kdf: z.string(),
  iterations: z.number(),
  saltB64: z.string(),
  ivB64: z.string(),
  ciphertextB64: z.string(),
});

function decodeExact(b64: string, length?: number): Uint8Array<ArrayBuffer> {
  let bytes: Uint8Array<ArrayBuffer>;
  try {
    bytes = decodeBase64(b64);
  } catch {
    throw new VaultError("malformed");
  }
  if (length !== undefined && bytes.length !== length) throw new VaultError("malformed");
  return bytes;
}

/** Pipeline: size -> JSON -> strict header -> magic/version/kdf -> iteration bounds -> KDF -> GCM(AAD) -> size. */
export async function decryptVault(envelope: string, password: string, c: VaultCrypto, policy: VaultPolicy = PRODUCTION_VAULT_POLICY): Promise<string> {
  if (password.length === 0) throw new VaultError("invalid_password");
  if (envelope.length > Math.ceil((policy.maxPlaintextBytes + TAG_BYTES) / 3) * 4 + 2048) throw new VaultError("too_large");
  let raw: unknown;
  try {
    raw = JSON.parse(envelope);
  } catch {
    throw new VaultError("malformed");
  }
  const parsed = EnvelopeShape.safeParse(raw);
  if (!parsed.success) throw new VaultError("malformed");
  const e = parsed.data;
  if (e.magic !== VAULT_MAGIC) throw new VaultError("bad_magic");
  if (e.version !== VAULT_VERSION) throw new VaultError("unsupported_version");
  if (e.kdf !== VAULT_KDF) throw new VaultError("unsupported_kdf");
  if (!Number.isInteger(e.iterations)) throw new VaultError("malformed");
  assertIterations(e.iterations, policy);
  const salt = decodeExact(e.saltB64, SALT_BYTES);
  const iv = decodeExact(e.ivB64, IV_BYTES);
  const ct = decodeExact(e.ciphertextB64);
  if (ct.length < TAG_BYTES) throw new VaultError("malformed");
  const header: VaultHeader = { magic: VAULT_MAGIC, version: VAULT_VERSION, kdf: VAULT_KDF, iterations: e.iterations, saltB64: e.saltB64, ivB64: e.ivB64 };
  const key = await deriveKey(c, password, salt, e.iterations, "decrypt");
  let plain: Uint8Array;
  try {
    plain = new Uint8Array(await c.subtle.decrypt({ name: "AES-GCM", iv, additionalData: vaultAad(header), tagLength: 128 }, key, ct));
  } catch {
    throw new VaultError("auth_failed");
  }
  if (plain.length > policy.maxPlaintextBytes) throw new VaultError("too_large");
  return utf8Decode(plain);
}
