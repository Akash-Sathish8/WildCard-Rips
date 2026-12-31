/**
 * The Vault tab: every pack in one place, a row for each of the other tabs, then the ones coming soon,
 * which open their own tab. No filters (13 and 31 Dec 2026).
 */
import { expect, test } from '@playwright/test';
import { expectPacks } from './support/ui';

const tabs = (page: import('@playwright/test').Page) => page.getByRole('radiogroup', { name: 'Shelf' });

test('the Vault tab: everything in one place', async ({ page }) => {
  await page.goto('/packs?shelf=fragrances:him');
  await expectPacks(page);
  await tabs(page).getByRole('radio', { name: 'Vault' }).click();
  await expect(page.locator('.vv-section > h2')).toHaveText(['Colognes', 'Perfumes', 'Makeup', 'Wallets', 'Tech', 'Golf', 'LEGO', 'Coming soon']);
  await expect(page.locator('.vv')).not.toContainText(/for (him|her)|fragrances/i);
  await expect(page.locator('.vv').getByRole('radio')).toHaveCount(0);
  for (const name of ['Colognes', 'Perfumes', 'LEGO'])
    await expect(page.getByRole('region', { name }).getByRole('button', { name: new RegExp(`^${name} (Deuce|Jack|King|Ace), `) })).toHaveCount(4);

  // A pack opens from here, and Back comes back here.
  await page.getByRole('button', { name: /^LEGO Deuce, / }).click();
  await expect(page.locator('.pk-kind')).toHaveText('LEGO');
  await page.goBack();
  await expect(tabs(page).getByRole('radio', { name: 'Vault' })).toBeChecked();

  // Coming soon: its tile opens its tab; its pack doesn't open yet.
  await page.getByRole('region', { name: 'Coming soon' }).getByRole('button', { name: 'Gold & Silver Coming soon' }).click();
  await expect(tabs(page).getByRole('radio', { name: 'Gold & Silver' })).toBeChecked();
  await page.getByRole('button', { name: /^View pack, / }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Not available yet' })).toBeVisible();
});

test('Vault, Colognes, Vault again on a slow phone: the Vault is there, never a blank page', async ({ page, browserName }) => {
  // Chromium only: the slow CPU comes from DevTools. The Vault's fade-out used to end just as it
  // came back and take it away, leaving an empty stage (16 Dec 2026, CI).
  test.skip(browserName !== 'chromium', 'CPU throttling is a Chromium DevTools feature');
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 });
  await page.goto('/packs?shelf=fragrances:him');
  await expectPacks(page);
  for (let round = 0; round < 3; round++) {
    await tabs(page).getByRole('radio', { name: 'Vault' }).click();
    await page.getByRole('button', { name: /^Golf Deuce, / }).click();
    await expect(page.getByRole('heading', { name: 'Deuce', level: 2 })).toBeVisible();
    await page.goBack();
    await expect(tabs(page).getByRole('radio', { name: 'Vault' })).toBeChecked();
    await tabs(page).getByRole('radio', { name: 'Colognes' }).click();
    await tabs(page).getByRole('radio', { name: 'Vault' }).click();
    await expect(page.getByRole('region', { name: 'Colognes' })).toBeVisible();
    await tabs(page).getByRole('radio', { name: 'Colognes' }).click();
    await expect(page.getByRole('button', { name: /^View pack, / })).toBeVisible();
  }
});
