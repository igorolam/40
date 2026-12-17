import { describe, expect, it } from "vitest";
import { decodeBase64 } from "./base64.ts";
import { BUNDLED_PUBLIC_KEYS, verifyLicenseToken } from "./licenseVerify.ts";
import { DEV_PUBLIC_KEYS, DEV_PUBLIC_KEY_KID, licenseKeysFor } from "./devLicenseKeys.ts";
import { DEV_LICENSE_TOKENS, tamperToken } from "./testing/licenseFixtures.ts";

describe("license: dev-k1 public key (M4-D4)", () => {
  it("license: dev-k1 is a single frozen 32-byte public key, distinct kid from production", () => {
    expect(DEV_PUBLIC_KEY_KID).toBe("dev-k1");
    expect(Object.keys(DEV_PUBLIC_KEYS)).toEqual(["dev-k1"]);
    expect(Object.isFrozen(DEV_PUBLIC_KEYS)).toBe(true);
    expect(decodeBase64(DEV_PUBLIC_KEYS["dev-k1"]!).length).toBe(32);
    expect(BUNDLED_PUBLIC_KEYS).not.toHaveProperty("dev-k1");
  });
  it("license: pre-signed paid + open_door fixtures verify against dev keys", () => {
    expect(verifyLicenseToken(DEV_LICENSE_TOKENS.paid, DEV_PUBLIC_KEYS)).toEqual({ ok: true, payload: { v: 1, kid: "dev-k1", tier: "paid", issuedAt: "2026-12-17" } });
    expect(verifyLicenseToken(DEV_LICENSE_TOKENS.openDoor, DEV_PUBLIC_KEYS)).toMatchObject({ ok: true, payload: { tier: "open_door" } });
  });
  it("license: fixtures are rejected by the production key set (fail closed)", () => {
    expect(verifyLicenseToken(DEV_LICENSE_TOKENS.paid)).toEqual({ ok: false, reason: "unknown_kid" });
  });
  it("license: tampered, unknown-kid and non-canonical fixtures are rejected", () => {
    expect(verifyLicenseToken(tamperToken(DEV_LICENSE_TOKENS.paid), DEV_PUBLIC_KEYS)).toEqual({ ok: false, reason: "bad_signature" });
    expect(verifyLicenseToken(DEV_LICENSE_TOKENS.unknownKid, DEV_PUBLIC_KEYS)).toEqual({ ok: false, reason: "unknown_kid" });
    expect(verifyLicenseToken(DEV_LICENSE_TOKENS.nonCanonical, DEV_PUBLIC_KEYS)).toEqual({ ok: false, reason: "non_canonical" });
  });
  it("license: licenseKeysFor includes dev-k1 only when dev keys are passed in", () => {
    expect(licenseKeysFor(null)).toEqual(BUNDLED_PUBLIC_KEYS);
    expect(licenseKeysFor(null)).not.toHaveProperty("dev-k1");
    expect(licenseKeysFor(DEV_PUBLIC_KEYS)).toEqual({ ...BUNDLED_PUBLIC_KEYS, ...DEV_PUBLIC_KEYS });
    expect(Object.isFrozen(licenseKeysFor(DEV_PUBLIC_KEYS))).toBe(true);
    expect(Object.isFrozen(licenseKeysFor(null))).toBe(true);
  });
});
