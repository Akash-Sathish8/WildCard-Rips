/** Journey 2: Wallet → Add funds → $100 → the balance and the activity show the deposit. */
import { expect, test } from '@playwright/test';
import { createUser, signIn } from './support/backend';
import { expectPacks, openTab } from './support/ui';

test('add $100 with the fake provider: balance and activity update', async ({ page, context }) => {
  await signIn(context, createUser({ tag: 'deposit' }));
  await page.goto('/');
  await expectPacks(page);
  await openTab(page, 'Wallet');

  const balance = page.getByRole('region', { name: 'Balance' });
  await expect(balance).toContainText('$0.00');
  await expect(page.getByText('No activity yet')).toBeVisible();

  await balance.getByRole('button', { name: 'Add funds' }).click();
  const sheet = page.getByRole('dialog', { name: 'Add funds' });
  await expect(sheet).toBeVisible();
  await sheet.getByRole('button', { name: '$100', exact: true }).click();
  await expect(sheet.getByRole('button', { name: '$100', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(sheet.getByText('Test mode. No real card is charged.')).toBeVisible();

  const paid = page.waitForResponse((r) => r.url().endsWith('/wallet/deposit') && r.request().method() === 'POST');
  await sheet.getByRole('button', { name: 'Add $100.00' }).click();
  const res = await paid;
  expect(res.status()).toBe(200);
  expect(res.request().headers()['idempotency-key']).toMatch(/^deposit-/);
  expect(((await res.json()) as { deposit: { status: string } }).deposit.status).toBe('succeeded');

  // The fake provider settles on the spot: the sheet closes on the new balance.
  await expect(sheet).toBeHidden();
  await expect(balance).toContainText('$100.00');
  const activity = page.getByRole('region', { name: 'Activity' });
  await expect(activity.getByRole('listitem')).toHaveCount(1);
  await expect(activity.getByRole('listitem').first()).toContainText('Deposit');
  await expect(activity.getByRole('listitem').first()).toContainText('+$100.00');

  // Still there after a reload (it's the server's balance, not local state).
  await page.reload();
  await expect(page.getByRole('region', { name: 'Balance' })).toContainText('$100.00');
});
