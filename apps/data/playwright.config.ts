/**
 * Browser tests for the dashboard, on made-up data:
 *
 *   pnpm --filter @rip/data-app e2e
 *
 * Refreshes a sample database (the same refresh production runs, on made-up history), serves the
 * dashboard from it with Vite, and drives it in Chromium at a desk and a phone size.
 */
import { defineConfig, devices } from '@playwright/test';

const PORT = Number(process.env.DATA_E2E_PORT ?? 5186);

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.spec.ts',
  outputDir: './test-results/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [['list']],
  use: { baseURL: `http://localhost:${PORT}`, trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  projects: [
    { name: 'desk', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
    { name: 'phone', use: { ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 }, hasTouch: true } },
  ],
  webServer: {
    command: `pnpm --filter @rip/data refresh --sample --at 2026-12-20T18:00:00Z --out ${process.cwd()}/.e2e-data/serving.sqlite && pnpm exec vite --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}/api/status`,
    reuseExistingServer: false,
    timeout: 120_000,
    stdout: 'ignore',
    stderr: 'pipe',
    env: { DATA_SERVING_FILE: `${process.cwd()}/.e2e-data/serving.sqlite`, DATA_PORT: String(PORT) },
  },
});
