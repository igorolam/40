import { describe, expect, it } from "vitest";
import { canonicalJson } from "./canonical.ts";

describe("canonicalJson", () => {
  it("sorts keys recursively, no whitespace", () => {
    expect(canonicalJson({ b: 1, a: { d: [3, { z: 1, y: 2 }], c: "x" } })).toBe('{"a":{"c":"x","d":[3,{"y":2,"z":1}]},"b":1}');
  });
  it("primitives", () => {
    expect(canonicalJson("é")).toBe('"é"');
    expect(canonicalJson(true)).toBe("true");
    expect(canonicalJson(null)).toBe("null");
    expect(canonicalJson(-0)).toBe("0");
  });
  it.each([[undefined], [Number.NaN], [Number.POSITIVE_INFINITY], [() => 1], [{ a: undefined }], [[undefined]], [BigInt(1)]])("rejects %p", (v) => {
    expect(() => canonicalJson(v)).toThrow(TypeError);
  });
});
