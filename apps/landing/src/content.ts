/**
 * Landing copy access (M5-D3). Every price/trial/refund/brand/email value is filled from brandConfig + core constants
 * (single source); fill() refuses unknown {params} so a typo can never ship as literal braces.
 */
import { brandConfig, formatOneTimePrice, TRIAL_DAYS } from "@app/core";
import en from "./i18n/en.json";
import he from "./i18n/he.json";

export type Locale = "he" | "en";
export type Copy = typeof en;
export const LOCALES: readonly Locale[] = ["he", "en"];
export const PAGES = ["home", "privacy", "terms", "refund"] as const;
export type PageId = (typeof PAGES)[number];

const COPY: Readonly<Record<Locale, Copy>> = { he, en };

/** The locale's copy with every {placeholder} filled (same shape as the JSON). */
export function copyFor(l: Locale): Copy {
  const params = paramsFor(l);
  const deep = (v: unknown): unknown =>
    typeof v === "string" ? fill(v, params) : Array.isArray(v) ? v.map(deep) : v !== null && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, deep(x)])) : v;
  return deep(COPY[l]) as Copy;
}

export type Params = Readonly<Record<string, string | number>>;

/** Replaces `{name}` placeholders; throws on a placeholder without a value. */
export function fill(template: string, params: Params): string {
  return template.replace(/\{(\w+)\}/g, (_m, name: string) => {
    const v = params[name];
    if (v === undefined) throw new Error(`[landing-copy] unknown placeholder {${name}}`);
    return String(v);
  });
}

/** Every value a landing string may reference. */
export function paramsFor(l: Locale): Params {
  return {
    brand: brandConfig.displayName[l],
    days: TRIAL_DAYS,
    refundDays: brandConfig.refundWindowDays,
    email: brandConfig.supportEmail,
    price: formatOneTimePrice(l),
    priceAlt: formatOneTimePrice(l === "he" ? "en" : "he"),
  };
}

/** `t(l, template)` = fill with the locale's params. */
export function t(l: Locale, template: string): string {
  return fill(template, paramsFor(l));
}

export function pageMeta(l: Locale, p: PageId): { title: string; description: string } {
  const m = copyFor(l).meta[p];
  return { title: t(l, m.title), description: t(l, m.description) };
}

export function routeFor(l: Locale, p: PageId): string {
  const prefix = l === "en" ? "/en/" : "/";
  return p === "home" ? prefix : `${prefix}${p}/`;
}

/** All strings of a locale, filled (copy audit + placeholder checks). */
export function allStrings(l: Locale): string[] {
  const out: string[] = [];
  const walk = (v: unknown) => {
    if (typeof v === "string") out.push(t(l, v));
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v !== null && typeof v === "object") Object.values(v).forEach(walk);
  };
  walk(COPY[l]);
  return out;
}
