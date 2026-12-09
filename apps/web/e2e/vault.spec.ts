/**
 * The Vault tab: every category in one place, filtered For Him / For Her. On for everyone
 * (2026-11-25). The filter hides her-only packs under For Him but keeps unisex ones, a category
 * shows its packs, and categories that aren't launched are marked "Coming soon" and don't open.
 * Men's Wallets sit under For Him.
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
  await expect(chips.getByRole('radio')).toHaveText(['All', 'Fragrances', 'Makeup', 'Bags', 'Wallets', 'Tech', 'Golf', 'LEGO', 'Gold & Silver']);
  await expect(page.getByRole('region', { name: 'Golf' })).toBeVisible();

  // For Him: makeup (For Her only) goes, unisex golf stays.
  await page.getByLabel('Show packs for').selectOption('him');
  await expect(chips.getByRole('radio', { name: 'Makeup' })).toHaveCount(0);
  await expect(chips.getByRole('radio', { name: 'Golf' })).toBeVisible();
  await page.getByLabel('Show packs for').selectOption('all');

  // One category: its four packs. Tech is Coming soon: the tag shows and its packs don't open.
  await chips.getByRole('radio', { name: 'Tech' }).click();
  await expect(page.getByRole('button', { name: /^Tech (Deuce|Jack|King|Ace), .*, coming soon$/ })).toHaveCount(4);
  await expect(page.getByText('Coming soon').first()).toBeVisible();
  await expect(page.getByRole('button', { name: /^Tech Deuce, / })).toBeDisabled();

  // Makeup is open (it shows its odds), fragrances too; neither is marked.
  await chips.getByRole('radio', { name: 'Makeup' }).click();
  await expect(page.getByRole('button', { name: /coming soon$/ })).toHaveCount(0);
  await page.getByRole('button', { name: /^Makeup Deuce/ }).click();
  await expect(page).toHaveURL(/\/packs\/makeup-deuce/);
});

test('Coming soon: Wallets, Bags and the Vault-only categories; a direct link says so too', async ({ page }) => {
  await page.goto('/packs?shelf=fragrances:him');
  await expectPacks(page);
  await page.getByRole('radiogroup', { name: 'Category' }).getByRole('radio', { name: 'Wallets' }).click();
  await expect(page.getByRole('button', { name: /, coming soon$/ }).first()).toBeVisible();
  await expect(page.getByText('Coming soon', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /^View pack/ })).toHaveCount(0);

  await page.goto('/packs/bags-deuce');
  await expect(page.getByRole('status').filter({ hasText: 'Coming soon' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Rip pack' })).toHaveCount(0);
});
