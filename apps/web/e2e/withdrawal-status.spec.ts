/**
 * Where a withdrawal is, read from the server's history: every state says what it is and what to do,
 * the same after a reload, with storage cleared, after the tab was closed, and on another device.
 * The e2e API pays by hand, so Whop's record of a payout is written to the database here; a
 * withdrawal that comes back or is declined goes through the real ops command and ledger.
 */
import { expect, test, type Browser, type Page } from '@playwright/test';
import { apiCall, createSession, createUser, deposit, ops, signIn, sql, type TestUser } from './support/backend';

interface Made {
  withdrawal: { id: string };
}

/** Someone with $50 they can withdraw. */
async function player(tag: string): Promise<TestUser> {
  const user = createUser({ tag });
  await deposit(user, 50);
  sql(`update users set kyc_status = 'verified', kyc_verified_at = now(), unplayed_deposit_cents = 0 where id = '${user.id}'`);
  sql(`update deposits set clears_at = null where user_id = '${user.id}'`);
  return user;
}

const ask = async (user: TestUser) => (await apiCall<Made>(user, 'POST', '/wallet/withdrawals', { amountCents: '2000' }, true)).withdrawal.id;

async function openRow(page: Page) {
  await page.goto('/wallet');
  await page.getByRole('region', { name: 'Activity' }).getByRole('button', { name: /Withdrawal requested/ }).click();
  const sheet = page.getByRole('dialog', { name: 'Details' });
  await expect(sheet.getByText('Reference')).toBeVisible();
  return sheet;
}

/** The facts and the next step, as text. */
async function reads(page: Page): Promise<string> {
  return (await openRow(page)).locator('.tx-detail').innerText();
}

/** A phone they've never used here: its own session, nothing stored. */
async function otherDevice(browser: Browser, user: TestUser) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await signIn(context, { ...user, token: createSession(user.id) });
  return context;
}

/** Whop took it: $2.70 fee, due in 2 to 6 days. */
const sent = (from: string, to: string) => `status = 'paid', payout_method = 'whop_bank', reference = 'wdrl_e2e' || left(id::text, 8), decided_at = now(), payout_checked_at = now(), payout_receive_cents = 1730, payout_expected_at = now() + interval '${from}', payout_expected_by = now() + interval '${to}'`;
const SENT = sent('2 days', '6 days');

/** Paid by hand, as there's no Whop to ask here: a person says the bank sent it back, and how much. */
function cameBack(id: string, ...reason: string[]) {
  sql(`update withdrawals set reference = 'private transfer' where id = '${id}'`);
  ops('wd:return', id, '--bank-sent-back', '--confirm', '20.00', ...reason);
}

const STATES: { state: string; set?: string; hold?: boolean; ops?: 'wd:reject' | 'wd:return'; label: string; next: RegExp; facts: string[]; support: boolean }[] = [
  { state: 'processing', label: 'Processing', next: /getting it ready/, facts: ['Set when it’s sent', 'Usually 1–5 business days after sending'], support: false },
  { state: 'waiting', set: `payout_method = 'whop_bank', payout_waiting_for = 'funds'`, label: 'Waiting to send', next: /sends by itself/, facts: ['Set when it’s sent'], support: false },
  { state: 'held', hold: true, label: 'On hold', next: /account is on hold/, facts: ['Set when it’s sent'], support: true },
  { state: 'sent', set: `${SENT}, payout_status = 'processing (in_transit)'`, label: 'On its way', next: /when it arrives/, facts: ['−$2.70', '$17.30', 'Expected'], support: false },
  { state: 'late', set: `${sent('-6 days', '-2 days')}, payout_status = 'processing (in_transit)'`, label: 'On its way', next: /taking longer/, facts: ['−$2.70', '$17.30'], support: true },
  { state: 'arrived', set: `${SENT}, payout_status = 'completed', payout_arrived_at = now()`, label: 'Arrived', next: /Check your bank/, facts: ['−$2.70', '$17.30', 'Arrived'], support: true },
  { state: 'returned', set: `${SENT}, payout_status = 'reversed'`, ops: 'wd:return', label: 'Returned', next: /came back/, facts: ['None', '$20.00'], support: true },
  { state: 'declined', ops: 'wd:reject', label: 'Declined', next: /wasn’t sent/, facts: ['None', '$20.00'], support: true },
  { state: 'unknown', set: `${SENT}, payout_status = 'held_for_compliance'`, label: 'Being checked', next: /checking this transfer/, facts: ['−$2.70'], support: true },
];

for (const s of STATES) {
  test(`${s.state}: its label, its next step, the same everywhere`, async ({ page, context, browser }) => {
    const user = await player(`wd${s.state}`);
    const id = await ask(user);
    if (s.set) sql(`update withdrawals set payout_label = 'Chase ••6789', payout_address = 'potk_secret', ${s.set} where id = '${id}'`);
    if (s.hold) sql(`update users set payments_hold_at = now(), hold_reason = 'private reason' where id = '${user.id}'`);
    if (s.ops === 'wd:return') cameBack(id, 'private', 'reason');
    else if (s.ops) ops(s.ops, id, 'private', 'reason');
    await signIn(context, user);

    const sheet = await openRow(page);
    for (const text of [s.label, ...s.facts, 'Last update', id.slice(0, 8).toUpperCase()]) await expect(sheet.getByText(text, { exact: true }).first()).toBeVisible();
    await expect(sheet.getByText(s.next)).toBeVisible();
    const support = sheet.getByRole('link', { name: 'Contact support' });
    if (s.support) await expect(support).toHaveAttribute('href', `mailto:support@ripwildcard.com?subject=Withdrawal%20${id.slice(0, 8).toUpperCase()}`);
    else await expect(support).toHaveCount(0);
    // What to do is on screen without scrolling.
    await expect(sheet.getByText(s.next)).toBeInViewport({ ratio: 1 });
    if (s.ops) await expect(sheet.getByRole('button', { name: 'Withdraw again' })).toBeInViewport({ ratio: 1 });
    // Nothing about the bank, and nothing only we should read.
    await expect(sheet).not.toContainText(/6789|potk_|wdrl_|private/);
    await page.screenshot({ path: test.info().outputPath(`withdrawal-${s.state}.png`), animations: 'disabled' });
    const first = await sheet.locator('.tx-detail').innerText();

    // Reload, then nothing stored, then another device.
    expect(await reads(page)).toBe(first);
    await page.evaluate(() => (localStorage.clear(), sessionStorage.clear()));
    expect(await reads(page)).toBe(first);
    const other = await otherDevice(browser, user);
    expect(await reads(await other.newPage())).toBe(first);
    await other.close();

    const { balanceCents } = await apiCall<{ balanceCents: string }>(user, 'GET', '/wallet');
    expect(balanceCents).toBe(s.ops ? '5000' : '3000');
  });
}

test('a returned withdrawal leads to another one', async ({ page, context }) => {
  const user = await player('wdagain');
  ops('wd:reject', await ask(user), 'test');
  await signIn(context, user);
  const sheet = await openRow(page);
  await sheet.getByRole('button', { name: 'Withdraw again' }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByRole('dialog', { name: 'Withdraw' }).getByRole('textbox', { name: 'Amount' })).toBeVisible();
});

test('the tab closed as it was sent: the server has it once, on every device', async ({ page, context, browser }) => {
  const user = await player('wdclosed');
  await signIn(context, user);
  await page.goto('/wallet');
  await page.getByRole('region', { name: 'Balance' }).getByRole('button', { name: 'Withdraw', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: 'Withdraw' });
  await sheet.getByRole('textbox', { name: 'Amount' }).fill('20');
  // It reaches the API; the page is gone before the answer comes back.
  await page.route('**/wallet/withdrawals', async (route) => {
    await route.fetch();
    await page.close();
  });
  await sheet.getByRole('button', { name: 'Withdraw $20.00' }).click().catch(() => undefined);
  await expect.poll(() => sql(`select count(*) from withdrawals where user_id = '${user.id}'`)).toBe('1');
  const other = await otherDevice(browser, user);
  const elsewhere = await other.newPage();
  await expect(await openRow(elsewhere)).toContainText('Processing');
  await expect(elsewhere.getByRole('button', { name: /Withdrawal requested/ })).toHaveCount(1);
  await other.close();
});

test('a tab left open catches up when they come back to it', async ({ page, context }) => {
  const user = await player('wdstale');
  const id = await ask(user);
  await signIn(context, user);
  const sheet = await openRow(page);
  await expect(sheet.getByText('Processing', { exact: true })).toBeVisible();
  sql(`update withdrawals set ${SENT}, payout_status = 'completed', payout_arrived_at = now() where id = '${id}'`);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(sheet.getByText(/Check your bank account/)).toBeVisible();
});

const back = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event('focus')));
const made = (user: TestUser) => sql(`select coalesce(string_agg(amount_cents::text, ',' order by created_at), '') from withdrawals where user_id = '${user.id}'`);

async function openForm(page: Page) {
  await page.goto('/wallet');
  await page.getByRole('region', { name: 'Balance' }).getByRole('button', { name: 'Withdraw', exact: true }).click();
  const form = page.getByRole('dialog', { name: 'Withdraw' });
  await expect(form.getByRole('textbox', { name: 'Amount' })).toBeVisible();
  return form;
}

test('an arrived withdrawal that comes back later says so', async ({ page, context }) => {
  const user = await player('wdbounce');
  const id = await ask(user);
  sql(`update withdrawals set ${SENT}, payout_status = 'completed', payout_arrived_at = now() where id = '${id}'`);
  await signIn(context, user);
  const sheet = await openRow(page);
  await expect(sheet.getByText('−$2.70')).toBeVisible();
  cameBack(id, 'test');
  await back(page);
  await expect(sheet.getByText('Returned', { exact: true })).toBeVisible();
  await expect(sheet.getByText('−$2.70')).toHaveCount(0);
});

test('the amount in an open form stays as it was, and that is what goes', async ({ page, context }) => {
  const user = await player('wdform');
  const earlier = await ask(user);
  await signIn(context, user);
  const form = await openForm(page);
  await expect(form.getByRole('button', { name: 'Withdraw $30.00' })).toBeVisible();
  ops('wd:reject', earlier, 'test');
  await back(page);
  // Nothing to wait for: long enough for a wallet read to have landed.
  await page.waitForTimeout(1_500);
  await form.getByRole('textbox', { name: 'Amount' }).press('Enter');
  await expect(form.getByRole('status')).toBeVisible();
  expect(made(user)).toBe('2000,3000');
});

test.describe('signed in as someone else in another tab', () => {
  test('their wallet replaces this one, and the open receipt goes', async ({ page, context }) => {
    const [a, b] = [await player('wdswitcha'), await player('wdswitchb')];
    const ref = (await ask(a)).slice(0, 8).toUpperCase();
    await signIn(context, a);
    const sheet = await openRow(page);
    await expect(sheet).toContainText(ref);
    await signIn(context, b);
    await back(page);
    await expect(sheet).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Balance' })).toContainText('$50.00');
    await expect(page.getByRole('button', { name: /Withdrawal requested/ })).toHaveCount(0);
  });

  test('an open form closes, and is never sent as them', async ({ page, context }) => {
    const [a, b] = [await player('wdforma'), await player('wdformb')];
    await signIn(context, a);
    const form = await openForm(page);
    await signIn(context, b);
    // Straight to the button, before this tab has heard of the switch.
    const refused = page.waitForResponse((r) => r.url().endsWith('/wallet/withdrawals') && r.request().method() === 'POST');
    await form.getByRole('button', { name: 'Withdraw $50.00' }).click();
    expect((await refused).status()).toBe(409);
    await expect(form).toHaveCount(0);
    const said = page.getByRole('alertdialog', { name: 'Account changed' });
    await expect(said).toContainText('Another account is signed in now. Sign back in and check your withdrawals.');
    await said.getByRole('button', { name: 'OK' }).click();
    expect([made(a), made(b)]).toEqual(['', '']);

    // And just by coming back to the tab.
    const again = await openForm(page);
    await signIn(context, a);
    await back(page);
    await expect(again).toHaveCount(0);
  });

  for (const other of ['only looks', 'withdraws the same in this tab'] as const) {
    test(`a withdrawal whose answer was lost goes once, though someone else ${other} in between`, async ({ page, context }) => {
      const [a, b] = [await player('wdlosta'), await player('wdlostb')];
      const submit = async (form: ReturnType<Page['getByRole']>) => {
        await form.getByRole('textbox', { name: 'Amount' }).fill('20');
        await form.getByRole('button', { name: 'Withdraw $20.00' }).click();
      };
      await signIn(context, a);
      const form = await openForm(page);
      // The server has it; the answer never arrives.
      await page.route('**/wallet/withdrawals', async (route) => {
        await route.fetch();
        await route.abort();
      });
      await submit(form);
      await expect(form.getByRole('alert')).toBeVisible();
      expect(made(a)).toBe('2000');
      await page.unroute('**/wallet/withdrawals');

      await signIn(context, b);
      await form.getByRole('button', { name: 'Withdraw $20.00' }).click();
      const said = page.getByRole('alertdialog', { name: 'Account changed' });
      await expect(said).toContainText('Another account is signed in now.');
      await expect(form).toHaveCount(0);
      await said.getByRole('button', { name: 'OK' }).click();
      if (other !== 'only looks') {
        const theirs = await openForm(page);
        await submit(theirs);
        await expect(theirs.getByRole('status')).toBeVisible();
      }

      await signIn(context, a);
      const again = await openForm(page);
      await submit(again);
      await expect(again.getByRole('status')).toBeVisible();
      expect([made(a), made(b)]).toEqual(['2000', other === 'only looks' ? '' : '2000']);
      const keys = (u: TestUser) => sql(`select coalesce(string_agg(idempotency_key, ','), '') from withdrawals where user_id = '${u.id}'`);
      expect(keys(b)).not.toBe(keys(a));
    });
  }
});

/**
 * An unanswered withdrawal across versions of the page. The page before 2026-12-30 (and after a
 * rollback) keeps it under `attempt.withdraw`, one name for everyone; this one under that and the player's own.
 */
test.describe('unanswered, and the page changes version', () => {
  const HOUR = 3_600_000;
  const saved = (user: TestUser, id: string, since = Date.now()) => JSON.stringify({ key: sql(`select idempotency_key from withdrawals where id = '${id}'`), userId: user.id, request: '2000', since });
  const keep = (page: Page, name: string, raw: string) => page.evaluate(([n, r]) => sessionStorage.setItem(n!, r!), [`attempt.${name}`, raw]);
  const names = (page: Page) => page.evaluate(() => Object.keys(sessionStorage).filter((k) => k.startsWith('attempt.withdraw')).sort());
  async function withdraw(page: Page) {
    const form = await openForm(page);
    await form.getByRole('textbox', { name: 'Amount' }).fill('20');
    await form.getByRole('button', { name: 'Withdraw $20.00' }).click();
    // Its words: the button's spinner is a status too.
    await expect(form.getByRole('status').filter({ hasText: 'Withdrawal in progress' })).toBeVisible();
  }

  for (const between of ['nothing', 'someone else withdraws the same'] as const) {
    test(`saved by the page before: goes once, and another one still goes (${between} in between)`, async ({ page, context }) => {
      const [a, b] = [await player('wdolda'), await player('wdoldb')];
      const id = await ask(a);
      await signIn(context, a);
      await page.goto('/wallet');
      await keep(page, 'withdraw', saved(a, id));
      if (between !== 'nothing') {
        await signIn(context, b);
        await withdraw(page);
        // Theirs is answered and gone; the first one's is untouched.
        expect(await names(page)).toEqual(['attempt.withdraw']);
        await signIn(context, a);
      }
      await withdraw(page);
      expect([made(a), made(b)]).toEqual(['2000', between === 'nothing' ? '' : '2000']);
      expect(await names(page)).toEqual([]);
      // Answered: the next one is meant.
      await withdraw(page);
      expect(made(a)).toBe('2000,2000');
    });
  }

  test('saved by this page: the page before finds it too', async ({ page, context }) => {
    const a = await player('wdback');
    await signIn(context, a);
    const form = await openForm(page);
    await page.route('**/wallet/withdrawals', async (route) => {
      await route.fetch();
      await route.abort();
    });
    await form.getByRole('textbox', { name: 'Amount' }).fill('20');
    await form.getByRole('button', { name: 'Withdraw $20.00' }).click();
    await expect(form.getByRole('alert')).toBeVisible({ timeout: 20_000 });
    // Exactly what that page reads: its one name, this player, the same amount, the key the server has.
    const found = await page.evaluate(() => JSON.parse(sessionStorage.getItem('attempt.withdraw') ?? 'null') as { key: string; userId: string; request: string; since: number } | null);
    expect(found).toEqual({ key: sql(`select idempotency_key from withdrawals where user_id = '${a.id}'`), userId: a.id, request: '2000', since: expect.any(Number) });
  });

  test('rolled back and deployed again, a stale one under the new name: the fresh one is sent again, once', async ({ page, context }) => {
    const a = await player('wdredeploy');
    const id = await ask(a);
    await signIn(context, a);
    await page.goto('/wallet');
    await keep(page, `withdraw.${a.id}`, JSON.stringify({ key: 'withdraw-stale-0001', userId: a.id, request: '2000', since: Date.now() - 2 * HOUR }));
    await keep(page, 'withdraw', saved(a, id));
    await withdraw(page);
    expect(made(a)).toBe('2000');
    await withdraw(page);
    expect(made(a)).toBe('2000,2000');
  });

  test('storage full: goes once, and another one still goes', async ({ page, context }) => {
    const a = await player('wdfull');
    const id = await ask(a);
    await signIn(context, a);
    await page.goto('/wallet');
    await keep(page, 'withdraw', saved(a, id));
    await page.addInitScript(() => {
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function (k: string, v: string) {
        if (k.startsWith('attempt.')) throw new DOMException('full', 'QuotaExceededError');
        set.call(this, k, v);
      };
    });
    await withdraw(page);
    expect(made(a)).toBe('2000');
    await withdraw(page);
    expect(made(a)).toBe('2000,2000');
  });
});

test('slow to open: a click beside the button meanwhile, and Escape still goes back to it', async ({ page, context }) => {
  const user = await player('wdslow');
  await signIn(context, user);
  await page.route('**/me/payout-account', async (route) => {
    await new Promise((r) => setTimeout(r, 800));
    await route.continue();
  });
  await page.goto('/wallet');
  const button = page.getByRole('region', { name: 'Balance' }).getByRole('button', { name: 'Withdraw', exact: true });
  await button.click();
  await page.getByRole('heading', { name: 'Wallet' }).click();
  const form = page.getByRole('dialog', { name: 'Withdraw' });
  await expect(form).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(form).toBeHidden();
  await expect(button).toBeFocused();
});

for (const [name, answer, shows] of [
  ['the figures it was sent with, not the first quote', { status: 'paid', state: 'sent', feeCents: '250', receiveCents: '1750', arrivedAt: null }, '−$2.50'],
  ['no "You receive" when it came back', { status: 'returned', state: 'returned', feeCents: null, receiveCents: null, arrivedAt: null }, null],
] as const) {
  test(`the confirmation shows ${name}`, async ({ page, context }) => {
    const user = await player('wdfigures');
    await signIn(context, user);
    // Whop's side is played here.
    const wallet = { ...(await apiCall<object>(user, 'GET', '/wallet')), payoutMode: 'whop' };
    await page.route('**/wallet', (route) => (route.request().resourceType() === 'document' ? route.fallback() : route.fulfill({ json: wallet })));
    await page.route('**/wallet/withdrawals/quote?*', (route) => route.fulfill({ json: { quote: { amountCents: '2000', feeCents: '270', receiveCents: '1730' } } }));
    await page.route('**/wallet/withdrawals', (route) => {
      const now = new Date().toISOString();
      return route.fulfill({ json: { withdrawal: { id: 'w1', amountCents: '2000', createdAt: now, decidedAt: now, ...answer }, balanceCents: '3000' } });
    });
    const form = await openForm(page);
    await form.getByRole('textbox', { name: 'Amount' }).fill('20');
    await expect(form.getByTestId('withdraw-quote')).toContainText('−$2.70');
    await form.getByRole('button', { name: 'Withdraw $20.00' }).click();
    await expect(form.getByRole('status')).toBeVisible();
    if (shows) {
      await expect(form.getByTestId('withdraw-quote')).toContainText(shows);
      await expect(form.getByTestId('withdraw-quote')).toContainText('$17.50');
    } else {
      await expect(form.getByRole('status')).toContainText('came back');
      await expect(form).not.toContainText('You receive');
    }
  });
}
