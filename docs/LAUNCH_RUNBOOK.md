# Launch Runbook

No ring starts until every gate of the previous ring is recorded with evidence. Any stop condition halts promotion.

## Ring 0 — Canary (founder + internal devices)
**Entry:** M0–M5 gates passed.
**Audience:** founder and 2–3 trusted devices (at least one iPhone, one Android).
**Note:** if the production origin is not yet frozen, Ring 0 data must be treated as disposable or migrated via `.enc` export → import.
**Exit:**
- [ ] 7 consecutive days of daily use without data loss.
- [ ] `.enc` export → restore verified on each device.
- [ ] Rollback rehearsal completed (see §Rollback).

## Ring 1 — Clinician review & 8–10 interviews
**Entry:** Ring 0 exit; **production origin frozen** (`RENAME_AND_WIRE_CHECKLIST.md` §2).
**Activities:**
- [ ] 60-second PDF readability review with at least one clinician (gynecologist or menopause-trained GP).
- [ ] 8–10 user interviews (target segment), consented; notes stored without health identifiers.
- [ ] Copy and VOC updates fed back into `docs/VOICE_OF_CUSTOMER.md`.
**Exit:**
- [ ] Clinician feedback logged; clinical-string changes re-snapshotted.

## Ring 2 — Soft beta
**Entry (hard gates):**
- [ ] Clinician sign-off on every user-facing clinical string (ADR-005).
- [ ] Legal review: SaMD / medical-device software classification (Israel, and EU/US if marketed there).
- [ ] Legal review: Israeli Privacy Protection Law Amendment 13 obligations (health data = especially sensitive information) for landing, Worker, and support email.
- [ ] Clinical sources in `clinicalRules.ts` all `verificationStatus: "verified"`.
**Audience:** invited beta (open-door codes), small cohort.
**Stop conditions:** any confirmed data loss; any clinical-string complaint judged misleading by clinician; any cross-origin request found in web-app.

## Ring 3 — Controlled paid ads
**Entry (hard gates):**
- [ ] ADR-008 decided and implemented on `apps/landing` (none / cookieless UTM-only / consented).
- [ ] Ad copy reviewed against current Meta and Google health/medical advertising policies (check live policy text at review time).
- [ ] No ad pixel or tag on `apps/web-app` (bundle scan G5-8 re-run on release build).
- [ ] Legal/email checklist (below) complete.
- [ ] Stop-loss defined in writing before spend: daily budget cap, max CAC, max refund rate, kill switch owner.
**Stop-loss triggers (examples; founder sets numbers before launch):** CAC above cap for 3 consecutive days; refund rate above threshold; any ad-policy warning; any privacy complaint.

## Pre-launch legal & email checklist
- [ ] **18+** confirmation in onboarding and Terms.
- [ ] **Non-diagnostic disclaimer** in onboarding, UI, PDF footer, landing.
- [ ] **Privacy Policy**: local-first, what the landing and Worker process, retention, Amendment 13 alignment.
- [ ] **Terms of Use**, including offline license non-revocability.
- [ ] **30-day Refund Policy** (refund does not revoke offline license; stated plainly).
- [ ] Support mailbox live on the frozen domain; SPF/DKIM/DMARC configured.
- [ ] Transactional license-delivery email tested end-to-end with the real delivery adapter.
- [ ] Placeholder flag removed; `example.invalid` absent from all builds.

## Rollback (< 60 s)
**Preconditions (enforced by ADR-002):**
- Only additive (expand) DB migrations in the release being rolled back.
- `index.html` and `sw.js` served with `Cache-Control: no-cache`.

**Procedure:**
1. In the hosting dashboard/CLI, promote the previous immutable deployment to production (start timer).
2. Verify origin serves previous build hash: request `index.html` and confirm the build-id meta tag.
3. Stop timer; record duration (target < 60 s).
4. On a test device with the newer build installed: reload → confirm SW update and previous build active; confirm data intact (no `VersionError`).
5. If a `VersionError` appears, the release violated expand/contract: keep the recovery UI path, ship a forward fix instead of further rollback.

**Worker rollback:** redeploy previous Worker version; D1 schema changes must also be additive.
