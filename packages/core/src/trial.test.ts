import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { civilDateFromLocal } from "./civilDate.ts";
import type { ExportProfile } from "./schema.ts";
import { UserProfileSchema } from "./schema.ts";
import { cd, makeProfile } from "./testing/fixtures.ts";
import { mergeProfileOnRestore, nextLastSeenAt, resolveLicenseStatus, TRIAL_DAYS, trialElapsedDays } from "./trial.ts";

const local = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h);
const iso = (y: number, m: number, d: number, h = 12) => local(y, m, d, h).toISOString();
const strip = (p: ReturnType<typeof makeProfile>): ExportProfile => {
  const { pinHash: _p, licenseToken: _l, ...rest } = p;
  return rest;
};
const VALID = "VALID_TOKEN";
const isValid = (t: string) => t === VALID;

describe("trial: monotonic clock & 14-day window (ADR-006, G1-15)", () => {
  it("trial: constants", () => expect(TRIAL_DAYS).toBe(14));
  it("trial: lastSeenAt only moves forward", () => {
    expect(nextLastSeenAt(undefined, local(2026, 12, 5))).toBe(iso(2026, 12, 5));
    expect(nextLastSeenAt(iso(2026, 12, 10), local(2026, 12, 5))).toBe(iso(2026, 12, 10));
    expect(nextLastSeenAt(iso(2026, 12, 10), local(2026, 12, 11))).toBe(iso(2026, 12, 11));
    expect(nextLastSeenAt("garbage", local(2026, 12, 11))).toBe(iso(2026, 12, 11));
  });
  it("trial: elapsed days from max(now, lastSeenAt) in local civil days", () => {
    expect(trialElapsedDays(cd("2026-12-01"), iso(2026, 12, 1), local(2026, 12, 1))).toBe(0);
    expect(trialElapsedDays(cd("2026-12-01"), iso(2026, 12, 1), local(2026, 12, 14, 23))).toBe(13);
    expect(trialElapsedDays(cd("2026-12-01"), iso(2026, 12, 1), local(2026, 12, 15, 0))).toBe(14);
  });
  it("trial: clock moved back does not reduce elapsed days", () => {
    expect(trialElapsedDays(cd("2026-12-01"), iso(2026, 12, 20), local(2026, 12, 2))).toBe(19);
    expect(trialElapsedDays(cd("2026-12-01"), iso(2026, 12, 20), local(2025, 1, 1))).toBe(19);
  });
  it("trial: start in the future (clock skew) clamps to 0; invalid lastSeenAt falls back to now", () => {
    expect(trialElapsedDays(cd("2026-12-10"), iso(2026, 12, 1), local(2026, 12, 1))).toBe(0);
    expect(trialElapsedDays(cd("2026-12-01"), "not-a-date", local(2026, 12, 3))).toBe(2);
  });
  it("trial property: rolling the clock back never decreases elapsed days", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 400 }), fc.integer({ min: 0, max: 400 }), (seenOffset, back) => {
        const seen = local(2026, 1, 1 + seenOffset);
        const now = local(2026, 1, 1 + seenOffset - back);
        const a = trialElapsedDays(cd("2026-01-01"), seen.toISOString(), seen);
        const b = trialElapsedDays(cd("2026-01-01"), seen.toISOString(), now);
        expect(b).toBe(a);
      }),
      { numRuns: 300 },
    );
  });
  it("trial: status resolution (license wins; day 14 expired)", () => {
    const p = makeProfile({ trialStartedAt: cd("2026-12-01"), lastSeenAt: iso(2026, 12, 1), licenseStatus: "trial" });
    expect(resolveLicenseStatus(p, local(2026, 12, 14), isValid)).toBe("trial");
    expect(resolveLicenseStatus(p, local(2026, 12, 15), isValid)).toBe("trial_expired");
    expect(resolveLicenseStatus({ ...p, lastSeenAt: iso(2026, 12, 20) }, local(2026, 12, 2), isValid)).toBe("trial_expired");
    expect(resolveLicenseStatus({ ...p, licenseStatus: "licensed_paid", licenseToken: VALID }, local(2027, 6, 1), isValid)).toBe("licensed_paid");
    expect(resolveLicenseStatus({ ...p, licenseStatus: "licensed_open_door", licenseToken: VALID }, local(2027, 6, 1), isValid)).toBe("licensed_open_door");
    expect(resolveLicenseStatus({ ...p, licenseStatus: "licensed_paid", licenseToken: "forged" }, local(2027, 6, 1), isValid)).toBe("trial_expired");
    expect(resolveLicenseStatus({ ...p, licenseStatus: "licensed_paid" }, local(2026, 12, 2), isValid)).toBe("trial");
    expect(resolveLicenseStatus({ ...p, licenseStatus: "trial", licenseToken: VALID }, local(2027, 6, 1), isValid)).toBe("trial_expired");
  });
});

describe("trial: restore merge keeps earliest trialStartedAt and active valid license (M1-D4)", () => {
  const now = local(2026, 12, 17);
  it("trial: restore keeps earliest trialStartedAt (imported earlier)", () => {
    const existing = makeProfile({ trialStartedAt: cd("2026-12-15"), lastSeenAt: iso(2026, 12, 16) });
    const imported = strip(makeProfile({ trialStartedAt: cd("2026-11-01"), lastSeenAt: iso(2026, 11, 20), locale: "en" }));
    const m = mergeProfileOnRestore(existing, imported, now, isValid);
    expect(m.trialStartedAt).toBe("2026-11-01");
    expect(m.locale).toBe("en");
    expect(m.lastSeenAt).toBe(now.toISOString());
    expect(m.licenseStatus).toBe("trial_expired");
    expect(UserProfileSchema.safeParse(m).success).toBe(true);
  });
  it("trial: restore keeps earliest trialStartedAt (existing earlier) and max lastSeenAt", () => {
    const existing = makeProfile({ trialStartedAt: cd("2026-10-01"), lastSeenAt: iso(2026, 12, 30) });
    const imported = strip(makeProfile({ trialStartedAt: cd("2026-12-10"), lastSeenAt: iso(2026, 12, 11) }));
    const m = mergeProfileOnRestore(existing, imported, now, isValid);
    expect(m.trialStartedAt).toBe("2026-10-01");
    expect(m.lastSeenAt).toBe(iso(2026, 12, 30));
  });
  it("trial: imported lastSeenAt newer than now and existing is kept", () => {
    const existing = makeProfile({ lastSeenAt: iso(2026, 12, 1) });
    const imported = strip(makeProfile({ lastSeenAt: iso(2027, 1, 5) }));
    expect(mergeProfileOnRestore(existing, imported, now, isValid).lastSeenAt).toBe(iso(2027, 1, 5));
  });
  it("trial: active valid license and device PIN are preserved; imported licensed claim without token is not trusted", () => {
    const existing = makeProfile({ licenseStatus: "licensed_paid", licenseToken: VALID, pinHash: "device-pin" });
    const imported = strip(makeProfile({ licenseStatus: "trial", trialStartedAt: cd("2026-01-01") }));
    const m = mergeProfileOnRestore(existing, imported, now, isValid);
    expect(m).toMatchObject({ licenseStatus: "licensed_paid", licenseToken: VALID, pinHash: "device-pin", trialStartedAt: "2026-01-01" });

    const fresh = mergeProfileOnRestore(null, strip(makeProfile({ licenseStatus: "licensed_paid", trialStartedAt: cd("2026-12-10"), lastSeenAt: iso(2026, 12, 10) })), now, isValid);
    expect(fresh.licenseStatus).toBe("trial");
    expect(fresh).not.toHaveProperty("licenseToken");
    expect(fresh).not.toHaveProperty("pinHash");
  });
  it("trial: invalid existing token is dropped, status recomputed", () => {
    const existing = makeProfile({ licenseStatus: "licensed_paid", licenseToken: "forged", trialStartedAt: cd("2026-12-10") });
    const m = mergeProfileOnRestore(existing, strip(makeProfile({ trialStartedAt: cd("2026-12-12") })), now, isValid);
    expect(m.licenseStatus).toBe("trial");
    expect(m).not.toHaveProperty("licenseToken");
  });
});
