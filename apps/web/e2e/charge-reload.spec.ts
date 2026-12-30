/**
 * The page reloads while an Apple Pay / Google Pay charge is with the server. The browser remembers the
 * charge from just before it was sent, and the server says how it went: nobody is invited to pay twice,
 * and nobody declined is told to wait.
 */
import { expect, test, type Page, type Route } from '@playwright/test';
import { API_PORT, WEB_URL } from './env';
import { createUser, signIn } from './support/backend';

const api = (path: string) => (url: URL) => url.port === String(API_PORT) && url.pathname === path;
const status = (url: URL) => url.port === String(API_PORT) && /^\/wallet\/deposits\/dep-\d+$/.test(url.pathname);
const REFUSED = { error: { code: 'PAYMENT_DECLINED', message: 'That payment didn’t go through. Try again or pay by card.' } };
const answer = (r: Route, json: unknown, status = 200) =>
  r.request().method() === 'OPTIONS'
    ? r.fallback()
    : r.fulfill({ status, json, headers: { 'access-control-allow-origin': WEB_URL, 'access-control-allow-credentials': 'true' } }).catch(() => undefined);

type Charge = { id: string; status: 'in_flight' | 'declined' | 'unknown' | 'paid'; reason: string | null };
interface Server {
  /** What GET /wallet/deposits/:id says. `charge` undefined: an API that doesn't know of charges. */
  deposit: 'pending' | 'succeeded';
  charge: Charge | null | undefined;
  /** The charges asked for, by the id the page gave each. */
  sent: (string | undefined)[];
  /** The answer to a charge; null: none, unless `held` is given one later. */
  reply: { json: unknown; status?: number } | null;
  held: Route[];
}

/** Signed in, on a wallet that takes `wallet`, with Whop's script played here and the money routes ours. */
async function wallet(page: Page, sheet: 'approved' | 'closed' = 'approved', walletName: 'apple' | 'google' = 'apple'): Promise<Server> {
  const s: Server = { deposit: 'pending', charge: null, sent: [], reply: null, held: [] };
  // One deposit a key, as the server has it.
  const keys: (string | undefined)[] = [];
  await signIn(page.context(), createUser({ tag: 'charge-reload' }));
  await page.route(/\/features\/wallet\/whopLoader\.ts/, (r) =>
    r.fulfill({
      contentType: 'text/javascript',
      body: `export const WHOP_ENVIRONMENT = 'sandbox';
        const whopRoot = { payments: { paymentRequest: { create: () => ({
          canMakePayment: async () => ({ applePay: ${walletName === 'apple'}, googlePay: ${walletName === 'google'} }),
          show: async () => { ${sheet === 'closed' ? "throw Object.assign(new Error('closed'), { code: 'payment_request_cancelled' });" : ''} return { ctok: 'ctok_e2e' }; } }) },
          handleNextAction: async () => ({ redirected: false, status: 'requires_payment_method' }) } };
        const loaded = Promise.resolve(() => whopRoot);
        export const whop = () => loaded;`,
    }),
  );
  await page.route(api('/wallet'), async (r) => {
    if (r.request().method() !== 'GET') return r.fallback();
    const response = await r.fetch().catch(() => null);
    const body = (await response?.json().catch(() => null)) as object | null;
    if (response && body) await r.fulfill({ response, json: { ...body, depositMethods: ['card', 'wallet'], ...(s.deposit === 'succeeded' ? { balanceCents: '10000' } : {}) } }).catch(() => undefined);
  });
  await page.route(api('/wallet/deposit/quote'), (r) => answer(r, { quoteId: 'quote-1', totalCents: '10700', accountId: 'biz_e2e', environment: 'sandbox' }));
  await page.route(api('/wallet/deposit'), (r) => {
    const key = r.request().headers()['idempotency-key'];
    if (!keys.includes(key)) keys.push(key);
    return answer(r, { deposit: { id: `dep-${keys.indexOf(key) + 1}`, status: 'pending', amountCents: '10000' }, checkoutUrl: null, checkoutId: 'ch_1', balanceCents: '0' });
  });
  await page.route(status, (r) =>
    answer(r, { deposit: { id: new URL(r.request().url()).pathname.split('/').pop(), status: s.deposit, amountCents: '10000' }, ...(s.charge === undefined ? {} : { charge: s.charge }), balanceCents: s.deposit === 'succeeded' ? '10000' : '0' }),
  );
  await page.route((url) => url.port === String(API_PORT) && /^\/wallet\/deposits\/dep-\d+\/apple-pay$/.test(url.pathname), async (r) => {
    if (r.request().method() === 'OPTIONS') return r.fallback();
    s.sent.push((r.request().postDataJSON() as { chargeId?: string }).chargeId);
    if (s.reply) await answer(r, s.reply.json, s.reply.status);
    else s.held.push(r);
  });
  await page.goto('/wallet');
  return s;
}

const sheetOf = (page: Page) => page.getByRole('dialog', { name: 'Add funds' });
const processing = (page: Page) => sheetOf(page).getByTestId('deposit-in-flight');
const payButton = (page: Page) => sheetOf(page).getByRole('button', { name: /^Pay with (Apple|Google) Pay$/ });
const declined = (page: Page) => sheetOf(page).getByRole('alert').filter({ hasText: 'That payment didn’t go through. Try again' });
const addFunds = (page: Page) => page.getByRole('region', { name: 'Balance' }).getByRole('button', { name: 'Add funds' }).click();
const kept = (page: Page) => page.evaluate(() => Object.entries(localStorage).filter(([k]) => k.startsWith('wallet.depositInFlight')).map(([, v]) => (JSON.parse(v) as { chargeId?: string }).chargeId));

/** Tap, approve, and reload while the charge is with the server. */
async function reloadMidCharge(page: Page, s: Server) {
  await addFunds(page);
  await payButton(page).click();
  await expect.poll(() => s.sent.length).toBe(1);
  // Already kept: a tab that is killed gets no chance to on its way out (one that reloads may).
  expect(new Set(await kept(page))).toEqual(new Set([s.sent[0]]));
  expect(s.sent[0]).toBeTruthy();
  await page.reload();
  await addFunds(page);
}

for (const walletName of ['apple', 'google'] as const) {
  test(`${walletName}: declined while the page reloaded: says so, and can be paid again straight away`, async ({ page }) => {
    const s = await wallet(page, 'approved', walletName);
    await reloadMidCharge(page, s);
    await expect(processing(page)).toBeVisible();
    await expect(payButton(page)).toHaveCount(0);
    // An earlier charge of this deposit was declined, and this one hasn't got there yet: not this one's end.
    const polled = page.waitForResponse((r) => status(new URL(r.url())));
    s.charge = { id: '00000000-0000-4000-8000-000000000000', status: 'declined', reason: 'declined' };
    await polled;
    await page.waitForResponse((r) => status(new URL(r.url())));
    await expect(processing(page)).toBeVisible();

    s.charge = { id: s.sent[0]!, status: 'declined', reason: 'declined' };
    await expect(declined(page)).toBeVisible();
    await expect(processing(page)).toHaveCount(0);
    expect(await kept(page)).toEqual([]);

    s.reply = { json: { status: 'pending', clientSecret: null } };
    await payButton(page).click();
    await expect.poll(() => s.sent.length).toBe(2);
    expect(s.sent[1]).not.toBe(s.sent[0]);
    // Said once: this charge is watched now, not the last one.
    await expect(declined(page)).toHaveCount(0);
    await expect.poll(async () => new Set(await kept(page))).toEqual(new Set([s.sent[1]]));
  });
}

test('declined before the page is back: Add funds opens saying so', async ({ page }) => {
  const s = await wallet(page);
  await addFunds(page);
  await payButton(page).click();
  await expect.poll(() => s.sent.length).toBe(1);
  s.charge = { id: s.sent[0]!, status: 'declined', reason: 'declined' };
  await page.reload();
  await expect.poll(() => kept(page)).toEqual([]);
  await addFunds(page);
  await expect(declined(page)).toBeVisible();
  await expect(payButton(page)).toBeEnabled();
  // Once: the next time is a fresh sheet.
  await sheetOf(page).getByRole('button', { name: 'Cancel' }).click();
  await expect(sheetOf(page)).toBeHidden();
  await addFunds(page);
  await expect(payButton(page)).toBeEnabled();
  await expect(declined(page)).toHaveCount(0);
});

test('went through while the page reloaded: the credit shows', async ({ page }) => {
  const s = await wallet(page);
  await reloadMidCharge(page, s);
  await expect(processing(page)).toBeVisible();
  s.charge = { id: s.sent[0]!, status: 'paid', reason: null };
  s.deposit = 'succeeded';
  await expect(page.getByRole('region', { name: 'Balance' })).toContainText('$100.00');
  await expect(processing(page)).toHaveCount(0);
  await expect(declined(page)).toHaveCount(0);
  expect(await kept(page)).toEqual([]);
});

test('never answered: processing, reload after reload, and no second payment is offered', async ({ page }) => {
  const s = await wallet(page);
  await reloadMidCharge(page, s);
  s.charge = { id: s.sent[0]!, status: 'unknown', reason: null };
  for (let i = 0; i < 2; i++) {
    await page.waitForResponse((r) => status(new URL(r.url())));
    await expect(processing(page)).toBeVisible();
    await expect(payButton(page)).toHaveCount(0);
    await page.reload();
    await addFunds(page);
  }
  await expect(processing(page)).toBeVisible();
  expect(s.sent).toHaveLength(1);
});

test('the sheet closed and opened again mid-charge: processing, then declined, said there', async ({ page }) => {
  const s = await wallet(page);
  await addFunds(page);
  await payButton(page).click();
  await expect.poll(() => s.sent.length).toBe(1);
  await sheetOf(page).getByRole('button', { name: 'Cancel' }).click();
  await expect(sheetOf(page)).toBeHidden();
  await addFunds(page);
  await expect(processing(page)).toBeVisible();
  s.charge = { id: s.sent[0]!, status: 'declined', reason: 'declined' };
  await expect(declined(page)).toBeVisible();
});

test("a decline answered late, to a sheet closed since, says nothing about the payment made after it", async ({ page }) => {
  const s = await wallet(page);
  const reopen = async () => {
    await sheetOf(page).getByRole('button', { name: 'Cancel' }).click();
    await expect(sheetOf(page)).toBeHidden();
    await addFunds(page);
  };
  await addFunds(page);
  await payButton(page).click();
  await expect.poll(() => s.sent.length).toBe(1);
  await reopen();
  s.charge = { id: s.sent[0]!, status: 'declined', reason: 'declined' };
  await expect(declined(page)).toBeVisible();
  await payButton(page).click();
  await expect.poll(() => s.sent.length).toBe(2);
  const heard = page.waitForResponse((r) => r.status() === 402);
  await answer(s.held[0]!, REFUSED, 402);
  await heard;
  await reopen();
  await expect(processing(page)).toBeVisible();
  expect(new Set(await kept(page))).toEqual(new Set([s.sent[1]]));
  s.deposit = 'succeeded';
  await expect(payButton(page)).toBeVisible();
  await expect(declined(page)).toHaveCount(0);
});

test('a decline that is answered is forgotten at once', async ({ page }) => {
  const s = await wallet(page);
  s.reply = { status: 402, json: REFUSED };
  await addFunds(page);
  await payButton(page).click();
  await expect(declined(page)).toBeVisible();
  expect(s.sent[0]).toMatch(/^[0-9a-f-]{36}$/);
  expect(await kept(page)).toEqual([]);
  await page.reload();
  await addFunds(page);
  await expect(payButton(page)).toBeEnabled();
  await expect(processing(page)).toHaveCount(0);
});

test("declined at the bank's step, which the server may not know yet: the next try is a deposit of its own", async ({ page }) => {
  const s = await wallet(page);
  const keys: (string | undefined)[] = [];
  page.on('request', (r) => {
    if (r.method() === 'POST' && api('/wallet/deposit')(new URL(r.url()))) keys.push(r.headers()['idempotency-key']);
  });
  s.reply = { json: { status: 'requires_action', clientSecret: 'secret_1' } };
  await addFunds(page);
  await payButton(page).click();
  await expect(declined(page)).toBeVisible();
  expect(await kept(page)).toEqual([]);
  await payButton(page).click();
  await expect.poll(() => s.sent.length).toBe(2);
  expect(new Set(keys).size).toBe(2);
});

test('the wallet sheet closed: nothing was sent, nothing is kept, and a reload offers paying as before', async ({ page }) => {
  const s = await wallet(page, 'closed');
  await addFunds(page);
  await payButton(page).click();
  await expect(payButton(page)).toBeEnabled();
  expect(await kept(page)).toEqual([]);
  await page.reload();
  await addFunds(page);
  await expect(payButton(page)).toBeEnabled();
  await expect(processing(page)).toHaveCount(0);
  await expect(declined(page)).toHaveCount(0);
  expect(s.sent).toEqual([]);
});

test('an API that does not know of charges: processing until it is credited', async ({ page }) => {
  const s = await wallet(page);
  s.charge = undefined;
  await reloadMidCharge(page, s);
  await expect(processing(page)).toBeVisible();
  s.deposit = 'succeeded';
  await expect(page.getByRole('region', { name: 'Balance' })).toContainText('$100.00');
  await expect(processing(page)).toHaveCount(0);
});
