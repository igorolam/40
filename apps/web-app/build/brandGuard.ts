import fs from "node:fs";
import path from "node:path";
import { DEV_PUBLIC_KEYS, PLACEHOLDER_ORIGIN_MARKER, hasPlaceholderBrand, type BrandConfig } from "@app/core";

export interface GuardInput {
  readonly isProduction: boolean;
  readonly allowPlaceholder: boolean;
  readonly brand: BrandConfig;
}

/** Throws when a production build would ship placeholder brand data (ADR-007, G0-10). */
export function assertBrandAllowed({ isProduction, allowPlaceholder, brand }: GuardInput): void {
  if (!isProduction || allowPlaceholder) return;
  if (hasPlaceholderBrand(brand)) {
    throw new Error(
      "[brand-guard] Production build refused: brandConfig is still a placeholder " +
        `(isPlaceholder or '${PLACEHOLDER_ORIGIN_MARKER}'). Set real values in packages/core/src/brandConfig.ts, ` +
        "or set ALLOW_PLACEHOLDER_BRAND=true for staging/preview builds only.",
    );
  }
}

/** Post-build scan: a guarded production build must not contain the placeholder origin marker. */
export function scanDistForPlaceholders(distDir: string): string[] {
  return scanDist(distDir, [PLACEHOLDER_ORIGIN_MARKER]);
}

/**
 * M4-D4: the dev-k1 verification key (whose pre-signed tokens are public in this repo) is compiled only into
 * staging/preview/dev builds. A real production build can never include it, whatever the override says.
 */
export function allowDevLicenseKeys(o: { readonly isProduction: boolean; readonly allowPlaceholder: boolean; readonly override: string | undefined }): boolean {
  if (o.isProduction && !o.allowPlaceholder) return false;
  return o.override !== "false";
}

/** Post-build scan for the dev-k1 public key (a production build fails if it is found). */
export function scanDistForDevLicenseKeys(distDir: string): string[] {
  return scanDist(distDir, Object.values(DEV_PUBLIC_KEYS));
}

function scanDist(distDir: string, needles: readonly string[]): string[] {
  const hits: string[] = [];
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(js|css|html|json|webmanifest|txt|map)$/.test(e.name) && needles.some((n) => fs.readFileSync(p, "utf8").includes(n))) hits.push(p);
    }
  };
  walk(distDir);
  return hits;
}
