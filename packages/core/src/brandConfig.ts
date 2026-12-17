/**
 * Single source of truth for every brand-dependent string and origin (ADR-007).
 * `isPlaceholder: true` + `example.invalid` (RFC 2606) are refused by production builds
 * unless ALLOW_PLACEHOLDER_BRAND=true (staging/preview only).
 * The IndexedDB name is NOT brand-dependent and must never live here.
 */
export interface BrandConfig {
  readonly isPlaceholder: boolean;
  readonly displayName: { readonly he: string; readonly en: string };
  readonly appOrigin: string;
  readonly landingOrigin: string;
  readonly supportEmail: string;
  /** ADR-007: how a key is obtained. `license_only` = keys are issued out of band and pasted / opened via link. */
  readonly checkoutMode: "license_only" | "external_checkout" | "prelaunch_free";
  /** M5-D3: fair one-time price (placeholder until launch), shown on the landing page. */
  readonly pricing: { readonly oneTimeUsd: number; readonly oneTimeIls: number; readonly isPlaceholder: boolean };
  /** Refund window in days (landing copy + Refund Policy). */
  readonly refundWindowDays: number;
}

export const brandConfig: BrandConfig = {
  isPlaceholder: true,
  displayName: { he: "יומן השקט", en: "Quiet Log" },
  appOrigin: "https://app.example.invalid",
  landingOrigin: "https://www.example.invalid",
  supportEmail: "support@example.invalid",
  checkoutMode: "license_only",
  pricing: { oneTimeUsd: 19, oneTimeIls: 69, isPlaceholder: true },
  refundWindowDays: 30,
};

/** `$19` (en) / `69 ש״ח` (he, with gershayim U+05F4). Integer prices only. */
export function formatOneTimePrice(locale: "he" | "en", pricing: BrandConfig["pricing"] = brandConfig.pricing): string {
  return locale === "en" ? `$${pricing.oneTimeUsd}` : `${pricing.oneTimeIls} ש״ח`;
}

export const PLACEHOLDER_ORIGIN_MARKER = "example.invalid";

/** True if the config still carries any placeholder signal. */
export function hasPlaceholderBrand(cfg: BrandConfig = brandConfig): boolean {
  return (
    cfg.isPlaceholder ||
    [cfg.appOrigin, cfg.landingOrigin, cfg.supportEmail].some((v) =>
      v.includes(PLACEHOLDER_ORIGIN_MARKER),
    )
  );
}
