import { defineConfig, devices } from "@playwright/test";
import { stagingExtraLicenseKeys } from "./e2e/purchase.keys.ts";

const all = process.env.PW_ALL_BROWSERS === "1"; // CI: chromium + firefox + webkit
const PORT = 4173;
// G5-6 (M5-D2): ephemeral e2e license key; only its public half is compiled into this staging build.
const STAGING_EXTRA_LICENSE_KEYS = stagingExtraLicenseKeys();

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    viewport: { width: 390, height: 844 },
    trace: "off",
    serviceWorkers: "allow",
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 390, height: 844 } } },
    ...(all
      ? [
          { name: "firefox", use: { ...devices["Desktop Firefox"], viewport: { width: 390, height: 844 } } },
          { name: "webkit", use: { ...devices["Desktop Safari"], viewport: { width: 390, height: 844 } } },
        ]
      : []),
  ],
  webServer: {
    command: `ALLOW_PLACEHOLDER_BRAND=true ALLOW_EMPTY_PROD_KEYS=true pnpm build && PORT=${PORT} node scripts/serve-dist.mjs`,
    env: { STAGING_EXTRA_LICENSE_KEYS },
    url: `http://127.0.0.1:${PORT}/`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
