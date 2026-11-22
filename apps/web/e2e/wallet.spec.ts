/**
 * Journey 2: Wallet → Add funds → $100 → the first deposit asks for the legal name, birthday and
 * home address → the deposit carries on → the balance and the activity show it.
 */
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

  const depositCall = () => page.waitForResponse((r) => r.url().endsWith('/wallet/deposit') && r.request().method() === 'POST');
  const asked = depositCall();
  await sheet.getByRole('button', { name: 'Add $100.00' }).click();
  expect((await asked).status()).toBe(409);
  const key = (await asked).request().headers()['idempotency-key'];

  // The first deposit: legal name and birthday, then the home address.
  const details = page.getByRole('dialog', { name: 'Your details' });
  await expect(details.getByRole('heading', { name: 'About you' })).toBeVisible();
  await details.getByRole('textbox', { name: 'First name' }).fill('Avery');
  await details.getByRole('textbox', { name: 'Last name' }).fill('Tester');
  await details.getByLabel('Birthday').fill('1990-04-12');
  await details.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(details.getByRole('heading', { name: 'Home address' })).toBeVisible();
  await details.getByRole('textbox', { name: 'Street address' }).fill('100 E Franklin St');
  await details.getByRole('textbox', { name: 'City' }).fill('Chapel Hill');
  await details.getByRole('combobox', { name: 'State' }).selectOption({ label: 'North Carolina' });
  await details.getByRole('textbox', { name: 'ZIP code' }).fill('27514');
  const paid = depositCall();
  await details.getByRole('button', { name: 'Continue', exact: true }).click();

  // Then the same deposit carries on by itself.
  const res = await paid;
  expect(res.status()).toBe(200);
  expect(res.request().headers()['idempotency-key']).toBe(key);
  expect(key).toMatch(/^deposit-/);
  expect(((await res.json()) as { deposit: { status: string } }).deposit.status).toBe('succeeded');

  // The fake provider settles on the spot: the sheet closes on the new balance.
  await expect(sheet).toBeHidden();
  await expect(balance).toContainText('$100.00');
  const activity = page.getByRole('region', { name: 'Activity' });
  await expect(activity.getByRole('listitem')).toHaveCount(1);
  await expect(activity.getByRole('listitem').first()).toContainText('Added funds');
  await expect(activity.getByRole('listitem').first()).toContainText('+$100.00');

  // Still there after a reload (it's the server's balance, not local state).
  await page.reload();
  await expect(page.getByRole('region', { name: 'Balance' })).toContainText('$100.00');
});
