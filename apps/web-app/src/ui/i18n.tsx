import { createContext, useContext } from "react";
import { formatMessage, t as tr, type FormattableKey, type Locale, type MessageKey, type MessageParams } from "@app/core";

export const LocaleContext = createContext<Locale>("he");

/** `t` takes a known key; `tk` takes a composed key (`category.${c}`) that must exist in en.json/he.json. */
export function useT() {
  const locale = useContext(LocaleContext);
  return {
    locale,
    t: (key: MessageKey) => tr(locale, key),
    tk: (key: string) => tr(locale, key as MessageKey),
    f: (key: FormattableKey, params: MessageParams) => formatMessage(locale, key, params),
  };
}

const INTL_LOCALE: Record<Locale, string> = { he: "he-IL", en: "en-GB" };

/** Display only: a civil date rendered through a LOCAL Date built from its parts (never via UTC). */
export function formatCivil(locale: Locale, civil: string, style: "long" | "short"): string {
  const [y, m, d] = civil.split("-").map(Number) as [number, number, number];
  const opts: Intl.DateTimeFormatOptions =
    style === "long" ? { weekday: "long", day: "numeric", month: "long" } : { day: "numeric", month: "short", year: "numeric" };
  return new Intl.DateTimeFormat(INTL_LOCALE[locale], opts).format(new Date(y, m - 1, d));
}
