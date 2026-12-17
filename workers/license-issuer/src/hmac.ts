/** HMAC-SHA256 helpers on Web Crypto (Workers + Node). Verification is ALWAYS crypto.subtle.verify (constant-time). */
const enc = new TextEncoder();

export function hexToBytes(hex: string): Uint8Array | null {
  if (hex.length % 2 !== 0 || !/^[0-9a-f]*$/i.test(hex)) return null;
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

const bytesToHex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");

async function key(secret: string, usage: "sign" | "verify"): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [usage]);
}

export async function hmacSha256Hex(secret: string, data: string): Promise<string> {
  return bytesToHex(await crypto.subtle.sign("HMAC", await key(secret, "sign"), enc.encode(data)));
}

export async function verifyHmacSha256(secret: string, data: string, signature: Uint8Array): Promise<boolean> {
  return crypto.subtle.verify("HMAC", await key(secret, "verify"), signature as Uint8Array<ArrayBuffer>, enc.encode(data));
}

export async function sha256Hex(data: string): Promise<string> {
  return bytesToHex(await crypto.subtle.digest("SHA-256", enc.encode(data)));
}
