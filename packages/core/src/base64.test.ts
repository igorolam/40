import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { decodeBase64, decodeBase64Url, encodeBase64, encodeBase64Url, utf8Decode, utf8Encode } from "./base64.ts";

const bytes = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));

describe("base64 (RFC 4648 vectors, strict decoding)", () => {
  const vectors: Array<[string, string, string]> = [
    ["", "", ""], ["f", "Zg==", "Zg"], ["fo", "Zm8=", "Zm8"], ["foo", "Zm9v", "Zm9v"],
    ["foob", "Zm9vYg==", "Zm9vYg"], ["fooba", "Zm9vYmE=", "Zm9vYmE"], ["foobar", "Zm9vYmFy", "Zm9vYmFy"],
  ];
  it.each(vectors)("%j <-> %s / %s", (raw, b64, b64u) => {
    expect(encodeBase64(bytes(raw))).toBe(b64);
    expect(encodeBase64Url(bytes(raw))).toBe(b64u);
    expect(decodeBase64(b64)).toEqual(bytes(raw));
    expect(decodeBase64Url(b64u)).toEqual(bytes(raw));
  });
  it("url alphabet uses - and _", () => {
    const b = Uint8Array.of(0xfb, 0xff, 0xbf);
    expect(encodeBase64(b)).toBe("+/+/");
    expect(encodeBase64Url(b)).toBe("-_-_");
    expect(decodeBase64Url("-_-_")).toEqual(b);
  });
  it.each(["Zg=", "Zg", "Z===", "Zm9v=", "Zh==", "Zm9=", "Zm 9v", "Zm9v\n", "-_-_", "Zg==Zg==", "=Zg="])("strict base64 rejects %j", (s) => {
    expect(() => decodeBase64(s)).toThrow(RangeError);
  });
  it.each(["Zg==", "Zh", "Zm9", "+/+/", "Z", "Zm9v Y"])("strict base64url rejects %j", (s) => {
    expect(() => decodeBase64Url(s)).toThrow(RangeError);
  });
  it("property: round-trips arbitrary bytes", () => {
    fc.assert(
      fc.property(fc.uint8Array({ maxLength: 300 }), (b) => {
        expect(decodeBase64(encodeBase64(b))).toEqual(b);
        expect(decodeBase64Url(encodeBase64Url(b))).toEqual(b);
      }),
    );
  });
  it("utf8 round trip and fatal decoding", () => {
    expect(utf8Decode(utf8Encode("שלום 👩‍👩‍👧‍👦"))).toBe("שלום 👩‍👩‍👧‍👦");
    expect(() => utf8Decode(Uint8Array.of(0xff))).toThrow();
  });
});
