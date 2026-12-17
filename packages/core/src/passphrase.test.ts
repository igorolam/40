import { describe, expect, it } from "vitest";
import { generatePassphrase, isAcceptablePassphrase, MIN_PASSPHRASE_LENGTH, PASSPHRASE_ALPHABET } from "./passphrase.ts";

const webcrypto = (globalThis as unknown as { crypto: { getRandomValues<T extends Uint8Array>(a: T): T } }).crypto;

describe("passphrase: recovery passphrase generator (G4-4)", () => {
  it("passphrase: 6 groups of 4 symbols from a 32-symbol unambiguous alphabet (120 bits)", () => {
    expect(PASSPHRASE_ALPHABET).toHaveLength(32);
    expect(new Set(PASSPHRASE_ALPHABET).size).toBe(32);
    expect(PASSPHRASE_ALPHABET).not.toMatch(/[ILOU]/);
    const p = generatePassphrase(webcrypto);
    expect(p).toMatch(/^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){5}$/);
  });
  it("passphrase: uses the injected CSPRNG (deterministic with a fake)", () => {
    const fake = { getRandomValues: <T extends Uint8Array>(a: T): T => (a.fill(33), a) };
    expect(generatePassphrase(fake)).toBe("1111-1111-1111-1111-1111-1111");
  });
  it("passphrase: two generations differ", () => {
    expect(generatePassphrase(webcrypto)).not.toBe(generatePassphrase(webcrypto));
  });
  it("passphrase: typed passphrases need >= 10 characters (trimmed)", () => {
    expect(MIN_PASSPHRASE_LENGTH).toBe(10);
    expect(isAcceptablePassphrase("123456789")).toBe(false);
    expect(isAcceptablePassphrase("         x")).toBe(false);
    expect(isAcceptablePassphrase("1234567890")).toBe(true);
    expect(isAcceptablePassphrase("סיסמה ארוכה")).toBe(true);
  });
});
