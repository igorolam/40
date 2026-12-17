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
}

export const brandConfig: BrandConfig = {
  isPlaceholder: true,
  displayName: { he: "יומן השקט", en: "Quiet Log" },
  appOrigin: "https://app.example.invalid",
  landingOrigin: "https://www.example.invalid",
  supportEmail: "support@example.invalid",
};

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
