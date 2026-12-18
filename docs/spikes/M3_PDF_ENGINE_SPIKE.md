# M3 Step 1 — PDF engine spike report (G3-1)

**Date:** 2026-12-17 · **Base commit:** `0d6e958` · **Status:** spike complete; **ADR-004 Accepted** (Candidate A) by the founder at M3 Step 2 approval.
**Spike code:** removed from the tree in M3 Step 2 (`git rm -r spikes/m3-pdf-engine`, decision M3-D5); it remains retrievable at commit `7a9a845` (`git show 7a9a845:spikes/m3-pdf-engine/src/engineA.js`). This report and its evidence PNGs/JSON are kept permanently as ADR-004 audit evidence.
**Evidence:** `docs/spikes/m3-pdf-engine/` (PNGs rendered from the generated PDFs with `pdftoppm`, raw harness JSON).

## 1. Method

- Both candidates built by Vite 8.4.4 into one page whose entry eagerly imports React 19.3.1 + ReactDOM (as the app does), so each engine is a **lazy chunk** measured without React.
- Served by the app's own `apps/web-app/scripts/serve-dist.mjs` with the **exact production `apps/web-app/public/_headers`** (`script-src 'self'`, no `unsafe-eval`, no `wasm-unsafe-eval`, `connect-src 'self'`, no `unsafe-inline`).
- Playwright 1.63.0 / Chromium headless, 390×844. `securitypolicyviolation` events captured by an init script, console CSP messages, page errors and any non-origin request recorded.
- **Harness pitfall found and fixed:** code invoked *directly* from `page.evaluate` bypasses Chromium's CSP eval check (`new Function` succeeded). Every engine run and control is therefore started from a real button click (page event handler). After the fix all four positive controls are blocked: `WebAssembly.compile` (`wasm-eval`), `new Function` (`eval`), `fetch(data:)`, `fetch(blob:)`. **M3 Step 2 e2e specs must follow the same rule.**
- Fixture (`src/fixture.js`): 90 days of check-ins + 20 dose events (stress input), multi-line Hebrew paragraph, the required mixed tokens (`אסטרוג'ל / Oestrogel — 1.5 לחיצות (pumps)`, `50 mcg/24h`, `1/8 שפופרת`, `2026-12-17`, `n=12`), a 3-column symptoms table, a **4-column RTL bleeding table** with wrapping cells, disclaimer + safety footer (founder-approved refined copy), and the `cycle_days` regimen line.
- Each PDF: `pdfinfo` (pages, page size) → `pdftoppm -r 110/200` → PNG inspected visually (not only text extraction).

## 2. Results

| Criterion | A: `pdf-lib` 1.17.1 + `@pdf-lib/fontkit` 1.1.1 + `bidi-js` 1.1.0 | B: `@react-pdf/renderer` 4.9.2 |
|---|---|---|
| **1. Production CSP** | **PASS** — 0 violations, 0 console CSP errors, 0 foreign requests (he + en). Fonts loaded via `fetch()` of same-origin hashed `.ttf`; download via `<a download href=blob:>` (6/6 downloads fired). | **FAIL** — Yoga layout ships as base64 WASM: `connect-src` blocks `fetch(data:…)` and `script-src` blocks `WebAssembly.instantiate` (`wasm-eval`) → `RuntimeError: Aborted(CompileError…)`, no PDF. Needs **both** `'wasm-unsafe-eval'` and `connect-src data:`. |
| **2a. Multi-line Hebrew wrap** | **PASS** — lines broken in logical order, then reordered per line; line 1 above line 2; trailing `.` / `,` / `)` on the correct (left) side (`A-he-zoom-header-wrap.png`). | **FAIL** (only measurable under relaxed CSP): sentence-final periods on the wrong side, bullets `•` on the wrong edge, `תקופה:` line segments scrambled (`B-he-RELAXED-csp-informational.png`). |
| **2b. Mixed HE/EN/numbers/units** | **PASS with rule** — UAX#9-correct, identical to browser behaviour. Bare tokens reproduce the same hazards the app avoids with `<bdi dir="ltr">` (`Estradot 50 mcg/24h 2` glues the `2`; `Oestrogel — 1.5` becomes one LTR run). Wrapping tokens in **LRI…PDI** (U+2066/U+2069) fixes both (`A-he-zoom-regimen-bidi.png`, raw vs isolated lines side by side). Controls are stripped after reordering, no tofu. | **FAIL** — textkit does not honour isolates: LRI/PDI drawn as junk glyphs (`1.5f — Oestrogelf/`). |
| **2c. 4-col RTL table + disclaimer + footer** | **PASS** — first logical column at the right edge, wrapped Hebrew cells, `מ־90` maqaf renders, footer pinned at page bottom (`A-he-zoom-bleeding-table.png`, `A-he-zoom-footer.png`). | Table column order OK (`row-reverse`); footer punctuation wrong. |
| **2d. Single A4 page** | **PASS** — `Pages: 1`, `595.28 x 841.89 pts (A4)` (he, en, all runs). | `595.28 x 841.89` only after removing `wrap={false}` (with it, page height shrank to content: 729.7 pt — a trap for Step 2 if B were used). |
| **3a. Initial bundle impact** | Engine code in initial chunk: **0 B**. Entry delta for lazy wiring (preload helper + spike glue) **+1.9 kB gz** → projected ≈ 148.2 kB / 180 kB. | Same mechanism (but irrelevant given CSP fail). |
| **3b. Lazy chunk (gzip)** | `engineA` 504.6 kB + `bidi` 5.9 kB = **510.5 kB JS** + 2 TTF 65.5 kB raw (41.8 kB gz) ⇒ **≈ 552 kB gz total**. Breakdown (alone): `pdf-lib` 174.7, `@pdf-lib/fontkit` 341.0 (pre-bundled: brotli/WOFF2 decoder + Unicode tables), `bidi-js` 5.8. | `engineB` 461.1 kB gz JS (+ fonts), excluding React. |
| **3c. Generation time (90 days + 20 dose events)** | Cold (chunk + font fetch + render): **240–273 ms**; warm median **58–75 ms**. **4× CPU throttle**: cold 8 samples 735–1195 ms (median 953 ms), warm median 247–366 ms. All **< 1.5 s**. | Relaxed CSP only: cold 296–365 ms, warm 46–56 ms; 4× CPU cold 1200–1319 ms. |

**Verdict: Candidate A.** B is disqualified on criterion 1 (would require weakening ADR-001 CSP twice) and additionally fails Hebrew BiDi quality even when CSP is relaxed.

## 3. Engineering findings that Step 2 must lock with tests

1. **fontkit auto-reverses RTL strings.** `@pdf-lib/fontkit` detects the script of each string and reverses glyphs when it is Hebrew; pdf-lib passes no direction. Feeding a pre-reordered visual line therefore double-reverses it (negative control `A-he-NEGATIVE-no-fontkit-ltr-pin.png`: mirror-garbled Hebrew, while some mixed lines survive — inconsistent and dangerous). Fix used: wrap the object passed to the **public** `PDFDocument.registerFontkit()` so `layout()` always gets `direction: 'ltr'` ("visual order in, glyphs out"). Needs a unit test on glyph order.
2. **`bidi-js` API asymmetry.** `getMirroredCharactersMap(str, result.levels)` takes the raw levels array while `getReorderSegments(str, result)` takes the result object; passing the result object silently mirrors nothing (first spike run rendered `)90 ימים(`). Needs a unit test on `(` / `)` in RTL runs.
3. **Isolation is mandatory for tokens.** The report model must wrap every Latin brand, unit, dose, date and `n=` token in LRI…PDI (PDF-side equivalent of `<bdi dir="ltr">`) and strip all bidi controls after reordering.
4. **Numeric ranges** (`0–3`, `1–12` with en dash) render R→L per UAX#9, exactly as in the app UI. Recommend keeping UAX#9 behaviour (consistent with screen) unless the founder prefers isolating ranges — open question for Step 2.
5. **Text layer is visual order.** `pdftotext` re-applies bidi and extracts readable Hebrew, but copy/paste in some viewers and screen readers may get reversed text; the PDF is untagged. Acceptable for a printed 1-page clinician handout; record as known limitation.
6. **Offline:** `apps/web-app/vite.config.ts` Workbox `globPatterns` is `**/*.{js,css,html,woff2,png,webmanifest}` — **`ttf` is missing**, so the PDF would fail offline on a fresh SW. Step 2 adds `ttf` (chunk is 1.13 MB raw, below Workbox's 2 MiB default limit).
7. **Bundle budget measurement:** `apps/web-app/.size-limit.json` globs `dist/assets/*.js`, which would count the 510 kB lazy chunk against the 180 kB initial cap. Step 2 must measure the **initial** graph only (entry + static imports) and add a separate lazy-PDF ceiling (proposal: ≤ 560 kB gz incl. fonts) — a measurement fix, not a weakened budget.
8. **Cold-start margin on slow phones** (4× throttle median 953 ms, worst 1195 ms): prefetch the PDF chunk + fonts at idle when the Doctor Report tab opens; real-device timing is `manual_pending_m6`.
9. **Possible size reduction (not done, optional):** `@pdf-lib/fontkit` bundles a WOFF2/brotli decoder we never use; trimming would need a fork/patch — not recommended for M3.

## 4. `cyclicalMode === 'cycle_days'` in the PDF (edge note for Step 2 planning)

`clinicalEngine.progestogenPhaseOn` returns `null` for `cycle_days` (clinician rule pending). Proposal — render only recorded facts, never a phase:
- **Regimen section:** the item's own recorded schedule, reusing the existing UI string `hrt.cyclical.cycle_days` ("ימים {from}–{to} של המחזור שלי") plus `clinical.cyclical.duration.*`.
- **Bleeding table:** the "window" column keeps using only the initiation / change windows (independent of phase). **No phase column or value** is printed for any date when the item is `cycle_days`; the PDF never infers "on/off" from calendar dates.
- Optional single factual note (new string, needs founder/clinician approval and a snapshot): "במצב ספירה לפי ימי המחזור, האפליקציה אינה מחשבת את שלב הפרוגסטוגן בתאריך מסוים." The spike rendered a draft variant ("שלב לא חושב") only as layout filler; it is not proposed copy.

## 5. Not verified / limits (honest list)

1. Chromium only (Playwright 1.63.0 headless, Linux). Firefox/WebKit pending CI; iOS Safari / Android Chrome real devices (WASM-free path, download UX, Files/Share sheet, timing) → `manual_pending_m6`.
2. 4× CPU throttling is an emulation, not a low-end phone.
3. Visual inspection was done by the agent on `pdftoppm` (Poppler) rasters only — not in Acrobat, Chrome's PDF viewer or iOS Quick Look; native Hebrew reader review still required (G3-2 is manual).
4. Fixture is spike data; G3-3 (3 HRT products) and G3-4 (max-length stress → exactly 1 page) are Step 2 gates and were **not** executed here.
5. Black-and-white print contrast (G3-6) not assessed.
6. Under relaxed CSP, B used the spike's simple styles; its line height differs from A. The BiDi defects listed are independent of styling.

## 6. Reproduce

```bash
git worktree add /tmp/spike 7a9a845 && cd /tmp/spike/spikes/m3-pdf-engine   # spike code lives only in history now
npm install --ignore-scripts --no-audit --no-fund
npx vite build
node run-spike.mjs                                   # production _headers
TAG=relaxed HEADERS_FILE=$PWD/relaxed_headers_INFORMATIONAL_ONLY node run-spike.mjs   # informational only
COLD_SAMPLES=7 TAG=cold node run-spike.mjs           # repeated cold runs at 4x CPU
node measure-libs.mjs && node measure-entry.mjs      # bundle numbers
```
Requires Poppler (`pdfinfo`, `pdftoppm`, `pdftotext`) and Playwright's Chromium.
