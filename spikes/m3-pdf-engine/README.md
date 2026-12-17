# THROWAWAY — M3 Step 1 PDF engine spike (G3-1)

Not part of the pnpm workspace and never imported by `apps/*` or `packages/*`. Report: `docs/spikes/M3_PDF_ENGINE_SPIKE.md`.
Remove after ADR-004 is accepted: `git rm -r spikes/m3-pdf-engine`.

- `src/engineA.js` — pdf-lib + @pdf-lib/fontkit + bidi-js (logical wrap → UAX#9 per line → visual draw).
- `src/engineB.js` — @react-pdf/renderer.
- `src/fixture.js` — 90-day + 20-dose-event stress data and the mixed HE/EN fixture.
- `run-spike.mjs` — serves `dist/` with the production `_headers` via `apps/web-app/scripts/serve-dist.mjs`, runs both candidates in Chromium (click-triggered, see report §1), writes PDFs/PNGs/JSON to `out/`.
- `relaxed_headers_INFORMATIONAL_ONLY` — production CSP + `'wasm-unsafe-eval'` + `connect-src data:`; used only to see Candidate B's rendering. Never a deployment candidate.
