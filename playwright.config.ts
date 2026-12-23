import { defineConfig, devices } from "@playwright/test";

const PORT = 3100;
/** What the server prints while the tests run; tests/e2e/server-log.ts reads it afterwards. */
const LOG = ".next/e2e-server.log";

export default defineConfig({
  testDir: "tests/e2e",
  globalTeardown: "./tests/e2e/server-log.ts",
  timeout: 45_000,
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  use: {
    baseURL: `http://localhost:${PORT}`,
    timezoneId: "Europe/Istanbul",
    // Use a Chromium that is already there instead of Playwright's own download.
    launchOptions: process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {},
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],
  webServer: {
    // MOCK_PROVIDERS makes /api/* answer from fixtures, so e2e never hits public servers.
    command: `npm run build && npx next start -p ${PORT} > ${LOG} 2>&1`,
    env: { MOCK_PROVIDERS: "1" },
    port: PORT,
    reuseExistingServer: !process.env.CI,
    timeout: 300_000,
  },
});
