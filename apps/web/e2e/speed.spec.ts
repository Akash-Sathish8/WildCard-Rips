/**
 * Speed, from the 12 Dec 2026 user test (speed-01): opening a pack from the shelf drew a black
 * page with a spinner while its data came. The shelf now fetches each pack's page ahead.
 */
import { expect, test } from '@playwright/test';
import { API_PORT } from './env';

test('a pack opened from the shelf draws at once, with no spinner', async ({ page }) => {
  const asked = new Set<string>();
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (u.port === String(API_PORT) && /^\/packs\/[^/]+$/.test(u.pathname)) asked.add(u.pathname);
  });
  await page.goto('/packs');
  const view = page.getByRole('button', { name: /^View pack, / });
  await expect(view).toBeVisible();
  // Every pack's page is fetched ahead, a moment after the shelf is up.
  await expect.poll(() => asked.size, { timeout: 10_000 }).toBeGreaterThanOrEqual(4);
  // From the tap on, the loading spinner never shows.
  let spun = false;
  await page.exposeFunction('__spun', () => (spun = true));
  await page.evaluate(() => {
    new MutationObserver(() => {
      if (document.querySelector('.pk-detail-loading')) (window as unknown as { __spun: () => void }).__spun();
    }).observe(document.body, { subtree: true, childList: true });
  });
  await view.click();
  await expect(page.getByRole('heading', { level: 2 }).first()).toBeVisible();
  await expect(page.locator('.pk-pool-list')).toBeVisible();
  expect(spun).toBe(false);
});
