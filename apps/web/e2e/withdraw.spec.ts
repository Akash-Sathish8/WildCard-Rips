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

/**
 * Instant payouts (2026-12-13): offered only when the API says this bank takes them. The e2e API pays
 * by hand, so Whop's side is played here: the wallet says instant is ready, quotes answer per speed,
 * and the withdrawal must ask for instant.
 */
test('instant: pick it, see its fee, and the withdrawal asks for it', async ({ page, context }) => {
  const user = createUser({ tag: 'instant' });
  await signIn(context, user);
  const real = await apiCall<Record<string, unknown>>(user, 'GET', '/wallet');
  const wallet = { ...real, withdrawalsEnabled: true, kycStatus: 'verified', withdrawableCents: '5000', payoutMode: 'whop', payoutAccount: { label: 'Chase ••6789' }, instantPayouts: 'ready' };
  await page.route('**/wallet', (route) => (route.request().method() === 'GET' ? route.fulfill({ json: wallet }) : route.fallback()));
  await page.route('**/me/payout-account', (route) => route.fulfill({ json: { account: { label: 'Chase ••6789' } } }));
  await page.route('**/wallet/withdrawals/quote?*', (route) => {
    const instant = new URL(route.request().url()).searchParams.get('speed') === 'instant';
    return route.fulfill({ json: { quote: instant ? { amountCents: '2000', feeCents: '330', receiveCents: '1670' } : { amountCents: '2000', feeCents: '270', receiveCents: '1730' } } });
  });
  let asked: unknown = null;
  await page.route('**/wallet/withdrawals', (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    asked = route.request().postDataJSON();
    const now = new Date().toISOString();
    return route.fulfill({
      json: { withdrawal: { id: 'w1', amountCents: '2000', status: 'paid', payoutMethod: 'bank', speed: 'instant', createdAt: now, decidedAt: now, expectedAt: null, arrivedAt: null }, balanceCents: '3000' },
    });
  });
  await page.goto('/');
  await expectPacks(page);
  await openTab(page, 'Wallet');
  await page.getByRole('region', { name: 'Balance' }).getByRole('button', { name: 'Withdraw', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: 'Withdraw' });
  await sheet.getByRole('textbox', { name: 'Amount' }).fill('20');
  await expect(sheet.getByTestId('withdraw-quote')).toHaveText('$2.70 transfer fee. You receive $17.30 in 1 to 5 business days.');
  await sheet.getByRole('radio', { name: 'Instant' }).click();
  await expect(sheet.getByTestId('withdraw-quote')).toHaveText('$3.30 transfer fee. You receive $16.70 in minutes.');
  await sheet.screenshot({ path: test.info().outputPath('instant-sheet.png') });
  await sheet.getByRole('button', { name: 'Withdraw $20.00' }).click();
  await expect(sheet.getByRole('status')).toHaveText('On its way. Usually there in minutes.');
  expect(asked).toEqual({ amountCents: '2000', speed: 'instant' });
});
