import he from "./he.json" with { type: "json" };
import en from "./en.json" with { type: "json" };
import type { Locale } from "../locale.ts";

export type MessageKey = keyof typeof en;
export type Messages = Record<MessageKey, string>;

// Compile-time parity: he.json must define exactly the keys of en.json.
const heTyped: Messages = he;
const enTyped: Messages = en;

export const messages: Record<Locale, Messages> = { he: heTyped, en: enTyped };

export function t(locale: Locale, key: MessageKey): string {
  return messages[locale][key];
}

export type PluralCategory = "one" | "two" | "other";
/** Base keys that have `.one` / `.two` / `.other` variants. */
export type PluralBaseKey = MessageKey extends infer K ? (K extends `${infer B}.one` ? B : never) : never;
export type FormattableKey = MessageKey | PluralBaseKey;
export type MessageParams = Readonly<Record<string, string | number>>;

/** Hebrew needs one / two / other (VOICE_OF_CUSTOMER.md §1); any other CLDR category folds into `other`. */
export function pluralCategory(locale: Locale, count: number): PluralCategory {
  const c = new Intl.PluralRules(locale).select(count);
  return c === "one" || c === "two" ? c : "other";
}

function isMessageKey(k: string): k is MessageKey {
  return Object.prototype.hasOwnProperty.call(en, k);
}

/** Interpolates `{name}` placeholders; plural base keys select a variant from `params.count`. Missing params throw. */
export function formatMessage(locale: Locale, key: FormattableKey, params: MessageParams): string {
  let full: string = key;
  if (!isMessageKey(key)) {
    const count = params["count"];
    if (typeof count !== "number") throw new Error(`formatMessage: '${key}' needs numeric param 'count'`);
    full = `${key}.${pluralCategory(locale, count)}`;
  }
  const template = messages[locale][full as MessageKey];
  return template.replace(/\{(\w+)\}/g, (_, name: string) => {
    const v = params[name];
    if (v === undefined) throw new Error(`formatMessage: missing param '${name}' for '${full}'`);
    return String(v);
  });
}
