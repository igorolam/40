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

/** True for kids reserved for dev/test key material (never valid in BUNDLED_PUBLIC_KEYS). */
const NON_PROD_KID = /^(dev|e2e|test)-/;
const isKey32 = (b64: string) => /^[A-Za-z0-9+/]{43}=$/.test(b64) && Buffer.from(b64, "base64").length === 32;

/**
 * M5-D2 production key guard (parallel to the brand guard). Every production-mode build must ship >= 1 real production
 * verification key in BUNDLED_PUBLIC_KEYS, unless ALLOW_EMPTY_PROD_KEYS=true (pre-launch staging only). Dev/e2e kids
 * and the dev-k1 key material are refused in BUNDLED_PUBLIC_KEYS outright, whatever the flag says.
 */
export function assertProductionLicenseKeys(o: { readonly isProduction: boolean; readonly allowEmptyProdKeys: boolean; readonly keys: Readonly<Record<string, string>> }): void {
  if (!o.isProduction) return;
  const devValues = new Set(Object.values(DEV_PUBLIC_KEYS));
  for (const [kid, pk] of Object.entries(o.keys)) {
    if (NON_PROD_KID.test(kid) || devValues.has(pk)) throw new Error(`[license-key-guard] BUNDLED_PUBLIC_KEYS must not contain dev/test key '${kid}'.`);
    if (!isKey32(pk)) throw new Error(`[license-key-guard] BUNDLED_PUBLIC_KEYS['${kid}'] is not a 32-byte base64 Ed25519 public key.`);
  }
  if (Object.keys(o.keys).length === 0 && !o.allowEmptyProdKeys) {
    throw new Error(
      "[license-key-guard] Production build refused: BUNDLED_PUBLIC_KEYS has 0 production keys, so no license could ever " +
        "be verified. Run the Production Key Ceremony (docs/RENAME_AND_WIRE_CHECKLIST.md §7), or set ALLOW_EMPTY_PROD_KEYS=true " +
        "for pre-launch staging builds only.",
    );
  }
}

/**
 * M5-D2 agent call 2: ephemeral e2e PUBLIC keys for staging builds (`STAGING_EXTRA_LICENSE_KEYS`, JSON `{ "e2e-…": base64 }`).
 * Refused in any build without dev keys (every real production build), for non-`e2e-` kids and for bad key material.
 */
export function parseStagingExtraKeys(raw: string | undefined, o: { readonly devKeysAllowed: boolean }): Readonly<Record<string, string>> {
  if (raw === undefined || raw.trim() === "") return {};
  if (!o.devKeysAllowed) throw new Error("[license-key-guard] STAGING_EXTRA_LICENSE_KEYS is refused in builds without dev keys (production).");
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error("[license-key-guard] STAGING_EXTRA_LICENSE_KEYS is not valid JSON.");
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("[license-key-guard] STAGING_EXTRA_LICENSE_KEYS must be a JSON object.");
  const out: Record<string, string> = {};
  for (const [kid, pk] of Object.entries(parsed)) {
    if (!/^e2e-[a-z0-9-]{1,28}$/.test(kid)) throw new Error(`[license-key-guard] staging extra kid '${kid}' must start with 'e2e-'.`);
    if (typeof pk !== "string" || !isKey32(pk)) throw new Error(`[license-key-guard] staging extra key '${kid}' is not a 32-byte base64 public key.`);
    out[kid] = pk;
  }
  return Object.freeze(out);
}
