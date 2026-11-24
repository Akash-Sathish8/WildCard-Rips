/**
 * New categories ship hidden (Makeup, Bags: CategoryPlugin.defaultEnabled false). Everyone else
 * sees the Packs screen exactly as before; a person given the flag (ops flag:user) gets a
 * category row on For Her, the new packs, their pages and the rip, with the item in its own
 * shape on the shelves. A link to a hidden pack is a 404 for everyone else.
 */
import { expect, test, type Page } from '@playwright/test';
import { createUser, deposit, signIn, sql, type TestUser } from './support/backend';
import { expectPacks } from './support/ui';
import { API_URL, DEV_REGION } from './env';

const flag = (user: TestUser, category: string) =>
  sql(`insert into feature_flag_users (flag, user_id, enabled) values ('category:${category}', '${user.id}', true)`);

const categoryRow = (page: Page) => page.getByRole('radiogroup', { name: 'Category' });

test('hidden categories: unchanged for everyone, a category row for flagged testers', async ({ page, context }, testInfo) => {
  const isPhone = testInfo.project.name.endsWith('-phone');

  // Anyone without the flag: For Him / For Her, fragrance only, no category row.
  const regular = createUser({ tag: 'cat-regular' });
  await signIn(context, regular);
  await page.goto('/packs?shelf=fragrances:her');
  await expectPacks(page);
  await expect(page.getByRole('radiogroup', { name: 'Shelf' }).getByRole('radio')).toHaveText(['For Him', 'For Her']);
  await expect(categoryRow(page)).toHaveCount(0);
  const makeupAce = sql(`select id from packs where slug = 'makeup-ace'`);
  const hidden = await page.request.get(`${API_URL}/packs/${makeupAce}`, { headers: { 'X-Dev-Region': DEV_REGION } });
  expect(hidden.status()).toBe(404);
  await context.clearCookies();

  // A tester with Makeup and Bags switched on.
  const tester = createUser({ tag: 'cat-tester' });
  flag(tester, 'makeup');
  flag(tester, 'bags');
  await deposit(tester, 100);
  await signIn(context, tester);
  await page.goto('/packs?shelf=fragrances:him');
  await expectPacks(page);
  // For Him has one category: no row.
  await expect(categoryRow(page)).toHaveCount(0);
  await page.getByRole('radio', { name: 'For Her' }).click();
  await expect(categoryRow(page).getByRole('radio')).toHaveText(['Fragrances', 'Makeup', 'Bags']);

  await categoryRow(page).getByRole('radio', { name: 'Makeup' }).click();
  const picker = page.getByRole('group', { name: 'Packs' });
  await expect(picker.getByRole('button')).toHaveCount(4);
  await expect(picker.getByRole('button', { name: /^Ace, A · \$100$/ })).toBeVisible();

  await categoryRow(page).getByRole('radio', { name: 'Bags' }).click();
  await expect(picker.getByRole('button', { name: /^Ace, A · \$2,500$/ })).toBeVisible();

  // Back to For Him and to For Her again: the category last picked comes back.
  await page.getByRole('radio', { name: 'For Him' }).click();
  await expect(categoryRow(page)).toHaveCount(0);
  await page.getByRole('radio', { name: 'For Her' }).click();
  await expect(categoryRow(page).getByRole('radio', { name: 'Bags' })).toHaveAttribute('aria-checked', 'true');

  // Rip a makeup Deuce: the vault opens on the product, then Keep.
  await page.goto('/packs/makeup-deuce');
  await expect(page.getByRole('heading', { name: 'Deuce', level: 2 })).toBeVisible();
  const purchase = page.waitForResponse((r) => r.url().includes('/purchase') && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Rip pack' }).click();
  const res = await purchase;
  expect(res.status()).toBe(200);
  const stage = page.getByRole('dialog', { name: 'Opening Deuce' });
  const vault = stage.getByRole('img', { name: /^Vault open\./ });
  await expect(vault).toBeVisible();
  if (isPhone) {
    const box = (await vault.boundingBox())!;
    await vault.tap({ position: { x: box.width / 2, y: box.height * 0.25 } });
  } else {
    await page.keyboard.press('Space');
  }
  await stage.getByRole('button', { name: /^Keep/ }).click();
  await expect(stage.getByText('In your collection')).toBeVisible();

  // The collection: the product stands on the shelf.
  await page.goto('/collection');
  await expect(page.getByRole('main')).toContainText(/1 (item|product)/);
});
