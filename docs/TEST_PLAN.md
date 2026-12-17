# Test Plan — Binary Pass/Fail Matrix

Every gate maps to a gate ID in `docs/project-state.json`. A gate passes only with recorded evidence (`commitSha`, `ciRunUrl` or attached output, `verifiedAt`).
Statuses: `pending` · `passed` · `failed` · `manual_pending_m6`.

**Honesty rule:** Playwright WebKit on Linux is not iOS Safari. Anything that depends on real iOS behavior is `manual_pending_m6` until run on a physical iPhone.

## 1. Tooling
| Layer | Tool |
|---|---|
| Unit / domain | Vitest (branch coverage via v8), `fast-check`, Stryker (mutation) |
| Storage unit | Vitest + `fake-indexeddb` |
| E2E | Playwright (Chromium, Firefox, WebKit) at `390x844` |
| Accessibility | `@axe-core/playwright` + manual keyboard/screen-reader review |
| Budgets | `size-limit`, Lighthouse CI (median of 3, fixed mobile throttling) |
| Supply chain | `gitleaks`, license checker, Dependabot, SHA-pinned Actions |

## 2. Timezone matrix
Run the full `packages/core` suite with `TZ` set **before process start**:
`Asia/Jerusalem`, `America/Los_Angeles`, `Pacific/Auckland`, `UTC`.
Playwright E2E date tests repeat with `timezoneId` set to `Asia/Jerusalem` and `Pacific/Auckland`.

## 3. M0 — Scaffold & security baseline
| ID | Assertion | Pass condition |
|---|---|---|
| G0-1 | `tsc --noEmit` across workspace | exit 0 |
| G0-2 | ESLint | exit 0, 0 warnings |
| G0-3 | Lint rule self-test | fixtures containing `ml-4`, `text-left`, `dangerouslySetInnerHTML`, `el.innerHTML =`, `eval(` each produce an error; allowlisted `left-1/2 -translate-x-1/2` produces none |
| G0-4 | Boot network | 0 requests to any origin other than the app origin |
| G0-5 | Layout | `scrollWidth <= clientWidth` at 390x844 in `he` and `en` |
| G0-6 | PWA | manifest parses and has required fields; SW `activated`; reload with `context.setOffline(true)` renders app shell |
| G0-7 | CSP | CSP present as HTTP header on document and `sw.js`; 0 `securitypolicyviolation` events on boot; spike decision on `blob:` / `'unsafe-inline'` logged |
| G0-8 | Caching headers | `index.html`, `sw.js` respond with `Cache-Control: no-cache` |
| G0-9 | Bundle | initial gzipped JS ≤ 180 KB |
| G0-10 | Brand guard | production build with `isPlaceholder: true` fails; same build with `ALLOW_PLACEHOLDER_BRAND=true` succeeds |
| G0-11 | CI hygiene | gitleaks clean; every `uses:` pinned to a 40-char SHA; `pnpm install --frozen-lockfile --ignore-scripts` |
| G0-12 | State validator | fixture with `passed: true` and null evidence is rejected |
| G0-13 | a11y | axe: 0 serious/critical, light + Warm Dark Mode |

## 4. M1 — Domain core (pure TDD)
| ID | Assertion | Pass condition |
|---|---|---|
| G1-1 | Coverage | branch ≥ 95% on `packages/core` (exclusions listed in config) |
| G1-2 | Mutation | Stryker score on `clinicalEngine.ts` ≥ threshold recorded in `DECISIONS.md` before implementation |
| G1-3 | Property tests | `addDays(d, n)` then `diffDays` round-trips; ordering preserved; for all d in 1900–2100 |
| G1-4 | TZ matrix | all 4 zones green |
| G1-5 | DST | civil keys around Israel DST transitions (late March, late October) never shift or duplicate |
| G1-6 | Rational doses | `3/2 pumps`, `1/8`, `1/10` tube stored and summed exactly; round-trip through Zod and `.enc` unchanged |
| G1-7 | Event sourcing | derived current dose equals last non-voided event; `voidsEventId` removes; `correctsEventId` replaces; history length never decreases |
| G1-8 | Window boundaries | change: day 89, 90 → within; 91 → beyond. Initiation: 179, 180 → within; 181 → beyond |
| G1-9 | Clock rules | testosterone/supplement events don't reset; stop→restart starts fresh 180 d |
| G1-10 | Context rules | `hasUterus=false` → no progestogen mapping/notes; contraception present → no HRT window flags + neutral label |
| G1-11 | Clinical strings | snapshot match; every `clinicalRules` entry has `sourceName`, `publishedAt`, `version`, `url`, `verificationStatus` |
| G1-12 | Vault | wrong password rejected; 1-bit flip in ciphertext, tag, salt, iv, or any header field rejected; serialized `.enc` contains none of the seeded plaintext marker strings |
| G1-13 | Atomic restore | > 10 MB rejected; Zod failure → DB byte-identical to before |
| G1-14 | License | paid + open_door valid; 1-bit tamper, unknown `kid`, non-canonical payload rejected |
| G1-15 | Trial | clock moved back does not reduce elapsed days; restore keeps earliest `trialStartedAt` |
| G1-16 | CSV | cells starting `=`, `+`, `-`, `@`, `\t`, `\r` prefixed with `'` |
| G1-17 | Grapheme limit | 280 emoji/niqqud clusters accepted, 281 rejected |
| G1-18 | Perf | 500-day summary median < 50 ms over 30 runs |
| G1-19 | Storage | Dexie unit tests on `fake-indexeddb`; additive migration v1→v2 test keeps all data |

## 5. M2 — UI flows
| ID | Assertion | Pass condition |
|---|---|---|
| G2-1 | Check-in taps | typical entry completed in ≤ 5 taps (counted by test) |
| G2-2 | Gentle mode | adherence controls absent from Today when `isOnHrt=false`; HRT tab present with gentle "log a supplement / start tracking" options (M2-D1 refines the original "HRT tab absent") |
| G2-3 | Dose wizard | event count +1; prior events unchanged |
| G2-4 | Offline persistence | data present after reload with `setOffline(true)` |
| G2-5 | Auto-save flush | write committed after `visibilitychange: hidden` / `pagehide` within debounce window; quota error shows calm message |
| G2-6 | Multi-tab | second tab with newer schema triggers reload prompt; `VersionError` shows recovery UI |
| G2-7 | a11y | axe 0 serious/critical; full flow keyboard-only |
| G2-8 | Copy audit | no banned term (see `VOICE_OF_CUSTOMER.md`) in `he.json`/`en.json` |
| G2-9 | Midnight | mocked clock crossing 00:00 updates "Today" |

## 6. M3 — PDF
| ID | Assertion | Pass condition |
|---|---|---|
| G3-1 | Spike | written comparison (pdf-lib+fontkit+bidi-js vs @react-pdf/renderer): bundle size, time, BiDi correctness, font format; ADR-004 finalized |
| G3-2 | Visual BiDi | manual: HE sentences, `Oestrogel 1.5 pumps`, `mcg/24h`, dates, `1/8` render in correct order; screenshots attached |
| G3-3 | 1 page + timing | page count = 1, MediaBox 595.28×841.89 pt (A4), generation < 1.5 s offline |
| G3-4 | Stress | max-length names/notes, 3 questions, ≥ 20 dose events → still 1 page (defined truncation rules) |
| G3-5 | Content | disclaimer, safety footer, bleeding table present |
| G3-6 | B&W | grayscale render readable (manual); physical print in M6 |

## 7. M4 — Vault, resilience, licensing
| ID | Assertion | Pass condition |
|---|---|---|
| G4-1 | Counter | labeled "Best-effort local check"; increments on CSP violation |
| G4-2 | persist() | called; UI shows actual returned value |
| G4-3 | PIN | blur on `visibilitychange`; copy states "not encryption" |
| G4-4 | Vault cycle | seed 90 d → export → wipe → restore → deep equality 100% |
| G4-5 | Redaction | `pinHash`, `licenseToken` absent from JSON, CSV, decrypted `.enc` |
| G4-6 | Trial gate | day 15: check-in + all exports work; new PDF gated |
| G4-7 | License | `#license=` valid tokens unlock offline; URL has no fragment afterwards; invalid shows calm error; `?license=` ignored |
| G4-8 | XSS | `<img src=x onerror=alert(1)>` in every free-text field renders as text in UI and PDF; no dialog fired |

## 8. M5 — Landing & Worker
| ID | Assertion | Pass condition |
|---|---|---|
| G5-1 | Lighthouse (`pnpm build:landing:staging && pnpm lhci:landing`) | Lighthouse default mobile, simulated throttling (150 ms RTT, 1.6 Mbps, 4× CPU), `/` and `/en/`: median of 3 valid runs ≥ 95 in Performance, Accessibility, Best Practices, SEO; LCP ≤ 2.0 s, TBT ≤ 150 ms, CLS ≤ 0.05 (tool-failure runs with `runtimeError` are discarded, logged and repeated) |
| G5-2 | Landing (`pnpm e2e:landing`) | sample A4 preview (core `reportModel`, synthetic HE+EN) with HE/EN toggle and real 1-page A4 sample PDFs, no login; one primary CTA above the fold; strict `_headers`; 0 cookies/storage; 0 external requests; axe 0 serious/critical light/dark × HE/EN |
| G5-3 | HMAC (`test/hmac.test.ts`) | bad signature → 401; timestamp > 5 min old or > 60 s in the future → 401; raw body verified before `JSON.parse` |
| G5-4 | Idempotency (`test/idempotency.test.ts`) | same `eventId` twice → one D1 row (PRIMARY KEY), identical 200, one delivery |
| G5-5 | Prod guard (`test/prodGuard.test.ts`) | prod build containing mock adapter fails (`[mock-guard]`); runtime with `ENVIRONMENT=production` (or unknown/missing) refuses mock → 503 |
| G5-6 | Purchase E2E (`pnpm e2e --grep @purchase-flow`) | signed mock webhook → local workerd Worker + D1 → Ed25519 token (ephemeral `e2e-` key) → mock delivery link → offline activation via fragment → fragment stripped → day-15 PDF unlocks |
| G5-7 | PII (`test/pii.test.ts`) | captured logs contain no email/token/event id; D1 columns exactly `event_id_hash, tier, created_at` |
| G5-8 | Bundle scan (`pnpm test:bundle-scan`) | no known tracker domains/SDK signatures and no dev/e2e license keys in a production-flavour `apps/web-app` build |
| G5-9 | Checklist (manual, pre-launch) | every box of `RENAME_AND_WIRE_CHECKLIST.md` completed by the founder on real infrastructure |

## 9. M6 — Physical-device PVT (all `manual_pending_m6`)
**iOS Safari (record iOS version and device model):**
- [ ] Data entered in a Safari tab, then Add to Home Screen → record whether data is visible in the installed PWA (expected: isolated; verify).
- [ ] `persist()` return value in tab vs installed PWA.
- [ ] Clear Safari history/website data → confirm data loss scope → restore from `.enc`.
- [ ] Airplane mode: full check-in, PDF, export.
- [ ] Print PDF on a physical B&W printer; readable.

**Android Chrome:**
- [ ] Install, offline use, `.enc` restore, PDF print.

**Process:**
- [ ] 60-second clinician readability review of the PDF.
- [ ] `< 60s` hosting rollback rehearsal; verify client picks up previous build on reload.
- [ ] Clinician sign-off + legal SaMD / Amendment 13 review recorded (Ring 2 gate).
- [ ] Production origin frozen; placeholder flag removed; ADR-008 decided (Ring 3 gate).
