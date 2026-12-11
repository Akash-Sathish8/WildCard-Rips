/**
 * The UI tour (e2e/tour/ui-tour.spec.ts): every screen, sheet and state of the web app at every
 * width we support, in Chromium and WebKit, with layout, accessibility and touch checks and a
 * screenshot of each. Same backend as the journeys (playwright.config.ts: its own database, API
 * and web server).
 *
 *   pnpm --filter @rip/web tour                      # every width, both engines
 *   pnpm --filter @rip/web tour --project='*-390'    # one width
 *   TOUR_STRICT=0 … tour                             # report only, never fail
 *
 * Screenshots and the findings report land in test-results/tour/.
 */
import { defineConfig, devices } from '@playwright/test';
import base from './playwright.config';

/** Width × height, and whether it is a touch device. */
const sizes: { name: string; width: number; height: number; touch: boolean }[] = [
  { name: '1920', width: 1920, height: 1080, touch: false },
  { name: '1440', width: 1440, height: 900, touch: false },
  { name: '1366', width: 1366, height: 768, touch: false },
  { name: '1280', width: 1280, height: 720, touch: false },
  { name: '1024', width: 1024, height: 768, touch: false },
  { name: '768', width: 768, height: 1024, touch: true },
  { name: '767', width: 767, height: 1024, touch: true },
  { name: '430', width: 430, height: 932, touch: true },
  { name: '390', width: 390, height: 844, touch: true },
  { name: '375', width: 375, height: 667, touch: true },
  { name: '320', width: 320, height: 568, touch: true },
  // What Safari on an iPhone actually shows with its top and bottom bars up (12/10: the rip
  // panel and the collection sheet clipped here and nowhere above).
  { name: 'safari-430', width: 430, height: 740, touch: true },
  { name: 'safari-390', width: 390, height: 660, touch: true },
  { name: 'safari-375', width: 375, height: 548, touch: true },
  { name: 'landscape', width: 844, height: 390, touch: true },
];

const engines = [
  { name: 'chromium', device: devices['Desktop Chrome'] },
  { name: 'webkit', device: devices['Desktop Safari'] },
];

export default defineConfig({
  ...base,
  testDir: './e2e/tour',
  testMatch: '**/*.spec.ts',
  outputDir: './test-results/tour-artifacts',
  reporter: [['list']],
  projects: engines.flatMap((e) =>
    sizes.map((s) => ({
      name: `${e.name}-${s.name}`,
      use: { ...e.device, viewport: { width: s.width, height: s.height }, hasTouch: s.touch },
    })),
  ),
});
