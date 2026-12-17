import { webcrypto } from "node:crypto";
import { describe, expect, it } from "vitest";
import { hashPin, isValidPin, verifyPin, type PinCrypto } from "./pin.ts";

const c = webcrypto as unknown as PinCrypto;

describe("pin: privacy screen, not encryption (G4-3)", () => {
  it.each(["0000", "1234", "9876"])("pin: %s is a valid 4-digit PIN", (p) => expect(isValidPin(p)).toBe(true));
  it.each(["", "123", "12345", "12a4", "١٢٣٤", " 1234"])("pin: %j is rejected", (p) => expect(isValidPin(p)).toBe(false));
  it("pin: hash is salted (same PIN -> different hashes), versioned, contains no plaintext", async () => {
    const a = await hashPin("1234", c);
    const b = await hashPin("1234", c);
    expect(a).toMatch(/^pin1:[A-Za-z0-9+/]{22}==:[A-Za-z0-9+/]{43}=$/);
    expect(a).not.toBe(b);
    expect(a).not.toContain("1234");
  });
  it("pin: verify accepts the right PIN and rejects others", async () => {
    const h = await hashPin("2468", c);
    expect(await verifyPin("2468", h, c)).toBe(true);
    expect(await verifyPin("2469", h, c)).toBe(false);
    expect(await verifyPin("", h, c)).toBe(false);
  });
  it("pin: malformed stored hashes never verify", async () => {
    for (const bad of ["", "pin1:", "pin2:AAAAAAAAAAAAAAAAAAAAAA==:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=", "pin1:!!:??", "pin1:AAAA:AAAA"]) {
      expect(await verifyPin("1234", bad, c)).toBe(false);
    }
  });
  it("pin: invalid PIN cannot be hashed", async () => {
    await expect(hashPin("12", c)).rejects.toThrow(/pin/);
  });
});
