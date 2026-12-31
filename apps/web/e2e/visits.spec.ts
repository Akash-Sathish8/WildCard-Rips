/**
 * Our own count of visits (src/app/visits.ts) from a real page: one for the load, one for each move to
 * another page, none from an automated browser. As Safari has it, without requestIdleCallback.
 */
import { expect, test, type Page } from '@playwright/test';
import { expectPacks, openTab } from './support/ui';

async function counts(page: Page): Promise<unknown[]> {
  const sent: unknown[] = [];
  await page.route('**/v', async (route) => {
    const headers = await route.request().allHeaders();
    sent.push({ ...(route.request().postDataJSON() as object), cookie: headers.cookie, from: headers.referer });
    await route.fulfill({ status: 204 });
  });
  return sent;
}

test('a visit is counted once a load and once a page, with nobody’s name', async ({ page, baseURL }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false });
    delete (window as { requestIdleCallback?: unknown }).requestIdleCallback;
    delete (Window.prototype as { requestIdleCallback?: unknown }).requestIdleCallback;
  });
  const sent = await counts(page);
  const plain = { ref: null, c: 'maya', cookie: undefined, from: `${baseURL}/` };
  await page.goto('/?c=maya&utm_source=x');
  await expectPacks(page);
  await expect.poll(() => sent).toEqual([{ path: '/packs', ...plain }]);
  await openTab(page, 'Wallet');
  await expect.poll(() => sent).toEqual([{ path: '/packs', ...plain }, { path: '/wallet', ...plain }]);
  // A shared collection: the page counts, its owner's name doesn't go.
  await page.goto('/u/somebody');
  await expect.poll(() => sent.length).toBeGreaterThanOrEqual(3);
  expect(sent[2]).toEqual({ path: '/u', ...plain });
  expect(JSON.stringify(sent)).not.toContain('somebody');
  expect(errors).toEqual([]);
});

test('an automated browser is not counted', async ({ page }) => {
  const sent = await counts(page);
  await page.goto('/');
  await expectPacks(page);
  await openTab(page, 'Wallet');
  await page.waitForTimeout(2_500);
  expect(sent).toEqual([]);
});
