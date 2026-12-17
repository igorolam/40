import { DEV_PUBLIC_KEYS, licenseKeysFor } from "@app/core";

/**
 * Verification keys for this build: production keys, plus dev-k1 only in staging/preview/dev (M4-D4). The ternary on
 * the build-time constant is what lets a production build drop the dev key string (brand-guard dist scan). Staging builds
 * may add ephemeral `e2e-` public keys (STAGING_EXTRA_LICENSE_KEYS, G5-6); production refuses that variable outright.
 */
export const LICENSE_KEYS = licenseKeysFor(__ALLOW_DEV_LICENSE_KEYS__ ? { ...DEV_PUBLIC_KEYS, ...__STAGING_EXTRA_LICENSE_KEYS__ } : null);
