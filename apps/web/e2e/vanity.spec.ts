/**
 * The Perfumes tab since the minimal pass (12/11): the page stays black (pink is only an accent on
 * the boxes), the shelf is the same Deuce/Jack/King/Ace boxes as Colognes, and a box opens its pack.
 * Switching tabs never changes the page's look.
 */
import { expect, test, type Page } from '@playwright/test';
import { createUser, deposit, signIn } from './support/backend';
import { expectPacks, openTab } from './support/ui';

const look = (page: Page) => page.evaluate(() => document.documentElement.dataset.look ?? 'dark');

async function start(page: Page, context: Parameters<typeof signIn>[0], tag: string): Promise<void> {
  const user = createUser({ tag });
  await deposit(user, 100);
  await signIn(context, user);
  await page.goto('/packs?shelf=fragrances:him');
  await expectPacks(page);
}

test('Perfumes: one black page, the same boxes as Colognes', async ({ page, context }) => {
  await start(page, context, 'vanity');
  expect(await look(page)).toBe('dark');

  await page.getByRole('radio', { name: 'Perfumes' }).click();
  await expect(page.locator('.pk-box-btn')).toHaveCount(4);
  expect(await look(page)).toBe('dark');

  // The same boxes as Colognes, Deuce in the middle.
  await expect(page.getByRole('img', { name: 'Deuce pack' })).toBeVisible();
  await expect(page.getByRole('img', { name: 'Ace pack' })).toBeAttached();
  // No average return or payout anywhere on the shelf.
  await expect(page.locator('main')).not.toContainText(/average return|payout|expected value/i);

  // View pack opens it, its box on the page.
  await page.getByRole('button', { name: 'View pack, Deuce' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Deuce' })).toBeVisible();
  await expect(page.getByRole('img', { name: 'Deuce pack' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Rip pack/ })).toBeVisible();
  expect(await look(page)).toBe('dark');

  await page.getByRole('button', { name: 'Back to packs' }).click();
  await expect(page.getByRole('button', { name: 'View pack, Deuce' })).toBeVisible();
  await openTab(page, 'Collection');
  expect(await look(page)).toBe('dark');
});
