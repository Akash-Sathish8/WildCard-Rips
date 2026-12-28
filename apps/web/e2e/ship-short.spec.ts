/** Short of the $9.99 for shipping: Add funds opened with $100 picked. */
import { expect, test } from '@playwright/test';
import { createUser, deposit, ripPack, signIn } from './support/backend';

test('short of the shipping fee: Add funds picks the smallest amount that covers it', async ({ page, context }) => {
  const user = createUser({ tag: 'fee' });
  await deposit(user, 25);
  await ripPack(user, 'daily-wear');
  await signIn(context, user);
  await page.goto('/collection');
  await page.locator('.shelf-bottle').first().click();
  await page.getByRole('dialog').getByRole('button', { name: /^Ship it/ }).click();
  const ship = page.getByRole('dialog', { name: 'Ship to me' });
  await expect(ship.getByText('Shipping is $9.99. Your balance is $0.00.')).toBeVisible();
  await ship.getByRole('button', { name: 'Add funds' }).click();
  const funds = page.getByRole('dialog', { name: 'Add funds' });
  await expect(funds.getByRole('button', { name: /^Add \$/ })).toBeVisible();
  await page.waitForTimeout(700);
  if (process.env.WALK_SHOTS) await page.screenshot({ path: `${process.env.WALK_SHOTS}/funds.png` });
  await expect(funds.getByRole('button', { name: 'Add $15.00' })).toBeVisible();
  // The others are still there to pick.
  await funds.getByRole('button', { name: '$100', exact: true }).click();
  await expect(funds.getByRole('button', { name: 'Add $100.00' })).toBeVisible();
});
