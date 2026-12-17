# Rename & Wire Checklist

Run these steps after the core software is built. Each step lists the exact place to change and how to verify.

## 1. Brand rename
- [ ] `packages/core/src/brandConfig.ts`: replace `displayName.he` (`"יומן השקט"`) and `displayName.en` (`"Quiet Log"`), titles, PDF header text, `supportEmail`.
- [ ] Do **not** change the IndexedDB name `local-health-vault` (`packages/storage`) — it is brand-independent by design.
- [ ] Regenerate PWA icons and manifest `name` / `short_name` (derived from `brandConfig`).
- [ ] Landing: SEO meta, Open Graph images, legal pages' entity name.
- [ ] Verify: `grep -ri "quiet log\|יומן השקט" apps packages` returns only intended hits; copy-audit test passes.

## 2. Origin freeze (BEFORE Ring 1)
IndexedDB data and PWA identity (`manifest.id`, `scope`) are bound to the origin. Changing the app domain after real users exist strands their data.
- [ ] Choose and register production domains for `apps/web-app` and `apps/landing` (distinct origins).
- [ ] Set origins in `brandConfig.ts`; set `manifest.id` and `scope` explicitly.
- [ ] If any real user data exists on a previous origin: ship a guided migration (old origin: export `.enc` → new origin: import), and keep the old origin serving the export screen until migration is complete.
- [ ] Verify: install PWA on real iPhone + Android from the frozen origin.

## 3. Remove placeholder flag
- [ ] Set `isPlaceholder: false`.
- [ ] Production build passes the placeholder guard **without** `ALLOW_PLACEHOLDER_BRAND`.
- [ ] Verify: `grep -r "example.invalid" apps/*/dist workers/*/dist` returns nothing.

## 4. Wire a real payment provider
- [ ] Implement `PaymentWebhookAdapter` for the chosen provider: `verifySignature(rawBody, headers, secret)` per the provider's current docs (raw body, constant-time compare, timestamp tolerance ≤ 5 min), `parsePurchaseEvent(payload)` → `{ eventId, tier, amount, currency, buyerEmail }`.
- [ ] Add provider webhook secret via `wrangler secret put` (never in Git, never in `wrangler.toml`).
- [ ] Contract tests using the provider's documented sample payloads.
- [ ] Set landing `checkoutMode` to `'external_checkout'`.
- [ ] Verify: mock adapter refused in production (G5-5).

## 5. Wire a real delivery adapter
- [ ] Implement `LicenseDeliveryAdapter.deliver(buyerEmail, token, tier)` with a transactional email provider.
- [ ] Email link format: `https://<frozen-app-origin>/#license=<token>` (fragment only).
- [ ] Confirm no email/token logging (G5-7).
- [ ] Add provider and retention terms to the Privacy Policy.

## 6. Optional Google Drive sync
- [ ] Create OAuth Client ID restricted to the frozen app origin; scope `drive.appdata` only.
- [ ] Re-verify Google Identity Services CSP needs (`script-src`, `frame-src`, `connect-src`) against current official docs; add a separate CSP variant only for builds with `enableDriveSync: true`.
- [ ] Run `googleDriveAppData` transport against real Drive in a staging build; data is uploaded only as `.enc`.
- [ ] Update privacy proof page and Privacy Policy before enabling.

## 7. Ed25519 key management
- [ ] Generate production key pair offline; assign `kid` (e.g., `k1`).
- [ ] Private key: Worker secret + encrypted offline backup in two separate locations (e.g., password manager + hardware-encrypted drive). Never in Git, never in `.env` committed files.
- [ ] Public key: add to `PUBLIC_KEYS` in `packages/core` under its `kid`.
- [ ] Rotation: generate `k2`, add public key to `PUBLIC_KEYS` (keep `k1`), ship app update, then switch Worker and CLI signing to `k2`. Never remove an old `kid` while issued tokens still rely on it.
- [ ] Compromise response: remove compromised `kid` from `PUBLIC_KEYS` in a new release (invalidates its tokens), re-issue tokens to affected buyers under the new `kid`.
