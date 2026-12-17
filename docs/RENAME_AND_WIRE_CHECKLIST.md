# Rename & Wire Checklist (G5-9 — manual, pre-launch)

Run these steps after the core software is built and BEFORE Ring 1. Each step lists the exact place to change and
how to verify. G5-9 is a **manual** gate: it passes only when the founder has completed and ticked every box below
on real infrastructure (real domains, real provider accounts, the real production key). Nothing here was done by
the M5 coding session (scope lock: no live provider keys, no real brand/domain, no production key material).

## 1. Brand rename
- [ ] `packages/core/src/brandConfig.ts`: replace `displayName.he` (`"יומן השקט"`) and `displayName.en` (`"Quiet Log"`), `supportEmail`. Every app, PDF and landing string reads these values (landing copy fills `{brand}` / `{email}` from brandConfig).
- [ ] Do **not** change the IndexedDB name `local-health-vault` (`packages/storage`) — it is brand-independent by design.
- [ ] Regenerate PWA icons (`apps/web-app/public/icons/`) and the landing favicon (`apps/landing/public/icons/icon-192.png`); manifest `name` / `short_name` derive from `brandConfig`.
- [ ] Landing: review `apps/landing/src/i18n/{he,en}.json` (SEO titles ≤ 60 / descriptions ≤ 155 are unit-tested), legal pages' entity name, and add Open Graph images if wanted (same-origin files only; CSP `img-src 'self'`).
- [ ] Verify: `grep -ri "quiet log\|יומן השקט" apps packages` returns only intended hits; `pnpm test:copy-audit` passes.

## 2. Origin freeze (BEFORE Ring 1)
IndexedDB data and PWA identity (`manifest.id`, `scope`) are bound to the origin. Changing the app domain after real users exist strands their data.
- [ ] Choose and register production domains for `apps/web-app` (`brandConfig.appOrigin`) and `apps/landing` (`brandConfig.landingOrigin`) — distinct origins (ADR-001/ADR-008).
- [ ] Set both origins in `brandConfig.ts`; confirm `manifest.id` and `scope` in `apps/web-app/vite.config.ts`.
- [ ] Worker: set `APP_ORIGIN` in `workers/license-issuer/wrangler.toml` `[env.production.vars]` to the frozen https app origin (the Worker refuses `example.invalid` / non-https origins in production with 503).
- [ ] If any real user data exists on a previous origin: ship a guided migration (old origin: export `.enc` → new origin: import), and keep the old origin serving the export screen until migration is complete.
- [ ] Verify: install the PWA on a real iPhone + Android from the frozen origin (M6).

## 3. Remove placeholder flags
- [ ] Set `brandConfig.isPlaceholder: false` and `brandConfig.pricing.isPlaceholder: false` (final price in `pricing.oneTimeUsd` / `oneTimeIls`; the landing hides the pre-launch price note when false).
- [ ] Production builds pass the guards **without** `ALLOW_PLACEHOLDER_BRAND`, **without** `ALLOW_EMPTY_PROD_KEYS` (needs §7 done first) and without `STAGING_EXTRA_LICENSE_KEYS`: `pnpm build` and `pnpm --filter @app/landing build`.
- [ ] The landing then emits `<link rel="canonical">` automatically (suppressed while the brand is a placeholder).
- [ ] Verify: `grep -r "example.invalid" apps/*/dist workers/*/dist` returns nothing; `pnpm test:bundle-scan` and `node --experimental-strip-types scripts/bundle-scan.ts apps/web-app/dist apps/landing/dist` report 0 findings.

## 4. Wire a real payment provider (Merchant of Record)
- [ ] Replace the stub in `workers/license-issuer/src/adapters/paddleStub.ts` or `lemonSqueezyStub.ts` with a real `PaymentWebhookAdapter`: `verifySignature(rawBody, headers, secret)` per the provider's CURRENT docs (raw body before JSON.parse, constant-time `crypto.subtle.verify`, replay window ≤ 5 min), `parsePurchaseEvent(payload)` → `{ eventId, tier, buyerEmail }` with Zod. The M5 session did not verify any provider's signature scheme.
- [ ] Contract tests using the provider's documented sample payloads (mirror `test/hmac.test.ts` + `test/idempotency.test.ts`).
- [ ] Set `PAYMENT_PROVIDER` in `[env.production.vars]`; add the webhook secret with `wrangler secret put WEBHOOK_SECRET --env production` (never in Git, never in `wrangler.toml`).
- [ ] Create the D1 databases, put their ids in `wrangler.toml` (`TODO-*-d1-id`), run `wrangler d1 migrations apply license-issuer-prod --env production --remote`, and validate the config with `wrangler deploy --dry-run --env production` (wrangler.toml is unverified against a live account).
- [ ] Build with the guard: `pnpm --filter @app/license-issuer build` (fails with `[mock-guard]` if mock code reaches the production bundle); deploy `dist/production/worker.js`.
- [ ] Decide checkout flow: keep `checkoutMode: 'license_only'` or switch to `'external_checkout'` and add the provider checkout link to the landing (outbound link only; no provider scripts on our origins).
- [ ] Verify: G5-5 suite green; a provider test-mode purchase creates exactly one `processed_events` row; a replayed webhook returns 200 without a second email.

## 5. Wire a real delivery adapter
- [ ] Replace `src/adapters/unwiredDelivery.ts` with a transactional email `LicenseDeliveryAdapter.deliver({ buyerEmail, activationUrl, token, tier })`; the email key via `wrangler secret put`.
- [ ] Email link format: `https://<frozen-app-origin>/#license=<token>` (fragment only — built by the Worker from `APP_ORIGIN`).
- [ ] Never log the email or token (the PII test `test/pii.test.ts` must stay green; extend it to the real adapter's error paths).
- [ ] Add provider name and retention terms to the Privacy Policy (`apps/landing/src/i18n/*.json` → `legal.privacy`), then legal review removes the "Draft" banner.

## 6. Optional Google Drive sync
- [ ] Create OAuth Client ID restricted to the frozen app origin; scope `drive.appdata` only.
- [ ] Re-verify Google Identity Services CSP needs (`script-src`, `frame-src`, `connect-src`) against current official docs; add a separate CSP variant only for builds with `enableDriveSync: true`.
- [ ] Run `googleDriveAppData` transport against real Drive in a staging build; data is uploaded only as `.enc`.
- [ ] Update privacy proof page and Privacy Policy before enabling.

## 7. Production Key Ceremony (Ed25519, `prod-k1`)
A production private key must never exist inside an AI agent container, a chat transcript, CI logs or Git. The
founder runs this ceremony on a trusted, up-to-date personal machine (ideally offline), in a fresh clone.
- [ ] **Generate** (outside the repo): `node --experimental-strip-types scripts/keygen.ts --kid prod-k1 --out ~/license-keys` — writes `~/license-keys/prod-k1.ed25519.private.key` (mode 0600, refuses to write inside the repo or overwrite) and prints the public snippet plus the exact next commands. `dev-`, `e2e-` and `test-` kids are refused for production.
- [ ] **Worker secret**: run the printed command, i.e. pipe the `secretKeyB64` field into `npx wrangler secret put LICENSE_SIGNING_KEY --env production` (stdin piping avoids shell history; the exact wrangler stdin behaviour is unverified by the agent — if it prompts instead, paste at the hidden prompt). Set `LICENSE_KID = "prod-k1"` in `[env.production.vars]`.
- [ ] **Offline backup**: copy the key file to two separate encrypted locations (e.g. password manager + hardware-encrypted drive). Then delete any other plaintext copy.
- [ ] **Commit ONLY the public key**: add the printed line to `BUNDLED_PUBLIC_KEYS` in `packages/core/src/licenseVerify.ts` (`"prod-k1": "<44-char base64>"`). The production build guard then passes without `ALLOW_EMPTY_PROD_KEYS`; it still refuses `dev-`/`e2e-`/`test-` kids, the dev-k1 key and malformed keys.
- [ ] **Smoke test**: `LICENSE_SIGNING_KEY_FILE=~/license-keys/prod-k1.ed25519.private.key node --experimental-strip-types scripts/issue-license.ts --tier open_door --app-origin https://<frozen-app-origin>` → open the printed link in the production app → License active. (Open Door keys are minted the same way, offline, by the founder.)
- [ ] Verify: `gitleaks git` + `gitleaks dir` clean; `git grep -n "secretKeyB64"` shows only code, never a value.
- [ ] **Rotation**: generate `prod-k2` the same way, add its public key to `BUNDLED_PUBLIC_KEYS` (keep `prod-k1`), ship the app update, then switch the Worker secret + `LICENSE_KID` to `prod-k2`. Never remove an old `kid` while issued tokens still rely on it.
- [ ] **Compromise response**: remove the compromised `kid` from `BUNDLED_PUBLIC_KEYS` in a new release (invalidates its tokens), rotate the Worker secret, re-issue tokens to affected buyers under the new `kid`.
