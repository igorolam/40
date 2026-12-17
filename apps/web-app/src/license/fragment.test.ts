import { describe, expect, it, vi } from "vitest";
import { captureLicenseFragment } from "./fragment.ts";

const SAMPLE_FRAGMENT_VALUE = "eyJhIjoxfQ.c2ln";
function loc(hash: string, search = "") {
  const replaceState = vi.fn();
  return { location: { hash, pathname: "/app/", search }, history: { state: { s: 1 }, replaceState }, replaceState };
}

describe("license fragment capture (G4-7, ADR-006)", () => {
  it("captures #license=<token> and strips the fragment with replaceState (path + query kept)", () => {
    const l = loc(`#license=${SAMPLE_FRAGMENT_VALUE}`, "?a=1");
    expect(captureLicenseFragment(l.location, l.history)).toBe(SAMPLE_FRAGMENT_VALUE);
    expect(l.replaceState).toHaveBeenCalledTimes(1);
    expect(l.replaceState).toHaveBeenCalledWith({ s: 1 }, "", "/app/?a=1");
  });
  it("a malformed #license= fragment is still stripped (never left in the URL) but yields no token", () => {
    const l = loc("#license=<script>");
    expect(captureLicenseFragment(l.location, l.history)).toBeNull();
    expect(l.replaceState).toHaveBeenCalledWith({ s: 1 }, "", "/app/");
  });
  it("?license= in the query string is ignored and left alone", () => {
    const l = loc("", `?license=${SAMPLE_FRAGMENT_VALUE}`);
    expect(captureLicenseFragment(l.location, l.history)).toBeNull();
    expect(l.replaceState).not.toHaveBeenCalled();
  });
  it("unrelated fragments are left alone", () => {
    const l = loc("#today");
    expect(captureLicenseFragment(l.location, l.history)).toBeNull();
    expect(l.replaceState).not.toHaveBeenCalled();
  });
});
