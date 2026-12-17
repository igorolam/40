# CLAUDE.md — Engineering Contract

Local-first women's health & HRT tracking PWA (`apps/web-app`), isolated marketing site (`apps/landing`), and an offline license-issuing Cloudflare Worker (`workers/license-issuer`).

This file is a **pointer-based contract**. Details live in `docs/`. Read them before acting.

| Need | Read |
|---|---|
| Architecture, schema, threat model, CSP | `docs/SDD.md` |
| Authoritative decisions (ADR-001..008) | `docs/DECISIONS.md` |
| Active milestone & gate status | `docs/project-state.json` |
| Pass/Fail test matrix | `docs/TEST_PLAN.md` |
| Rollout rings, rollback, legal | `docs/LAUNCH_RUNBOOK.md` |
| Deferred brand/domain/payment wiring | `docs/RENAME_AND_WIRE_CHECKLIST.md` |
| Copy tone, banned words, HRT presets | `docs/VOICE_OF_CUSTOMER.md` |

## Language policy
- Repository content (docs, code comments, commit messages, test names): **English**.
- Chat with the founder (plans, questions, Top-5 Sync Reports): **natural Hebrew**; file names, code symbols and technical terms stay in English.

## Deferred decisions — never block on these
1. **Brand & domain** — all display strings/origins live in `packages/core/src/brandConfig.ts` (`isPlaceholder: true`, `example.invalid` origins). CI fails production builds containing placeholders unless `ALLOW_PLACEHOLDER_BRAND=true` (staging/preview only).
2. **Origin = data identity** — IndexedDB and PWA `manifest.id`/`scope` are origin-bound. DB name `local-health-vault` is brand-independent. Production origin is frozen **before Ring 1**, otherwise a guided `.enc` export → import migration is mandatory.
3. **Payment & delivery** — `PaymentWebhookAdapter` + `LicenseDeliveryAdapter`; mock adapters are refused at build time AND runtime when `ENVIRONMENT === 'production'`.
4. **Google Drive sync** — `enableDriveSync: false` by default; `localEncFile` is the only production transport until GIS CSP needs are verified against official docs.

## Non-negotiable rules
1. **Origin isolation (ADR-001):** zero analytics/pixels/telemetry/CDN fonts in `apps/web-app`; CSP via hosting headers; `0` cross-origin requests (Playwright gate).
2. **Non-diagnostic (ADR-005):** factual log only. No diagnoses, dose advice, or health scores. Clinical constants only in `clinicalRules.ts` with cited source; clinical strings are snapshot-locked.
3. **Pure core (ADR-002):** `packages/core` has zero browser/IndexedDB deps. Dexie lives in `packages/storage`. Migrations are additive only (expand/contract).
4. **Civil dates:** keys are local `YYYY-MM-DD`; integer civil-day math only. Never `toISOString().slice(0,10)`, never `+ 86_400_000`.
5. **Exact doses:** integer rationals (`3/2`, `1/8`), never floats.
6. **Crypto (ADR-003/006):** `.enc` = AES-256-GCM + PBKDF2-SHA256 600k with AAD-bound header; atomic restore. PIN is a visual privacy screen, not encryption. License tokens via URL fragment only, verified with `@noble/ed25519`, `kid`-based rotation.
7. **Security hygiene:** TS `strict` + `noUncheckedIndexedAccess`; ESLint bans `dangerouslySetInnerHTML`, `innerHTML`, `eval`, physical-direction Tailwind utilities; Zod on every input/import; CSV formula-injection escaping; no private keys in Git.
8. **Calm UX:** 48px targets, logical CSS only, no streaks, no red overdue badges, no dark patterns, WCAG AA verified with axe-core.
9. **Scope lock & honesty:** implement only `activeMilestone`. Never weaken, skip, or delete a failing test. A gate is `passed` only with `evidence.commitSha` + `verifiedAt`. Anything not verified on a real device is `manual_pending_m6`. Unverified assumptions are labeled as such.

## 5-step workflow (every task / milestone)
1. **Explore** — read `CLAUDE.md`, `docs/SDD.md`, `docs/project-state.json`, `docs/DECISIONS.md`. No edits.
2. **Plan + Founder Approval** — exact files, edge cases, binary Pass/Fail checks. **Stop and wait for approval** before production code.
3. **TDD** — failing tests first, covering every gate of the milestone.
4. **Implement & Verify** — minimal code until typecheck, lint, tests, Playwright, and budgets pass. Record real command output as evidence.
5. **Handoff** — update `docs/project-state.json` (with evidence) and `docs/DECISIONS.md`; emit the Hebrew Top-5 Sync Report.

## Hebrew Top-5 Sync Report (end of every milestone, exact format)
- **סטטוס אבן דרך:**
- **מה נבנה והיכן:**
- **תוצאות אימות (Pass/Fail + ראיות):**
- **סיכונים / חסמים / מה לא אומת:**
- **הצעד הבא לאישור:**
