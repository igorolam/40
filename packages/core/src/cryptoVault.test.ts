import { describe, expect, it } from "vitest";
import { decodeBase64, encodeBase64, utf8Encode } from "./base64.ts";
import {
  decryptVault,
  encryptVault,
  MAX_PLAINTEXT_BYTES,
  PBKDF2_ITERATIONS,
  PRODUCTION_VAULT_POLICY,
  vaultAad,
  VaultError,
  type VaultCrypto,
  type VaultHeader,
  type VaultPolicy,
} from "./cryptoVault.ts";

// Node >= 22 exposes the same Web Crypto API as browsers; core receives it by injection.
const webCrypto = (globalThis as unknown as { crypto: VaultCrypto }).crypto;
/** Explicit, test-constructed fast policy (M1-D5). Production code never constructs one. */
const FAST: VaultPolicy = { iterations: 1_000, minIterations: 1_000, maxIterations: 2_000_000, maxPlaintextBytes: MAX_PLAINTEXT_BYTES };
const PW = "correct horse battery staple";
const MARKERS = ["PLAINTEXT_MARKER_A1", "סימן_גלוי_בעברית", "PIN_HASH_MARKER_7f3a"];
const PLAINTEXT = JSON.stringify({ note: MARKERS.join(" | "), dose: { doseNumerator: 3, doseDenominator: 2 } });

type Env = VaultHeader & { ciphertextB64: string };
const parse = (s: string) => JSON.parse(s) as Env;
const flipBitB64 = (b64: string, byteIndex: number, bit = 0) => {
  const b = decodeBase64(b64);
  const i = byteIndex < 0 ? b.length + byteIndex : byteIndex;
  b[i] = b[i]! ^ (1 << bit);
  return encodeBase64(b);
};
async function rejects(p: Promise<unknown>, code: string) {
  const err = await p.then(() => null, (e: unknown) => e);
  expect(err).toBeInstanceOf(VaultError);
  expect((err as VaultError).code).toBe(code);
}

describe("vault: .enc envelope (ADR-003)", () => {
  it("vault: production policy is 600k PBKDF2-SHA256, 10 MB cap", () => {
    expect(PBKDF2_ITERATIONS).toBe(600_000);
    expect(PRODUCTION_VAULT_POLICY).toEqual({ iterations: 600_000, minIterations: 600_000, maxIterations: 2_000_000, maxPlaintextBytes: 10 * 1024 * 1024 });
    expect(Object.isFrozen(PRODUCTION_VAULT_POLICY)).toBe(true);
  });
  it("vault: round trip with exact header shape; fresh random salt/IV per export", async () => {
    const a = await encryptVault(PLAINTEXT, PW, webCrypto, FAST);
    const b = await encryptVault(PLAINTEXT, PW, webCrypto, FAST);
    const ea = parse(a);
    expect(Object.keys(ea)).toEqual(["magic", "version", "kdf", "iterations", "saltB64", "ivB64", "ciphertextB64"]);
    expect(ea).toMatchObject({ magic: "QLV1", version: 1, kdf: "PBKDF2-SHA256", iterations: 1000 });
    expect(decodeBase64(ea.saltB64)).toHaveLength(16);
    expect(decodeBase64(ea.ivB64)).toHaveLength(12);
    expect(decodeBase64(ea.ciphertextB64)).toHaveLength(utf8Encode(PLAINTEXT).length + 16);
    const eb = parse(b);
    expect(eb.saltB64).not.toBe(ea.saltB64);
    expect(eb.ivB64).not.toBe(ea.ivB64);
    expect(eb.ciphertextB64).not.toBe(ea.ciphertextB64);
    expect(await decryptVault(a, PW, webCrypto, FAST)).toBe(PLAINTEXT);
    expect(await decryptVault(b, PW, webCrypto, FAST)).toBe(PLAINTEXT);
  });
  it("vault: no plaintext leak (markers absent raw and as base64)", async () => {
    const env = await encryptVault(PLAINTEXT, PW, webCrypto, FAST);
    for (const m of MARKERS) {
      expect(env).not.toContain(m);
      expect(env).not.toContain(encodeBase64(utf8Encode(m)).slice(0, 12));
    }
    expect(env).not.toContain(PW);
  });
  it("vault: wrong password rejected", async () => {
    const env = await encryptVault(PLAINTEXT, PW, webCrypto, FAST);
    await rejects(decryptVault(env, PW + "!", webCrypto, FAST), "auth_failed");
    await rejects(decryptVault(env, "", webCrypto, FAST), "invalid_password");
    await rejects(encryptVault(PLAINTEXT, "", webCrypto, FAST), "invalid_password");
  });
  it("vault: header is bound as AAD (decrypt without AAD fails, with canonical AAD succeeds)", async () => {
    const env = parse(await encryptVault(PLAINTEXT, PW, webCrypto, FAST));
    const { ciphertextB64, ...header } = env;
    expect(new TextDecoder().decode(vaultAad(header))).toBe(
      `{"iterations":1000,"ivB64":"${header.ivB64}","kdf":"PBKDF2-SHA256","magic":"QLV1","saltB64":"${header.saltB64}","version":1}`,
    );
    const subtle = webCrypto.subtle as unknown as {
      importKey: (...a: unknown[]) => Promise<unknown>;
      deriveKey: (...a: unknown[]) => Promise<unknown>;
      decrypt: (...a: unknown[]) => Promise<ArrayBuffer>;
    };
    const base = await subtle.importKey("raw", utf8Encode(PW), "PBKDF2", false, ["deriveKey"]);
    const key = await subtle.deriveKey(
      { name: "PBKDF2", salt: decodeBase64(header.saltB64), iterations: 1000, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, ["decrypt"],
    );
    const ct = decodeBase64(ciphertextB64);
    const iv = decodeBase64(header.ivB64);
    await expect(subtle.decrypt({ name: "AES-GCM", iv, tagLength: 128 }, key, ct)).rejects.toThrow();
    const ok = await subtle.decrypt({ name: "AES-GCM", iv, tagLength: 128, additionalData: vaultAad(header) }, key, ct);
    expect(new TextDecoder().decode(new Uint8Array(ok))).toBe(PLAINTEXT);
  });
  it("vault: 1-bit tamper in salt, iv, ciphertext (first/middle) and tag rejected", async () => {
    const good = parse(await encryptVault(PLAINTEXT, PW, webCrypto, FAST));
    const ctLen = decodeBase64(good.ciphertextB64).length;
    const cases: Env[] = [
      { ...good, saltB64: flipBitB64(good.saltB64, 0) },
      { ...good, saltB64: flipBitB64(good.saltB64, -1, 7) },
      { ...good, ivB64: flipBitB64(good.ivB64, 0) },
      { ...good, ivB64: flipBitB64(good.ivB64, 11, 3) },
      { ...good, ciphertextB64: flipBitB64(good.ciphertextB64, 0) },
      { ...good, ciphertextB64: flipBitB64(good.ciphertextB64, Math.floor((ctLen - 16) / 2), 5) },
      { ...good, ciphertextB64: flipBitB64(good.ciphertextB64, ctLen - 16) }, // first tag byte
      { ...good, ciphertextB64: flipBitB64(good.ciphertextB64, -1, 7) }, // last tag byte
      { ...good, iterations: 1001 }, // header field covered by AAD (and KDF)
    ];
    for (const c of cases) await rejects(decryptVault(JSON.stringify(c), PW, webCrypto, FAST), "auth_failed");
    const truncated = { ...good, ciphertextB64: encodeBase64(decodeBase64(good.ciphertextB64).slice(0, 15)) };
    await rejects(decryptVault(JSON.stringify(truncated), PW, webCrypto, FAST), "malformed");
  });
  it("vault: unknown magic / version / kdf and malformed envelopes rejected before KDF", async () => {
    const good = parse(await encryptVault(PLAINTEXT, PW, webCrypto, FAST));
    await rejects(decryptVault(JSON.stringify({ ...good, magic: "QLV2" }), PW, webCrypto, FAST), "bad_magic");
    await rejects(decryptVault(JSON.stringify({ ...good, version: 2 }), PW, webCrypto, FAST), "unsupported_version");
    await rejects(decryptVault(JSON.stringify({ ...good, kdf: "scrypt" }), PW, webCrypto, FAST), "unsupported_kdf");
    await rejects(decryptVault(JSON.stringify({ ...good, extra: 1 }), PW, webCrypto, FAST), "malformed");
    const { ivB64: _iv, ...missing } = good;
    await rejects(decryptVault(JSON.stringify(missing), PW, webCrypto, FAST), "malformed");
    await rejects(decryptVault("not json", PW, webCrypto, FAST), "malformed");
    await rejects(decryptVault("[]", PW, webCrypto, FAST), "malformed");
    await rejects(decryptVault(JSON.stringify({ ...good, saltB64: "@@@@" }), PW, webCrypto, FAST), "malformed");
    await rejects(decryptVault(JSON.stringify({ ...good, saltB64: encodeBase64(new Uint8Array(15)) }), PW, webCrypto, FAST), "malformed");
    await rejects(decryptVault(JSON.stringify({ ...good, ivB64: encodeBase64(new Uint8Array(16)) }), PW, webCrypto, FAST), "malformed");
    await rejects(decryptVault(JSON.stringify({ ...good, iterations: 1.5 }), PW, webCrypto, FAST), "malformed");
  });
  it("vault: iteration bounds enforced (DoS guard / downgrade guard)", async () => {
    const good = parse(await encryptVault(PLAINTEXT, PW, webCrypto, FAST));
    await rejects(decryptVault(JSON.stringify({ ...good, iterations: 2_000_001 }), PW, webCrypto, FAST), "iterations_out_of_bounds");
    await rejects(decryptVault(JSON.stringify({ ...good, iterations: 999 }), PW, webCrypto, FAST), "iterations_out_of_bounds");
    // a weak (1000-iteration) file is refused by the production policy
    await rejects(decryptVault(JSON.stringify(good), PW, webCrypto), "iterations_out_of_bounds");
    await rejects(encryptVault(PLAINTEXT, PW, webCrypto, { ...FAST, iterations: 999 }), "iterations_out_of_bounds");
    await rejects(encryptVault(PLAINTEXT, PW, webCrypto, { ...FAST, iterations: 2_000_001 }), "iterations_out_of_bounds");
  });
  it("vault: size cap — oversize plaintext refused on encrypt; oversize envelope/plaintext refused on decrypt", async () => {
    await rejects(encryptVault("x".repeat(101), PW, webCrypto, { ...FAST, maxPlaintextBytes: 100 }), "too_large");
    await rejects(encryptVault("é".repeat(51), PW, webCrypto, { ...FAST, maxPlaintextBytes: 100 }), "too_large");
    const env = await encryptVault("x".repeat(500), PW, webCrypto, FAST);
    await rejects(decryptVault(env, PW, webCrypto, { ...FAST, maxPlaintextBytes: 499 }), "too_large");
    expect(await decryptVault(env, PW, webCrypto, { ...FAST, maxPlaintextBytes: 500 })).toHaveLength(500);
    await rejects(decryptVault("x".repeat(14_000_000), PW, webCrypto, FAST), "too_large");
  });
  it("vault: real > 10 MB plaintext is rejected on restore (G1-13 size path)", async () => {
    const big = "a".repeat(MAX_PLAINTEXT_BYTES + 1);
    await rejects(encryptVault(big, PW, webCrypto, FAST), "too_large");
    const env = await encryptVault(big, PW, webCrypto, { ...FAST, maxPlaintextBytes: MAX_PLAINTEXT_BYTES * 2 });
    await rejects(decryptVault(env, PW, webCrypto, FAST), "too_large");
    expect(await decryptVault(await encryptVault(big.slice(1), PW, webCrypto, FAST), PW, webCrypto, FAST)).toHaveLength(MAX_PLAINTEXT_BYTES);
  }, 60_000);
  it("vault: invalid policies are refused", async () => {
    await rejects(encryptVault(PLAINTEXT, PW, webCrypto, { ...FAST, minIterations: 0, iterations: 0 }), "iterations_out_of_bounds");
    await rejects(encryptVault(PLAINTEXT, PW, webCrypto, { ...FAST, iterations: 1000.5 }), "iterations_out_of_bounds");
  });
});

describe("vault: FULL 600_000-iteration production path (M1-D5)", () => {
  it(
    "vault: default policy writes 600k, round-trips, and rejects header/IV/ciphertext/tag bit flips and wrong password",
    async () => {
      const env = await encryptVault(PLAINTEXT, PW, webCrypto); // no policy => production
      const e = parse(env);
      expect(e.iterations).toBe(600_000);
      expect(decodeBase64(e.saltB64)).toHaveLength(16);
      expect(decodeBase64(e.ivB64)).toHaveLength(12);
      expect(await decryptVault(env, PW, webCrypto)).toBe(PLAINTEXT);
      const e2 = parse(await encryptVault(PLAINTEXT, PW, webCrypto));
      expect(e2.saltB64).not.toBe(e.saltB64);
      expect(e2.ivB64).not.toBe(e.ivB64);
      const ctLen = decodeBase64(e.ciphertextB64).length;
      const tampered: Env[] = [
        { ...e, iterations: 600_001 }, // header field (AAD-bound)
        { ...e, saltB64: flipBitB64(e.saltB64, 3) }, // header field
        { ...e, ivB64: flipBitB64(e.ivB64, 5) }, // IV
        { ...e, ciphertextB64: flipBitB64(e.ciphertextB64, 1) }, // ciphertext
        { ...e, ciphertextB64: flipBitB64(e.ciphertextB64, ctLen - 8) }, // auth tag
      ];
      for (const t of tampered) await rejects(decryptVault(JSON.stringify(t), PW, webCrypto), "auth_failed");
      await rejects(decryptVault(env, "wrong password", webCrypto), "auth_failed");
      for (const m of MARKERS) expect(env).not.toContain(m);
    },
    120_000,
  );
});
