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

const STATES: { state: string; set?: string; hold?: boolean; ops?: 'wd:reject' | 'wd:return'; label: string; next: RegExp; facts: string[]; support: boolean }[] = [
  { state: 'processing', label: 'Processing', next: /getting it ready/, facts: ['Set when it’s sent', '1–5 business days after sending'], support: false },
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
    if (s.ops) ops(s.ops, id, 'private', 'reason');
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
