import fs from "node:fs";
import path from "node:path";
import { PLACEHOLDER_ORIGIN_MARKER, hasPlaceholderBrand, type BrandConfig } from "@app/core";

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
  const hits: string[] = [];
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(js|css|html|json|webmanifest|txt|map)$/.test(e.name) && fs.readFileSync(p, "utf8").includes(PLACEHOLDER_ORIGIN_MARKER)) hits.push(p);
    }
  };
  walk(distDir);
  return hits;
}
