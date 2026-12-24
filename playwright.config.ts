import { defineConfig } from '@playwright/test';
const PORT = 4100;
export default defineConfig({
  testDir: 'tests/e2e', timeout: 60_000, expect: { timeout: 10_000 }, workers: process.env.CI ? 2 : 4, retries: 0, reporter: [['list']],
  // Uses the installed Chrome locally. CI installs Playwright's own Chromium and sets PW_CHANNEL to an empty string.
  use: { baseURL: `http://localhost:${PORT}`, channel: process.env.PW_CHANNEL ?? 'chrome', trace: 'retain-on-failure', screenshot: 'only-on-failure', serviceWorkers: 'block' },
  webServer: { command: 'npx tsx scripts/test-server.ts', url: `http://localhost:${PORT}/readyz`, timeout: 90_000, reuseExistingServer: false },
});
