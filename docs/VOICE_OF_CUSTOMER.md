# Voice of Customer

**Source:** founder-supplied distillation referred to as `[DUET_REPORT_04]`. The underlying report is **not in this repository**; the content below is limited to what the founder provided in the Phase 0 brief. Nothing here was added from external research by the agent.

**Data limitation:** peer-to-peer Hebrew-language data for the 32–40 segment is limited. Treat Hebrew phrasing as hypotheses to validate in Ring 1 interviews.

## 1. Language bank (lead with identity and clarity, not clinical stages)
| Intent | Hebrew | English |
|---|---|---|
| Identity | להרגיש שוב כמו עצמך | Feel like yourself again |
| Validation | את לא מדמיינת | It's not all in your head (use only as reassurance copy, never as a dismissal) |
| Clinical clarity | תמונה ברורה לרופאה | A clear picture for your doctor |

Rules:
- Natural feminine Hebrew addressing the user.
- Hebrew plurals via `Intl.PluralRules` (one / two / other): `יום אחד` / `יומיים` / `3 ימים`.
- Mixed tokens wrapped in `<bdi dir="ltr">` (e.g., `Oestrogel 1.5 pumps`, `mcg/24h`); user free text with `dir="auto"`.
- Terminology: US copy prefers `hormone therapy` / `MHT`; UK copy uses `HRT`.
- PCOS: never reduce to cysts, weight, or fertility. Founder note: possible 2026 naming shift to "PMOS" — **agent has not verified**; do not change user-facing terminology until verified and clinician-approved.

## 2. Banned copy (enforced by automated copy-audit test over `he.json` and `en.json`)

**Hebrew:** `משוגעת`, `מגזימה`, `מבוגרות`, `סובלת`, `ציסטות` (when used as the sole PCOS explanation).

**English:** `aging`, `ageing`, `old`, `past it`, `moody`, `sweaty`, `grumpy`, `difficult`, `crazy`, `just stress`, `all in your head`, `too young`, `just lose weight`, and `replacement` in US copy.

Implementation notes for the test:
- Match on word boundaries, case-insensitive (`old` must not match `hold`/`bold`).
- **Decided (FD-4):** the reassurance phrase `It's not all in your head` is on an explicit phrase allowlist (matched whole-phrase, case-insensitive, straight or curly apostrophe). Bare `all in your head` and `just in your head` remain blocked everywhere else.
- `ציסטות` rule requires context: flag every occurrence for manual review rather than auto-fail, unless the founder prefers a hard ban.
- Hebrew matching must account for prefixes (`ו`, `ה`, `ש`, `ב`, `ל`, `מ`, `כ`).

## 3. HRT quick-pick presets
Presets prefill **name and form only**. Category stays editable. Active ingredients are **not** prefilled unless clinician-verified.

**Hebrew (founder-supplied list):** `אוורל קונטי`, `אוורל 50`, `אסטרוג'ל`, `אסטרופם`, `אנג'ליק`, `ליוויאל`, `פמוסטון קונטי`, `אוטרוגסטן`, `וגיפם`, `אובסטין`, `אינטרא רוזה`, `ויאוזה`, `מירנה`, `נוברינג`, `גנרה`, `יאז`, `פרימולוט נור`.

**English:** `Oestrogel`, `Evorel`, `Utrogestan`.

**Decided classification (FD-5, all mappings `clinician_verification_pending`; presets prefill name/form only):**
| List | Entries |
|---|---|
| `HRT_PRESETS` (systemic) | `אוורל קונטי`, `אוורל 50`, `אסטרוג'ל`, `אסטרופם`, `אנג'ליק`, `ליוויאל`, `פמוסטון קונטי`, `אוטרוגסטן`, `פרימולוט נור`, `Oestrogel`, `Evorel`, `Utrogestan` |
| `LOCAL_VAGINAL_PRESETS` | `וגיפם`, `אובסטין`, `אינטרא רוזה` (distinct from systemic estrogen/progestogen) |
| `NON_HORMONAL_PRESETS` | `ויאוזה` |
| `CONTRACEPTION_PRESETS` (optional; selecting one triggers the ADR-005 hormonal-contraception bleeding guard) | `יאז`, `גנרה`, `נוברינג`, `מירנה` (dual-use: contraceptive or HRT progestogen — user states the purpose) |

**Original agent review flags (kept for traceability):**
- `נוברינג` (NuvaRing) and `יאז` (Yaz) are generally known as hormonal contraceptives, not menopausal HRT. Consider offering them under the `hormonalContraception` profile field instead, since the clinical engine treats contraception differently (ADR-005 / SDD §4).
- `מירנה` (Mirena) can be a contraceptive or the progestogen component of HRT; category must remain user-selected.
- `ויאוזה` may refer to a non-hormonal product; if so, the category must not default to estrogen/progestogen.
- `גנרה`: the agent could not identify this product; confirm spelling and category.
- All transliterations should be checked against Israeli Ministry of Health drug registry names.
