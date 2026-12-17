import { defineConfig } from "vitest/config";
export default defineConfig({ define: { __ALLOW_DEV_LICENSE_KEYS__: "true", __STAGING_EXTRA_LICENSE_KEYS__: "{}" }, test: { include: ["src/**/*.test.ts"] } });
