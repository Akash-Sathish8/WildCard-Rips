/**
 * Every category is live (2026-11-25): For Her has a category row (Fragrances · Makeup · Bags),
 * each with the same boxes. A category that isn't openable yet (designer bags) says "Not available
 * yet" in place of Rip pack (the API's refusal is covered in packages/core and apps/api tests).
 */
import { expect, test, type Page } from '@playwright/test';
import { createUser, deposit, signIn } from './support/backend';
import { expectPacks } from './support/ui';

const categoryRow = (page: Page) => page.getByRole('radiogroup', { name: 'Category' });

test('every category on the shelves; one not open yet', async ({ page, context }) => {
  const user = createUser({ tag: 'cat-live' });
  await deposit(user, 100);
  await signIn(context, user);
  await page.goto('/packs?shelf=fragrances:him');
  await expectPacks(page);
  await expect(page.getByRole('radiogroup', { name: 'Shelf' }).getByRole('radio')).toHaveText(['For Him', 'For Her', 'Vault']);
  await page.getByRole('radio', { name: 'For Her' }).click();
  await expect(categoryRow(page).getByRole('radio')).toHaveText(['Fragrances', 'Makeup', 'Bags', 'Tech', 'Golf', 'LEGO']);

  // Tech and golf are for everyone: the same packs on For Her, For Him and the Vault.
  const shown = () => page.locator('.pk-layer:not([inert]) .pk-box-btn').evaluateAll((all) => all.map((b) => b.getAttribute('data-href')));
  const tech = ['deuce', 'jack', 'king', 'ace'].map((tier) => `/packs/tech-${tier}`);
  await categoryRow(page).getByRole('radio', { name: 'Tech' }).click();
  await expect.poll(shown).toEqual(tech);
  await page.getByRole('radio', { name: 'For Him' }).click();
  await categoryRow(page).getByRole('radio', { name: 'Tech' }).click();
  await expect.poll(shown).toEqual(tech);
  // Remembered on its shelf after a reload.
  await page.reload();
  await expect(page.getByRole('radio', { name: 'For Him' })).toHaveAttribute('aria-checked', 'true');
  await expect(categoryRow(page).getByRole('radio', { name: 'Tech' })).toHaveAttribute('aria-checked', 'true');
  await page.getByRole('radio', { name: 'For Her' }).click();

  await categoryRow(page).getByRole('radio', { name: 'Makeup' }).click();
  await expect(page.locator('.pk-box-btn')).toHaveCount(4);
  await categoryRow(page).getByRole('radio', { name: 'Bags' }).click();
  await expect(page.getByRole('img', { name: 'Deuce pack' })).toBeVisible();

  // Back to For Him and to For Her again: the category last picked comes back.
  await page.getByRole('radio', { name: 'For Him' }).click();
  await page.getByRole('radio', { name: 'For Her' }).click();
  await expect(categoryRow(page).getByRole('radio', { name: 'Bags' })).toHaveAttribute('aria-checked', 'true');

  // A bags pack: its odds and pool are there, but it doesn't open yet.
  await page.goto('/packs/bags-deuce');
  await expect(page.getByRole('heading', { name: 'Deuce', level: 2 })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Odds' })).toContainText('Tiers compare a bag’s value to the pack price.');
  await expect(page.getByRole('status').filter({ hasText: 'Not available yet' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Rip pack' })).toHaveCount(0);

});
