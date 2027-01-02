/**
 * One tab for each kind of item, and the Vault with everything (31 Dec 2026, Akash). A category that
 * isn't openable yet (designer bags) says "Not available yet" in place of Rip pack (the API's refusal
 * is covered in packages/core and apps/api tests).
 */
import { expect, test } from '@playwright/test';
import { createUser, deposit, signIn } from './support/backend';
import { expectPacks } from './support/ui';

const TABS = ['Colognes', 'Perfumes', 'Makeup', 'Wallets', 'Tech', 'Golf', 'LEGO', 'Bags', 'Gold & Silver', 'Vault'];

test('a tab for each kind of item; one not open yet', async ({ page, context }) => {
  const user = createUser({ tag: 'cat-live' });
  await deposit(user, 100);
  await signIn(context, user);
  await page.goto('/packs');
  await expectPacks(page);
  const tabs = page.getByRole('radiogroup', { name: 'Shelf' });
  await expect(tabs.getByRole('radio')).toHaveText(TABS);
  await expect(tabs.getByRole('radio', { name: 'Colognes' })).toBeChecked();
  await expect(page.locator('main')).not.toContainText(/for (him|her)|fragrances/i);

  for (const name of TABS.slice(1, -1)) {
    await tabs.getByRole('radio', { name }).click();
    await expect(tabs.getByRole('radio', { name })).toBeChecked();
    await expect(tabs.getByRole('radio', { name })).toBeInViewport({ ratio: 1 });
    // The Vault never scrolls away.
    await expect(tabs.getByRole('radio', { name: 'Vault' })).toBeInViewport({ ratio: 1 });
    await expect(page.locator('.pk-layer:not([inert]) .pk-box-btn')).toHaveCount(4);
  }
  // Remembered, and its pack comes back to it.
  await tabs.getByRole('radio', { name: 'Golf' }).click();
  await page.getByRole('button', { name: /^View pack, / }).click();
  await expect(page.locator('.pk-kind')).toHaveText('Golf');
  await page.getByRole('button', { name: 'Back to packs' }).click();
  await expect(tabs.getByRole('radio', { name: 'Golf' })).toBeChecked();
  // The row itself is scrolled to it. (Playwright scrolls the page down to click View pack, and Back returns there.)
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(tabs.getByRole('radio', { name: 'Golf' })).toBeInViewport({ ratio: 1 });

  // A bags pack: its odds and pool are there, but it doesn't open yet.
  await page.goto('/packs/bags-deuce');
  await expect(page.getByRole('heading', { name: 'Deuce', level: 2 })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Odds' })).toContainText('Tiers compare a bag’s value to the pack price.');
  await expect(page.getByRole('status').filter({ hasText: 'Not available yet' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Rip pack' })).toHaveCount(0);
});

test('the arrow keys go round every tab, the Vault too', async ({ page }) => {
  await page.goto('/packs');
  await expectPacks(page);
  const tabs = page.getByRole('radiogroup', { name: 'Shelf' });
  await tabs.getByRole('radio', { name: 'Colognes' }).focus();
  await page.keyboard.press('ArrowLeft');
  await expect(tabs.getByRole('radio', { name: 'Vault' })).toBeFocused();
  await expect(tabs.getByRole('radio', { name: 'Vault' })).toBeChecked();
  await page.keyboard.press('ArrowLeft');
  await expect(tabs.getByRole('radio', { name: 'Gold & Silver' })).toBeFocused();
  await expect(tabs.getByRole('radio', { name: 'Gold & Silver' })).toBeInViewport({ ratio: 1 });
});
