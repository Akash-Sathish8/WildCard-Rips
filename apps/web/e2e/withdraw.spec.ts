/**
 * Journey: Wallet → Withdraw. The first tap runs the ID check (the e2e API's fake check passes at
 * once); the next opens the amount sheet; the withdrawal leaves the balance and shows in Activity.
 * Only money that has been played can go: the sell-back is withdrawable, the unplayed deposit isn't.
 */
import { expect, test } from '@playwright/test';
import { apiCall, createUser, deposit, signIn } from './support/backend';
import { expectPacks, expectSignedOut, openTab } from './support/ui';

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
  const verified = page.getByRole('alertdialog', { name: 'Verify your ID' });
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
  // Each speed shows its fee before it's picked; the summary is for the one picked.
  await expect(sheet.getByRole('radio', { name: /1–5 days/ })).toContainText('$2.70 fee');
  await expect(sheet.getByRole('radio', { name: /Instant/ })).toContainText('$3.30 fee');
  const quote = sheet.getByTestId('withdraw-quote');
  await expect(quote).toContainText('Transfer fee−$2.70');
  await expect(quote).toContainText('You receive$17.30');
  await expect(quote).toContainText('Arrives in 1 to 5 business days.');
  await sheet.getByRole('radio', { name: /Instant/ }).click();
  await expect(quote).toContainText('Transfer fee−$3.30');
  await expect(quote).toContainText('You receive$16.70');
  await expect(quote).toContainText('Usually there in minutes.');
  await sheet.screenshot({ path: test.info().outputPath('instant-sheet.png') });
  await sheet.getByRole('button', { name: 'Withdraw $20.00' }).click();
  await expect(sheet.getByRole('status')).toHaveText('On its way. Usually there in minutes.');
  expect(asked).toEqual({ amountCents: '2000', speed: 'instant' });
});

/** Whop payouts, as in the test above: the wallet and the bank are played here. */
async function whopWallet(page: import('@playwright/test').Page, user: ReturnType<typeof createUser>, over: Record<string, unknown> = {}) {
  const real = await apiCall<Record<string, unknown>>(user, 'GET', '/wallet');
  const wallet = { ...real, withdrawalsEnabled: true, kycStatus: 'verified', withdrawableCents: '5000', payoutMode: 'whop', payoutAccount: null, instantPayouts: null, ...over };
  await page.route('**/wallet', (route) => (route.request().method() === 'GET' && route.request().resourceType() !== 'document' ? route.fulfill({ json: wallet }) : route.fallback()));
}

async function openWallet(page: import('@playwright/test').Page) {
  await page.goto('/');
  await expectPacks(page);
  await openTab(page, 'Wallet');
}

test('an old sign-in is asked for again before the bank form, not after the numbers are typed', async ({ page, context }) => {
  const user = createUser({ tag: 'bankfresh' });
  await signIn(context, user);
  await whopWallet(page, user);
  await page.route('**/me/payout-account', (route) => route.fulfill({ json: { account: null, signInFirst: true } }));
  await openWallet(page);
  await page.getByRole('region', { name: 'Balance' }).getByRole('button', { name: 'Withdraw', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: 'Withdraw' });
  await expect(sheet).toContainText('Confirm it’s you');
  await expect(sheet).toContainText('For your security, sign in again before you add a bank.');
  await expect(sheet.getByRole('textbox', { name: 'Routing number' })).toHaveCount(0);
  await sheet.getByRole('button', { name: 'Sign in again' }).click();
  await expectSignedOut(page);
});

test('the bank form catches a mistyped routing number as it is typed', async ({ page, context }) => {
  const user = createUser({ tag: 'routing' });
  await signIn(context, user);
  await whopWallet(page, user);
  await page.route('**/me/payout-account', (route) => route.fulfill({ json: { account: null, signInFirst: false } }));
  await openWallet(page);
  await page.getByRole('region', { name: 'Balance' }).getByRole('button', { name: 'Withdraw', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: 'Withdraw' });
  await sheet.getByRole('textbox', { name: 'Routing number' }).fill('021000022');
  await sheet.getByRole('textbox', { name: 'Account number', exact: true }).fill('000123456789');
  await sheet.getByRole('textbox', { name: 'Confirm account number' }).fill('000123456789');
  await expect(sheet.getByRole('alert')).toHaveText('That routing number isn’t valid.');
  await expect(sheet.getByRole('button', { name: 'Save bank' })).toBeDisabled();
  await sheet.getByRole('textbox', { name: 'Routing number' }).fill('021000021');
  await expect(sheet.getByRole('button', { name: 'Save bank' })).toBeEnabled();
});

test('a balance that cannot go yet says so before any ID check or bank form', async ({ page, context }) => {
  const user = createUser({ tag: 'nothingyet' });
  await signIn(context, user);
  await whopWallet(page, user, { kycStatus: 'none', withdrawableCents: '500', unplayedCents: '0' });
  let asked = false;
  await page.route('**/me/identity/session', (route) => {
    asked = true;
    return route.fallback();
  });
  await openWallet(page);
  const balance = page.getByRole('region', { name: 'Balance' });
  await expect(balance).toContainText('Withdrawals start at $10.00.');
  await balance.getByRole('button', { name: 'Withdraw', exact: true }).click();
  const alert = page.getByRole('alertdialog', { name: 'Withdraw' });
  await expect(alert).toContainText('The minimum withdrawal is $10.00.');
  expect(asked).toBe(false);
});

test('no withdrawal goes before its fee is known: a failed quote says so and can be asked again', async ({ page, context }) => {
  const user = createUser({ tag: 'nofee' });
  await signIn(context, user);
  await whopWallet(page, user, { payoutAccount: { label: 'Chase ••6789' } });
  await page.route('**/me/payout-account', (route) => route.fulfill({ json: { account: { label: 'Chase ••6789' }, signInFirst: false } }));
  let fail = true;
  await page.route('**/wallet/withdrawals/quote?*', (route) =>
    fail ? route.fulfill({ status: 503, json: { error: { code: 'PROVIDER_UNAVAILABLE', message: 'Try again' } } }) : route.fulfill({ json: { quote: { amountCents: '2000', feeCents: '270', receiveCents: '1730' } } }),
  );
  await openWallet(page);
  await page.getByRole('region', { name: 'Balance' }).getByRole('button', { name: 'Withdraw', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: 'Withdraw' });
  await sheet.getByRole('textbox', { name: 'Amount' }).fill('20');
  await expect(sheet.getByRole('alert')).toContainText('Couldn’t get the transfer fee.');
  await expect(sheet.getByRole('button', { name: 'Withdraw $20.00' })).toBeDisabled();
  fail = false;
  await sheet.getByRole('button', { name: 'Try again' }).click();
  await expect(sheet.getByTestId('withdraw-quote')).toContainText('You receive$17.30');
  await expect(sheet.getByRole('button', { name: 'Withdraw $20.00' })).toBeEnabled();
});

test('Whop refusing an Instant fee fails only Instant: 1–5 days still goes', async ({ page, context }) => {
  const user = createUser({ tag: 'noinstant' });
  await signIn(context, user);
  await whopWallet(page, user, { payoutAccount: { label: 'Chase ••6789' }, instantPayouts: 'ready' });
  await page.route('**/me/payout-account', (route) => route.fulfill({ json: { account: { label: 'Chase ••6789' }, signInFirst: false } }));
  await page.route('**/wallet/withdrawals/quote?*', (route) =>
    new URL(route.request().url()).searchParams.get('speed') === 'instant'
      ? route.fulfill({ status: 502, json: { error: { code: 'PROVIDER_ERROR', message: 'payout_method_speed_unsupported' } } })
      : route.fulfill({ json: { quote: { amountCents: '2000', feeCents: '270', receiveCents: '1730' } } }),
  );
  await openWallet(page);
  await page.getByRole('region', { name: 'Balance' }).getByRole('button', { name: 'Withdraw', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: 'Withdraw' });
  await sheet.getByRole('textbox', { name: 'Amount' }).fill('20');
  await expect(sheet.getByTestId('withdraw-quote')).toContainText('You receive$17.30');
  await expect(sheet.getByRole('button', { name: 'Withdraw $20.00' })).toBeEnabled();
  await sheet.getByRole('radio', { name: /Instant/ }).click();
  await expect(sheet.getByRole('alert')).toContainText('Instant isn’t available right now.');
  await expect(sheet.getByRole('button', { name: 'Withdraw $20.00' })).toBeDisabled();
  await sheet.getByRole('radio', { name: /1–5 days/ }).click();
  await expect(sheet.getByRole('button', { name: 'Withdraw $20.00' })).toBeEnabled();
});

test('a demo account says play money, never "available to withdraw"', async ({ page, context }) => {
  const user = createUser({ tag: 'demowallet' });
  await signIn(context, user);
  await whopWallet(page, user, { demo: true, withdrawableCents: '1000000' });
  let asked = false;
  await page.route('**/me/identity/session', (route) => {
    asked = true;
    return route.fallback();
  });
  await openWallet(page);
  const balance = page.getByRole('region', { name: 'Balance' });
  await expect(balance).toContainText('Demo account: play money, which can’t be withdrawn.');
  await expect(balance).not.toContainText('available to withdraw');
  await balance.getByRole('button', { name: 'Withdraw', exact: true }).click();
  await expect(page.getByRole('alertdialog', { name: 'Withdraw' })).toContainText('Demo account: play money');
  expect(asked).toBe(false);
});
