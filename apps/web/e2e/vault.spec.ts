/**
 * The Vault tab: every category in one place, filtered For Him / For Her. On for everyone
 * (2026-11-25). The filter hides her-only packs under For Him but keeps unisex ones, a category
 * shows its packs, and a pack in a category that isn't open says "Not available yet". Men's Wallets
 * sit under For Him. Open: Fragrances, Makeup, Wallets, Tech, Golf, LEGO (2026-12-12).
 */
import { expect, test } from '@playwright/test';
import { expectPacks } from './support/ui';

const shelfSwitch = (page: import('@playwright/test').Page) => page.getByRole('radiogroup', { name: 'Shelf' });

test('the Vault tab: everything in one place', async ({ page }) => {
  await page.goto('/packs?shelf=fragrances:him');
  await expectPacks(page);
  await expect(shelfSwitch(page).getByRole('radio')).toHaveText(['For Him', 'For Her', 'Vault']);
  // Men's wallets sit under For Him.
  await expect(page.getByRole('radiogroup', { name: 'Category' }).getByRole('radio')).toHaveText(['Fragrances', 'Wallets']);

  await shelfSwitch(page).getByRole('radio', { name: 'Vault' }).click();
  const chips = page.getByRole('radiogroup', { name: 'Category' });
  // Open categories first, then the ones coming soon, which get their own section.
  await expect(chips.getByRole('radio')).toHaveText(['All', 'Fragrances', 'Makeup', 'Wallets', 'Tech', 'Golf', 'LEGO', 'Bags', 'Gold & Silver']);
  await expect(page.getByRole('region', { name: 'Fragrances' })).toBeVisible();
  const soon = page.getByRole('region', { name: 'Coming soon' });
  await expect(soon.getByRole('button', { name: 'Gold & Silver, coming soon' })).toBeVisible();

  // For Him: makeup (For Her only) goes, unisex golf stays.
  await page.getByLabel('Show packs for').selectOption('him');
  await expect(chips.getByRole('radio', { name: 'Makeup' })).toHaveCount(0);
  await expect(chips.getByRole('radio', { name: 'Golf' })).toBeVisible();
  await page.getByLabel('Show packs for').selectOption('all');

  // One category: its four packs; a Gold & Silver pack doesn't open yet.
  await chips.getByRole('radio', { name: 'Gold & Silver' }).click();
  await expect(page.getByRole('button', { name: /^Gold & Silver (Deuce|Jack|King|Ace), / })).toHaveCount(4);
  await page.getByRole('button', { name: /^Gold & Silver Deuce, / }).click();
  await expect(page.getByRole('heading', { name: 'Deuce', level: 2 })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Not available yet' })).toBeVisible();

  // Back from the pack: the Vault keeps the category. Leaving and tapping Vault again starts on All.
  await page.goBack();
  await expect(chips.getByRole('radio', { name: 'Gold & Silver' })).toHaveAttribute('aria-checked', 'true');
  await shelfSwitch(page).getByRole('radio', { name: 'For Him' }).click();
  await shelfSwitch(page).getByRole('radio', { name: 'Vault' }).click();
  await expect(chips.getByRole('radio', { name: 'All', exact: true })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByRole('region', { name: 'Fragrances' })).toBeVisible();
  // Tapped again from a category while open: back to All.
  await chips.getByRole('radio', { name: 'Golf' }).click();
  await shelfSwitch(page).getByRole('radio', { name: 'Vault' }).click();
  await expect(chips.getByRole('radio', { name: 'All', exact: true })).toHaveAttribute('aria-checked', 'true');
});
