import { defineConfig, devices } from "@playwright/test";

const all = process.env.PW_ALL_BROWSERS === "1"; // CI: chromium + firefox + webkit
const PORT = 4173;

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
    command: `ALLOW_PLACEHOLDER_BRAND=true pnpm build && PORT=${PORT} node scripts/serve-dist.mjs`,
    url: `http://127.0.0.1:${PORT}/`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
