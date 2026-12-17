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
