import { describe, expect, it } from "vitest";
import { isForeignRequest } from "./netWatch.ts";

const O = "https://app.example.invalid";
describe("best-effort network check (G4-1)", () => {
  it.each([
    [`${O}/assets/a.js`, false],
    [`${O}/`, false],
    ["blob:https://app.example.invalid/1234", false],
    ["data:image/png;base64,AAAA", false],
    ["https://cdn.example.com/x.js", true],
    ["http://app.example.invalid/x", true], // other scheme = other origin
    ["https://app.example.invalid:8443/x", true],
    ["https://example.com/pixel.gif", true],
    ["not a url", false],
  ])("isForeignRequest(%s) = %s", (url, foreign) => {
    expect(isForeignRequest(url, O)).toBe(foreign);
  });
});
