/** Strict, dependency-free base64 / base64url and UTF-8 helpers (no Buffer/atob: core stays runtime-neutral). */
const STD = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const URL = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

function lookup(alphabet: string): Int16Array {
  const t = new Int16Array(128).fill(-1);
  for (let i = 0; i < 64; i++) t[alphabet.charCodeAt(i)] = i;
  return t;
}
const STD_LOOKUP = lookup(STD);
const URL_LOOKUP = lookup(URL);

function encode(bytes: Uint8Array, alphabet: string, pad: boolean): string {
  const out: string[] = [];
  let i = 0;
  for (; i + 2 < bytes.length; i += 3) {
    const n = (bytes[i]! << 16) | (bytes[i + 1]! << 8) | bytes[i + 2]!;
    out.push(alphabet[n >> 18]! + alphabet[(n >> 12) & 63]! + alphabet[(n >> 6) & 63]! + alphabet[n & 63]!);
  }
  const rest = bytes.length - i;
  if (rest === 1) {
    const n = bytes[i]! << 16;
    out.push(alphabet[n >> 18]! + alphabet[(n >> 12) & 63]! + (pad ? "==" : ""));
  } else if (rest === 2) {
    const n = (bytes[i]! << 16) | (bytes[i + 1]! << 8);
    out.push(alphabet[n >> 18]! + alphabet[(n >> 12) & 63]! + alphabet[(n >> 6) & 63]! + (pad ? "=" : ""));
  }
  return out.join("");
}

function decode(s: string, table: Int16Array, padded: boolean): Uint8Array<ArrayBuffer> {
  let body = s;
  if (padded) {
    if (s.length % 4 !== 0) throw new RangeError("base64: length not a multiple of 4");
    if (s.endsWith("==")) body = s.slice(0, -2);
    else if (s.endsWith("=")) body = s.slice(0, -1);
  }
  const rem = body.length % 4;
  if (rem === 1) throw new RangeError("base64: invalid length");
  const out = new Uint8Array(Math.floor((body.length * 3) / 4));
  let o = 0;
  let acc = 0;
  let bits = 0;
  for (let i = 0; i < body.length; i++) {
    const c = body.charCodeAt(i);
    const v = c < 128 ? table[c]! : -1;
    if (v < 0) throw new RangeError("base64: invalid character");
    acc = (acc << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[o++] = (acc >> bits) & 0xff;
    }
  }
  if ((acc & ((1 << bits) - 1)) !== 0) throw new RangeError("base64: non-canonical trailing bits");
  return out;
}

export const encodeBase64 = (b: Uint8Array): string => encode(b, STD, true);
export const encodeBase64Url = (b: Uint8Array): string => encode(b, URL, false);
export const decodeBase64 = (s: string): Uint8Array<ArrayBuffer> => decode(s, STD_LOOKUP, true);
export const decodeBase64Url = (s: string): Uint8Array<ArrayBuffer> => decode(s, URL_LOOKUP, false);

export const utf8Encode = (s: string): Uint8Array<ArrayBuffer> => new TextEncoder().encode(s);
/** Fatal decoding: malformed UTF-8 throws instead of producing U+FFFD. */
export const utf8Decode = (b: Uint8Array): string => new TextDecoder("utf-8", { fatal: true }).decode(b);
