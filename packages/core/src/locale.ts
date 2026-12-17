export type Locale = "he" | "en";
export const LOCALES: readonly Locale[] = ["he", "en"];
export const DEFAULT_LOCALE: Locale = "he";
export const DIRECTION: Record<Locale, "rtl" | "ltr"> = { he: "rtl", en: "ltr" };

export function isLocale(v: unknown): v is Locale {
  return v === "he" || v === "en";
}
