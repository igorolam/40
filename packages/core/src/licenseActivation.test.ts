import { describe, expect, it } from "vitest";
import { activateLicense } from "./licenseActivation.ts";
import { DEV_PUBLIC_KEYS } from "./devLicenseKeys.ts";
import { DEV_LICENSE_TOKENS, tamperToken } from "./testing/licenseFixtures.ts";
import type { CivilDate } from "./civilDate.ts";
import type { UserProfile } from "./schema.ts";

const base: UserProfile = {
  id: "singleton",
  locale: "en",
  trackedSymptomIds: [],
  doctorQuestions: [],
  isOnHrt: false,
  trialStartedAt: "2026-11-01" as CivilDate,
  lastSeenAt: "2026-12-17T09:00:00.000Z",
  licenseStatus: "trial_expired",
};

describe("license: activation (G4-7)", () => {
  it.each([
    ["paid", DEV_LICENSE_TOKENS.paid, "licensed_paid"],
    ["openDoor", DEV_LICENSE_TOKENS.openDoor, "licensed_open_door"],
  ] as const)("license: valid %s token -> token + licensed status persisted on the profile", (_, token, status) => {
    const r = activateLicense(base, `  ${token}\n`, DEV_PUBLIC_KEYS);
    expect(r).toEqual({ ok: true, tier: status === "licensed_paid" ? "paid" : "open_door", profile: { ...base, licenseToken: token, licenseStatus: status } });
  });
  it("license: does not mutate the input profile", () => {
    const copy = JSON.parse(JSON.stringify(base)) as UserProfile;
    activateLicense(base, DEV_LICENSE_TOKENS.paid, DEV_PUBLIC_KEYS);
    expect(base).toEqual(copy);
  });
  it.each([
    ["tampered", tamperToken(DEV_LICENSE_TOKENS.paid), "bad_signature"],
    ["unknown kid", DEV_LICENSE_TOKENS.unknownKid, "unknown_kid"],
    ["garbage", "not a token", "malformed"],
    ["empty", "   ", "malformed"],
  ] as const)("license: %s token rejected, profile unchanged", (_, token, reason) => {
    expect(activateLicense(base, token, DEV_PUBLIC_KEYS)).toEqual({ ok: false, reason });
  });
  it("license: a pasted full activation link is accepted (fragment form)", () => {
    const r = activateLicense(base, `https://app.example.invalid/#license=${DEV_LICENSE_TOKENS.openDoor}`, DEV_PUBLIC_KEYS);
    expect(r).toMatchObject({ ok: true, tier: "open_door" });
  });
  it("license: a pasted link with a malformed fragment is rejected", () => {
    expect(activateLicense(base, "https://app.example.invalid/#license=<script>", DEV_PUBLIC_KEYS)).toEqual({ ok: false, reason: "malformed" });
  });
  it("license: a pasted query-string link is NOT accepted (fragment only, ADR-006)", () => {
    expect(activateLicense(base, `https://app.example.invalid/?license=${DEV_LICENSE_TOKENS.paid}`, DEV_PUBLIC_KEYS)).toEqual({ ok: false, reason: "malformed" });
  });
});
