/**
 * Speed, from the 12 Dec 2026 user test (speed-01): opening a pack from the shelf drew a black
 * page with a spinner while its data came. The shelf now fetches ahead the page of the pack in
 * view and the next few on its shelf (not every pack: 2026-12-15, launch traffic).
 */
import { expect, test } from '@playwright/test';
import { API_PORT } from './env';
import { createUser, deposit, ripPack, signIn } from './support/backend';
import { openTab } from './support/ui';

test('a pack opened from the shelf draws at once, with no spinner', async ({ page }) => {
  const asked = new Set<string>();
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (u.port === String(API_PORT) && /^\/packs\/[^/]+$/.test(u.pathname)) asked.add(u.pathname);
  });
  await page.goto('/packs');
  const view = page.getByRole('button', { name: /^View pack, / });
  await expect(view).toBeVisible();
  // The page of the pack in view is fetched ahead, a moment after the shelf is up.
  await expect.poll(() => asked.size, { timeout: 10_000 }).toBeGreaterThanOrEqual(1);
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
  // And only the next few on its shelf, never the whole catalog (PREFETCH_MAX in prefetch.ts).
  expect(asked.size).toBeLessThanOrEqual(6);
});

for (const signedIn of [false, true]) {
  test(`${signedIn ? 'Signed-in' : 'Signed-out'} Profile loads the tour only when opened`, async ({ page, context }) => {
    if (signedIn) await signIn(context, createUser({ tag: 'tour' }));
    const vault: string[] = [];
    page.on('request', (r) => /VaultLoop|HowItWorks\./.test(r.url()) && vault.push(r.url()));
    await page.goto('/profile');
    await expect(page.getByRole('button', { name: 'How it works' })).toBeVisible();
    expect(vault, 'nothing of How it works fetched before it is opened').toEqual([]);
    await page.getByRole('button', { name: 'How it works' }).click();
    const sheet = page.getByRole('dialog', { name: 'How it works' });
    await expect(sheet).toBeVisible();
    await expect(sheet.locator('.spinner')).toHaveCount(0, { timeout: 10_000 });
    await sheet.getByRole('button', { name: /Page 5 of 5/ }).click();
    await expect(sheet.getByRole('button', { name: 'Got it' })).toBeVisible();
    await sheet.getByRole('button', { name: 'Got it' }).click();
    await expect(sheet).toBeHidden();
    await expect(page.getByRole('link', { name: 'Help', exact: true })).toHaveAttribute('href', 'https://ripwildcard.com/support');
  });
}

test('signed-out Packs draws without the vault code; How It Works loads it when opened', async ({ page }) => {
  const vault: string[] = [];
  page.on('request', (r) => /VaultLoop|HowItWorks\./.test(r.url()) && vault.push(r.url()));
  await page.goto('/packs');
  await expect(page.getByRole('button', { name: 'How It Works' })).toBeVisible();
  expect(vault, 'nothing of How it works fetched before it is opened').toEqual([]);
  await page.getByRole('button', { name: 'How It Works' }).click();
  const sheet = page.getByRole('dialog', { name: 'How it works' });
  await expect(sheet.locator('.spinner')).toHaveCount(0, { timeout: 10_000 });
  await expect(sheet.getByRole('button', { name: 'Next' })).toBeVisible();
});

test('Collection plays its entrance once per visit, not on every return to the tab', async ({ page, context }) => {
  const user = createUser({ tag: 'entrance' });
  await deposit(user, 100);
  await ripPack(user, 'daily-wear');
  await signIn(context, user);
  await page.goto('/collection');
  await expect(page.locator('.shelf-bottle.is-visible').first()).toBeVisible();
  await expect(page.locator('.shelves.still')).toHaveCount(0);
  await openTab(page, 'Packs');
  await openTab(page, 'Collection');
  await expect(page.locator('.shelves.still')).toHaveCount(1);
});
