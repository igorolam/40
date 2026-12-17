# Heebo static TTF subset (M3 PDF spike input)

- Source: `@fontsource/heebo@5.3.1` WOFF2 subsets (`latin` + `hebrew`, wght 400 and 700), decompressed to TrueType (`glyf`) and merged with `fontTools.merge`.
- License: SIL Open Font License 1.1 (see `OFL.txt`). Copyright 2014 The Heebo Project Authors.
- **Not shipped in `apps/web-app/dist`** and not referenced by the app; the M3 spike will lazy-load it for `fontkit` / `pdf-lib` (ADR-004: do not assume WOFF2 support).
- Regenerate: see commands recorded in `docs/DECISIONS.md` ("M0 evidence").
