/**
 * Quick-pick product presets (VOICE_OF_CUSTOMER.md §3, FD-5). Presets prefill NAME and FORM only:
 * no category, no active ingredient, no dose. Every mapping is `clinician_verification_pending`.
 * Contraception presets belong to the profile field `hormonalContraception` (ADR-005 guard) and are
 * never offered in the regimen wizard.
 */
import type { DoseSnapshot } from "./schema.ts";

export type DoseForm = DoseSnapshot["form"];
export type DoseRoute = DoseSnapshot["route"];
export type DoseUnit = DoseSnapshot["doseUnit"];
export type PresetList = "hrt" | "local_vaginal" | "non_hormonal" | "contraception";

export interface ProductPreset {
  readonly id: string;
  readonly name: string;
  readonly list: PresetList;
  /** Omitted when the product exists in several forms or could not be identified. */
  readonly form?: DoseForm;
  readonly dualUse?: true;
  readonly verificationStatus: "clinician_verification_pending";
}

const p = (list: PresetList, id: string, name: string, form?: DoseForm, dualUse?: true): ProductPreset =>
  Object.freeze({
    id,
    name,
    list,
    ...(form !== undefined ? { form } : {}),
    ...(dualUse ? { dualUse } : {}),
    verificationStatus: "clinician_verification_pending" as const,
  });

export const HRT_PRESETS: readonly ProductPreset[] = Object.freeze([
  p("hrt", "he_evorel_conti", "אוורל קונטי", "patch"),
  p("hrt", "he_evorel_50", "אוורל 50", "patch"),
  p("hrt", "he_estrogel", "אסטרוג'ל", "gel"),
  p("hrt", "he_estrofem", "אסטרופם", "tablet"),
  p("hrt", "he_angeliq", "אנג'ליק", "tablet"),
  p("hrt", "he_livial", "ליוויאל", "tablet"),
  p("hrt", "he_femoston_conti", "פמוסטון קונטי", "tablet"),
  p("hrt", "he_utrogestan", "אוטרוגסטן", "capsule"),
  p("hrt", "he_primolut_nor", "פרימולוט נור", "tablet"),
  p("hrt", "en_oestrogel", "Oestrogel", "gel"),
  p("hrt", "en_evorel", "Evorel", "patch"),
  p("hrt", "en_utrogestan", "Utrogestan", "capsule"),
]);
export const LOCAL_VAGINAL_PRESETS: readonly ProductPreset[] = Object.freeze([
  p("local_vaginal", "he_vagifem", "וגיפם", "pessary"),
  p("local_vaginal", "he_ovestin", "אובסטין"),
  p("local_vaginal", "he_intrarosa", "אינטרא רוזה", "pessary"),
]);
export const NON_HORMONAL_PRESETS: readonly ProductPreset[] = Object.freeze([p("non_hormonal", "he_veoza", "ויאוזה", "tablet")]);
export const CONTRACEPTION_PRESETS: readonly ProductPreset[] = Object.freeze([
  p("contraception", "he_yaz", "יאז", "tablet"),
  p("contraception", "he_gynera", "גנרה"),
  p("contraception", "he_nuvaring", "נוברינג", "ring"),
  p("contraception", "he_mirena", "מירנה", "ius", true),
]);
export const ALL_PRESETS: readonly ProductPreset[] = Object.freeze([...HRT_PRESETS, ...LOCAL_VAGINAL_PRESETS, ...NON_HORMONAL_PRESETS, ...CONTRACEPTION_PRESETS]);

/** Groups shown in the regimen wizard, in order. Contraception is deliberately absent (FD-5). */
export const REGIMEN_PRESET_GROUPS: readonly { readonly list: Exclude<PresetList, "contraception">; readonly presets: readonly ProductPreset[] }[] = Object.freeze([
  { list: "hrt", presets: HRT_PRESETS },
  { list: "local_vaginal", presets: LOCAL_VAGINAL_PRESETS },
  { list: "non_hormonal", presets: NON_HORMONAL_PRESETS },
]);

/** Prefills the name and (when known) the form; every other field, including category, is kept. */
export function applyPreset<T extends { brandOrName: string; form?: DoseForm }>(draft: T, preset: ProductPreset): T {
  return { ...draft, brandOrName: preset.name, ...(preset.form !== undefined ? { form: preset.form } : {}) };
}

const ROUTE_BY_FORM: Record<DoseForm, DoseRoute> = {
  gel: "transdermal",
  patch: "transdermal",
  spray: "transdermal",
  sachet: "transdermal",
  tablet: "oral",
  capsule: "oral",
  pessary: "vaginal",
  ring: "vaginal",
  cream: "other",
  ius: "other",
  other: "other",
};
const UNIT_BY_FORM: Record<DoseForm, DoseUnit> = {
  gel: "pump",
  patch: "patch_mcg_24h",
  sachet: "sachet",
  spray: "spray",
  tablet: "mg",
  capsule: "mg",
  cream: "tube_fraction",
  pessary: "other",
  ring: "other",
  ius: "other",
  other: "other",
};
/** Editable UI defaults only (not clinical advice). */
export const defaultRouteForForm = (form: DoseForm): DoseRoute => ROUTE_BY_FORM[form];
export const defaultUnitForForm = (form: DoseForm): DoseUnit => UNIT_BY_FORM[form];
