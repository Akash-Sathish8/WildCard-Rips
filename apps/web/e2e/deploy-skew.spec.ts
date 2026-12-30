/**
 * Mid-deploy, a page can ask for scripts its edge doesn't have yet and get 404s (Cloudflare's
 * logs, 2026-12-16): the app never starts. public/boot-retry.js reloads, so the visitor gets
 * the site a moment later instead of a blank page; a real outage is never a reload loop.
 */
import { expect, test } from '@playwright/test';
import { expectSignedOut } from './support/ui';

const ENTRY = '**/src/main.tsx';

test("the app's own script 404s once (mid-deploy): the page reloads by itself and the site opens", async ({ page }) => {
  // Missing for the whole first load (WebKit asks for it twice), there on the next one.
  let missing = true;
  await page.route(ENTRY, (route) => (missing ? route.fulfill({ status: 404, body: 'Not found' }) : route.continue()));
  let loads = 0;
  page.on('load', () => {
    loads++;
    missing = false;
  });
  await page.goto('/');
  await expectSignedOut(page);
  expect(loads).toBe(2);
});

test('the edge is still behind on the first reload: a later attempt opens the site', async ({ page }) => {
  let loads = 0;
  page.on('load', () => loads++);
  await page.route(ENTRY, (route) => (loads < 2 ? route.fulfill({ status: 404, body: 'Not found' }) : route.continue()));
  await page.goto('/');
  await expectSignedOut(page);
  expect(loads).toBe(3);
});

test('the script keeps failing (an outage): two spaced reloads, never a loop', async ({ page }) => {
  await page.route(ENTRY, (route) => route.fulfill({ status: 404, body: 'Not found' }));
  let loads = 0;
  page.on('load', () => loads++);
  await page.goto('/');
  await page.waitForTimeout(6000);
  expect(loads).toBe(2);
  await expect.poll(() => loads).toBe(3);
  await page.waitForTimeout(7000);
  expect(loads).toBe(3);
});
