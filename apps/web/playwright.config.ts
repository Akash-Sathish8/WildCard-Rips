/**
 * End-to-end tests: the web app (Vite dev server) against a real local API on a throwaway
 * database. One command does everything:
 *
 *   pnpm --filter @rip/web e2e                 # all journeys, WebKit + Chromium, phone + desktop
 *   pnpm --filter @rip/web e2e --project=webkit-phone e2e/rip.spec.ts
 *
 * Needs a local Postgres (the API runs on a throwaway database, rip_test_e2e, dropped and
 * recreated every run; E2E_DATABASE_URL to move it, PGUSER/PGPASSWORD for credentials) and the
 * browsers (`pnpm --filter @rip/web exec playwright install chromium webkit`). The API's log is in
 * test-results/e2e-api.log, the HTML report (traces of failures) in test-results/e2e-report.
 */
import { defineConfig, devices } from '@playwright/test';
import { API_URL, DEV_REGION, WEB_PORT, WEB_URL } from './e2e/env';

const phone = { viewport: { width: 390, height: 844 }, hasTouch: true };
const desktop = { viewport: { width: 1280, height: 800 } };

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.spec.ts',
  outputDir: './test-results/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  // Every browser renders the vault's WebGL in software; more than four at once starves them.
  workers: Number(process.env.E2E_WORKERS ?? 4),
  // Upper bounds for a loaded machine (a passing run takes a fraction of them).
  timeout: 120_000,
  expect: { timeout: 15_000 },
  reporter: [['list'], ['html', { outputFolder: './test-results/e2e-report', open: 'never' }]],
  use: {
    baseURL: WEB_URL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'chromium-phone', use: { ...devices['Desktop Chrome'], ...phone } },
    { name: 'chromium-desktop', use: { ...devices['Desktop Chrome'], ...desktop } },
    { name: 'webkit-phone', use: { ...devices['Desktop Safari'], ...phone } },
    { name: 'webkit-desktop', use: { ...devices['Desktop Safari'], ...desktop } },
  ],
  webServer: [
    {
      // Resets and seeds the e2e database, then runs the API (e2e/start-api.ts).
      command: 'pnpm exec tsx e2e/start-api.ts',
      url: `${API_URL}/health`,
      reuseExistingServer: false,
      timeout: 120_000,
      stdout: 'ignore',
      stderr: 'pipe',
      gracefulShutdown: { signal: 'SIGTERM', timeout: 5_000 },
    },
    {
      command: `pnpm exec vite --config e2e/vite.config.ts --port ${WEB_PORT} --strictPort`,
      url: WEB_URL,
      reuseExistingServer: false,
      timeout: 60_000,
      stdout: 'ignore',
      stderr: 'pipe',
      env: {
        VITE_API_BASE_URL: API_URL,
        VITE_DEV_REGION: DEV_REGION,
        // Neither is configured for localhost: no Google button, no address suggestions.
        VITE_GOOGLE_CLIENT_ID: '',
        VITE_MAPKIT_TOKEN: '',
      },
    },
  ],
});
