/**
 * dev/test license verification key (M4-D4). Its secret half was generated in memory and destroyed; pre-signed
 * fixture tokens live in `testing/licenseFixtures.ts`. Because those committed tokens are VALID under this key, it is
 * compiled ONLY into staging/preview/dev builds (apps/web-app `__ALLOW_DEV_LICENSE_KEYS__`), and a production build
 * fails if this key string reaches `dist` (build/brandGuard.ts).
 */
import { BUNDLED_PUBLIC_KEYS } from "./licenseVerify.ts";

export const DEV_PUBLIC_KEY_KID = "dev-k1" as const;
export const DEV_PUBLIC_KEYS: Readonly<Record<string, string>> = /* @__PURE__ */ Object.freeze({ [DEV_PUBLIC_KEY_KID]: "Be6ZrkXjxX5v5qdZykiEfB10kPEY+zBTWV0H6L92cHg=" });

/**
 * Production key set, plus the given dev keys only when the build allows them (never in production). The caller
 * passes `DEV_PUBLIC_KEYS` behind a build-time constant, so a build without dev keys never references them and the
 * bundler drops the key string entirely (asserted by a real `vite build` in build/brandGuard.test.ts).
 */
export function licenseKeysFor(devKeys: Readonly<Record<string, string>> | null): Readonly<Record<string, string>> {
  return Object.freeze({ ...BUNDLED_PUBLIC_KEYS, ...(devKeys ?? {}) });
}
