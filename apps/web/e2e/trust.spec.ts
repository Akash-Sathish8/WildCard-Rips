/** What a stranger asks before paying, answered where they pay, and nothing lost on the way back. */
import { expect, test } from '@playwright/test';
import { createUser, deposit, signIn } from './support/backend';

const ROW = /^Refunds, withdrawals and who we are/;

test('signed out, the pack page answers it', async ({ page }) => {
  await page.goto('/packs/lego-deuce');
  await page.getByRole('button', { name: ROW }).click();
  const sheet = page.getByRole('dialog', { name: 'Before you pay' });
  for (const title of ['The odds', 'Refunds', 'Selling back', 'Shipping', 'If it’s sold out', 'Withdrawals', 'Who we are']) await expect(sheet.getByText(title, { exact: true })).toBeVisible();
  await expect(sheet).toContainText('90% for the next 24 hours, then 80%');
  await expect(sheet).toContainText('$9.99 an item, US only, usually 5–10 business days');
  await expect(sheet).toContainText('credit your balance with the shipping fee and the full value at the pull');
  await expect(sheet.getByRole('link', { name: 'support@ripwildcard.com' })).toHaveAttribute('href', 'mailto:support@ripwildcard.com');
  await expect(sheet.getByRole('link', { name: 'Terms' })).toHaveAttribute('href', 'https://ripwildcard.com/terms');
  await sheet.getByRole('button', { name: 'Done' }).click();
  await expect(sheet).toBeHidden();
});

test('from Add funds, and back to the same amount', async ({ page, context }) => {
  const user = createUser({ tag: 'trust' });
  await deposit(user, 10);
  await signIn(context, user);
  await page.goto('/wallet?sheet=deposit');
  const funds = page.getByRole('dialog', { name: 'Add funds' });
  await funds.getByRole('textbox', { name: 'Other amount' }).fill('37');
  await funds.getByRole('button', { name: ROW }).click();
  const sheet = page.getByRole('dialog', { name: 'Before you pay' });
  await expect(sheet.getByText('Refunds', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await expect(funds.getByRole('textbox', { name: 'Other amount' })).toHaveValue('37');
  await expect(funds.getByRole('button', { name: ROW })).toBeFocused();
});

test('fragrance ground shipping is visible before funding, including a direct payment link', async ({ page, context }) => {
  const notice = 'Fragrance ships by ground only within the contiguous US.';
  await page.goto('/packs/daily-wear');
  await expect(page.getByText(notice)).toBeVisible();
  const user = createUser({ tag: 'ground' });
  await deposit(user, 10);
  await signIn(context, user);
  await page.goto('/packs/daily-wear?sheet=pay');
  const pay = page.getByRole('dialog', { name: 'Jack' });
  await expect(pay.getByText(notice)).toBeVisible();
  await expect(pay.getByRole('button', { name: /Pay \$/ })).toBeVisible();
});
