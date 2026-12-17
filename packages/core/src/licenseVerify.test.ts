import * as ed from "@noble/ed25519";
import { describe, expect, it } from "vitest";
import { decodeBase64Url, encodeBase64, encodeBase64Url, utf8Encode } from "./base64.ts";
import {
  BUNDLED_PUBLIC_KEYS,
  canonicalLicensePayload,
  extractLicenseFromFragment,
  MAX_TOKEN_LENGTH,
  verifyLicenseToken,
  type LicensePayload,
} from "./licenseVerify.ts";

async function keypair() {
  const sk = ed.utils.randomSecretKey();
  return { sk, pkB64: encodeBase64(await ed.getPublicKeyAsync(sk)) };
}
async function mint(payloadJson: string, sk: Uint8Array) {
  const bytes = utf8Encode(payloadJson);
  return `${encodeBase64Url(bytes)}.${encodeBase64Url(await ed.signAsync(bytes, sk))}`;
}
const flip = (b64u: string, i: number) => {
  const b = decodeBase64Url(b64u);
  b[i] = b[i]! ^ 1;
  return encodeBase64Url(b);
};

const PAID: LicensePayload = { v: 1, kid: "k1", tier: "paid", issuedAt: "2026-12-17" as LicensePayload["issuedAt"] };
const OPEN: LicensePayload = { ...PAID, tier: "open_door" };

describe("license: Ed25519 offline verification (ADR-006, G1-14)", () => {
  it("license: canonical payload is sorted-key UTF-8 JSON", () => {
    expect(canonicalLicensePayload(PAID)).toBe('{"issuedAt":"2026-12-17","kid":"k1","tier":"paid","v":1}');
  });
  it("license: bundled key set is empty until the M5 key ceremony (fail closed)", () => {
    expect(BUNDLED_PUBLIC_KEYS).toEqual({});
    expect(Object.isFrozen(BUNDLED_PUBLIC_KEYS)).toBe(true);
    expect(verifyLicenseToken("a.b")).toMatchObject({ ok: false });
  });
  it.each([PAID, OPEN])("license: valid $tier token accepted", async (p) => {
    const { sk, pkB64 } = await keypair();
    const token = await mint(canonicalLicensePayload(p), sk);
    expect(verifyLicenseToken(token, { k1: pkB64 })).toEqual({ ok: true, payload: p });
  });
  it("license: kid rotation — k2 token verifies with k2 key, not with k1", async () => {
    const k1 = await keypair();
    const k2 = await keypair();
    const token = await mint(canonicalLicensePayload({ ...PAID, kid: "k2" }), k2.sk);
    expect(verifyLicenseToken(token, { k1: k1.pkB64, k2: k2.pkB64 })).toMatchObject({ ok: true });
    expect(verifyLicenseToken(token, { k1: k1.pkB64, k2: k1.pkB64 })).toEqual({ ok: false, reason: "bad_signature" });
  });
  it("license: unknown kid rejected", async () => {
    const { sk, pkB64 } = await keypair();
    const token = await mint(canonicalLicensePayload({ ...PAID, kid: "k9" }), sk);
    expect(verifyLicenseToken(token, { k1: pkB64 })).toEqual({ ok: false, reason: "unknown_kid" });
    const proto = await mint(canonicalLicensePayload({ ...PAID, kid: "toString" }), sk);
    expect(verifyLicenseToken(proto, { k1: pkB64 })).toEqual({ ok: false, reason: "unknown_kid" });
  });
  it("license: 1-bit tamper in payload or signature rejected (every byte position sampled)", async () => {
    const { sk, pkB64 } = await keypair();
    const token = await mint(canonicalLicensePayload(PAID), sk);
    const [p, s] = token.split(".") as [string, string];
    const pLen = decodeBase64Url(p).length;
    for (let i = 0; i < 64; i++) expect(verifyLicenseToken(`${p}.${flip(s, i)}`, { k1: pkB64 }).ok, `sig byte ${i}`).toBe(false);
    for (let i = 0; i < pLen; i++) expect(verifyLicenseToken(`${flip(p, i)}.${s}`, { k1: pkB64 }).ok, `payload byte ${i}`).toBe(false);
  });
  it("license: signature by a different key rejected", async () => {
    const a = await keypair();
    const b = await keypair();
    expect(verifyLicenseToken(await mint(canonicalLicensePayload(PAID), b.sk), { k1: a.pkB64 })).toEqual({ ok: false, reason: "bad_signature" });
  });
  it("license: non-canonical payload rejected even when correctly signed", async () => {
    const { sk, pkB64 } = await keypair();
    for (const json of [
      '{"v":1,"kid":"k1","tier":"paid","issuedAt":"2026-12-17"}',
      '{"issuedAt":"2026-12-17", "kid":"k1","tier":"paid","v":1}',
      '{"issuedAt":"2026-12-17","kid":"k1","tier":"paid","v":1}\n',
    ]) {
      expect(verifyLicenseToken(await mint(json, sk), { k1: pkB64 })).toEqual({ ok: false, reason: "non_canonical" });
    }
  });
  it("license: invalid payload content rejected even when canonical and signed", async () => {
    const { sk, pkB64 } = await keypair();
    for (const json of [
      '{"issuedAt":"2026-12-17","kid":"k1","tier":"gold","v":1}',
      '{"issuedAt":"2026-12-17","kid":"k1","tier":"paid","v":2}',
      '{"issuedAt":"2026-02-30","kid":"k1","tier":"paid","v":1}',
      '{"extra":1,"issuedAt":"2026-12-17","kid":"k1","tier":"paid","v":1}',
      '{"issuedAt":"2026-12-17","kid":"","tier":"paid","v":1}',
      "[]",
      '"x"',
    ]) {
      expect(verifyLicenseToken(await mint(json, sk), { k1: pkB64 }), json).toEqual({ ok: false, reason: "invalid_payload" });
    }
  });
  it.each(["", "abc", "a.b.c", ".", "a.", ".b", "Zm9v.Zm9v", "Zm9v=.Zm9v", "!!!.???", "x".repeat(2000)])("license: malformed token %j rejected", (tok) => {
    expect(verifyLicenseToken(tok, { k1: encodeBase64(new Uint8Array(32)) }).ok).toBe(false);
  });
  it("license: malformed signature length / non-JSON payload / bad public key", async () => {
    const { sk, pkB64 } = await keypair();
    const token = await mint(canonicalLicensePayload(PAID), sk);
    const [p, s] = token.split(".") as [string, string];
    expect(verifyLicenseToken(`${p}.${encodeBase64Url(decodeBase64Url(s).slice(0, 63))}`, { k1: pkB64 })).toEqual({ ok: false, reason: "malformed" });
    expect(verifyLicenseToken(`${encodeBase64Url(utf8Encode("{nope"))}.${s}`, { k1: pkB64 })).toEqual({ ok: false, reason: "malformed" });
    expect(verifyLicenseToken(`${encodeBase64Url(Uint8Array.of(0xff, 0xfe))}.${s}`, { k1: pkB64 })).toEqual({ ok: false, reason: "malformed" });
    expect(verifyLicenseToken(token, { k1: "not-base64!" })).toEqual({ ok: false, reason: "bad_signature" });
    expect(verifyLicenseToken(token, { k1: encodeBase64(new Uint8Array(31)) })).toEqual({ ok: false, reason: "bad_signature" });
    expect(MAX_TOKEN_LENGTH).toBe(1024);
  });
  it("license: fragment-only activation (#license=), query strings ignored", () => {
    expect(extractLicenseFromFragment("#license=abc.def")).toBe("abc.def");
    expect(extractLicenseFromFragment("#license=")).toBeNull();
    expect(extractLicenseFromFragment("")).toBeNull();
    expect(extractLicenseFromFragment("?license=abc.def")).toBeNull();
    expect(extractLicenseFromFragment("#foo=1&license=abc.def")).toBeNull();
    expect(extractLicenseFromFragment("#license=abc.def&x=1")).toBeNull();
    expect(extractLicenseFromFragment("#License=abc.def")).toBeNull();
    expect(extractLicenseFromFragment(`#license=${"a".repeat(1025)}`)).toBeNull();
  });
});
