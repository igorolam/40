/**
 * Optional 4-digit PIN (ADR-003, G4-3): a casual privacy screen, NOT encryption. Stored as
 * `pin1:<base64 salt16>:<base64 SHA-256(salt ‖ pin)>`; Web Crypto is injected (core stays browser-free).
 */
import { decodeBase64, encodeBase64, utf8Encode } from "./base64.ts";

export interface PinCrypto {
  getRandomValues<T extends Uint8Array>(array: T): T;
  readonly subtle: { digest(algorithm: "SHA-256", data: Uint8Array<ArrayBuffer>): Promise<ArrayBuffer> };
}

const PIN = /^[0-9]{4}$/;
export const isValidPin = (pin: string): boolean => PIN.test(pin);

async function digest(salt: Uint8Array<ArrayBuffer>, pin: string, c: PinCrypto): Promise<Uint8Array> {
  const p = utf8Encode(pin);
  const data = new Uint8Array(salt.length + p.length);
  data.set(salt);
  data.set(p, salt.length);
  return new Uint8Array(await c.subtle.digest("SHA-256", data));
}

export async function hashPin(pin: string, c: PinCrypto): Promise<string> {
  if (!isValidPin(pin)) throw new Error("pin: exactly 4 digits required");
  const salt = c.getRandomValues(new Uint8Array(16));
  return `pin1:${encodeBase64(salt)}:${encodeBase64(await digest(salt, pin, c))}`;
}

export async function verifyPin(pin: string, stored: string, c: PinCrypto): Promise<boolean> {
  if (!isValidPin(pin)) return false;
  const parts = stored.split(":");
  if (parts.length !== 3 || parts[0] !== "pin1") return false;
  let salt: Uint8Array<ArrayBuffer>;
  let expected: Uint8Array;
  try {
    salt = decodeBase64(parts[1]!);
    expected = decodeBase64(parts[2]!);
  } catch {
    return false;
  }
  if (salt.length !== 16 || expected.length !== 32) return false;
  const actual = await digest(salt, pin, c);
  let diff = 0;
  for (let i = 0; i < 32; i++) diff |= actual[i]! ^ expected[i]!;
  return diff === 0;
}
