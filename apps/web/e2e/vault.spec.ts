/**
 * The Vault tab (behind the `vault` flag): every category in one place, filtered For Him / For
 * Her. Hidden for everyone else; a flagged tester sees it with the categories they have on, the
 * filter hides her-only packs under For Him but keeps unisex ones, a category shows its packs,
 * one rips. Men's Wallets sit under For Him.
 */
import { expect, test } from '@playwright/test';
import { createUser, deposit, signIn, sql, type TestUser } from './support/backend';
import { expectPacks } from './support/ui';

const flag = (user: TestUser, f: string) => sql(`insert into feature_flag_users (flag, user_id, enabled) values ('${f}', '${user.id}', true)`);
const shelfSwitch = (page: import('@playwright/test').Page) => page.getByRole('radiogroup', { name: 'Shelf' });

test('the Vault tab: hidden by default, everything in one place for a flagged tester', async ({ page, context }, testInfo) => {
  const isPhone = testInfo.project.name.endsWith('-phone');

  const regular = createUser({ tag: 'vault-regular' });
  await signIn(context, regular);
  await page.goto('/packs');
  await expectPacks(page);
  await expect(shelfSwitch(page).getByRole('radio')).toHaveText(['For Him', 'For Her']);
  await context.clearCookies();

  const tester = createUser({ tag: 'vault-tester' });
  for (const f of ['vault', 'category:makeup', 'category:wallets', 'category:tech', 'category:golf', 'category:lego', 'category:gold']) flag(tester, f);
  await deposit(tester, 100);
  await signIn(context, tester);
  await page.goto('/packs?shelf=fragrances:him');
  await expectPacks(page);
  await expect(shelfSwitch(page).getByRole('radio')).toHaveText(['For Him', 'For Her', 'Vault']);
  // Men's wallets sit under For Him.
  await expect(page.getByRole('radiogroup', { name: 'Category' }).getByRole('radio')).toHaveText(['Fragrances', 'Wallets']);

  await shelfSwitch(page).getByRole('radio', { name: 'Vault' }).click();
  const chips = page.getByRole('radiogroup', { name: 'Category' });
  await expect(chips.getByRole('radio')).toHaveText(['All', 'Fragrances', 'Makeup', 'Wallets', 'Tech', 'Golf', 'LEGO', 'Gold & Silver']);
  await expect(page.getByRole('region', { name: 'Golf' })).toBeVisible();

  // For Him: makeup (For Her only) goes, unisex golf stays.
  await page.getByLabel('Show packs for').selectOption('him');
  await expect(chips.getByRole('radio', { name: 'Makeup' })).toHaveCount(0);
  await expect(chips.getByRole('radio', { name: 'Golf' })).toBeVisible();
  await page.getByLabel('Show packs for').selectOption('all');

  // One category: its four packs.
  await chips.getByRole('radio', { name: 'Tech' }).click();
  await expect(page.getByRole('button', { name: /^Tech (Deuce|Jack|King|Ace), / })).toHaveCount(4);

  // Rip a Tech Deuce and keep it.
  await page.getByRole('button', { name: /^Tech Deuce, / }).click();
  await expect(page.getByRole('heading', { name: 'Deuce', level: 2 })).toBeVisible();
  const purchase = page.waitForResponse((r) => r.url().includes('/purchase') && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Rip pack' }).click();
  expect((await purchase).status()).toBe(200);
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
});
