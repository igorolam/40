# Architecture Decision Records

Status legend: **Accepted** · **Draft** (pending a named spike/decision) · **Superseded**.
ADR text below is the founder-approved wording, recorded verbatim. Agent verification notes are kept separately at the end and never silently change an ADR.

---

## ADR-001 — Strict Origin & Privacy Isolation
**Status:** Accepted

Separate `apps/landing` and `apps/web-app` onto distinct origins. Zero analytics SDKs, ad pixels, telemetry, or external CDN fonts inside `apps/web-app`. Serve HTTP security headers via hosting `_headers`/`vercel.json` (never `<meta>` for `frame-ancestors`):

```
default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self' blob:; object-src 'none'; frame-ancestors 'none'; base-uri 'self';
```

(verify `blob:` necessity during M0 spike; enforce `0` cross-origin requests via Playwright). Use `vite-plugin-pwa` with `injectRegister: 'script'` (never `'inline'`) and apply CSP header to `sw.js`.

## ADR-002 — Local-First Storage & Expand/Contract Migrations
**Status:** Accepted

Keep `packages/core` 100% pure TypeScript (zero browser/IndexedDB deps). Isolate Dexie IndexedDB layer in `packages/storage` (unit-tested via `fake-indexeddb`, E2E-tested in real browser IndexedDB). Explicitly document that IndexedDB is NOT encrypted at-rest. All schema migrations must be strictly additive (Expand/Contract) to prevent Dexie `VersionError` during `< 60s` hosting rollbacks; add a graceful `VersionError` recovery UI. Serve `index.html` and `sw.js` with `Cache-Control: no-cache` so rollbacks propagate immediately on reload.

## ADR-003 — Cryptography, `.enc` Vault & PIN Honesty
**Status:** Accepted

Exported `.enc` backups use a versioned JSON/binary envelope `{ magic: "QLV1", version: 1, kdf: "PBKDF2-SHA256", iterations: 600000, saltB64, ivB64, ciphertextB64 }` with `AES-256-GCM` where the header metadata is bound as **AAD**. Restore is strictly atomic: decrypt -> check max size (`<= 10 MB`) -> validate with Zod `.strict()` -> commit to IndexedDB only after full validation passes. Explicitly state in ADR and UI that the optional 4-digit PIN is a casual visual privacy screen (shoulder-surfing lock), NOT cryptographic encryption. Exclude `pinHash` and `licenseToken` from all exports (JSON/CSV/`.enc`).

## ADR-004 — Client-Side A4 PDF Engine
**Status:** Accepted (founder, M3 Step 2 approval, 2026-12-17) — Candidate A. Evidence: `docs/spikes/M3_PDF_ENGINE_SPIKE.md` + `docs/spikes/m3-pdf-engine/`. Original draft text kept below; the accepted decision follows it.

Must run 100% client-side offline in `< 1.5s`, producing a measurable downloadable 1-page A4 PDF (`210mm x 297mm`) with clean Hebrew RTL + mixed LTR tokens (`<bdi dir="ltr">` / BiDi visual ordering) and bundled TTF/OTF subset fonts (verify `fontkit` TTF/OTF compatibility; do not assume WOFF2 support). M3 starts with a dedicated spike benchmarking `pdf-lib` + `fontkit` + `bidi-js` vs `@react-pdf/renderer` (with `@media print` kept as fallback only, since `window.print()` cannot be programmatically page-counted or timed without OS print dialog). Finalize ADR-004 after M3 visual + stress inspection.

**Accepted decision:**
1. **Engine:** `pdf-lib` 1.17.1 + `@pdf-lib/fontkit` 1.1.1 + `bidi-js` 1.1.0 (exact pins), loaded **only** by dynamic `import()` from the Doctor Report screen; Heebo static TTF subset (400/700) fetched same-origin from hashed assets. `@react-pdf/renderer` is rejected: its Yoga WASM needs `'wasm-unsafe-eval'` and `connect-src data:` (violates ADR-001) and its textkit misplaces RTL punctuation and draws LRI/PDI as glyphs.
2. **BiDi pipeline:** logical-order line breaking with the embedded font's metrics → per-line UAX#9 (`bidi-js`, base direction from locale, or first strong character for user free text) → mirror brackets in odd levels (`getMirroredCharactersMap(str, result.levels)`) → reverse segments (grapheme-safe: combining marks stay on their base letter) → strip bidi controls → draw. fontkit's automatic RTL glyph reversal is disabled through the **public** `PDFDocument.registerFontkit()` API by wrapping the fontkit object so `layout()` always runs with direction `'ltr'` ("visual order in, glyphs out").
3. **Isolation:** every Latin brand/unit/dose/date/`n=` token **and every numeric range** (`0–3`, `15–26`, `30–90`) is isolated as LTR — `LRI…PDI` (U+2066/U+2069) in the PDF and `<bdi dir="ltr">` in the HTML preview — so ranges never flip to `3–0` (M3-D7). User free text is isolated with `FSI…PDI` / `dir="auto"`.
4. **CSP:** **zero changes** to `apps/web-app/public/_headers`. No `fetch(blob:|data:)`; download via `<a download href=blob:>` (M0 rule). Workbox precache adds `ttf` so generation works offline after an offline reload.
5. **Budgets (M3-D6):** initial boot bundle (entry graph only, excluding the lazy PDF chunk and fonts) ≤ **180 kB** gzip; lazy PDF chunk (engine + bundled Heebo TTF subset) ≤ **600 kB** gzip. Generation < 1.5 s offline (Playwright). The PDF chunk and fonts are prefetched at idle when the Report tab opens.
6. **Accessibility trade-off (founder-approved):** the PDF text layer is visual-order and untagged — optimized for 60-second clinical printing; text extraction / screen-reader order may differ. The in-app **Report Preview** renders the exact same summary model as accessible semantic HTML (headings, real tables with header cells, lists, `<bdi>` isolation, `lang`/`dir`), and JSON/CSV export remains available (M4 Vault).
7. `window.print()` / `@media print` remains a non-gated fallback only.

## ADR-005 — Non-Diagnostic Clinical Guardrail & Regulatory Gate
**Status:** Accepted (clinical sources pending verification — see notes)

Strictly a personal factual log, never diagnostic or prescriptive. All clinical constants live in `packages/core/src/clinicalRules.ts` with source name, publication date, version, and URL (BMS May 2026 unscheduled bleeding & progestogens guidance; Australasian Menopause Society [AMS] 2025 Symptom Score Card 0–3 severity tiers [explicitly NOT Aging Males' Symptoms; use plain non-copyrighted severity labels]; NICE NG23 3-month review; Maccabi Health Services Aug 2026 menopause consultation guide). Every user-facing clinical string is locked by snapshot tests and requires **clinician sign-off + legal SaMD/Israeli Privacy Amendment 13 review before Ring 2**. Include a static general safety footer ("Consult your clinician for any unexpected or concerning bleeding").

## ADR-006 — Offline-First Licensing & Trial Trade-Offs
**Status:** Accepted

Use `@noble/ed25519` (audited, cross-browser including older iOS Safari). Canonical sorted-key UTF-8 payload: `{ v: 1, kid: "k1", tier: "paid" | "open_door", issuedAt: "YYYY-MM-DD" }`. Support key rotation via `PUBLIC_KEYS: Record<string, string>` keyed by `kid`. Pass activation tokens via URL fragment (`#license=`) ONLY — never query strings — and clear immediately with `history.replaceState`. Document explicitly that offline licenses cannot be remotely revoked (including after refund). Track `trialStartedAt` alongside a monotonic `lastSeenAt` so rolling the device clock backward cannot extend the 14-day trial; on `.enc` restore, keep the earliest `trialStartedAt` while preserving valid license status. Daily logging and all data exports remain permanently free after day 14.

## ADR-007 — Deferred Brand, Origin, Payment & Drive Abstraction
**Status:** Accepted

As specified in the deferred decisions (see `CLAUDE.md` and `docs/RENAME_AND_WIRE_CHECKLIST.md`), including production build guards against placeholders and mock adapters, and origin-freeze rule prior to Ring 1:
- Brand/domain centralized in `packages/core/src/brandConfig.ts` (`isPlaceholder: true`, RFC 2606 `example.invalid` origins); CI fails production builds containing `isPlaceholder: true` or `example.invalid` unless `ALLOW_PLACEHOLDER_BRAND=true` (staging/preview only).
- Origin is data identity: production origin frozen before Ring 1, or guided `.enc` export → import migration.
- `PaymentWebhookAdapter` (`verifySignature(rawBody, headers, secret)`, `parsePurchaseEvent(payload)`) and `LicenseDeliveryAdapter` (`deliver(buyerEmail, token, tier)`); `mockAdapter.ts` / `mockDelivery.ts` refused at build time and runtime when `ENVIRONMENT === 'production'`; offline CLI `scripts/issue-license.ts`; landing `checkoutMode: 'license_only' | 'external_checkout' | 'prelaunch_free'` (default `'license_only'`).
- `enableDriveSync: false` by default; `BackupTransport` (`localEncFile` now, `googleDriveAppData` behind flag with mock tests); GIS CSP verified against official docs before enabling.

## ADR-008 — Landing Analytics & Health-Ad Compliance
**Status:** Draft — pending Founder decision before Ring 3

Define allowed telemetry on `apps/landing` before launching paid ads (options: none / cookieless UTM-only / consented), ensuring strict compliance with health-ad policies and zero bleed into `apps/web-app`.

---

## Agent verification notes (Phase 0)

These are findings, not decisions. Each requires founder action or verification in the named milestone.

1. **Clinical sources unverified (ADR-005).** The agent has NOT verified the existence, dates, or content of: "BMS May 2026" guidance, "AMS 2025 Symptom Score Card", "Maccabi Aug 2026" guide. NICE NG23 exists, but the "3-month review" rule must be re-checked against the current NG23 text. The 180/90-day window constants are founder-supplied and must be traced to a cited source before `clinicalRules.ts` ships (M1). Until then each entry carries `verificationStatus: "unverified"`.
2. **Contrast ratios — computed by the agent (WCAG 2.x relative-luminance formula, script run in Phase 0); must be re-verified with axe-core in M0/M2:**

   | Foreground | Background | Ratio | Use allowed |
   |---|---|---|---|
   | `#9E4A38` Warm Clay (dark) | `#FAF8F5` | 5.68 | normal text |
   | `#9E4A38` | `#F1EEE8` | 5.20 | normal text |
   | `#B36350` Warm Clay | `#FAF8F5` | 4.11 | large text / icons only |
   | `#7A736A` input border | `#FAF8F5` | 4.41 | non-text UI (≥3:1) |
   | `#7A736A` | `#F1EEE8` | 4.04 | non-text UI (≥3:1) |
   | `#E2DDD3` Sand Border | `#FAF8F5` | 1.28 | decorative only |
   | `#4F6D5D` Calm Sage | `#FAF8F5` | 5.39 | normal text |
   | `#FFFFFF` | `#4F6D5D` / `#3E584A` | 5.71 / 7.78 | button text |
   | `#5C625F` Muted Slate | `#FAF8F5` / `#F1EEE8` | 5.88 / 5.39 | normal text |
   | `#EBE7DF` | `#171918` / `#202321` | 14.33 / 12.86 | normal text |
   | **`#4F6D5D` Calm Sage** | **`#171918` / `#202321`** | **3.09 / 2.78** | **FAILS as text in Warm Dark Mode** |

   **Gap:** the palette defines no dark-mode accent. Candidate (agent-proposed, needs founder design approval): `#8FB09E` → 7.46 on `#171918`, 6.70 on `#202321`.
3. **`style-src 'unsafe-inline'` (ADR-001)** weakens CSP. M0 spike should test whether Tailwind v4 build output + React runtime need it; remove if not required.
4. **`.gitignore`** additionally ignores `*.enc` (real user backups) except `**/fixtures/**/*.enc`, plus Stryker/Playwright blob artifacts.

---

## Founder decisions — Phase 0 approval (2026-12-17)

Recorded verbatim in intent; they refine, never silently rewrite, the ADRs above.

| # | Decision | Status |
|---|---|---|
| FD-1 | **Dark-mode palette:** Calm Sage accent in dark mode = `#8FB09E` (7.46 on `#171918`, 6.70 on `#202321`). Dark-mode Warm Clay **text** token = `#D98C77` (6.70 on `#171918`, 6.02 on `#202321`; ≥ 4.5:1 required). Verified by unit-level contrast test AND axe-core (G0-13). | Accepted |
| FD-2 | **Font:** Heebo (SIL OFL 1.1, Hebrew + Latin). `apps/web-app` bundles local WOFF2 via `@fontsource/heebo` (no scripts, no CDN). A static TTF subset (Hebrew + Latin, wght 400/700) is retained under `assets/fonts/heebo/` for the M3 PDF spike (`fontkit` needs TTF/OTF). | Accepted |
| FD-3 | **Hosting target:** Cloudflare Pages. Real `apps/web-app/public/_headers` carries CSP + security headers; `index.html` and `sw.js` are `Cache-Control: no-cache`. | Accepted |
| FD-4 | **Copy-audit:** explicit phrase allowlist for `"It's not all in your head"`; bare `all in your head` and `just in your head` stay blocked (see `VOICE_OF_CUSTOMER.md`). | Accepted |
| FD-5 | **Preset classification (clinical safety):** `יאז`, `גנרה`, `נוברינג` leave HRT presets and move to optional `CONTRACEPTION_PRESETS` (with `מירנה`, dual-use note) which triggers the ADR-005 hormonal-contraception bleeding guard. `ויאוזה` → `NON_HORMONAL_PRESETS`. `וגיפם`, `אובסטין`, `אינטרא רוזה` → `LOCAL_VAGINAL_PRESETS` (distinct from systemic estrogen/progestogen). Every mapping stays `clinician_verification_pending`; presets prefill name/form only. | Accepted |
| FD-6 | **Zero-PII D1:** Worker D1 stores ONLY `event_id` (or its SHA-256), `tier`, `created_at`. `buyerEmail` is never persisted; it is passed in memory to `LicenseDeliveryAdapter`. Invoice/tax records stay with the Merchant of Record. | Accepted |

**Open retention questions → legal review before Ring 2:**
1. Retention period of `purchases` rows (placeholder 24 months) vs. Israeli Privacy Protection Law Amendment 13 purpose-limitation.
2. Whether a hashed `event_id` is "personal data" when the provider's event id can be mapped back to a buyer by the Merchant of Record.
3. Transactional-email provider retention of `buyerEmail` (processor terms, deletion SLA).
4. Whether Worker request logs at the Cloudflare edge (IP, timestamp) need disclosure in the Privacy Policy.

## M0 engineering notes (spike outcomes are appended in "M0 evidence" below)
- **G0-3:** the physical-direction rule inspects JSX `className`, template literals, and string args of `clsx`/`cn`/`twMerge`/`cva`; negative fixtures prove each form fails.
- **CSP spike:** `'unsafe-inline'` removal from `style-src` and the `blob:` necessity in `connect-src` are tested in M0; outcome recorded below.
- **CI:** `pnpm install --frozen-lockfile --ignore-scripts`; native binaries (esbuild, lightningcss, tailwind oxide, rollup) arrive via `optionalDependencies`, not install scripts; Playwright browsers are fetched by an explicit `playwright install` step, not by an install script.
- **Bundle baseline:** measured with `size-limit` (gzip) and logged below.
- **Clinical sources:** remain `verificationStatus: "unverified"` until M1/Ring 1 clinician sign-off.

## M0 evidence (verified commit `a04d093`, 2026-12-17)

**CSP spike (ADR-001 verification, G0-7)** — shipped header in `apps/web-app/public/_headers`:
`default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; manifest-src 'self'; worker-src 'self'; object-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'self'`
| Question | Result (Chromium 1.63.0, empirical) |
|---|---|
| Is `style-src 'unsafe-inline'` needed? | **No — removed.** Tailwind v4 emits an external CSS file; React boot screen uses classes only. Boot: 0 violations. Positive controls: injected `<style>` and `style=""` attribute are blocked. **Constraint for M1+:** no inline `style=` props; use classes/CSS variables (dynamic values via `setProperty` from script are allowed by CSSOM). |
| Is `connect-src blob:` needed? | **No — removed.** `fetch(blobUrl)` IS blocked without it (proven), but `<a download href=blob:>` is not governed by `connect-src` (proven: download fires, 0 violations). **Rule for M3:** download PDFs via anchor; never `fetch()` a blob URL. If the PDF engine ever must, re-add `blob:` to `connect-src` with a new ADR note. |
| `img-src data: blob:` | Kept as written in ADR-001 (not exercised at boot; M3 PDF preview may need `blob:`). Re-evaluate in M3. |
| `data:` fonts/images | Vite `assetsInlineLimit: 0` so nothing is inlined as `data:` (would violate `font-src`). |
| `sw.js` | Same CSP header delivered on `/sw.js` (asserted equal to document CSP). `injectRegister: 'script'` → external `registerSW.js`; no inline script anywhere. |
SDD §10 and ADR-001 text list `'unsafe-inline'`/`blob:` as "retained only if proven necessary" — the spike proves neither is; the header above is authoritative. No ADR wording was edited.

**Bundle baseline (G0-9, `size-limit`, gzip):** initial JS **68.35 kB** (limit 180 kB). Raw JS 220.7 kB, CSS 8.3 kB (2.7 kB gz), 4 WOFF2 = 34.4 kB, total `dist` 288 kB, 16 precache entries. Fonts are not counted in the JS budget per SDD §12.

**Toolchain notes**
- TypeScript pinned to **5.9.3**: `typescript-eslint@8.76` throws "does not support TS 7.0" (latest `typescript` resolves to 7.0.2). Revisit when typescript-eslint supports TS 7.
- Tailwind v4 (`@tailwindcss/vite` 4.3.5), Vite 8.4.4, `vite-plugin-pwa` 2.0.0, React 19.3.1, Zod 4.6.7, Vitest 5.1.2, ESLint 10.17.
- `--ignore-scripts` compatibility: clean-room `rm -rf node_modules && pnpm install --frozen-lockfile --ignore-scripts` followed by build, size, unit and 12 e2e tests all exit 0. esbuild/rollup/lightningcss/oxide binaries come from `optionalDependencies`; Playwright needs the explicit `playwright install` step in CI (not runnable here: browser CDN not allow-listed; local Chromium rev 1243 matches Playwright 1.63.0).
- Fonts: `@fontsource/heebo@5.3.1`; four WOFF2 faces with `unicode-range` (hebrew/latin × 400/700). Static TTF subset regenerated via `fontTools` (`TTFont(woff2).flavor=None` → `fontTools.merge` of latin+hebrew): `Heebo-Regular-subset.ttf` 32.6 kB, `Heebo-Bold-subset.ttf` 32.9 kB, 320 glyphs incl. Hebrew, niqqud, `₪`.
- Dark tokens: accent `#8FB09E`, clay text `#D98C77` (6.70 / 6.02), muted `#B8B2A7`, input border `#8A857B`; asserted by `tokens.contrast.test.ts` (26 tests) and axe.
- Brand guard: `assertBrandAllowed` + dist scan for `example.invalid`; verified by a real `vite build` in `test:brand-guard`.
- State validator derives milestone status; new status `ci_pending` = all gates passed locally but `evidence.engines.pendingCi` is non-empty.

**Not verified / open (honest list)**
1. **GitHub Actions has never run**: run 50080718026 was rejected before starting ("recent account payments have failed or your spending limit needs to be increased"). Firefox + WebKit e2e, `playwright install`, and the in-CI gitleaks step are therefore unverified; M0 status is `ci_pending`, not `passed`. WebKit on Linux is not iOS Safari regardless (`manual_pending_m6`).
2. Placeholder PWA icons (solid sage disc); real icons at brand wiring.
3. `boot.*` copy is placeholder; not covered by the M2 copy-audit yet.
4. Dependabot was enabled by `.github/dependabot.yml` and opened its own update runs on this branch; review before merging any of its PRs (lockfile must stay `--ignore-scripts`-clean).

---

## M1 founder decisions (M0 review / M1 approval, 2026-12-17) — recorded BEFORE M1 production code

| # | Decision | Status |
|---|---|---|
| M1-D1 | **Clinical source URLs** populated in `packages/core/src/clinicalRules.ts` (list below). Every entry keeps `verificationStatus: "url_sourced_pending_clinician_signoff"`; this still blocks Ring 2 until live clinician + legal review (ADR-005). | Accepted |
| M1-D2 | **Stryker thresholds** for `packages/core/src/clinicalEngine.ts`, `civilDate.ts`, `rational.ts`: `high: 90`, `low: 85`, `break: 85` (G1-2). Equivalent mutants that cannot be killed are listed explicitly in this file with reasoning; tests are never weakened to raise the score. | Accepted |
| M1-D3 | **Systemic clock reset (FD-5 alignment):** only non-voided, non-superseded `estrogen` / `progestogen` events of type `initiated`, `dose_changed`, `form_changed` reset the 90-day change clock. `testosterone`, `supplement`, `local_vaginal`, `non_hormonal` (and `other`) never reset it. `HrtRegimenItem.category` is extended additively with `local_vaginal` and `non_hormonal` (FD-5). | Accepted |
| M1-D4 | **Export stripping & atomic restore:** `pinHash` and `licenseToken` are stripped from JSON, CSV and `.enc`; `.enc` restore keeps the earliest `trialStartedAt` and any active valid license; >10 MB or Zod failure leaves IndexedDB untouched. | Accepted |
| M1-D5 | **PBKDF2:** production default `600_000` PBKDF2-SHA256 iterations; at least one test runs the full 600k path (AAD binding, random salt/IV, bit-flip rejection over header, IV, ciphertext, tag). Faster iteration counts are allowed only through an explicit test-constructed policy object. | Accepted |
| M1-D6 | **Copy-audit** test over `he.json` / `en.json` (banned list from `VOICE_OF_CUSTOMER.md`, FD-4 allowlist for `"It's not all in your head"`) moves forward into M1. | Accepted |
| M1-D7 | **Scope lock:** M1 = `packages/core` + `packages/storage` + Vitest/fast-check/TZ matrix/Stryker/bench/CI wiring. No UI screens, PDF, Worker, CSP/`_headers`. Dependabot schedule → `monthly` while CI billing is pending. | Accepted |

**Clinical sources (M1-D1).** The agent recorded these URLs exactly as supplied by the founder. **Unverified assumption:** the agent has NOT fetched or read these documents; it has not confirmed that their content supports the specific constants mapped to them below. Clinician sign-off remains required.
| Key | Source | Date | URL |
|---|---|---|---|
| `BMS_UNSCHEDULED_BLEEDING_2026` | BMS — Management of unscheduled bleeding on HRT | May 2026 | https://thebms.org.uk/wp-content/uploads/2026/06/01-NEW-BMS-GUIDELINE-Management-of-unscheduled-bleeding-HRT-MAY2026-D.pdf |
| `BMS_PROGESTOGENS_2026` | BMS Tools for Clinicians — Progestogens & endometrial protection | May 2026 | https://thebms.org.uk/wp-content/uploads/2026/05/14-NEW-BMS-TfC-Progestogens-and-endometrial-protection-MAY2026-A.pdf |
| `NICE_NG23` | NICE NG23 Menopause — Recommendations | current web version | https://www.nice.org.uk/guidance/ng23/chapter/recommendations |
| `AMS_SYMPTOM_SCORE_CARD_2025` | Australasian Menopause Society — Symptom Score Card (0–3) | 2025 | https://menopause.org.au/images/stories/infosheets/docs/AMS_Symptom_score_card_2025.pdf |
| `AMS_APPOINTMENT_GUIDE` | AMS — Appointment guide: menopause and midlife | undated | https://www.menopause.org.au/images/members/Appointment_guide_Menopause_and_midlife.pdf |
| `MENOPAUSE_SOCIETY_2024` | The Menopause Society — Preparing for a menopause visit | Feb 2024 | https://menopause.org/wp-content/uploads/press-release/preparing-for-menopause-visit.pdf |
| `MACCABI_2026` | Maccabi Health Services — menopause consultation; perimenopause bleeding | Aug 2026 | https://www.maccabi4u.co.il/maccabi_circles/women-health/menopause_consultation/ and https://www.maccabi4u.co.il/maccabi_circles/women-health/perimenopause_bleeding/ |

## M1 evidence (verified commit `68324ad`, verification session started 2026-12-17T15:29:48Z)

All commands run locally on Node v22.23.5 against a clean tree after `pnpm install --frozen-lockfile --ignore-scripts`. GitHub Actions still cannot run (billing, see M0 notes); per the founder's M1 approval this does not block M1 because every M1 gate executes in Node. `ciRunUrl` stays `null`.

| Gate | Result |
|---|---|
| G1-1 coverage | branches **98.82 %** (420/425), statements 99.54 % — threshold 95 enforced in `packages/core/vitest.config.ts` |
| G1-2 Stryker | total **99.23 %**; `clinicalEngine.ts` **100 %**, `civilDate.ts` 99.04 %, `rational.ts` 97.48 % (high 90 / low 85 / break 85) |
| G1-4 TZ matrix | 353/353 in Asia/Jerusalem, America/Los_Angeles, Pacific/Auckland, UTC; negative control (EXPECT_TZ mismatch) exits 1 |
| G1-12 vault | includes a dedicated full **600,000-iteration** PBKDF2 test (production default policy) |
| G1-18 perf | 500-day summary median **1.891 ms** over 30 runs (budget < 50 ms) |
| G1-19 storage | 21 Dexie tests on `fake-indexeddb` |
| M0 regression | typecheck, lint, lint-rule self-test, state schema, brand guard, `build:staging`, 12 Chromium e2e: all exit 0. Bundle **69.15 kB** gz (baseline 68.35 kB; +0.8 kB = new `clinical.*` i18n strings) |

TDD order is visible in history: `06f22bb` (decisions + threshold) → `2afd14c` (failing tests, red) → `9aa0d4c` (implementation) → `68324ad` (lint fix in TZ script).

**Equivalent mutants (M1-D2: documented, not "fixed" by weakening tests)**
1. `civilDate.ts` `minCivil`: `<= 0` → `< 0` — on a tie both branches return the identical string.
2. `civilDate.ts` `maxCivil`: `>= 0` → `> 0` — same reasoning.
3. `rational.ts` `gcd`: `a < 0n` → `a <= 0n` — `-0n === 0n`.
4. `rational.ts` `fromBig`: `d < 0n` → `d <= 0n` — `d === 0n` is rejected on the previous line.
5. `rational.ts` `isReduced`: `reduced.num === r.num` → `true` — for `den > 0`, `reduced.den === den` implies gcd 1, hence equal numerators.

**Engineering notes / deviations (agent decisions, flagged for review)**
- `HrtRegimenItem.category` adds `local_vaginal`, `non_hormonal` (FD-5); presets lists themselves are M2 UI data and were not added.
- Event semantics: void events are pure meta-events (no snapshot); void-of-void undoes; correction chains keep the newest; voiding a correction restores its target; references must point to earlier-created events of the same item; at most one live reference per target. Initiation clock = start of the current systemic *episode* (any estrogen/progestogen active); adding a second systemic item while one is active resets the change clock only. **Clinical interpretation pending clinician sign-off.**
- Cyclical progestogen phase mapping uses calendar-month days without wrap-around (start 1–28, duration 1–28). Pending clinician review.
- Exports neutralise `licenseStatus` to `"trial"` in addition to stripping `pinHash`/`licenseToken` (a license is only ever proven by its token, which never leaves the device); restore recomputes status.
- `BUNDLED_PUBLIC_KEYS` is intentionally empty until the M5 key ceremony → every token is rejected by default (fail closed).
- `HrtRegimenItem`/check-in Zod bounds (e.g. dose numerator ≤ 100,000, denominator ≤ 1000, night wakings ≤ 30, brand name ≤ 80 graphemes) are engineering limits, not clinical constants.
- ESLint `no-unused-vars` now ignores `_`-prefixed bindings and rest siblings (needed for the `pinHash`/`licenseToken` stripping idiom). No security rule was relaxed.
- `@app/core` is `"sideEffects": false` (without it the M0 boot bundle grew to 98.41 kB because the barrel pulled Zod/noble).
- TS parameter properties are avoided in `@app/core`/`@app/storage`: `vite.config.ts` loads core through Node strip-types, which rejects them.
- Test corrections during green phase (expectations, not assertions weakened): one CSV expectation wrongly assumed RFC 4180 quoting for a cell without `,`/`"`/newline; one storage test assumed Dexie 4 raises `VersionError` when v1 code opens an additive-v2 DB — it does not (it opens and reads all data, which is exactly the rollback property ADR-002 wants). That test now asserts the rollback read, and a separate test classifies a genuine IndexedDB `VersionError`.
- Dependabot schedule → monthly (M1-D7).

**Not verified / open (honest list)**
1. Clinical source *content* was not read by the agent; constant-to-source mapping is an assumption until clinician + legal sign-off (Ring 2 gate).
2. Hebrew clinical strings are agent-drafted (feminine forms, `התייעצי`); native-speaker + clinician review required. They are snapshot-locked so any change is deliberate.
3. Web Crypto, `Intl.Segmenter` and `Intl.PluralRules` were exercised in Node only. Real browsers (incl. iOS Safari, where `Intl.Segmenter` needs iOS ≥ 14.5) are `manual_pending_m6`; storage ran on `fake-indexeddb`, real-browser IndexedDB E2E starts in M2.
4. No CI run exists for M1 (GitHub Actions billing).

---

## M2 founder decisions (M1 review / M2 approval, 2026-12-17) — recorded BEFORE M2 production code

| # | Decision | Status |
|---|---|---|
| M2-D1 | **Bottom navigation:** all 4 tabs ship in M2 — `היום / Today`, `HRT`, `דוח לרופאה / Doctor Report`, `כספת / Vault`. Doctor Report (M3) and Vault (M4) are calm, minimal placeholders so the 4-tab layout, 48px targets and RTL/LTR shell are verified end-to-end now. **Gentle mode** (`isOnHrt === false`): HRT adherence cards are hidden from Today; the HRT tab stays gently accessible with a calm option to log supplements or start tracking HRT anytime. *This refines SDD §5.3 ("hidden in gentle mode") and TEST_PLAN G2-2 ("HRT tab ... absent"); G2-2's pass condition now reads: adherence controls absent from Today, HRT tab present with gentle options.* | Accepted |
| M2-D2 | **Canonical symptom catalog** in `packages/core/src/symptoms.ts`: exactly 18 founder IDs and labels (feminine Hebrew + plain English), AMS 0–3 severity scale; up to 3 primary symptoms in onboarding + optional per-day add-on on Today. | Accepted |
| M2-D3 | **Hebrew clinical strings:** M2 does not pause for manual review; the M2 Top-5 report lists the current Hebrew clinical strings from `packages/core` verbatim for one review pass before M3 PDF rendering. | Accepted |
| M2-D4 | **Guardrails:** Today check-in ≤ 5 taps at 390×844; auto-save 200 ms debounce + immediate flush on `visibilitychange: hidden` and `pagehide`; no streaks, no red overdue badges; calm `QuotaExceededError` / `VersionError` / multi-tab `versionchange` handling. HRT wizard: multi-product, 0.5 gel pump steps (`3/2`), tube fractions (`1/8`, `1/4`, `1/10`), twice-weekly 3.5-day patch schedule with 6-site rotation suggestion, BOTH `cyclical_cycle_days` and `cyclical_calendar_days`, quick-pick presets from `packages/core/src/presets.ts` honouring FD-5 (prefill name/form only, category editable), mixed brand/unit tokens in `<bdi dir="ltr">`. | Accepted |
| M2-D5 | **Scope lock:** no PDF rendering (M3), no Vault `.enc`/PIN/license UI (M4), no Landing/Worker (M5), no CSP/`_headers` change; initial JS ≤ 180 kB gz. | Accepted |

**Agent judgment calls made before implementation (flagged for founder review):**
1. **Bleeding default.** `DailyCheckIn.bleeding.intensity` is required by the schema, so a day's draft starts with `"none"` — shown *visibly selected* ("No bleeding"), never hidden. The user sees exactly what will be saved.
2. **Cyclical modes.** `HrtRegimenItem.cyclicalMode?: "calendar_days" | "cycle_days"` is an additive optional field; absent = `calendar_days` (the M1-approved semantics). `clinicalEngine.progestogenPhaseOn` maps only `calendar_days`; `cycle_days` returns `null` (unmapped) until a clinician-approved "cycle day 1" rule exists. The factual cyclical-duration note applies to both.
3. **Contraception presets** (FD-5) are offered only for the profile field `hormonalContraception` (onboarding "About you"), never in the regimen wizard. `מירנה` (dual use) can still be typed as free text in the wizard; the user chooses the category.
4. **Ambiguous preset forms** (`אובסטין` — cream or pessary; `גנרה` — unidentified) prefill the name only.
5. **"Typical check-in" for G2-1** = severity for the 3 tracked symptoms + night wakings + "Mark all as taken" (5 taps), with the visible "No bleeding" default.
6. **VersionError E2E:** Dexie 4 transparently re-opens newer/rolled-back schemas (re-verified in a real browser), so the recovery screen is exercised by routing the app's `indexedDB.open` to a *genuine* browser `VersionError` request (test-only fault injection, labelled as such). Quota errors are injected the same way (`IDBObjectStore.put` throws a real `DOMException("QuotaExceededError")`).

---

## M2 evidence (implementation `e2047f1`, verified 2026-12-17T16:24:28Z)

TDD order: `885cd94` (failing unit + Playwright specs, decisions) → `e2047f1` (implementation). All commands run locally (Node v22.23.5, Playwright 1.63.0 Chromium headless, 390×844, served by `scripts/serve-dist.mjs` with production `_headers`). GitHub Actions still cannot run (billing) → M2 status derives to `ci_pending` (Firefox/WebKit pending CI); `ciRunUrl` stays `null`.

| Gate / check | Result |
|---|---|
| G2-1 `@checkin` | 3 passed — 5 counted taps (he + en), record read back from real IndexedDB |
| G2-2 `@gentle-mode` | 2 passed |
| G2-3 `@dose-wizard` | 3 passed — 3/2 pumps, 1/8 tube, twice-weekly patch + site rotation, both cyclical modes, change/undo/correct events |
| G2-4 `@offline` | 1 passed |
| G2-5 `@autosave` | 3 passed — visibilitychange / pagehide flush inside 200 ms debounce; calm quota |
| G2-6 `@versionchange` | 2 passed |
| G2-7 `@a11y` | 9 passed — 4 combos light/dark × he/en over every M2 screen + keyboard-only flow + M0 boot |
| G2-8 `pnpm test:copy-audit` | 62 passed |
| G2-9 `@midnight` | 2 passed (Asia/Jerusalem, Pacific/Auckland) |
| Full e2e (M0 + M2) | **33 / 33 passed** |
| Unit | core 441, storage 25, web-app 35 — all passed; TZ matrix 4 × 441 |
| Coverage (core) | statements 99.62 %, branches 99.02 % |
| Stryker (core) | 99.24 % total, `clinicalEngine.ts` 100 % (break 85) |
| Bench G1-18 | 500-day summary median 3.132 ms (< 50 ms) |
| Static | typecheck, lint, lint-rule self-test (27), brand guard (5), state schema (16), `build:staging`: exit 0 |
| Bundle | **146.25 kB** gz (limit 180 kB; M1 69.15 kB → +77 kB = Dexie, React screens, ~200 i18n keys ×2 locales) |

**Engineering notes / deviations (agent decisions, flagged for review)**
- **Zod jitless.** Zod 4 probes `new Function` for its JIT; under `script-src 'self'` that produced a CSP `eval` violation caught by the M0 `@csp` gate. `z.config({ jitless: true })` in `schema.ts` (unit-tested). CSP itself unchanged.
- **Hidden-input pattern.** Chip radios/checkboxes use a transparent full-size native input over the label (`hiddenInput` in `ui/styles.ts`) instead of `sr-only`, so pointer, keyboard and AT all hit the real input. No custom ARIA widgets.
- `apps/web-app` now depends on `@app/storage` (workspace).
- Autosave `flush()` captures the pending value synchronously (a unit test exposed that a lazily read value could be skipped); a failed write stays pending for retry unless superseded by a newer value.
- Test corrections in the green phase (expectations, never assertions weakened): one schedule expectation (an item stopping on 12-10 is still due on 12-02); Playwright exact-name matching (`Taken` ⊂ `Not taken`, `לא` ⊂ `לא בטוחה`); one dose spec call (`increments` are applied before `decrements`); one gentle-mode DB read moved into `expect.poll`.
- Locale switch on the header persists to the profile once onboarding is complete.

**Not verified / open (honest list)**
1. Firefox/WebKit: pending CI. Real iOS/Android devices (tap count, VoiceOver/TalkBack, install, `pagehide` on iOS) → `manual_pending_m6`.
2. Recovery screen offers reload only; `.enc` export from it arrives with M4.
3. Hebrew UI + clinical copy agent-drafted (feminine); native-speaker + clinician review pending.
4. Preset forms are `clinician_verification_pending`; clinical sources still unverified by the agent.
5. `cycle_days` cyclical items are stored and shown but not mapped by `clinicalEngine` (returns `null`) until a clinician-approved rule exists.

---

## M3 founder decisions (M2 review / M3 Step 1 approval, 2026-12-17)

| # | Decision | Status |
|---|---|---|
| M3-D1 | **M2 local verification approved** (33/33 e2e, `clinicalEngine.ts` 100 % mutation score). M2 stays `ci_pending` until Firefox/WebKit CI runs. | Accepted |
| M3-D2 | **Budget correction:** initial bundle is `146.25 kB / 180 kB` → **33.75 kB headroom** (an earlier "105 kB" figure was wrong). Lazy-loading the entire PDF engine + embedded TTF strictly on the Report route/action is **mandatory**. | Accepted |
| M3-D3 | **Hebrew clinical copy refinements** — applied in M3 Step 2 (report model) with a deliberate snapshot update, NOT during the spike: `boot.disclaimer` = `זהו יומן תיעוד אישי בלבד — אינו מאבחן ואינו מחליף ייעוץ רפואי.`; `clinical.disclaimer` = `תיעוד אישי של הנתונים שרשמת. המסמך אינו מהווה אבחנה רפואית או המלצת מינון.`; `clinical.window.change.within` = `בתוך {days} ימים משינוי מינון או תכשיר בטיפול ההורמונלי המערכתי`; `clinical.window.change.beyond` = `יותר מ־{days} ימים מהשינוי האחרון במינון או בתכשיר הטיפול ההורמונלי המערכתי`; `clinical.safetyFooter` gains a trailing period. All other strings unchanged. | Accepted (pending Step 2) |
| M3-D4 | **M3 Step 1 = throwaway spike only** (`spikes/m3-pdf-engine/`, outside the workspace); no production M3 code before founder approval of ADR-004. | Accepted |

**Spike outcome (G3-1):** see `docs/spikes/M3_PDF_ENGINE_SPIKE.md`. G3-1 stays `pending` until the founder accepts ADR-004 (its check reads "ADR-004 finalized").

---

## M3 Step 2 founder decisions (spike approval, 2026-12-17) — recorded BEFORE M3 production code

| # | Decision | Status |
|---|---|---|
| M3-D5 | **ADR-004 Accepted** with Candidate A (`pdf-lib` + `@pdf-lib/fontkit` + `bidi-js`), public `registerFontkit` `'ltr'` pin, LRI…PDI isolation for LTR tokens, zero `_headers` CSP changes. Throwaway spike code removed (`git rm -r spikes/m3-pdf-engine`); `docs/spikes/M3_PDF_ENGINE_SPIKE.md` + evidence PNGs/JSON kept as permanent ADR-004 audit evidence. ADR-004 records that the PDF text layer is visual-order/untagged while the in-app Report Preview renders the same summary as accessible semantic HTML (JSON/CSV export remains available). | Accepted |
| M3-D6 | **Size-limit split.** `apps/web-app/.size-limit.json` measures two hard budgets: (a) **initial boot bundle** — entry graph only, excluding the lazy PDF chunk & fonts — `≤ 180 kB` gzip; (b) **lazy PDF chunk** — engine + bundled Heebo TTF subset — `≤ 600 kB` gzip (margin above the 552 kB spike for the full 6-section layout, while preventing bloat). Workbox `globPatterns` adds `ttf`; offline PDF generation is verified in Playwright AFTER an offline reload. | Accepted |
| M3-D7 | **Numeric ranges are isolated as LTR** (`0–3`, `15–26`, `30–90`): `LRI…PDI` in the PDF renderer, `<bdi dir="ltr">` in the Report UI — dates, fractions (`1/8`), doses (`1.5`) and ranges scan left-to-right and never flip to `3–0`. (Supersedes spike finding 4's "keep UAX#9 behaviour" recommendation.) | Accepted |
| M3-D8 | **`cycle_days` factual note** — one strictly factual, neutral string (HE + EN), snapshot-locked and copy-audited, rendered when an active cyclical progestogen item has `cyclicalMode === 'cycle_days'`: cyclical progestogen was logged by cycle days, so the progestogen phase is not auto-mapped in the bleeding table. | Accepted |
| M3-D9 | **Hebrew clinical copy refinements (M3-D3)** applied now with an intentional snapshot update: `boot.disclaimer`, `clinical.disclaimer`, `clinical.window.change.within`, `clinical.window.change.beyond`, trailing period on `clinical.safetyFooter`. | Accepted |
| M3-D10 | **Production requirements:** pure `packages/core/src/reportModel.ts` (TDD first) builds the 6-section summary (range 30d / 90d / 6m / since last dose change; header with age/LMP/uterus/contraception/disclaimer; current regimen + chronological `DoseChangeEvent` timeline; top-3 symptoms baseline vs current with `n`; factual bleeding table honouring `hasUterus === false` and hormonal contraception; weekly night wakings + 3 AM count + adherence % with missed / patch-fell counts; `priorLabNotes`, `otherMedsAndHistory`, up to 3 `doctorQuestions`, static safety footer) with **deterministic, tested 1-page truncation** (`"+ X earlier … in range"` summary lines). Report tab: range selector, auto-saved notes/questions, semantic HTML preview, lazy "Download 1-page PDF" via `<a download>` (never `fetch(blob:)`). Playwright: PDF generated only through real clicks (never `page.evaluate`), production `_headers` CSP, `setOffline(true)` after reload, `pageCount === 1`, `595.28 × 841.89 pt`, `< 1.5 s`, 0 CSP violations, 0 cross-origin requests, axe clean in 4 light/dark × HE/EN combos; fresh HE + EN + stress PNGs in `docs/spikes/m3-production-preview/`. | Accepted |
| M3-D11 | **Scope lock:** no Vault `.enc`/PIN/license UI (M4), no Landing/Worker (M5), no CSP/`_headers` weakening. Physical B&W print and real-device iOS/Android checks stay `manual_pending_m6`. | Accepted |


---

## M3 evidence (implementation `f980bd3`, verified 2026-12-17T19:45:41Z)

TDD order: `acc3abc` (failing unit + Playwright specs, ADR-004 accepted, spike code removed) → `f980bd3` (implementation). All commands run locally (Node v22, Playwright 1.63.0 Chromium headless, 390×844, `scripts/serve-dist.mjs` with the production `_headers` — CSP unchanged). GitHub Actions still cannot run (billing) → `ciRunUrl` stays `null`; Firefox/WebKit pending CI.

| Gate / check | Result |
|---|---|
| G3-1 ADR-004 | Accepted (M3-D5); spike report + evidence kept in `docs/spikes/` |
| G3-2 BiDi visual | 4 production renders inspected (`docs/spikes/m3-production-preview/production-{he,en}-{90d,stress}.png`); RTL order, LTR isolates (dates, `1/8`, `50 mcg/24h`, `0–3`, `15–26`), mirrored brackets, leading `+` placement checked with `pdftotext -bbox` coordinates |
| G3-3 `@pdf` | 2 passed (he, en) — offline after SW reload, real click → `download` event **251 ms (he) / 278 ms (en)**, 1 page, 595.28 × 841.89 pt, 0 CSP violations, 0 cross-origin requests, engine + TTF requested only after the Report tab opened |
| G3-4 `@pdf-stress` | 2 passed — 8 products × 80-grapheme names, 32 dose events (`+ 18 earlier events in range`), daily bleeding, 1000-grapheme notes ×2, 3 × 280-grapheme questions typed through the auto-saving fields → 1 page (fit scale 0.8; typical data renders at scale 1) |
| G3-5 `@pdf-content` | 2 passed — disclaimer, safety footer and factual bleeding table in the PDF text layer (he + en) and in the semantic HTML preview (table with 4 column headers, header + 8 capped rows) |
| G3-6 grayscale | The page uses a grayscale-only palette; `pdftoppm -gray` output is **byte-identical** to the colour render for all 4 previews (asserted in `maybeRenderPreview`). Physical B&W print → `manual_pending_m6` |
| `@report-edit` | 1 passed — notes + questions auto-save to the profile, survive reload, `<img onerror>` rendered as text, no 4th question field |
| `@report-a11y` | 4 passed — axe 0 serious/critical (light/dark × he/en), all targets ≥ 48 px, no horizontal overflow, `<bdi dir="ltr">` on `0–3` and `1/8`, 6 `h2` in the preview |
| Full e2e (M0 + M2 + M3) | **44 / 44 passed** |
| Unit | core 517, storage 27, web-app 57 — all passed; TZ matrix 4 × 517 |
| Coverage (core) | statements 99.7 %, branches 98.31 % (`reportModel.ts` 100 % / 95.41 %) |
| Stryker (core) | 99.24 % total, `clinicalEngine.ts` 100 % (break 85) |
| Bench G1-18 | 500-day summary median 1.566 ms (< 50 ms) |
| Static | typecheck, lint, lint-rule self-test (27), copy audit (62), brand guard (5), state schema (16), `build:staging`: exit 0 |
| Bundle (M3-D6) | initial **157.34 kB** gz (limit 180 kB); lazy `pdf-*.js` + 2 TTF **551.24 kB** gz (limit 600 kB) |

**Engineering notes / deviations (agent decisions, flagged for review)**
- **Numeric ranges are standalone isolates** (M3-D7): `isolateLtrRuns` never merges a range into neighbouring Latin text, so English text also gets `<bdi dir="ltr">0–3</bdi>` (red test added first in `richText.test.ts`).
- **1-page guarantee is two-layered:** the model caps rows deterministically (`REPORT_LIMITS`: 6 regimen items, 6 timeline rows, 8 bleeding rows, 13 night weeks, 6 adherence rows, notes 300 graphemes, table product names 32 graphemes, with "+ X more" lines); the renderer caps lines per cell/note/question and, only if needed, re-lays out at fit scales `1 → 0.75`. Typical data stays at 1; the stress dataset fits at 0.8.
- **Text layer:** Poppler re-applies BiDi to the visual-order text and returns Hebrew brackets swapped; the Hebrew `@pdf-content` check compares words with bidi controls and brackets removed (documented ADR-004 §6 trade-off; the accessible path is the HTML preview).
- **Engine warm-up:** opening the Report tab schedules an idle-time `import()` of the PDF chunk + font fetch (still lazy: nothing is requested before the tab opens, asserted in `@pdf`). The < 1.5 s timing therefore includes this warm-up path.
- **Questions:** empty question fields are not stored; the remaining ones keep their order (≤ 3, Zod-validated by `UserProfileSchema` on save).
- The preview's region name is a visible `<p>` (`aria-labelledby`), so the preview holds exactly the 6 section `h2`.
- Test corrections in the green phase (expectations, never assertions weakened): symptom mean expectation `1.0 (n=2)`; stress timeline dates; note-truncation length bound (`trimEnd`); Hebrew text-layer normalisation above.

**Not verified / open (honest list)**
1. Firefox/WebKit (download + offline SW path): pending CI. Real iOS Safari / Android Chrome download, share sheet and on-device PDF viewers → `manual_pending_m6`.
2. Physical black-and-white print of the A4 page → `manual_pending_m6`.
3. PDF text layer is visual-order and untagged (no PDF/UA); screen-reader users use the HTML preview (and JSON/CSV export).
4. Hebrew report copy is agent-drafted; native-speaker + clinician review pending. Clinical sources still unverified by the agent.
5. CI now installs `poppler-utils` for the PDF checks — not yet exercised on GitHub Actions.

---

## M4 founder decisions (M3 review / M4 approval, 2026-12-17) — recorded BEFORE M4 production code

| # | Decision | Status |
|---|---|---|
| M4-D1 | **M3 local verification approved** (251–278 ms offline A4 PDF, 1-page stress at fit scale 0.8, byte-identical grayscale, 44/44 e2e, budgets 157.34 / 551.24 kB). `G3-2` keeps a note that the founder's glance at `docs/spikes/m3-production-preview/*.png` is pending; it does not block M4. **Continuity:** M4 starts from `5b016fe`; the session enforces branch `claude/festive-thompson-x2wbqe`, which points at `5b016fe` (verified with `git log -n 1` before any edit). | Accepted |
| M4-D2 | **Initial bundle headroom guard** (22.66 kB left of 180 kB): `Vault.tsx` and every heavy vault / crypto / export / ed25519 module are lazy chunks; only `#license=` fragment capture, the trial-gate check, the PIN lock and the best-effort network/persist probes stay in the entry graph. Both `size-limit` budgets are re-verified. | Accepted |
| M4-D3 | **Reuse M1 modules, no duplication:** the app wires `cryptoVault.ts`, `licenseVerify.ts`, `trial.ts`, `exportData.ts`, `csv.ts` (core) and `restore.ts` (storage) directly; only thin adapters are added. | Accepted |
| M4-D4 | **Licensing & trial (G4-6, G4-7):** (a) `#license=<token>` captured on boot, fragment stripped with `history.replaceState` before React renders, verified offline (`@noble/ed25519`, `PUBLIC_KEYS[kid]`), persisted to `UserProfile`; (b) manual key paste in Vault (and in the unlock card) for "Open Door" codes. Only a **dev/test public key** `kid: "dev-k1"` is committed — never a private key (gitleaks). Monotonic `lastSeenAt` is advanced on app open, on return to the app and after check-in saves. Day 15+ without a valid license: check-in, HRT management, HTML report preview and **all** exports (JSON, CSV, `.enc`) stay open permanently; only a *new* PDF download is gated behind a calm unlock card (`checkoutMode: 'license_only'` placeholder, manual key paste, quiet Open Door text, no modals). | Accepted |
| M4-D5 | **Vault & resilience (G4-1..G4-5, G4-8):** network counter labelled "Best-effort local check" (`בדיקה מקומית`) + `securitypolicyviolation` listener + airplane-mode walkthrough; `navigator.storage.persist()` on boot with the true result shown; recovery-passphrase generator/input with an honest "cannot be recovered" notice; 1-tap `.enc` download via `<a download>` (no `fetch(blob:)`); 1-tap atomic restore; gentle non-red reminder after ≥ 7 days with new entries since the last backup; optional 4-digit PIN + blur on `visibilitychange: hidden`, stated as a privacy screen, not encryption; emergency export from the M2 `VersionError` recovery screen; real-browser 600k PBKDF2 + AES-GCM round trip, export redaction and XSS gates. | Accepted |
| M4-D6 | **Scope lock:** no `apps/landing`, no `workers/license-issuer`, no checkout, no live Drive OAuth (`enableDriveSync: false`, `BackupTransport` interface only). `_headers` / CSP unchanged. | Accepted |

**Agent judgment calls made before implementation (flagged for founder review):**
1. **dev-k1 ceremony.** The dev-k1 key pair was generated in memory by a one-off script in the session scratchpad; the secret key was never written to disk and was zeroed at exit. Only the public key and a few **pre-signed** dev tokens (`packages/core/src/testing/licenseFixtures.ts`) are committed. Because those committed tokens are *valid* under dev-k1, the dev key is compiled **only into staging/preview builds** (`ALLOW_PLACEHOLDER_BRAND=true` or non-production mode, Vite `define`); a production build fails if the dev-k1 public key string appears in `dist` (same guard style as the placeholder-brand scan). `BUNDLED_PUBLIC_KEYS` (production) stays empty until the M5 key ceremony. New dev fixtures require a new `kid` (`dev-k2`, …).
2. **Restore on a fresh device:** the onboarding welcome screen gets a quiet "Restore from an encrypted backup" entry (same lazy restore panel as the Vault), because the Vault tab only exists after onboarding.
3. **Blur** is applied on every `visibilitychange: hidden` (cheap privacy for app-switcher snapshots); the **lock screen** appears only when a PIN is set. `pinHash = "pin1:" + base64(salt16) + ":" + base64(SHA-256(salt ‖ pin))` via injected Web Crypto — a privacy screen, brute-forceable by design (SDD §11 accepted risk).
4. **Backup reminder rule:** due when at least one check-in / dose event was written after the last backup AND ≥ 7 civil days have passed since the last backup (or since `trialStartedAt` if none). `lastBackup` lives in the `meta` table (device-local, not exported).
5. **Licensed status at boot** is trusted optimistically until the lazy verifier answers (milliseconds); an invalid stored token is then downgraded and persisted. Only the new-PDF action depends on it.
6. **Passphrase generator:** 6 groups of 4 symbols from a 32-symbol unambiguous alphabet (120 bits); typed passphrases need ≥ 10 characters.
7. **CSV export** = two files (check-ins, dose changes) produced by the M1 `csv.ts` functions; JSON = the M1 redacted `ExportPayload`.
8. **Recovery-screen export** reads the database raw (IndexedDB open without a version), unvalidated and best-effort, and exports it through the same redacting `buildExportPayload` (JSON or `.enc`).

## M4 evidence (implementation `5a6d39b`, verified 2026-12-17T20:28:31Z)

TDD order: `5a830b1` (failing unit + Playwright specs, M4 founder decisions) → `5a6d39b` (implementation). Red phase: core 5 / storage 1 / web-app 2 test files failed to import; Playwright M4 grep 23 failed, 1 passed (`@xss` was already inert from M2/M3 rendering — kept as a regression gate). All commands run locally (Node v22, Playwright 1.63.0 Chromium headless, 390×844, `build:staging` served by `scripts/serve-dist.mjs` with the production `_headers` — CSP and `_headers` unchanged). GitHub Actions still cannot run (billing) → `ciRunUrl` stays `null`; Firefox/WebKit pending CI.

| Gate / check | Result |
|---|---|
| G4-1 `@counter` | 2 passed (he, en) — label "Best-effort local check" / `בדיקה מקומית (מיטב היכולת)`, 0 foreign requests on a clean session; an injected cross-origin image is blocked by CSP, reported via `securitypolicyviolation` and counted exactly once; airplane-mode walkthrough present |
| G4-2 `@persist` | 3 passed — `persist()` called on boot; the real boolean (granted / not granted) is shown; API-absent fallback text |
| G4-3 `@pin` | 1 passed — set 4-digit PIN, `visibilitychange: hidden` → blur, reload → lock screen, wrong PIN refused, right PIN opens; "not encryption" notice visible; PIN removal |
| G4-4 `@vault-cycle` | 1 passed — seed 90 days → `.enc` via real 600k PBKDF2-SHA256 + AES-256-GCM (encrypt + download **172 ms**) → wrong passphrase and tampered file leave the DB byte-identical → wipe → restore (decrypt + validate + atomic restore **1072 ms**) → **100 % field equality** of profile, regimen items, dose events, check-ins (decrypted independently in Node too) |
| G4-5 `@export-redaction` | 1 passed — `pinHash` and `licenseToken` absent from JSON, both CSV files and the decrypted `.enc`; CSV cells starting `= + - @` are escaped |
| G4-6 `@trial-gate` | 1 passed — `page.clock` day 15: check-in, HRT edit, HTML preview, JSON / CSV / `.enc` exports work; only the new-PDF button is replaced by the calm unlock card (no modal); a valid key re-opens PDF download |
| G4-7 `@license` | 8 passed — paid + open_door fragment tokens unlock offline; fragment stripped via `replaceState` before first render (no `#license` in `location`, history or the DOM); tampered, unknown-`kid`, non-canonical and garbage tokens rejected calmly; manual paste (token or full link) in Vault and unlock card; `lastSeenAt` monotonic across clock rollback |
| G4-8 `@xss` | 1 passed — payloads in freeNote, brandOrName, priorLabNotes, otherMedsAndHistory, doctorQuestions: `window.__xss` undefined; inert text in UI and PDF text layer |
| `@vault-a11y` | 4 passed — axe 0 serious/critical on Vault (light/dark × he/en), targets ≥ 48 px, no horizontal overflow |
| `@recovery-export` (M2 debt) | 1 passed — genuine `VersionError` recovery screen offers JSON + `.enc` copies of the readable data; nothing deleted |
| `@vault-lazy` (M4-D2) | 1 passed — Vault chunk and ed25519 verifier are not requested before they are needed |
| Full e2e (M0 + M2 + M3 + M4) | **68 / 68 passed** (1.3 min) — includes `@a11y`/`@report-a11y` 4 combos each |
| Unit | core 557, storage 35, web-app 70 — all passed; TZ matrix 4 zones × 557 |
| Coverage (core) | statements 99.72 %, branches 98.4 %; new M4 core files 100 % branches |
| Stryker (core) | 99.24 % total, `clinicalEngine.ts` 100 % (break 85) |
| Bench G1-18 | 500-day summary median 2.727 ms (< 50 ms) |
| Static | typecheck, lint, lint-rule self-test (27), copy audit (62), brand guard (9), state schema (16), `build:staging`: exit 0; production `build` refused by the placeholder-brand guard (by design) |
| gitleaks 8.30.1 | `gitleaks git` (full history) and `gitleaks dir`: **no leaks found**; no private key anywhere |
| Bundle | entry graph **165.63 kB** gz (limit 180 kB); lazy app chunks **14.2 kB** gz (limit 40 kB); lazy PDF + TTF **551.24 kB** gz (limit 600 kB) |

**Engineering notes / deviations (agent decisions, flagged for review)**
- **size-limit budget definition changed (disclosure).** The M3 "initial" budget glob summed every non-PDF JS file, which after M4 would also count lazy chunks (≈ 181.5 kB under the old glob, i.e. over 180 kB). Budget 1 is now the true entry graph (`index-*.js` + `rolldown-runtime-*.js`); `build/brandGuard.test.ts` asserts that `index.html` references only those files and the entry statically imports nothing else. A new budget 3 caps all lazy app chunks at 40 kB, so total non-PDF JS remains bounded (≈ 180 kB).
- **`licenseFragment.ts` split out of `licenseVerify.ts`** (re-exported, API unchanged) so `@noble/ed25519` is not reachable from the entry graph.
- **`licenseKeysFor(devKeys | null)`** (was `{ allowDevKeys }` in the red tests; same assertions) and `/* @__PURE__ */ Object.freeze` so a build with `__ALLOW_DEV_LICENSE_KEYS__ = false` contains no dev-k1 string (asserted by the brand-guard build test).
- **`packages/storage` declares `"sideEffects": false`** so the raw recovery reader lands in the lazy recovery chunk.
- **`saveProfile` is now transactional and monotonic on `lastSeenAt`**; new `patchProfile` (validated read-modify-write) is used by license, PIN and touch paths.
- **Network counter:** Chromium also creates a resource-timing entry for a CSP-blocked load; entries matching a `securitypolicyviolation.blockedURI` are not double-counted.
- **gitleaks:** the synthetic fragment fixture (`base64url('{"a":1}').base64url('sig')`) was flagged by `generic-api-key`; renamed in the working tree, and `.gitleaksignore` holds one fingerprint for the red commit `5a830b1` only (no path allowlist).
- Test corrections in the green phase (no assertion weakened, only harness fixes + added tests): exact `Passphrase` label match, explicit English locale click where the default Hebrew UI was assumed, wait for the PIN toggle before hiding the page, stack-based `VersionError` injection (Dexie 4 retries unversioned opens), core tests use `globalThis.crypto` (core has no Node types); added storage tests for monotonic `saveProfile` / `patchProfile`, a malformed-link activation test and the entry-graph build test.

**Not verified / open (honest list)**
1. Firefox/WebKit: pending CI. Real iOS Safari / Android Chrome: `persist()` result, blur in the app switcher, PIN lock after backgrounding, `<a download>` of `.enc`/JSON/CSV, restore via the file picker → `manual_pending_m6`.
2. `G3-2`: the founder's glance at `docs/spikes/m3-production-preview/*.png` is still pending (non-blocking, M4-D1).
3. The network counter is best-effort by nature (extensions, service-worker internals and OS traffic are invisible to the page); the airplane-mode walkthrough is the stronger check.
4. `BUNDLED_PUBLIC_KEYS` (production) is empty: production cannot verify any license until the M5 key ceremony. dev-k1 tokens work only in staging builds.
5. New Hebrew vault/licence copy is agent-drafted; native-speaker review pending.

---

## M5 founder decisions (M4 review / M5 approval, 2026-12-17) — recorded BEFORE M5 production code

| # | Decision | Status |
|---|---|---|
| M5-D1 | **M4 local verification approved** (68/68 e2e, real-browser 600k PBKDF2 + AES-GCM atomic round-trip, 165.63 / 180 kB entry graph, `DEV_PUBLIC_KEYS` production tree-shaking guard, M2 recovery export closed, 0 gitleaks findings). Core `apps/web-app` (M0–M4) is feature-complete. **Continuity:** M5 starts from `4803d4f`; the session enforces branch `claude/peaceful-cori-42qe4m`, which already points at `4803d4f` (verified with `git log -n 1` before any edit). | Accepted |
| M5-D2 | **CRITICAL — Production Key Ceremony stays with the founder.** No real production Ed25519 key pair is generated or committed in an agent session (a production private key must never exist in an ephemeral container or a chat transcript). The agent ships: `scripts/keygen.ts` (fresh key pair generated locally by the founder; prints the `BUNDLED_PUBLIC_KEYS` snippet + exact `wrangler secret put` steps; warns never to commit the private key), `scripts/issue-license.ts` (reads the private key + `kid` from env or an outside-repo file and mints canonical signed `paid` / `open_door` tokens offline; unit-tested with ephemeral keys only). `BUNDLED_PUBLIC_KEYS` stays empty in source. A **production key guard** (parallel to the brand guard) fails every production-mode build whose `BUNDLED_PUBLIC_KEYS` holds 0 non-dev keys unless `ALLOW_EMPTY_PROD_KEYS=true` (pre-launch staging only). The ceremony is documented in `RENAME_AND_WIRE_CHECKLIST.md`. `G5-6` uses a staging build + an ephemeral test key pair; zero production secrets in the repo. | Accepted |
| M5-D3 | **Isolated landing (`apps/landing`, G5-1/G5-2):** separate static Vite + React app for `brandConfig.landingOrigin`; zero analytics, zero pixels, zero cookies (ADR-008 stays Draft); local Heebo WOFF2 only; own Cloudflare Pages `public/_headers` (strict CSP, `frame-ancestors 'none'`, `nosniff`, `no-referrer`). Bilingual HE (`rtl`, natural feminine Hebrew) + EN (`ltr`) through `brandConfig.ts`, passing the `copy-audit` rules; identity-first copy (`להרגיש שוב כמו עצמך` / `Feel like yourself again`, `את לא מדמיינת` / `It's not all in your head`, `תגיעי לתור אצל הרופאה רגועה, ברורה ועם כל הנתונים בדף אחד`). Single conversion goal: calm CTA for the 14-day trial without a card (`checkoutMode: 'license_only'` → `brandConfig.appOrigin`); fair one-time price placeholder (`$19 / 69 ש"ח`) centralized in `brandConfig.ts`; quiet Open Door copy. Sections: hero (single CTA above the fold), interactive sample A4 report preview (no login, `packages/core` `reportModel` on synthetic HE + EN data with `1.5 pumps` gel, a twice-weekly patch and BMS bleeding mapping, HE/EN toggle), verifiable privacy comparison + proof, brand story + fair pricing + Open Door, 5 objection FAQs, SEO title ≤ 60 / meta ≤ 155 chars, legal pages (Privacy Policy; Terms of Use — 18+ only + non-diagnostic disclaimer; 30-day Refund Policy). Gates: Lighthouse mobile median of 3 ≥ 95 in all 4 categories (LCP ≤ 2.0 s, TBT ≤ 150 ms, CLS ≤ 0.05; throttling profile documented honestly); axe 0 serious/critical in light/dark × HE/EN; Playwright G5-2 for preview + language toggle + zero external requests. | Accepted |
| M5-D4 | **Provider-agnostic license Worker (`workers/license-issuer`, G5-3/4/5/7):** Cloudflare Worker + D1 migration `processed_events(event_id_hash TEXT PRIMARY KEY, tier TEXT NOT NULL, created_at TEXT NOT NULL)` — zero PII, no `buyerEmail` column (FD-6; supersedes the SDD §9 `purchases(event_id …)` sketch). `PaymentWebhookAdapter.verifySignature(rawBody, headers, secret)` reads the raw body before `JSON.parse`, verifies with constant-time `crypto.subtle.verify`, rejects timestamps older than 5 min or > 60 s in the future → `401`; `parsePurchaseEvent`. `LicenseDeliveryAdapter.deliver({ buyerEmail, activationUrl, token, tier })` — `buyerEmail` in memory only; automated log-spy test proves neither `buyerEmail` nor the full token is ever logged. Duplicate `event_id` hits the D1 primary-key constraint → idempotent `200`, no second mint/delivery. `mockAdapter.ts`, `mockDelivery.ts`, `paddleStub.ts`, `lemonSqueezyStub.ts`; mock adapters refused by a build-time check AND at runtime when `ENVIRONMENT === 'production'`. | Accepted |
| M5-D5 | **E2E purchase flow & bundle scan (G5-6, G5-8, G5-9):** `@purchase-flow` Playwright E2E against a local Worker/D1 + staging `apps/web-app`: signed mock webhook → D1 row → Ed25519 token → mock delivery `app/#license=<token>` → opened in Playwright → offline activation → fragment stripped via `replaceState` → day-15 PDF download unlocks. `test:bundle-scan` asserts 0 tracker/analytics/pixel domains or SDK signatures and 0 dev public keys in a production-flavour `apps/web-app/dist`. `G5-9`: `RENAME_AND_WIRE_CHECKLIST.md` covers brand/domain swap, pre-Ring-1 origin freeze, real payment/delivery wiring, the Production Key Ceremony and placeholder-flag removal; stays an accurate manual pre-launch gate. | Accepted |
| M5-D6 | **Scope lock:** no live Paddle / Lemon Squeezy keys, no real brand/domain, no Google Drive OAuth. No weakening of CSP / `_headers` or of any M0–M4 test or budget. | Accepted |

**Agent judgment calls made before implementation (flagged for founder review):**
1. **Key guard scope.** The production key guard runs on *every* production-mode `vite build` (independent of `ALLOW_PLACEHOLDER_BRAND`), so a staging build must opt in explicitly with `ALLOW_EMPTY_PROD_KEYS=true` (`build:staging`, the Playwright web server and the brand-guard integration test now pass it; no assertion changed). It also refuses a `dev-` / `e2e-` `kid` or the dev-k1 key material inside `BUNDLED_PUBLIC_KEYS`.
2. **Ephemeral E2E key.** `playwright.config.ts` generates one in-memory Ed25519 key per run (never written to disk) and hands only its *public* key to the staging build through `STAGING_EXTRA_LICENSE_KEYS` (`kid` must start with `e2e-`); the private seed goes to the local Worker through `process.env`. A production build refuses that variable outright, and the bundle scan proves no `e2e-` key reaches a production-flavour build.
3. **Signing lives in core, off the barrel.** `packages/core/src/licenseSign.ts` (pure `@noble/ed25519`, verify-after-sign) is exported only as `@app/core/license-sign`, used by the Worker and the CLI scripts; the web-app never imports it.
4. **Idempotent response.** First delivery and duplicates return the same `200 {"received":true}` body (TEST_PLAN G5-4 "same response"); a duplicate never re-mints or re-delivers. If delivery fails, the row is deleted and `502` is returned so the provider's retry can succeed (at-least-once delivery, never a silently lost license).
5. **`ENVIRONMENT` fails closed:** a missing or unknown value is treated as `production` (mocks refused). A production Worker also refuses `APP_ORIGIN` values containing `example.invalid` or not on `https:`.
6. **Mock webhook signature scheme** (test-only, documented as such): header `x-mock-signature: t=<unix seconds>,v1=<hex HMAC-SHA256(secret, "<t>.<rawBody>")>`. Paddle / Lemon Squeezy stubs refuse every request (`not_wired`) until implemented against the providers' *current* docs during wiring (scope lock; the agent has not verified their schemes).
7. **Event id hashing:** `event_id_hash = SHA-256(provider id + ":" + provider event id)` hex; logs carry only an 8-hex prefix of that hash, the tier and an outcome code.
8. **Mock outbox:** in non-production builds only, the mock delivery keeps the last activation URLs in isolate memory (never the email) behind `GET /__mock/outbox`, so the E2E can open the delivered link. The route is absent from the production entry (mock code is not bundled there).
9. **Landing rendering:** pages are pre-rendered to static HTML at build time (Vite SSR build + Node prerender, one HTML file per page per language) so the LCP text exists without JS; only the sample-report island hydrates. The sample report's static PDFs (HE + EN) are generated at build time by the web-app's own pure `renderReportPdf` (pdf-lib, bundled Heebo TTF) so the downloadable sample is the real 1-page A4 output; the landing page itself never loads pdf-lib.
10. **Sample data is production code, not a test fixture:** `packages/core/src/sampleReport.ts` (subpath export `@app/core/sample`, off the barrel) — fully synthetic, deterministic, labelled "sample data" in the UI.

## M5 evidence (implementation `6dde129` + fix `5d396c6`, verified 2026-12-17T21:16:25Z)

TDD order: `76af9e2` (failing tests: core license-sign / sample / pricing, CLI + bundle-scan, brand-guard key guard, landing copy/SEO/legal, Worker HMAC / idempotency / prod-guard / PII / workerd, Playwright `@purchase-flow`, `@landing`, `@landing-a11y`, Lighthouse harness — every new test file failed to import because no implementation module existed) → `6dde129` (implementation) → `5d396c6` (pre-existing G2-7 flake fixed, see below). All commands run locally (Node v22, Playwright 1.63.0 Chromium headless 390×844, Miniflare 4.20260730.0 / workerd, Lighthouse 13.9.0). GitHub Actions still cannot run (billing) → `ciRunUrl` stays `null`; Firefox/WebKit and CI Lighthouse pending CI. **No production key material was created**: `BUNDLED_PUBLIC_KEYS` is empty; every key used in tests is generated in memory or in `os.tmpdir()` per run.

| Gate / check | Result |
|---|---|
| G5-1 Lighthouse (`pnpm build:landing:staging && pnpm lhci:landing`) | Default mobile, simulated throttling (150 ms RTT, 1.6 Mbps, 4× CPU), median of 3: `/` and `/en/` **100 / 100 / 100 / 100**; LCP **1054 / 1053 ms**, TBT **0 ms**, CLS **0.0006 / 0** |
| G5-2 `pnpm e2e:landing` | **21 passed** — hero (identity-first h1, exactly one primary CTA fully above the fold → `brandConfig.appOrigin`, ≥ 48 px), CSP `default-src 'none'` + `frame-ancestors 'none'` + nosniff + no-referrer, 0 cookies / storage, 0 external requests, 0 CSP violations, fonts only from `/assets/*.woff2`; sample preview (core `reportModel`, synthetic HE+EN: 1.5 pumps gel, twice-weekly 50 mcg/24h patch, BMS bleeding table) with HE/EN toggle; both sample PDFs are 1-page A4; 6 sections + 5 FAQs + hreflang + legal pages; island JS **0.34 kB**; axe 0 serious/critical on 6 pages × light/dark; keyboard skip link + toggle |
| G5-3 `vitest run test/hmac.test.ts` | **14 passed** — bad signature / tampered body / wrong secret → 401; 301 s old → 401, 299 s → 200; 61 s future → 401, 59 s → 200; raw body verified before `JSON.parse`; `crypto.subtle.verify("HMAC", …)` |
| G5-4 `vitest run test/idempotency.test.ts` | **10 passed** — duplicate `eventId` → identical `200 {"received":true}`, 1 row, 1 delivery; direct duplicate insert rejected by the PRIMARY KEY; delivery failure → 502 + row released → retry delivers once |
| G5-5 `vitest run test/prodGuard.test.ts` | **14 passed** — runtime: `ENVIRONMENT` production / missing / `""` / `prod` / `PRODUCTION ` → 503 with mock adapters; production refuses placeholder or http `APP_ORIGIN`, missing secret/key, `dev-` kid; build: production bundle contains no mock code, production build of the staging entry fails with `[mock-guard]` (function + CLI) |
| G5-6 `pnpm e2e --grep @purchase-flow` | **1 passed** — signed mock webhook → staging Worker in workerd + local D1 → Ed25519 token (ephemeral `e2e-` key) → mock outbox link → offline activation → `location.hash` empty → day-15 PDF unlocked (1 A4 page); duplicate webhook → still 1 row / 1 delivery |
| G5-7 `vitest run test/pii.test.ts` | **3 passed** — no email / token / token parts / `#license=` / provider event id in any log line (incl. a delivery error whose message contains both); log keys ⊆ `evt,outcome,status,provider,tier,id`; D1 columns exactly `event_id_hash, tier, created_at` |
| G5-8 `pnpm test:bundle-scan` | Production-flavour web-app build: **15 text assets, 32 signatures, 0 findings**; landing `dist`: 12 assets, 0 findings |
| G5-9 checklist | **manual (pre-launch)** — `RENAME_AND_WIRE_CHECKLIST.md` rewritten (brand + landing, origin freeze, placeholder flags incl. `ALLOW_EMPTY_PROD_KEYS`, payment + delivery wiring, D1/wrangler, §7 Production Key Ceremony `prod-k1`, rotation, compromise); completion needs real infrastructure |
| Worker suite | **43 passed** (5 files, incl. `workerd.test.ts`: real HTTP to the staging bundle in workerd) |
| CLI smoke | `keygen.ts --kid smoke-ephemeral --out <scratch>` → file 0600 outside the repo; `issue-license.ts --tier open_door` link verified with core `verifyLicenseToken` → `ok`; key deleted |
| Full web-app e2e | **70 / 70 passed twice** after `5d396c6` (68 M0–M4 + `@purchase-flow` + G2-7 regression test) |
| Unit | core 591, storage 35, web-app 70, landing 14, Worker 43, scripts 36 — all passed; TZ matrix 4 zones × 591 |
| Coverage (core) | statements 99.57 %, branches 98.2 % (`licenseSign.ts` 89.47 % branches: defensive self-verify + missing-CSPRNG paths) |
| Stryker (core) | 99.24 % total, `clinicalEngine.ts` 100 % |
| Bench G1-18 | 500-day summary median 1.531 ms (< 50 ms) |
| Static | typecheck, lint, lint-rule self-test (27), copy audit (71, incl. sample report + landing copy), brand + key guard (18), state schema (16), `validate:state`: exit 0 |
| gitleaks 8.30.1 | `gitleaks git` (23 commits) + `gitleaks dir` on all source/docs folders: **no leaks found**; no `*.private.key` in the tree |
| Bundle | entry graph **165.69 kB** gz (limit 180); lazy app chunks **14.21 kB** (limit 40); lazy PDF + TTF **551.24 kB** (limit 600) — unchanged budgets |

**Engineering notes / deviations (agent decisions, flagged for review)**
- **Pre-existing G2-7 flake fixed (`5d396c6`, outside the M5 feature scope, disclosed).** The M5 full e2e failed 2/2 on `@a11y G2-7 keyboard-only`; the same test failed 3/10 on the M4 commit `4803d4f`, so it was not caused by M5. Root cause: `Today` rendered its loading `<h1>` at a different tree position than the loaded one → remount → `ScreenTitle`'s focus effect stole keyboard focus after IndexedDB answered. Fix keeps the same element path; new deterministic regression test (exactly one `<h1>` inserted; was 2 on the old code). No assertion changed.
- **Landing = static pre-rendered HTML + 0.34 kB vanilla toggle** (React runs only at build time; no hydration). Sample PDFs are rendered at build time by the app's own `renderReportPdf` from `@app/core/sample`; the build fails on overflow or missing glyphs.
- **Lighthouse harness:** a run with `lhr.runtimeError` (observed once: `NO_NAVSTART` on a cold headless Chrome, all metrics missing) is a tool failure, not a score — it is logged in `summary.invalid` and repeated (max 3 extra). The verified run had 0 invalid runs. Lab numbers only.
- **Bundle scan tightened:** bare 2-letter SDK globals (`ga(`, `hj(`, `ym(`) matched minifier identifiers in the real build (4 false positives). Short globals (`ga`, `gtag`, `fbq`, `twq`, `hj`, `ym`) now match only with their documented string command (`ga('create'`, `fbq("track"` …) plus `GoogleAnalyticsObject` / `_hjSettings`; host patterns unchanged. +7 tests (minified names not flagged, real calls still flagged).
- **Worker runtime kid rule:** production refuses `dev-`/`e2e-` kids (the red test accepts `test-k1` at runtime); the web-app *build* guard additionally refuses `test-` kids in `BUNDLED_PUBLIC_KEYS`.
- **Copy edits in the green phase:** EN home meta description shortened (166 → 154 chars, the red SEO test caught it); EN `langSwitchLabel` → "האתר בשפה עברית" so the accessible name contains the visible text (axe `label-content-name-mismatch`, serious). `copyFor()` returns filled copy; refund-window literals in titles are unit-tested against `brandConfig.refundWindowDays`.
- **Core:** `generateLicenseKeyPair` takes the CSPRNG from `globalThis.crypto` behind a minimal type (core has no DOM/Node typings).
- **Test-harness corrections (no assertion weakened):** own red-test typo "Twice weekly" → "Twice a week" (the existing i18n string); landing e2e JSON imports need `with { type: "json" }` under Playwright's loader; added tests: wrong-length random / short key, refund-literal sync, bundle-scan minifier cases, G2-7 regression.
- **Tooling:** ESLint ignores generated `dist-ssr/`, `dist-scan/`, `lighthouse-results/`; CI gains `test:bundle-scan`, landing e2e (3 engines) and landing Lighthouse, job timeout 20 → 40 min. The Worker bundle is 0.81 MB unminified (Zod + noble); Cloudflare size limits not checked against an account.

**Not verified / open (honest list)**
1. Firefox/WebKit (web-app + landing) and Lighthouse on a GitHub runner: pending CI. Real iPhone / Android: landing rendering, sample PDF download, purchase link → activation → `manual_pending_m6`.
2. `wrangler.toml` and the `wrangler secret put` stdin pipe were never run against a Cloudflare account (no wrangler in the session); D1 ids are `TODO-*`.
3. Paddle / Lemon Squeezy signature schemes and payloads are NOT implemented or verified (stubs return 501 by design); real delivery adapter absent (`unwiredDelivery` throws → 502).
4. `BUNDLED_PUBLIC_KEYS` is empty: production builds pass only with `ALLOW_EMPTY_PROD_KEYS=true` (staging opt-in) until the founder's Key Ceremony.
5. Landing legal pages are drafts ("pending legal review"); Hebrew landing copy is agent-drafted — native-speaker review pending; price `$19 / 69 ש״ח` is a placeholder.
6. G5-9 stays `manual_pending_m6` until the checklist is completed on real infrastructure.
