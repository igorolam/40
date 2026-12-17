import { describe, expect, it } from "vitest";
import { decodeBase64, decodeBase64Url, encodeBase64, utf8Decode } from "./base64.ts";
import { canonicalLicensePayload, MAX_TOKEN_LENGTH, verifyLicenseToken, type LicensePayload } from "./licenseVerify.ts";
import {
  civilDateUtc,
  generateLicenseKeyPair,
  isIssuableKid,
  parseSecretKey,
  publicKeyFromSecretKey,
  signLicenseToken,
} from "./licenseSign.ts";

const payload = (over: Partial<LicensePayload> = {}): LicensePayload => ({ v: 1, kid: "test-k1", tier: "paid", issuedAt: "2026-12-17" as LicensePayload["issuedAt"], ...over });

describe("license-sign: offline Ed25519 minting (M5-D2, ephemeral keys only)", () => {
  it("license-sign: generated key pair is 32-byte seed + 32-byte public key, and the public key derives from the seed", () => {
    const kp = generateLicenseKeyPair();
    expect(decodeBase64(kp.secretKeyB64)).toHaveLength(32);
    expect(decodeBase64(kp.publicKeyB64)).toHaveLength(32);
    expect(publicKeyFromSecretKey(parseSecretKey(kp.secretKeyB64))).toBe(kp.publicKeyB64);
    expect(generateLicenseKeyPair().secretKeyB64).not.toBe(kp.secretKeyB64);
  });
  it("license-sign: injected randomness is used (deterministic for a fixed seed)", () => {
    const fixed = (n: number) => new Uint8Array(n).fill(7);
    expect(generateLicenseKeyPair(fixed)).toEqual(generateLicenseKeyPair(fixed));
  });
  it.each(["paid", "open_door"] as const)("license-sign: %s token verifies with the matching public key and is canonical", (tier) => {
    const kp = generateLicenseKeyPair();
    const token = signLicenseToken(payload({ tier }), parseSecretKey(kp.secretKeyB64));
    const r = verifyLicenseToken(token, { "test-k1": kp.publicKeyB64 });
    expect(r).toEqual({ ok: true, payload: payload({ tier }) });
    expect(utf8Decode(decodeBase64Url(token.split(".")[0]!))).toBe(canonicalLicensePayload(payload({ tier })));
    expect(token.length).toBeLessThanOrEqual(MAX_TOKEN_LENGTH);
    expect(token).toMatch(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
  });
  it("license-sign: Ed25519 is deterministic (same key + payload -> same token)", () => {
    const sk = parseSecretKey(generateLicenseKeyPair().secretKeyB64);
    expect(signLicenseToken(payload(), sk)).toBe(signLicenseToken(payload(), sk));
  });
  it("license-sign: a token never verifies under a different key or kid", () => {
    const a = generateLicenseKeyPair();
    const b = generateLicenseKeyPair();
    const token = signLicenseToken(payload(), parseSecretKey(a.secretKeyB64));
    expect(verifyLicenseToken(token, { "test-k1": b.publicKeyB64 })).toEqual({ ok: false, reason: "bad_signature" });
    expect(verifyLicenseToken(token, { "test-k2": a.publicKeyB64 })).toEqual({ ok: false, reason: "unknown_kid" });
  });
  it.each([
    ["empty kid", { kid: "" }],
    ["uppercase/space kid", { kid: "Prod K1" }],
    ["33-char kid", { kid: "k".repeat(33) }],
    ["bad tier", { tier: "lifetime" as LicensePayload["tier"] }],
    ["impossible date", { issuedAt: "2026-02-30" as LicensePayload["issuedAt"] }],
    ["bad version", { v: 2 as 1 }],
  ])("license-sign: refuses to mint with %s", (_n, over) => {
    const sk = parseSecretKey(generateLicenseKeyPair().secretKeyB64);
    expect(() => signLicenseToken(payload(over), sk)).toThrow(/license-sign/);
  });
  it("license-sign: refuses extra payload fields (strict schema)", () => {
    const sk = parseSecretKey(generateLicenseKeyPair().secretKeyB64);
    expect(() => signLicenseToken({ ...payload(), email: "x@y.z" } as LicensePayload, sk)).toThrow(/license-sign/);
  });
  it.each(["", "not base64!", "AAAA", encodeBase64(new Uint8Array(31)), encodeBase64(new Uint8Array(33)), encodeBase64(new Uint8Array(64))])(
    "license-sign: parseSecretKey rejects %j",
    (s) => expect(() => parseSecretKey(s)).toThrow(/license-sign/),
  );
  it("license-sign: parseSecretKey tolerates surrounding whitespace (pasted secrets)", () => {
    const kp = generateLicenseKeyPair();
    expect(publicKeyFromSecretKey(parseSecretKey(` ${kp.secretKeyB64}\n`))).toBe(kp.publicKeyB64);
  });
  it("license-sign: a random source returning the wrong length, or a short key for public-key derivation, throws", () => {
    expect(() => generateLicenseKeyPair((n) => new Uint8Array(n - 1))).toThrow(/license-sign/);
    expect(() => publicKeyFromSecretKey(new Uint8Array(5))).toThrow(/license-sign/);
  });
  it("license-sign: signing with a wrong-length key throws", () => {
    expect(() => signLicenseToken(payload(), new Uint8Array(16))).toThrow(/license-sign/);
  });
  it("license-sign: isIssuableKid accepts lowercase/digits/hyphen kids up to 32 chars", () => {
    expect(["k1", "prod-k1", "prod-k2", "e2e-ephemeral", "a".repeat(32)].every(isIssuableKid)).toBe(true);
    expect(["", "-k1", "K1", "prod_k1", "prod k1", "a".repeat(33)].some(isIssuableKid)).toBe(false);
  });
  it("license-sign: civilDateUtc uses UTC calendar fields (no toISOString slicing)", () => {
    expect(civilDateUtc(new Date(Date.UTC(2026, 0, 31, 23, 59, 59)))).toBe("2026-01-31");
    expect(civilDateUtc(new Date(Date.UTC(2028, 1, 29, 0, 0, 0)))).toBe("2028-02-29");
    expect(civilDateUtc(new Date(Date.UTC(999, 11, 1)))).toBe("0999-12-01");
  });
});
