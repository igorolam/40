# Software Design Document

Scope: local-first women's health & HRT tracking PWA, isolated landing site, offline license issuer.
Authoritative decisions: `docs/DECISIONS.md`. This document elaborates them; on conflict, the ADR wins.

## 1. Product summary
- **Audience:** women 18+ (core 32–45) with perimenopause, irregular cycles, PCOS, or HRT dose titration. Hebrew (RTL) and English (LTR) from day one.
- **Differentiators:**
  1. Real-world HRT protocol tracker (multi-product, exact rational doses, patch rotation, cyclical progestogen, immutable dose-change log).
  2. 60-second, 1-page A4 clinical PDF, client-side only.
  3. Verifiable privacy (no third-party origins, encrypted `.enc` backups).
  4. Fair pricing: 14-day trial without card, offline Ed25519 license; logging and exports free forever.

## 2. Monorepo layout (pnpm workspaces)

```
packages/
  core/          Pure TypeScript domain (zero browser/IndexedDB deps)
    src/brandConfig.ts      display names, origins, isPlaceholder
    src/schema.ts           Zod schemas, schemaVersion, migrations of payloads
    src/civilDate.ts        integer civil-day math
    src/rational.ts         exact rational dose arithmetic
    src/regimen.ts          event-sourced regimen derivation
    src/clinicalRules.ts    cited clinical constants (source metadata required)
    src/clinicalEngine.ts   windows, phase mapping, summaries (non-diagnostic)
    src/cryptoVault.ts      .enc envelope (Web Crypto, injected)
    src/licenseVerify.ts    Ed25519 verify (@noble/ed25519), kid rotation
    src/trial.ts            trial / lastSeenAt logic
    src/csv.ts              CSV export with formula-injection escaping
    src/i18n/he.json, en.json
  storage/       Dexie layer; DB name `local-health-vault`; additive migrations
apps/
  web-app/       Vite + React 19 + TS + Tailwind v4 + vite-plugin-pwa
  landing/       Marketing site; separate origin
workers/
  license-issuer/  Cloudflare Worker + D1
scripts/
  issue-license.ts  Offline token minting CLI (key from env, never committed)
```

`packages/core` accesses Web Crypto only through injected interfaces so it stays testable in Node.

## 3. Domain schema (`schemaVersion: 1`)

### 3.1 Primitives
```ts
type CivilDate = `${number}-${number}-${number}`; // 'YYYY-MM-DD', validated by Zod regex + calendar check
type Rational = { num: number; den: number };     // integers, den > 0, reduced
```
- `CivilDate` arithmetic uses an integer day number (days since a fixed epoch). Never `Date + 86_400_000`, never `toISOString().slice(0,10)`.
- The local civil date for "today" comes from `Intl.DateTimeFormat` / local `Date` getters at the moment of action.

### 3.2 DoseSnapshot & DoseChangeEvent (source of truth)
```ts
type DoseSnapshot = {
  doseNumerator: number;      // integer
  doseDenominator: number;    // integer > 0   (1.5 pumps = 3/2; 1/8 tube = 1/8)
  doseUnit: 'pump' | 'patch_mcg_24h' | 'sachet' | 'spray' | 'mg' | 'tube_fraction' | 'other';
  form: 'gel' | 'patch' | 'sachet' | 'spray' | 'tablet' | 'capsule' | 'cream' | 'pessary' | 'ring' | 'ius' | 'other';
  route: 'transdermal' | 'oral' | 'vaginal' | 'other';
  scheduleType: 'daily' | 'twice_weekly' | 'cyclical' | 'continuous' | 'as_needed' | 'other';
};

type DoseChangeEvent = {
  id: string;
  regimenItemId: string;
  effectiveDate: CivilDate;
  changeType: 'initiated' | 'dose_changed' | 'form_changed' | 'stopped';
  snapshot?: DoseSnapshot;        // absent only for 'stopped'
  correctsEventId?: string;       // this event replaces a mistaken one
  voidsEventId?: string;          // this event cancels a mistaken one
  note?: string;
  createdAt: string;              // ISO timestamp, audit only
};
```
- Append-only. Never updated or deleted.
- Current regimen state = fold over non-voided events ordered by `effectiveDate`, then `createdAt`. A `correctsEventId` event replaces the target in the fold.
- Snapshots are structured; display strings are rendered at view time in the active locale.

### 3.3 HrtRegimenItem (metadata only; dose is derived)
```ts
type HrtRegimenItem = {
  id: string;
  category: 'estrogen' | 'progestogen' | 'testosterone' | 'supplement' | 'other';
  brandOrName: string;            // free text or preset; always editable
  patchDays?: [number, number];   // weekday indices for twice-weekly patches
  lastPatchSite?: PatchSite;      // 6-site rotation suggestion
  cyclicalStartDay?: number;
  cyclicalDurationDays?: number;
};
```

### 3.4 UserProfile (`id: 'singleton'`)
`locale`, `birthYear?`, `hasUterus?: boolean | 'unsure'`, `hormonalContraception?: string`, `lastMenstrualPeriod?: CivilDate`, `priorLabNotes?: string` (passive, zero interpretation), `trackedSymptomIds: string[]` (0..3), `otherMedsAndHistory?: string`, `doctorQuestions: string[]` (max 3), `isOnHrt: boolean`, `trialStartedAt: CivilDate`, `lastSeenAt: string`, `licenseStatus: 'trial' | 'trial_expired' | 'licensed_paid' | 'licensed_open_door'`, `licenseToken?`, `pinHash?`.

### 3.5 DailyCheckIn (PK `date: CivilDate`)
```ts
type DailyCheckIn = {
  date: CivilDate;
  symptoms: Record<string, 0 | 1 | 2 | 3>;
  nightWakingsCount?: number;     // "night leading into this date"
  wokeAround3am?: boolean;        // same night
  bleeding: { intensity: 'none' | 'spotting' | 'light' | 'medium' | 'heavy'; clots?: boolean; pain?: 0 | 1 | 2 | 3 };
  adherence: Array<{ regimenItemId: string; status: 'taken' | 'missed' | 'late' | 'patch_fell'; patchSiteUsed?: PatchSite }>;
  freeNote?: string;              // <= 280 grapheme clusters (Intl.Segmenter)
  updatedAt: string;
};
```
- `spotting` is distinct from menstrual bleeding in UI and PDF.
- All imports and inputs are validated with Zod `.strict()`.

## 4. Clinical engine boundaries (`clinicalEngine.ts`)
Non-diagnostic: outputs are factual labels over user-logged data. All constants come from `clinicalRules.ts`; each entry carries `{ sourceName, publishedAt, version, url, verificationStatus }`.

| Rule | Behavior |
|---|---|
| Initiation window | `daysSinceInitiation <= 180` → within; `>= 181` → beyond |
| Change window | `daysSinceLastChange <= 90` → within; `>= 91` → beyond |
| Clock reset | Only non-voided `estrogen` / `progestogen` events of type `initiated`, `dose_changed`, `form_changed`. Testosterone and supplements never reset. |
| Stop → restart | `stopped` followed by later `initiated` starts a fresh 180-day clock at restart date |
| `hasUterus === false` | Hide progestogen phase mapping and endometrial bleeding window notes |
| Hormonal contraception present | Neutral label; HRT unscheduled-bleeding window flags not applied |
| Cyclical progestogen `< 10 days/month` | Neutral label only: `"Logged cyclical progestogen duration: X days"` |
| Safety footer | Static: "Consult your clinician for any unexpected or concerning bleeding" |

Every user-facing clinical string is snapshot-tested and requires clinician + legal sign-off before Ring 2.

## 5. Screens
Bottom tabs (max 4): `Today | HRT | Doctor Report | Vault`. Onboarding is a flow, not a tab.

1. **Onboarding** (< 30 s, skippable): locale, 18+ confirmation, non-diagnostic disclaimer, optional profile fields, 0–3 tracked symptoms, "not on HRT yet" gentle mode, install-first hint on iOS (storage isolation).
2. **Today — 5-second check-in:** ≤ 5 taps for a typical entry; auto-save (debounced ≤ 200 ms, flushed on `visibilitychange`/`pagehide`); refreshes on midnight rollover; no streaks, no red badges.
3. **HRT regimen manager & dose-change wizard:** quick-pick presets + free text; rational dose steppers (0.5 pump increments, tube fractions); appends `DoseChangeEvent`; correction/void flow for typos; hidden in gentle mode.
4. **Doctor Report:** top-3 symptoms baseline vs current with `n`; current regimen; dose timeline; bleeding table with window labels; weekly night-wakings average; adherence % with missed / patch-fell counts; meds/history; up to 3 questions; disclaimer + safety footer. Gated after trial for *new* PDF generation only.
5. **Vault & Licensing:** export JSON/CSV/`.enc` (always free), restore `.enc`, best-effort network counter, airplane-mode guide, `persist()` status, optional PIN (labeled not-encryption), license activation, IndexedDB not-encrypted-at-rest notice.

## 6. Storage (`packages/storage`, ADR-002)
- Dexie DB `local-health-vault`; tables `profile`, `regimenItems`, `doseEvents`, `checkIns`, `meta`.
- Migrations additive only. Removing/renaming fields happens in a later "contract" release after all clients are past the "expand" release.
- `VersionError` → recovery screen offering reload and `.enc` export of whatever is readable.
- `versionchange` → close DB and prompt reload in other tabs.
- `QuotaExceededError` → calm message + export suggestion; no data loss of already-committed records.
- IndexedDB is **not** encrypted at rest (stated in Vault UI).

## 7. `.enc` envelope (ADR-003)
```json
{ "magic": "QLV1", "version": 1, "kdf": "PBKDF2-SHA256", "iterations": 600000,
  "saltB64": "...", "ivB64": "...", "ciphertextB64": "..." }
```
- Salt 16 random bytes, IV 12 random bytes, fresh per export.
- AAD = canonical serialization of every header field except `ciphertextB64`. Any header change fails GCM authentication.
- Restore pipeline: parse header → reject unknown magic/version → enforce iteration bounds → derive key → decrypt → size ≤ 10 MB → Zod `.strict()` → schema migration → single Dexie transaction replace. Failure at any step leaves the DB untouched.
- `pinHash` and `licenseToken` are excluded from every export format.

## 8. Licensing & trial (ADR-006)
- Token = `base64url(canonicalPayload) + "." + base64url(signature)`; payload keys sorted, UTF-8.
- `PUBLIC_KEYS: Record<kid, base64PublicKey>` bundled; unknown `kid` → rejected.
- Activation via `#license=<token>` only; stripped with `history.replaceState` before any other processing that could log the URL.
- Not revocable offline (documented on landing FAQ and refund policy).
- Trial: `trialStartedAt` + monotonic `lastSeenAt = max(lastSeenAt, now)`; elapsed days computed from `max(now, lastSeenAt)`.

## 9. License issuer Worker
- Request flow (M5, `workers/license-issuer/src/worker.ts`): body ≤ 64 KiB → read `rawBody` → `adapter.verifySignature(rawBody, headers, secret)` (constant-time `crypto.subtle.verify`, reject > 5 min old or > 60 s in the future → 401) → `JSON.parse` → `parsePurchaseEvent` (Zod; non-purchase events acknowledged 200 and ignored) → D1 `INSERT … ON CONFLICT(event_id_hash) DO NOTHING` (no change → identical `200 {"received":true}`, no second mint/delivery) → sign token (Worker secret `LICENSE_SIGNING_KEY`, `LICENSE_KID`) → `deliveryAdapter.deliver({ buyerEmail, activationUrl, token, tier })`; a delivery failure deletes the row and returns 502 so the provider's retry can deliver (M5-D4).
- D1 table `processed_events(event_id_hash TEXT PRIMARY KEY, tier TEXT NOT NULL, created_at TEXT NOT NULL)` (`migrations/0001_processed_events.sql`). `event_id_hash` = SHA-256 hex of `provider + ":" + eventId` — the provider id itself is not stored. **`buyerEmail` is NEVER persisted** (not in D1, not in logs); it is passed to `LicenseDeliveryAdapter.deliver()` in memory only. Invoice/tax records stay with the Merchant of Record. (FD-6)
- Logging (`src/log.ts`): one JSON line per request with only `evt`, `outcome`, `status`, `provider`, `tier` and an 8-hex prefix of `event_id_hash`. Never email, token, provider event id, raw payload or adapter error messages.
- Retention: `processed_events` rows kept for idempotency for a period to be set with legal counsel (placeholder: 24 months), then deleted. Open questions are listed in `DECISIONS.md` (FD-6) and must be resolved before Ring 2.
- Mock adapters: excluded from the production bundle (`scripts/build.ts` fails with `[mock-guard]` if mock code is present) and refused at runtime when `ENVIRONMENT` resolves to production (fails closed: anything but `staging`/`development` is production; production also refuses placeholder/non-https `APP_ORIGIN` and `dev-`/`e2e-` kids → 503).

## 10. Security headers & CSP (ADR-001)
`apps/web-app` (all documents and `sw.js`):
```
Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; manifest-src 'self'; worker-src 'self'; object-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'self'
Referrer-Policy: no-referrer
X-Content-Type-Options: nosniff
Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()
Cache-Control: no-cache            (index.html, sw.js only)
```
- M0 spike outcome (verified, see `DECISIONS.md` "M0 evidence"): `'unsafe-inline'` (style-src) and `blob:` (connect-src) are NOT needed and are removed. Downloads use `<a download href=blob:>`; never `fetch()` a blob URL.
- Drive sync (flagged off) requires a separate, verified CSP variant before enabling.

## 11. STRIDE threat model

| Threat | Example | Mitigation |
|---|---|---|
| **S**poofing | Forged license token; forged webhook | Ed25519 + `kid`; HMAC constant-time verify + 5-min replay window; mock adapters blocked in prod |
| **T**ampering | Edited `.enc` header/ciphertext; altered import JSON | AES-GCM with AAD-bound header; Zod `.strict()`; atomic restore |
| **R**epudiation | Disputed purchase | D1 idempotent purchase record (no PII) |
| **I**nformation disclosure | Third-party scripts; token in logs/Referer; shoulder surfing; device theft | Zero third-party origins + CSP; fragment-only tokens + `no-referrer`; PIN blur (not encryption); `.enc` encryption; documented: IndexedDB not encrypted at rest |
| **D**enial of service | Huge `.enc` import; webhook flood | 10 MB cap; iteration bounds; Worker rate limiting (Cloudflare) |
| **E**levation of privilege | XSS via free text; CSV formula injection | No `dangerouslySetInnerHTML`/`innerHTML`; React text rendering; CSV escaping; CSP `script-src 'self'` |

Accepted risks: offline licenses are shareable and non-revocable; trial reset by clearing storage; 4-digit PIN brute-forceable.

## 12. Performance budgets
| Metric | Budget | Measured by |
|---|---|---|
| Initial gzipped JS (excl. lazy PDF/fonts) | ≤ 180 KB (baseline recorded in M0) | `size-limit` |
| LCP / TBT / CLS (mobile, median of 3) | ≤ 2.0 s / ≤ 150 ms / ≤ 0.05 | Lighthouse CI |
| 90-day PDF generation | < 1.5 s offline | Playwright timing |
| 500-day clinical summary | < 50 ms median | Vitest bench |
| Cross-origin requests during use | 0 | Playwright |

## 13. Internationalization
- `he` (RTL) and `en` (LTR); `<html lang dir>` switched per locale.
- `Intl.PluralRules` for Hebrew one/two/other; feminine Hebrew copy.
- Mixed tokens (`Oestrogel 1.5 pumps`, `mcg/24h`) wrapped in `<bdi dir="ltr">`; user free text uses `dir="auto"`.
- Fonts bundled locally (Hebrew + Latin subset); no CDN. **Heebo** (OFL): WOFF2 via `@fontsource/heebo` in the app; static TTF subset in `assets/fonts/heebo/` for the M3 PDF spike (FD-2).

## 14. Calm design tokens (FD-1)
| Token | Light | Warm Dark | Use |
|---|---|---|---|
| surface | `#FAF8F5` | `#171918` | page |
| surface-raised | `#F1EEE8` | `#202321` | cards |
| text | `#2B2E2C` | `#EBE7DF` | body |
| text-muted | `#5C625F` | `#B8B2A7` | secondary |
| accent (Calm Sage) | `#4F6D5D` | `#8FB09E` | text/links/focus |
| accent-strong (button bg) | `#3E584A` | `#8FB09E` | filled button (text `#FFFFFF` / `#171918`) |
| clay (Warm Clay text) | `#9E4A38` | `#D98C77` | gentle emphasis, never alarm |
| border-input | `#7A736A` | `#8A857B` | non-text UI ≥ 3:1 |
| border-decor | `#E2DDD3` | `#2E3230` | decorative only |
Normal-text pairs must be ≥ 4.5:1; asserted by `contrast.test.ts` and axe-core.

## 15. Hosting (FD-3)
Cloudflare Pages. `apps/web-app/public/_headers` is the single source of truth for CSP, `Referrer-Policy`, `X-Content-Type-Options`, `Permissions-Policy`, and `Cache-Control: no-cache` on `/` , `/index.html`, `/sw.js`, `/manifest.webmanifest`. E2E serves `dist` through a server that applies that same file, so tests exercise the real header set.
