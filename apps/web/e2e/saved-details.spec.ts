/**
 * What a page saves goes to the account it was opened as. Someone else signs in in another tab: a form
 * still open here is refused before anything is stored, and the page says who has it now.
 */
import { expect, test, type Page } from '@playwright/test';
import { API_PORT } from './env';
import { apiCall, createSession, createUser, deposit, signIn, sql, type TestUser } from './support/backend';
import { hear, skipOpening, taken } from './support/ui';

test.beforeEach(() => {
  test.skip(!test.info().project.name.endsWith('-phone'), 'phone first');
});

const api = (path: string) => (url: URL) => url.port === String(API_PORT) && url.pathname === path;
const saving = (page: Page, path: string) => page.waitForResponse((r) => api(path)(new URL(r.url())) && r.request().method() === 'PUT');
const street = (user: TestUser) => sql(`select coalesce(string_agg(line1, ','), '') from addresses where user_id = '${user.id}'`);

async function typeAddress(page: Page, line1: string) {
  await page.getByRole('textbox', { name: 'Street address' }).fill(line1);
  const recipient = page.getByRole('textbox', { name: 'Full name' });
  if (await recipient.count()) await recipient.fill('Avery Tester');
  await page.getByRole('textbox', { name: 'City' }).fill('Durham');
  await page.getByRole('combobox', { name: 'State' }).selectOption('NC');
  await page.getByRole('textbox', { name: 'ZIP code' }).fill('27701');
}

/** Verified, with money to withdraw; Whop's side of the wallet is played here, saving a bank is not. */
async function openBank(page: Page, user: TestUser, options: string[]) {
  await signIn(page.context(), user);
  const real = await apiCall<Record<string, unknown>>(user, 'GET', '/wallet');
  const wallet = { ...real, withdrawalsEnabled: true, kycStatus: 'verified', withdrawableCents: '5000', payoutMode: 'whop', payoutAccount: null, payoutOptions: options };
  await page.route(api('/wallet'), (r) => (r.request().method() === 'GET' ? r.fulfill({ json: wallet }) : r.fallback()));
  await page.route(api('/me/payout-account'), (r) => r.fulfill({ json: { account: null, options, signInFirst: false } }));
  await page.goto('/wallet');
  await page.getByRole('region', { name: 'Balance' }).getByRole('button', { name: 'Withdraw', exact: true }).click();
  return page.getByRole('dialog', { name: 'Withdraw' });
}

const player = (tag: string) => {
  const user = createUser({ tag });
  sql(`update users set kyc_status = 'verified', kyc_verified_at = now() where id = '${user.id}'`);
  return user;
};

test('an address typed on the first one’s page is not saved to the account signed in since', async ({ page, context }) => {
  const [a, b] = [createUser({ tag: 'addr-a' }), createUser({ tag: 'addr-b' })];
  await signIn(context, a);
  await page.goto('/profile/address');
  await typeAddress(page, '12 First St');
  await signIn(context, b);
  const answer = saving(page, '/me/address');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  const status = (await answer).status();
  expect([street(a), street(b)]).toEqual(['', '']);
  expect(status).toBe(409);
  await taken(page);
  await expect(page.getByRole('textbox', { name: 'Street address' })).toHaveValue('');
});

test('a bank typed on the first one’s page is refused for the account signed in since', async ({ page, context }) => {
  const [a, b] = [player('bank-a'), player('bank-b')];
  const sheet = await openBank(page, a, ['bank']);
  await sheet.getByRole('textbox', { name: 'Routing number' }).fill('021000021');
  await sheet.getByRole('textbox', { name: 'Account number', exact: true }).fill('000123456789');
  await sheet.getByRole('textbox', { name: 'Confirm account number' }).fill('000123456789');
  await signIn(context, b);
  const answer = saving(page, '/me/payout-account/bank');
  await sheet.getByRole('button', { name: 'Save bank' }).click();
  expect(((await (await answer).json()) as { error: { details: object } }).error.details).toEqual({ accountChanged: true });
  await taken(page);
  await expect(sheet).toHaveCount(0);
});

test('a bank linked in Plaid after the page heard of the switch is still the first one’s', async ({ page, context }) => {
  const [a, b] = [player('plaid-a'), player('plaid-b')];
  await page.route('https://cdn.plaid.com/link/v2/stable/link-initialize.js', (r) =>
    r.fulfill({ contentType: 'text/javascript', body: `window.Plaid = { create: (cfg) => ({ open() { window.__linked = () => cfg.onSuccess('public-production-11111111-2222-4333-8444-555555555555', {}); }, exit() {}, destroy() {} }) };` }),
  );
  await page.route(api('/me/payout-account/plaid/token'), (r) => (r.request().method() === 'POST' ? r.fulfill({ json: { linkToken: 'link-production-abc' } }) : r.fallback()));
  const sheet = await openBank(page, a, ['plaid', 'bank']);
  await sheet.locator('.wd-option', { hasText: 'Bank account' }).click();
  await page.waitForFunction(() => '__linked' in window);
  await signIn(context, b);
  await hear(page);
  await taken(page);
  const answer = saving(page, '/me/payout-account/plaid');
  await page.evaluate(() => (window as unknown as { __linked: () => void }).__linked());
  expect(((await (await answer).json()) as { error: { details: object } }).error.details).toEqual({ accountChanged: true });
});

test('a name saved for the first one, then a switch: the address that follows it is not the other’s', async ({ page, context }) => {
  const [a, b] = [createUser({ tag: 'both-a' }), createUser({ tag: 'both-b' })];
  await signIn(context, a);
  await page.goto('/wallet?sheet=deposit');
  await page.getByRole('dialog', { name: 'Add funds' }).getByRole('button', { name: 'Add $100.00' }).click();
  await page.getByRole('textbox', { name: 'First name' }).fill('Avery');
  await page.getByRole('textbox', { name: 'Last name' }).fill('First');
  await page.getByLabel('Birthday').fill('1990-04-12');
  await typeAddress(page, '34 First St');
  let answer = () => {};
  const held = new Promise<void>((r) => (answer = r));
  await page.route(api('/me/profile'), async (r) => {
    if (r.request().method() !== 'PUT') return r.fallback();
    const response = await r.fetch();
    await held;
    await r.fulfill({ response });
  });
  const named = page.waitForRequest((r) => api('/me/profile')(new URL(r.url())) && r.method() === 'PUT');
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await named;
  await expect.poll(() => sql(`select coalesce(legal_first_name, '') from users where id = '${a.id}'`)).toBe('Avery');
  await signIn(context, b);
  await hear(page);
  await taken(page);
  const second = saving(page, '/me/address');
  answer();
  await second;
  expect([street(a), street(b)]).toEqual(['', '']);
  expect(sql(`select coalesce(legal_first_name, '') from users where id = '${b.id}'`)).toBe('');
  // Nor does the late answer bring the first one's page back.
  await page.waitForTimeout(500);
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
});

test('the same player signed in again: their form still saves', async ({ page, context }) => {
  const a = createUser({ tag: 'addr-again' });
  await signIn(context, a);
  await page.goto('/profile/address');
  await typeAddress(page, '56 First St');
  await signIn(context, { ...a, token: createSession(a.id) });
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect.poll(() => street(a)).toBe('56 First St');
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
});

test.describe('their session ended with the page left open', () => {
  const stageOf = (page: Page) => page.getByRole('dialog', { name: 'Opening Jack' });
  /** Opened a pack; then signed out by the server, and the page knows. */
  async function pulledThenEnded(page: Page, user: TestUser, before: () => Promise<void> = async () => {}) {
    await deposit(user, 100);
    // Adding funds saved one for them: here it is typed.
    sql(`delete from addresses where user_id = '${user.id}'`);
    await signIn(page.context(), user);
    await page.goto('/packs/daily-wear');
    await page.getByRole('button', { name: 'Rip pack', exact: true }).click();
    await skipOpening(stageOf(page));
    await before();
    await page.context().clearCookies();
    await hear(page);
    await page.waitForTimeout(400);
  }
  const typing = (page: Page, line1: string) => async () => {
    await stageOf(page).getByRole('button', { name: /^Ship it/ }).click();
    await typeAddress(page, line1);
  };
  const saveIt = (page: Page) => page.locator('.ship-address').getByRole('button', { name: /Continue|Save/ }).click();

  test('someone else signs in elsewhere: the address typed here is not theirs', async ({ page, context }) => {
    const [a, b] = [createUser({ tag: 'end-addr-a' }), createUser({ tag: 'end-addr-b' })];
    await pulledThenEnded(page, a, typing(page, '77 First St'));
    await signIn(context, b);
    const answer = saving(page, '/me/address');
    await saveIt(page);
    const status = (await answer).status();
    expect([street(a), street(b)]).toEqual(['', '']);
    expect(status).toBe(409);
    await taken(page);
  });

  test('they sign in again elsewhere: the address typed here still saves', async ({ page, context }) => {
    const a = createUser({ tag: 'end-again' });
    await pulledThenEnded(page, a, typing(page, '78 First St'));
    await signIn(context, { ...a, token: createSession(a.id) });
    await saveIt(page);
    await expect.poll(() => street(a)).toBe('78 First St');
    await expect(page.getByRole('alertdialog', { name: 'Account changed' })).toHaveCount(0);
  });

  for (const what of ['Sell back', 'Keep']) {
    test(`someone else signs in elsewhere: ${what} says so`, async ({ page, context }) => {
      const [a, b] = [createUser({ tag: 'end-pull-a' }), createUser({ tag: 'end-pull-b' })];
      await pulledThenEnded(page, a);
      await signIn(context, b);
      await stageOf(page).getByRole('button', { name: new RegExp(`^${what}`) }).click();
      await taken(page);
      await expect(stageOf(page)).toHaveCount(0);
      expect(sql(`select status from pulls where user_id = '${a.id}'`)).toBe('revealed');
    });
  }
});

test('signed out here, then someone else signs in: what they save is theirs', async ({ page, context }) => {
  const [a, b] = [createUser({ tag: 'out-a' }), createUser({ tag: 'out-b' })];
  await signIn(context, a);
  await page.goto('/profile');
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.getByText('Your account, shipments and past pulls.')).toBeVisible();
  await signIn(context, b);
  await hear(page);
  await expect(page.getByRole('button', { name: 'Sign out', exact: true })).toBeVisible();
  await page.evaluate(() => {
    history.pushState({}, '', '/profile/address');
    dispatchEvent(new PopStateEvent('popstate', { state: {} }));
  });
  await typeAddress(page, '90 Second St');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect.poll(() => street(b)).toBe('90 Second St');
  expect(street(a)).toBe('');
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
});

test('a seed one player revealed, answered after the switch, is not shown as the other’s', async ({ page, context }) => {
  const [a, b] = [createUser({ tag: 'seed-a' }), createUser({ tag: 'seed-b' })];
  await signIn(context, a);
  await page.goto('/profile/fairness');
  let answer = () => {};
  const held = new Promise<void>((r) => (answer = r));
  await page.route(api('/fairness/rotate'), async (r) => {
    if (r.request().method() !== 'POST') return r.fallback();
    const response = await r.fetch();
    await held;
    await r.fulfill({ response });
  });
  const hash = (user: TestUser) => sql(`select server_seed_hash from fairness_seeds where user_id = '${user.id}' order by created_at desc limit 1`);
  await expect(page.getByRole('button', { name: /Reveal seed/ })).toBeEnabled();
  const first = hash(a);
  await page.getByRole('button', { name: /Reveal seed/ }).click();
  await expect.poll(() => hash(a)).not.toBe(first);
  await signIn(context, b);
  await hear(page);
  await taken(page);
  await expect(page.getByText(hash(b).slice(0, 10)).first()).toBeVisible();
  const late = page.waitForResponse((r) => api('/fairness/rotate')(new URL(r.url())) && r.request().method() === 'POST');
  answer();
  await late;
  await page.waitForTimeout(1_000);
  await expect(page.getByText(hash(b).slice(0, 10)).first()).toBeVisible();
  await expect(page.getByText(hash(a).slice(0, 10))).toHaveCount(0);
});
