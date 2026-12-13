/**
 * Journey: Wallet → Withdraw. The first tap runs the ID check (the e2e API's fake check passes at
 * once); the next opens the amount sheet; the withdrawal leaves the balance and shows in Activity.
 * Only money that has been played can go: the sell-back is withdrawable, the unplayed deposit isn't.
 */
import { expect, test } from '@playwright/test';
import { apiCall, createUser, deposit, signIn } from './support/backend';
import { expectPacks, openTab } from './support/ui';

test('withdraw a sell-back: ID check, then the amount, then it shows in activity', async ({ page, context }) => {
  const user = createUser({ tag: 'withdraw' });
  await deposit(user, 100);
  // Play the deposit, then sell the bottles back: the sales are withdrawable. A pull is random, so
  // one sale can come in under the $10 minimum ($8.49 on CI): rip until the sales reach it.
  const { packs } = await apiCall<{ packs: { id: string; slug: string; priceCents: string }[] }>(user, 'GET', '/packs');
  const pack = packs.find((p) => p.priceCents === '2500')!;
  let sold = 0n;
  for (let i = 0; i < 4 && sold < 1000n; i++) {
    const { pull } = await apiCall<{ pull: { id: string } }>(user, 'POST', `/packs/${pack.id}/purchase`, { expectedPriceCents: pack.priceCents }, true);
    const { soldForCents } = await apiCall<{ soldForCents: string }>(user, 'POST', `/pulls/${pull.id}/sell`, {}, true);
    sold += BigInt(soldForCents);
  }
  expect(sold).toBeGreaterThanOrEqual(1000n);

  await signIn(context, user);
  await page.goto('/');
  await expectPacks(page);
  await openTab(page, 'Wallet');
  const balance = page.getByRole('region', { name: 'Balance' });
  await expect(balance).not.toContainText('check your ID');

  // First tap: the ID check.
  await balance.getByRole('button', { name: 'Withdraw', exact: true }).click();
  const verified = page.getByRole('alertdialog', { name: 'Withdraw' }).or(page.getByRole('dialog', { name: 'Withdraw' }));
  await expect(verified).toContainText('You’re verified. Tap Withdraw to add your bank.');
  await verified.getByRole('button', { name: 'OK' }).click();

  // Second tap: the amount sheet.
  await balance.getByRole('button', { name: 'Withdraw', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: 'Withdraw' });
  await expect(sheet.getByRole('textbox', { name: 'Amount' })).toBeVisible();
  // Junk is refused with a reason, never read as the whole balance (chaos-04).
  await sheet.getByRole('textbox', { name: 'Amount' }).fill('-10');
  await expect(sheet.getByText('Enter dollars and cents, like 25 or 25.50')).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Withdraw', exact: true })).toBeDisabled();
  await sheet.getByRole('textbox', { name: 'Amount' }).fill('10');
  const sent = page.waitForResponse((r) => r.url().endsWith('/wallet/withdrawals') && r.request().method() === 'POST');
  await sheet.getByRole('button', { name: 'Withdraw $10.00' }).click();
  expect((await sent).status()).toBe(200);
  // Done, a readable confirmation, and no Cancel left over (chaos-10, new-player-11).
  await expect(sheet.getByRole('status')).toContainText(/Withdrawal in progress|On its way/);
  await expect(sheet.getByRole('button', { name: 'Cancel' })).toHaveCount(0);
  await sheet.getByRole('button', { name: 'Done' }).click();
  await expect(sheet).toBeHidden();

  // It left the balance and shows in the activity.
  const activity = page.getByRole('region', { name: 'Activity' });
  await expect(activity).toContainText('-$10.00');
});
