/**
 * Someone else signs in in another tab while a payment or a page load is under way here. A payment is
 * its payer's: nobody else is told it is processing, and the payer is, so they never pay twice. And the
 * page belongs to whoever is signed in now, whatever order the answers come in.
 */
import { expect, test, type Page, type Route } from '@playwright/test';
import { API_PORT, WEB_URL } from './env';
import { apiCall, createUser, deposit, signIn, sql, type TestUser } from './support/backend';
import { hear, skipOpening, taken } from './support/ui';

const PACK = { slug: 'daily-wear', name: 'Jack' };
const api = (path: string) => (url: URL) => url.port === String(API_PORT) && url.pathname === path;
const pulls = (user: TestUser) => Number(sql(`select count(*) from pulls where user_id = '${user.id}'`));
const stageOf = (page: Page) => page.getByRole('dialog', { name: `Opening ${PACK.name}` });
const ripButton = (page: Page) => page.getByRole('button', { name: 'Rip pack', exact: true });
const pill = (page: Page) => page.getByRole('button', { name: /^Balance/ });

async function player(tag: string, dollars = 10): Promise<TestUser> {
  const user = createUser({ tag });
  await deposit(user, dollars);
  return user;
}

/** An answer of ours in place of the API's. */
const answer = (r: Route, json: unknown, status = 200) =>
  r.request().method() === 'OPTIONS' ? r.fallback() : r.fulfill({ status, json, headers: { 'access-control-allow-origin': WEB_URL, 'access-control-allow-credentials': 'true' } });

/** Until the returned call. */
function gate(): { held: Promise<void>; open: () => void } {
  let open = () => {};
  const held = new Promise<void>((r) => (open = r));
  return { held, open };
}

/** Add funds as this player: is a payment of theirs still going through? */
async function processing(page: Page, user: TestUser): Promise<boolean> {
  await signIn(page.context(), user);
  await page.goto('/wallet?sheet=deposit');
  const sheet = page.getByRole('dialog', { name: 'Add funds' });
  await expect(sheet.getByTestId('deposit-in-flight').or(sheet.getByRole('button', { name: '$25', exact: true }))).toBeVisible();
  return (await sheet.getByTestId('deposit-in-flight').count()) === 1;
}

/** A deposit nobody has credited yet, whoever asks. */
const uncredited = (page: Page, id: string) => page.route(api(`/wallet/deposits/${id}`), (r) => answer(r, { error: { code: 'NOT_FOUND', message: 'Deposit not found' } }, 404));

test('a card payment answered after the switch is the payer\'s, and only theirs', async ({ page }) => {
  const [a, b] = [await player('pay-card-a'), await player('pay-card-b')];
  await signIn(page.context(), a);
  const late = gate();
  await uncredited(page, 'dep-card');
  await page.route(api('/wallet/deposit'), async (r) => {
    if (r.request().method() !== 'POST') return r.fallback();
    await late.held;
    // An earlier try paid it: nothing to pay, only to wait for.
    await answer(r, { deposit: { id: 'dep-card', status: 'pending', amountCents: '2500', method: 'card' }, checkoutUrl: null, balanceCents: '1000' });
  });
  await page.goto('/wallet?sheet=deposit');
  const sheet = page.getByRole('dialog', { name: 'Add funds' });
  await sheet.getByRole('button', { name: '$25', exact: true }).click();
  const sent = page.waitForRequest((r) => api('/wallet/deposit')(new URL(r.url())) && r.method() === 'POST');
  await sheet.getByRole('button', { name: 'Add $25.00' }).click();
  await sent;
  await signIn(page.context(), b);
  await hear(page);
  await taken(page);
  late.open();
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('wallet.depositInFlight')).length)).toBeGreaterThan(0);
  expect(await processing(page, b)).toBe(false);
  expect(await processing(page, a)).toBe(true);
});

for (const wallet of ['Apple Pay', 'Google Pay'] as const) {
  for (const charge of ['goes through', 'gets no clear answer'] as const) {
    test(`${wallet} charged as the account changes, and the charge ${charge}: the payer's, and only theirs`, async ({ page }) => {
      const [a, b] = [await player('pay-wallet-a'), await player('pay-wallet-b')];
      await signIn(page.context(), a);
      // Whop's script, played here: its wallet sheet is approved at once.
      await page.route(/\/features\/wallet\/whopLoader\.ts/, (r) =>
        r.fulfill({
          contentType: 'text/javascript',
          body: `export const WHOP_ENVIRONMENT = 'sandbox';
            const whopRoot = { payments: { paymentRequest: { create: () => ({
              canMakePayment: async () => ({ applePay: ${wallet === 'Apple Pay'}, googlePay: ${wallet === 'Google Pay'} }),
              show: async () => ({ ctok: 'ctok_e2e' }) }) } } };
            const loaded = Promise.resolve(() => whopRoot);
            export const whop = () => loaded;`,
        }),
      );
      await page.route(api('/wallet'), async (r) => {
        if (r.request().method() !== 'GET') return r.fallback();
        try {
          const response = await r.fetch();
          await r.fulfill({ response, json: { ...((await response.json()) as object), depositMethods: ['card', 'wallet'] } });
        } catch {
          // The page left while this was on its way.
        }
      });
      await page.route(api('/wallet/deposit/quote'), (r) => answer(r, { quoteId: 'quote-1', totalCents: '2700', accountId: 'biz_e2e', environment: 'sandbox' }));
      await page.route(api('/wallet/deposit'), (r) => answer(r, { deposit: { id: 'dep-wallet', status: 'pending', amountCents: '2500', method: 'card' }, checkoutUrl: null, balanceCents: '1000' }));
      await uncredited(page, 'dep-wallet');
      const late = gate();
      await page.route(api('/wallet/deposits/dep-wallet/apple-pay'), async (r) => {
        if (r.request().method() === 'OPTIONS') return r.fallback();
        await late.held;
        await (charge === 'goes through' ? answer(r, { status: 'succeeded', clientSecret: null }) : answer(r, { error: { code: 'INTERNAL', message: 'Something went wrong' } }, 500));
      });
      await page.goto('/wallet?sheet=deposit');
      const sheet = page.getByRole('dialog', { name: 'Add funds' });
      await sheet.getByRole('button', { name: '$25', exact: true }).click();
      const charged = page.waitForRequest((r) => api('/wallet/deposits/dep-wallet/apple-pay')(new URL(r.url())) && r.method() === 'POST');
      await sheet.getByRole('button', { name: `Pay with ${wallet}` }).click();
      await charged;
      await signIn(page.context(), b);
      await hear(page);
      await taken(page);
      late.open();
      await expect.poll(() => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('wallet.depositInFlight')).length)).toBeGreaterThan(0);
      expect(await processing(page, b)).toBe(false);
      expect(await processing(page, a)).toBe(true);
    });
  }
}

for (const when of ['before it opens', 'while it is checking'] as const) {
  test(`back from the checkout, and the account changed ${when}: kept for the payer, not said to the other`, async ({ page }) => {
    const [a, b] = [await player('return-a'), await player('return-b')];
    const id = sql(`select id from deposits where user_id = '${a.id}' limit 1`);
    await page.route(api(`/wallet/deposits/${id}`), async (r) => {
      try {
        const response = await r.fetch();
        if (!response.ok()) return await r.fulfill({ response });
        const body = (await response.json()) as { deposit: object };
        await r.fulfill({ response, json: { ...body, deposit: { ...body.deposit, status: 'pending' } } });
      } catch {
        // The page left while this was on its way.
      }
    });
    await signIn(page.context(), when === 'before it opens' ? b : a);
    await page.goto('/terms.html');
    await page.evaluate((p) => sessionStorage.setItem('wallet.pendingDeposit', JSON.stringify(p)), { depositId: id, resumeTo: '/wallet', userId: a.id });
    await page.goto('/wallet/return?status=succeeded');
    if (when === 'while it is checking') {
      await expect(page.getByText('Adding your funds')).toBeVisible();
      await signIn(page.context(), b);
      await hear(page);
      await taken(page);
    }
    // Theirs is just the wallet.
    await expect(page.getByRole('region', { name: 'Balance' })).toContainText('$10.00');
    expect(new URL(page.url()).pathname).toBe('/wallet');
    expect(await processing(page, b)).toBe(false);
    expect(await processing(page, a)).toBe(true);
  });
}

test.describe('who is signed in, asked twice', () => {
  /** The next /me is answered when told, as it was when it was asked (or not at all). */
  async function slowMe(page: Page, fail = false) {
    const late = gate();
    let first = true;
    await page.route(api('/me'), async (r) => {
      if (r.request().method() !== 'GET' || !first) return r.fallback();
      first = false;
      const response = await r.fetch();
      await late.held;
      await (fail ? r.abort('connectionreset') : r.fulfill({ response }));
    });
    const asked = page.waitForRequest((r) => api('/me')(new URL(r.url())));
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange', { bubbles: true })));
    await asked;
    // Let it be answered as the first one before anyone else signs in.
    await page.waitForTimeout(700);
    return late;
  }

  test('an old answer that comes last changes nothing: the page stays theirs', async ({ page }) => {
    const [a, b] = [await player('me-late-a', 100), await player('me-late-b', 40)];
    await signIn(page.context(), a);
    await page.goto(`/packs/${PACK.slug}`);
    await expect(ripButton(page)).toBeEnabled();
    const late = await slowMe(page);
    await signIn(page.context(), b);
    await hear(page);
    await taken(page);
    await ripButton(page).click();
    await skipOpening(stageOf(page));
    late.open();
    await page.waitForTimeout(1_000);
    await expect(page.getByRole('alertdialog', { name: 'Account changed' })).toHaveCount(0);
    await expect(stageOf(page)).toHaveCount(1);
    await expect(stageOf(page).getByText('$15.00')).toBeVisible();
    expect([pulls(a), pulls(b)]).toEqual([0, 1]);
  });

  test('the latest one failing leaves an earlier answer to count, and the page as it was', async ({ page }) => {
    const a = await player('me-fail', 40);
    await signIn(page.context(), a);
    await page.goto(`/packs/${PACK.slug}`);
    await expect(pill(page)).toHaveText('$40.00');
    // The first is answered with the money added since; the one after it never is.
    await apiCall(a, 'POST', '/wallet/deposit', { amountCents: '2000' }, true);
    const late = await slowMe(page);
    let down = true;
    await page.route(api('/me'), (r) => (down ? r.abort('connectionreset') : r.fallback()));
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange', { bubbles: true })));
    await page.waitForTimeout(3_500);
    await expect(ripButton(page)).toBeEnabled();
    late.open();
    await expect(pill(page)).toHaveText('$60.00');
    down = false;
  });
});
