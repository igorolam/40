import { defineConfig } from "vitest/config";
export default defineConfig({ define: { __ALLOW_DEV_LICENSE_KEYS__: "true" }, test: { include: ["src/**/*.test.ts"] } });
