/**
 * Journey: Wallet → Withdraw. The first tap runs the ID check (the e2e API's fake check passes at
 * once); the next opens the amount sheet; the withdrawal leaves the balance and shows in Activity.
 * Only money that has been played can go: the sell-back is withdrawable, the unplayed deposit isn't.
 */
import { expect, test } from '@playwright/test';
import { apiCall, createUser, deposit, signIn, sql } from './support/backend';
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
  // A screen reader hears why, on the field and on the dimmed button.
  await expect(sheet.getByRole('textbox', { name: 'Amount' })).toHaveAccessibleDescription('Enter dollars and cents, like 25 or 25.50');
  await expect(sheet.getByRole('button', { name: 'Withdraw', exact: true })).toHaveAccessibleDescription('Enter dollars and cents, like 25 or 25.50');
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
 * Whop payouts: one speed, 1 to 5 business days (Instant was taken out on 2026-12-15). The e2e API
 * pays by hand, so Whop's side is played here. Even an API that still says a bank takes instant
 * payouts gets no speed choice, and the withdrawal never asks for one.
 */
test('one speed: the fee and 1 to 5 days before the tap, and the withdrawal asks for no speed', async ({ page, context }) => {
  const user = createUser({ tag: 'standard' });
  await signIn(context, user);
  const real = await apiCall<Record<string, unknown>>(user, 'GET', '/wallet');
  const wallet = { ...real, withdrawalsEnabled: true, kycStatus: 'verified', withdrawableCents: '5000', payoutMode: 'whop', payoutAccount: { label: 'Chase ••6789' }, instantPayouts: 'ready' };
  await page.route('**/wallet', (route) => (route.request().method() === 'GET' ? route.fulfill({ json: wallet }) : route.fallback()));
  await page.route('**/me/payout-account', (route) => route.fulfill({ json: { account: { label: 'Chase ••6789' } } }));
  const quoted: string[] = [];
  await page.route('**/wallet/withdrawals/quote?*', (route) => {
    quoted.push(route.request().url());
    return route.fulfill({ json: { quote: { amountCents: '2000', feeCents: '270', receiveCents: '1730' } } });
  });
  let asked: unknown = null;
  await page.route('**/wallet/withdrawals', (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    asked = route.request().postDataJSON();
    const now = new Date().toISOString();
    const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();
    return route.fulfill({
      json: { withdrawal: { id: 'w1', amountCents: '2000', status: 'paid', payoutMethod: 'bank', createdAt: now, decidedAt: now, expectedAt: inDays(3), expectedBy: inDays(7), arrivedAt: null }, balanceCents: '3000' },
    });
  });
  await page.goto('/');
  await expectPacks(page);
  await openTab(page, 'Wallet');
  await page.getByRole('region', { name: 'Balance' }).getByRole('button', { name: 'Withdraw', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: 'Withdraw' });
  await sheet.getByRole('textbox', { name: 'Amount' }).fill('20');
  const quote = sheet.getByTestId('withdraw-quote');
  await expect(quote).toContainText('Transfer fee−$2.70');
  await expect(quote).toContainText('You receive$17.30');
  await expect(quote).toContainText('Usually 1 to 5 business days.');
  await expect(sheet.getByRole('radiogroup', { name: 'Speed' })).toHaveCount(0);
  await expect(sheet).not.toContainText(/instant|in minutes/i);
  await sheet.screenshot({ path: test.info().outputPath('withdraw-sheet.png') });
  await sheet.getByRole('button', { name: 'Withdraw $20.00' }).click();
  await expect(sheet.getByRole('status')).toHaveText('On its way. Expected in 3–7 days.');
  expect(asked).toEqual({ amountCents: '2000', userId: user.id, asksName: true });
  expect(quoted.every((u) => !new URL(u).searchParams.has('speed'))).toBe(true);
});

/** Whop payouts, as in the test above: the wallet and the bank are played here. */
async function whopWallet(page: import('@playwright/test').Page, user: ReturnType<typeof createUser>, over: Record<string, unknown> = {}) {
  const real = await apiCall<Record<string, unknown>>(user, 'GET', '/wallet');
  const wallet = { ...real, withdrawalsEnabled: true, kycStatus: 'verified', withdrawableCents: '5000', payoutMode: 'whop', payoutAccount: null, ...over };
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
  // A screen reader hears the fee with the button, before the tap.
  await expect(sheet.getByRole('button', { name: /^Withdraw \$/ })).toHaveAccessibleDescription(/Transfer fee.*You receive \$17\.30/);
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

/**
 * Where withdrawals go (2026-12-15): the bank by signing in to it (Plaid), and the account and
 * routing number as a plain link under it. No Venmo since 2026-12-20. Plaid's script is played here (it
 * links "Chase ••1234" or exits); the pay check (paycheck/run.mjs) loads the real one.
 */
const OPTIONS = ['plaid', 'bank'];

/** Stands in for Plaid's link-initialize.js: Link ends as `window.__mode` says (link, close or error). */
async function fakePlaid(page: import('@playwright/test').Page, _mode: { value: 'link' | 'close' | 'error' }) {
  await page.route('https://cdn.plaid.com/link/v2/stable/link-initialize.js', (route) =>
    route.fulfill({
      contentType: 'text/javascript',
      body: `window.Plaid = { create(cfg) { window.__plaidToken = cfg.token; return { open() { setTimeout(() => {
        if (window.__mode === 'link') cfg.onSuccess('public-production-11111111-2222-4333-8444-555555555555', {});
        else cfg.onExit(window.__mode === 'error' ? { error_code: 'INSTITUTION_ERROR', display_message: 'Bank down' } : null, {});
      }, 50); }, exit() {}, destroy() {} }; } };`,
    }),
  );
}

async function chooser(page: import('@playwright/test').Page, user: ReturnType<typeof createUser>, account: Record<string, unknown> | null = null, signInFirst = false) {
  await signIn(page.context(), user);
  await whopWallet(page, user, { payoutAccount: account, payoutOptions: OPTIONS });
  await page.route('**/me/payout-account', (route) => route.fulfill({ json: { account, options: OPTIONS, signInFirst } }));
  await page.route('**/wallet/withdrawals/quote?*', (route) => route.fulfill({ json: { quote: { amountCents: '2000', feeCents: '250', receiveCents: '1750' } } }));
}

test('where it goes: Bank account (sign in), then the numbers as a link, and no Venmo', async ({ page }) => {
  const user = createUser({ tag: 'choose' });
  await chooser(page, user);
  await openWallet(page);
  await page.getByRole('region', { name: 'Balance' }).getByRole('button', { name: 'Withdraw', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: 'Withdraw' });
  await expect(sheet.getByText('Withdraw to')).toBeVisible();
  const rows = sheet.locator('.wd-option');
  await expect(rows).toHaveCount(1);
  await expect(rows.nth(0)).toContainText('Bank account');
  await expect(rows.nth(0)).toContainText('Sign in to your bank');
  await expect(sheet).not.toContainText('Venmo');
  await expect(sheet.getByRole('button', { name: 'Enter account and routing number' })).toBeVisible();
  // No amount field until there's somewhere to send it.
  await expect(sheet.getByRole('textbox', { name: 'Amount' })).toHaveCount(0);
  await sheet.screenshot({ path: test.info().outputPath('withdraw-to.png') });

  // The numbers, and Back to the choice (not out of the sheet).
  await sheet.getByRole('button', { name: 'Enter account and routing number' }).click();
  await expect(sheet.getByRole('textbox', { name: 'Routing number' })).toBeVisible();
  await sheet.getByRole('button', { name: 'Back' }).click();
  await expect(sheet.locator('.wd-option')).toHaveCount(1);
  // Cancel closes it.
  await sheet.getByRole('button', { name: 'Cancel' }).click();
  await expect(sheet).toBeHidden();
});

test('Bank account: Plaid opens with the token from our API, and the linked bank is saved', async ({ page }) => {
  const user = createUser({ tag: 'plaid' });
  await chooser(page, user);
  await fakePlaid(page, { value: 'link' });
  await page.route('**/me/payout-account/plaid/token', (route) => route.fulfill({ json: { linkToken: 'link-production-abc' } }));
  let saved: unknown = null;
  await page.route('**/me/payout-account/plaid', (route) => {
    saved = route.request().postDataJSON();
    return route.fulfill({ json: { account: { label: 'Chase ••1234', kind: 'bank' } } });
  });
  await openWallet(page);
  await page.evaluate(() => ((window as unknown as { __mode: string }).__mode = 'link'));
  await page.getByRole('region', { name: 'Balance' }).getByRole('button', { name: 'Withdraw', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: 'Withdraw' });
  await sheet.locator('.wd-option', { hasText: 'Bank account' }).click();
  await expect(sheet.getByTestId('withdraw-destination')).toHaveText('Chase ••1234');
  expect(await page.evaluate(() => (window as unknown as { __plaidToken: string }).__plaidToken)).toBe('link-production-abc');
  expect(saved).toEqual({ publicToken: 'public-production-11111111-2222-4333-8444-555555555555', userId: user.id });
  await sheet.getByRole('textbox', { name: 'Amount' }).fill('20');
  await expect(sheet.getByTestId('withdraw-quote')).toContainText('Usually 1 to 5 business days.');
});

test('Bank account: closing Plaid says nothing; Plaid failing says so and leaves the other ways open', async ({ page }) => {
  const user = createUser({ tag: 'plaidexit' });
  await chooser(page, user);
  await fakePlaid(page, { value: 'close' });
  await page.route('**/me/payout-account/plaid/token', (route) => route.fulfill({ json: { linkToken: 'link-production-abc' } }));
  let saves = 0;
  await page.route('**/me/payout-account/plaid', (route) => {
    saves++;
    return route.fulfill({ json: { account: { label: 'Chase ••1234', kind: 'bank' } } });
  });
  await openWallet(page);
  await page.getByRole('region', { name: 'Balance' }).getByRole('button', { name: 'Withdraw', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: 'Withdraw' });
  const bank = sheet.locator('.wd-option', { hasText: 'Bank account' });

  await page.evaluate(() => ((window as unknown as { __mode: string }).__mode = 'close'));
  await bank.click();
  await expect(bank).toBeEnabled();
  await expect(sheet.getByRole('alert')).toHaveCount(0);

  await page.evaluate(() => ((window as unknown as { __mode: string }).__mode = 'error'));
  await bank.click();
  await expect(sheet.getByRole('alert')).toHaveText('Your bank didn’t link. Try again, or enter your account and routing number.');
  await expect(bank).toBeEnabled();
  await expect(sheet.getByRole('button', { name: 'Enter account and routing number' })).toBeEnabled();
  expect(saves).toBe(0);
});

test('Plaid’s script blocked or down: a plain message, never a spinner that stays', async ({ page }) => {
  const user = createUser({ tag: 'plaiddown' });
  await chooser(page, user);
  await page.route('https://cdn.plaid.com/**', (route) => route.abort());
  await page.route('**/me/payout-account/plaid/token', (route) => route.fulfill({ json: { linkToken: 'link-production-abc' } }));
  await openWallet(page);
  await page.getByRole('region', { name: 'Balance' }).getByRole('button', { name: 'Withdraw', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: 'Withdraw' });
  await sheet.locator('.wd-option', { hasText: 'Bank account' }).click();
  await expect(sheet.getByRole('alert')).toHaveText('Couldn’t open your bank’s sign-in. Try again.');
  await expect(sheet.locator('.wd-option .spinner')).toHaveCount(0);
});

test('with a destination saved, Change goes to the choice and Back returns to the amount', async ({ page }) => {
  const user = createUser({ tag: 'change' });
  await chooser(page, user, { label: 'Chase ••1234', kind: 'bank' });
  await openWallet(page);
  await page.getByRole('region', { name: 'Balance' }).getByRole('button', { name: 'Withdraw', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: 'Withdraw' });
  await expect(sheet.getByTestId('withdraw-destination')).toHaveText('Chase ••1234');
  await sheet.getByRole('button', { name: 'Change' }).click();
  await expect(sheet.locator('.wd-option')).toHaveCount(1);
  await sheet.getByRole('button', { name: 'Back' }).click();
  await expect(sheet.getByTestId('withdraw-destination')).toHaveText('Chase ••1234');
});

test('an old sign-in is asked for again before the choice, in the words for it', async ({ page }) => {
  const user = createUser({ tag: 'choosefresh' });
  await chooser(page, user, null, true);
  await openWallet(page);
  await page.getByRole('region', { name: 'Balance' }).getByRole('button', { name: 'Withdraw', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: 'Withdraw' });
  await expect(sheet).toContainText('For your security, sign in again before you choose where withdrawals go.');
  await expect(sheet.locator('.wd-option')).toHaveCount(0);
});

test('full-balance withdrawal shows a clean confirmation state instead of $0.00 and Minimum $10.00', async ({ page, context }) => {
  const user = createUser({ tag: 'fullwd' });
  await signIn(context, user);
  const real = await apiCall<Record<string, unknown>>(user, 'GET', '/wallet');
  let withdrawn = false;
  await page.route('**/wallet', (route) => {
    if (route.request().method() !== 'GET' || route.request().resourceType() === 'document') return route.fallback();
    return route.fulfill({
      json: {
        ...real,
        withdrawalsEnabled: true,
        kycStatus: 'verified',
        balanceCents: withdrawn ? '0' : '5000',
        withdrawableCents: withdrawn ? '0' : '5000',
        payoutMode: 'whop',
        payoutAccount: { label: 'Chase ••6789' },
      },
    });
  });
  await page.route('**/me/payout-account', (route) => route.fulfill({ json: { account: { label: 'Chase ••6789' } } }));
  await page.route('**/wallet/withdrawals/quote?*', (route) =>
    route.fulfill({ json: { quote: { amountCents: '5000', feeCents: '250', receiveCents: '4750' } } }),
  );
  await page.route('**/wallet/withdrawals', (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    withdrawn = true;
    const now = new Date().toISOString();
    return route.fulfill({
      json: {
        withdrawal: { id: 'w-full', amountCents: '5000', status: 'requested', createdAt: now, decidedAt: null },
        balanceCents: '0',
      },
    });
  });

  await openWallet(page);
  await page.getByRole('region', { name: 'Balance' }).getByRole('button', { name: 'Withdraw', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: 'Withdraw' });
  // Empty input withdraws the full $50.00 balance.
  await expect(sheet.getByRole('button', { name: 'Withdraw $50.00' })).toBeEnabled();
  const refreshed = page.waitForResponse((r) => r.url().endsWith('/wallet') && r.request().method() === 'GET');
  await sheet.getByRole('button', { name: 'Withdraw $50.00' }).click();
  await refreshed;

  await expect(sheet.getByRole('status')).toHaveText('Withdrawal in progress.');
  await expect(sheet).toContainText('$50.00');
  await expect(sheet.getByTestId('withdraw-destination')).toHaveText('Chase ••6789');
  await expect(sheet.getByTestId('withdraw-quote')).toContainText('You receive$47.50');
  await expect(sheet).not.toContainText('$0.00');
  await expect(sheet).not.toContainText('Minimum $10.00');
  await expect(sheet).not.toContainText('More than you can withdraw');
  await expect(sheet.getByRole('textbox', { name: 'Amount' })).toHaveCount(0);
  await expect(sheet.getByRole('button', { name: 'Change' })).toHaveCount(0);
  await expect(sheet.getByRole('button', { name: 'Cancel' })).toHaveCount(0);
  const done = sheet.getByRole('button', { name: 'Done' });
  await expect(done).toBeVisible();
  const box = await done.boundingBox();
  expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
  await page.screenshot({ path: test.info().outputPath('withdraw-confirmation.png') });
  await done.click();
  await expect(sheet).toBeHidden();
});

/**
 * The bank couldn't confirm the name on a typed-in account (Whop's `bank_warning_not_acknowledged`):
 * nothing was sent, and the player fixes it or confirms it. Whop's side is played here.
 */
test.describe('the bank can’t confirm the name', () => {
  async function refused(page: import('@playwright/test').Page, context: import('@playwright/test').BrowserContext) {
    const user = createUser({ tag: 'bankname' });
    sql(`update users set legal_first_name = 'Maximiliana', legal_last_name = 'Featherstonehaugh-Smith' where id = '${user.id}'`);
    await signIn(context, user);
    await whopWallet(page, user, { payoutAccount: { label: 'Chase ••6789' } });
    await page.route('**/me/payout-account', (route) => route.fulfill({ json: { account: { label: 'Chase ••6789' }, signInFirst: false } }));
    await page.route('**/wallet/withdrawals/quote?*', (route) => route.fulfill({ json: { quote: { amountCents: '2000', feeCents: '270', receiveCents: '1730' } } }));
    const asked: { key: string; confirmed: unknown }[] = [];
    await page.route('**/wallet/withdrawals', async (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      const { asksName, confirmsName: confirmed } = route.request().postDataJSON();
      // This page can show the question, and says so every time.
      expect(asksName).toBe(true);
      asked.push({ key: route.request().headers()['idempotency-key']!, confirmed });
      const now = new Date().toISOString();
      const w = { id: 'w1', amountCents: '2000', createdAt: now, decidedAt: now, arrivedAt: null };
      await route.fulfill({
        json: confirmed
          ? { withdrawal: { ...w, status: 'paid', state: 'sent', nameUnconfirmed: false }, balanceCents: '3000' }
          : { withdrawal: { ...w, status: 'rejected', state: 'declined', nameUnconfirmed: true }, balanceCents: '5000' },
      });
    });
    await openWallet(page);
    await page.getByRole('region', { name: 'Balance' }).getByRole('button', { name: 'Withdraw', exact: true }).click();
    const sheet = page.getByRole('dialog', { name: 'Withdraw' });
    await sheet.getByRole('textbox', { name: 'Amount' }).fill('20');
    await sheet.getByRole('button', { name: 'Withdraw $20.00' }).click();
    await expect(sheet.getByRole('alert')).toContainText('Your bank couldn’t confirm it, so nothing was sent.');
    await expect(sheet.getByRole('alert')).toContainText('Is this account in the name Maximiliana Featherstonehaugh-Smith?');
    return { sheet, asked };
  }

  test('fix it: the bank form, with who to ask when the name is wrong, and nothing confirmed', async ({ page, context }) => {
    const { sheet, asked } = await refused(page, context);
    const [fix, send] = [sheet.getByRole('button', { name: 'No, fix it' }), sheet.getByRole('button', { name: 'Yes, send $20.00' })];
    for (const b of [fix, send]) await expect(b).toBeInViewport({ ratio: 1 });
    expect(await sheet.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.screenshot({ path: test.info().outputPath('bank-name.png'), animations: 'disabled' });
    await fix.click();
    await expect(sheet.getByRole('textbox', { name: 'Routing number' })).toBeVisible();
    await expect(sheet.getByRole('link', { name: 'Contact support' })).toHaveAttribute('href', /^mailto:/);
    await expect(sheet.getByRole('button', { name: 'Save bank' })).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: test.info().outputPath('bank-name-fix.png'), animations: 'disabled' });
    expect(asked.map((a) => a.confirmed)).toEqual([undefined]);
  });

  test('confirm it: sent only on their tap, and two taps are one request', async ({ page, context }) => {
    const { sheet, asked } = await refused(page, context);
    await sheet.getByRole('button', { name: 'Yes, send $20.00' }).evaluate((b: HTMLButtonElement) => (b.click(), b.click()));
    await expect(sheet.getByRole('status')).toContainText('On its way');
    const [first, ...confirmed] = asked;
    expect(first!.confirmed).toBeUndefined();
    expect(confirmed.length).toBeGreaterThan(0);
    expect(confirmed.every((a) => a.confirmed === 'w1')).toBe(true);
    // One key, and not the refused one: the server does it once.
    expect(new Set(confirmed.map((a) => a.key)).size).toBe(1);
    expect(confirmed[0]!.key).not.toBe(first!.key);
  });
});

test.describe('the bank changed since', () => {
  const made = (user: ReturnType<typeof createUser>) => sql(`select coalesce(string_agg(amount_cents::text, ',' order by created_at), '') from withdrawals where user_id = '${user.id}'`);
  const kept = (page: import('@playwright/test').Page) => page.evaluate(() => Object.keys(sessionStorage).filter((k) => k.startsWith('attempt.withdraw')));
  async function form(page: import('@playwright/test').Page) {
    await openWallet(page);
    await page.getByRole('region', { name: 'Balance' }).getByRole('button', { name: 'Withdraw', exact: true }).click();
    return page.getByRole('dialog', { name: 'Withdraw' });
  }
  /** $20 asked for: the real API makes it, and its answer never arrives. */
  async function lost(page: import('@playwright/test').Page, context: import('@playwright/test').BrowserContext, tag: string) {
    const user = createUser({ tag });
    await deposit(user, 50);
    sql(`update users set kyc_status = 'verified', kyc_verified_at = now(), unplayed_deposit_cents = 0 where id = '${user.id}'`);
    sql(`update deposits set clears_at = null where user_id = '${user.id}'`);
    await signIn(context, user);
    const sheet = await form(page);
    await page.route('**/wallet/withdrawals', async (route) => {
      await route.fetch();
      await route.abort();
    });
    await sheet.getByRole('textbox', { name: 'Amount' }).fill('20');
    await sheet.getByRole('button', { name: 'Withdraw $20.00' }).click();
    await expect(sheet.getByRole('alert')).toBeVisible();
    await page.unroute('**/wallet/withdrawals');
    expect(made(user)).toBe('2000');
    return { user, sheet };
  }

  test('the answer was lost, the bank changed, tried again: one withdrawal', async ({ page, context }) => {
    const { user, sheet } = await lost(page, context, 'lostbank');
    // Elsewhere: a new request would be refused for 48 hours.
    sql(`update users set payout_changed_at = now() where id = '${user.id}'`);
    const answer = page.waitForResponse((r) => r.url().endsWith('/wallet/withdrawals') && r.request().method() === 'POST');
    await sheet.getByRole('button', { name: 'Withdraw $20.00' }).click();
    expect((await answer).status()).toBe(200);
    await expect(sheet.getByRole('status')).toContainText('Withdrawal in progress');
    expect(made(user)).toBe('2000');
    expect(await kept(page)).toEqual([]);
  });

  test('the answer was lost and another amount refused: the first, tried again, still goes once', async ({ page, context }) => {
    const { user, sheet } = await lost(page, context, 'lostother');
    await sheet.getByRole('textbox', { name: 'Amount' }).fill('45');
    await sheet.getByRole('button', { name: 'Withdraw $45.00' }).click();
    await expect(sheet.getByRole('alert')).toContainText('more than you can withdraw');
    // After a reload: only what the page kept.
    const again = await form(page);
    await again.getByRole('textbox', { name: 'Amount' }).fill('20');
    await again.getByRole('button', { name: 'Withdraw $20.00' }).click();
    await expect(again.getByRole('status')).toContainText('Withdrawal in progress');
    expect(made(user)).toBe('2000');
  });

  for (const now of ['another one is saved', 'it was removed'] as const) {
    test(`refused because ${now}`, async ({ page, context }) => {
      const user = createUser({ tag: 'bankmoved' });
      await signIn(context, user);
      await whopWallet(page, user, { payoutAccount: { label: 'Chase ••6789' } });
      let saved: unknown = { label: 'Chase ••6789' };
      await page.route('**/me/payout-account', (route) => route.fulfill({ json: { account: saved, signInFirst: false } }));
      await page.route('**/wallet/withdrawals/quote?*', (route) => route.fulfill({ json: { quote: { amountCents: '2000', feeCents: '270', receiveCents: '1730' } } }));
      const another = now === 'another one is saved';
      await page.route('**/wallet/withdrawals', (route) =>
        route.request().method() !== 'POST'
          ? route.fallback()
          : route.fulfill({
              status: 409,
              json: { error: another ? { code: 'INVALID_STATE', message: 'Your bank changed. Check it and try again.', details: { bankChanged: true } } : { code: 'PAYOUT_ACCOUNT_REQUIRED', message: 'Add your bank account first' } },
            }),
      );
      const sheet = await form(page);
      await sheet.getByRole('textbox', { name: 'Amount' }).fill('20');
      const send = sheet.getByRole('button', { name: 'Withdraw $20.00' });
      await expect(send).toBeEnabled();
      saved = another ? { label: 'Ally ••4321', readyAt: new Date(Date.now() + 47 * 3_600_000).toISOString() } : null;
      await send.click();
      if (another) {
        // The one they just saved, with its wait: never asked for again, which would start the wait over.
        await expect(sheet.getByRole('alert')).toContainText(/^Your bank changed\. New bank: ready /);
        await expect(sheet.getByTestId('withdraw-destination')).toHaveText('Ally ••4321');
        await expect(sheet.getByRole('textbox', { name: 'Routing number' })).toHaveCount(0);
        await expect(send).toBeDisabled();
        // Nothing was made, so the key is gone.
        expect(await kept(page)).toEqual([]);
        await page.screenshot({ path: test.info().outputPath('bank-changed.png'), animations: 'disabled' });
      } else {
        await expect(sheet.getByRole('textbox', { name: 'Routing number' })).toBeVisible();
      }
    });
  }
});

test('account type radio group supports roving tabindex and arrow keys', async ({ page, context }) => {
  const user = createUser({ tag: 'wd-radio' });
  await signIn(context, user);
  const real = await apiCall<Record<string, unknown>>(user, 'GET', '/wallet');
  await page.route('**/wallet', (route) => {
    if (route.request().method() !== 'GET' || route.request().resourceType() === 'document') return route.fallback();
    return route.fulfill({
      json: { ...real, withdrawalsEnabled: true, kycStatus: 'verified', balanceCents: '5000', withdrawableCents: '5000', payoutMode: 'whop', payoutAccount: null },
    });
  });
  await page.route('**/me/payout-account', (route) => route.fulfill({ json: { account: null, signInFirst: false } }));

  await openWallet(page);
  await page.getByRole('region', { name: 'Balance' }).getByRole('button', { name: 'Withdraw', exact: true }).click();

  const group = page.getByRole('radiogroup', { name: 'Account type' });
  const checking = group.getByRole('radio', { name: 'Checking' });
  const savings = group.getByRole('radio', { name: 'Savings' });
  await expect(checking).toHaveAttribute('aria-checked', 'true');
  await expect(checking).toHaveAttribute('tabindex', '0');
  await expect(savings).toHaveAttribute('tabindex', '-1');

  await checking.focus();
  await page.keyboard.press('ArrowRight');
  await expect(savings).toHaveAttribute('aria-checked', 'true');
  await expect(savings).toHaveAttribute('tabindex', '0');
  await expect(checking).toHaveAttribute('tabindex', '-1');
  await expect(savings).toBeFocused();

  await page.keyboard.press('ArrowLeft');
  await expect(checking).toHaveAttribute('aria-checked', 'true');
  await expect(checking).toBeFocused();
});

/**
 * Profile's "Verify your ID" links to /wallet?sheet=verify, and so can any other site: the link only
 * asks, and the ID check starts on the player's tap (security finding, 2027-01-02).
 */
test('the verify link asks first: no ID check starts until the player taps Verify', async ({ page, context }) => {
  const user = createUser({ tag: 'verifylink' });
  await signIn(context, user);
  await whopWallet(page, user, { kycStatus: 'none' });
  let asked = 0;
  await page.route('**/me/identity/session', (route) => {
    asked++;
    return route.fulfill({ json: { status: 'verified', verificationUrl: null } });
  });
  await page.goto('/wallet?sheet=verify');
  const confirm = page.getByRole('alertdialog', { name: 'Verify your ID', description: 'You need to verify your ID before your first withdrawal.' });
  await expect(confirm).toBeVisible();
  await expect(page).toHaveURL(/\/wallet$/);
  expect(asked).toBe(0);

  await confirm.getByRole('button', { name: 'Not now' }).click();
  await expect(confirm).toBeHidden();
  expect(asked).toBe(0);

  await page.goto('/wallet?sheet=verify');
  await confirm.getByRole('button', { name: 'Verify' }).click();
  await expect(page.getByRole('alertdialog', { name: 'Verify your ID', description: 'You’re verified. Tap Withdraw to add your bank.' })).toBeVisible();
  expect(asked).toBe(1);
});
