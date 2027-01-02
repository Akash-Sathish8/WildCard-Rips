/**
 * A withdrawal whose answer never came, and a session that ended around it: asked for again once they
 * are back, it is the same one. The server has it once, and the money left once.
 */
import { expect, test, type Page } from '@playwright/test';
import { API_PORT } from './env';
import { OLD_PASSWORD, apiCall, createSession, createUser, deposit, signIn, sql, type TestUser } from './support/backend';
import { enterCode, gate, hear, openEmailSignIn, submitEmailAndPassword } from './support/ui';

test.beforeEach(() => {
  test.skip(!test.info().project.name.endsWith('-phone'), 'phone first');
});

/** Someone with $50 they can withdraw. */
async function player(tag: string): Promise<TestUser> {
  const user = createUser({ tag, password: true });
  await deposit(user, 50);
  sql(`update users set kyc_status = 'verified', kyc_verified_at = now(), unplayed_deposit_cents = 0 where id = '${user.id}'`);
  sql(`update deposits set clears_at = null where user_id = '${user.id}'`);
  return user;
}

const path = (url: URL) => url.port === String(API_PORT) && url.pathname === '/wallet/withdrawals';
const made = (user: TestUser) => sql(`select coalesce(string_agg(amount_cents::text, ',' order by created_at), '') from withdrawals where user_id = '${user.id}'`);
const balance = async (user: TestUser) => (await apiCall<{ balanceCents: string }>(user, 'GET', '/wallet')).balanceCents;

async function openForm(page: Page) {
  await page.getByRole('region', { name: 'Balance' }).getByRole('button', { name: 'Withdraw', exact: true }).click();
  const form = page.getByRole('dialog', { name: 'Withdraw' });
  await expect(form.getByRole('textbox', { name: 'Amount' })).toBeVisible();
  return form;
}

async function ask(page: Page, dollars = '20') {
  const form = page.getByRole('dialog', { name: 'Withdraw' });
  await form.getByRole('textbox', { name: 'Amount' }).fill(dollars);
  await form.getByRole('button', { name: `Withdraw $${dollars}.00` }).click();
  return form;
}

async function goes(page: Page, dollars = '20') {
  const form = await ask(page, dollars);
  // Its words: the button's spinner is a status too.
  await expect(form.getByRole('status').filter({ hasText: 'Withdrawal in progress' })).toBeVisible();
}

/** The server takes it; the answer never arrives (`until`: the page is left waiting that long). */
const lose = (page: Page, until?: Promise<void>) =>
  page.route(path, async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    await route.fetch();
    await until;
    await route.abort().catch(() => undefined);
  });

async function ended(page: Page) {
  await page.context().clearCookies();
  await hear(page);
  await expect(page.getByText('Your balance and every payment.')).toBeVisible();
}

const RETURNS = {
  'in another tab': async (page: Page, user: TestUser) => {
    await signIn(page.context(), { ...user, token: createSession(user.id) });
    await hear(page);
  },
  here: async (page: Page, user: TestUser) => {
    await openEmailSignIn(page);
    await enterCode(page, user.email, await submitEmailAndPassword(page, user.email, OLD_PASSWORD));
    await expect(gate(page)).toHaveCount(0);
  },
};

for (const [where, signBackIn] of Object.entries(RETURNS)) {
  test(`the answer is lost, the session ends, they sign in again ${where}: one withdrawal`, async ({ page, context }) => {
    const user = await player('wdend');
    await signIn(context, user);
    await page.goto('/wallet');
    await openForm(page);
    await lose(page);
    await expect((await ask(page)).getByRole('alert')).toBeVisible();
    expect(made(user)).toBe('2000');
    await page.unroute(path);
    await ended(page);
    await signBackIn(page, user);
    await openForm(page);
    await goes(page);
    expect([made(user), await balance(user)]).toEqual(['2000', '3000']);
  });
}

/** The answer comes, but the form has gone (or is on its way out): nobody saw it, so it isn't settled. */
for (const gone of ['after their session ended', 'as they closed the form', 'after they closed the form'] as const) {
  test(`answered ${gone}, unseen: asked for again, still one withdrawal`, async ({ page, context }) => {
    const user = await player('wdunseen');
    await signIn(context, user);
    await page.goto('/wallet');
    const form = await openForm(page);
    let answer = () => {};
    const held = new Promise<void>((r) => (answer = r));
    await page.route(path, async (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      const response = await route.fetch();
      await held;
      await route.fulfill({ response });
    });
    await ask(page);
    await expect.poll(() => made(user)).toBe('2000');
    if (gone === 'after their session ended') {
      await ended(page);
      await RETURNS['in another tab'](page, user);
    } else {
      await page.keyboard.press('Escape');
      if (gone === 'after they closed the form') await expect(page.locator('.sheet')).toHaveCount(0);
    }
    const unseen = page.waitForResponse((r) => path(new URL(r.url())) && r.request().method() === 'POST');
    answer();
    expect((await unseen).status()).toBe(200);
    await expect(form).toHaveCount(0);
    await page.waitForTimeout(500);
    await openForm(page);
    await goes(page);
    expect([made(user), await balance(user)]).toEqual(['2000', '3000']);
    // Seen now: the same amount again is a new one.
    await page.goto('/wallet');
    await openForm(page);
    await goes(page);
    expect([made(user), await balance(user)]).toEqual(['2000,2000', '1000']);
  });
}

test('sent again after the session ended, before the page knew: refused, and still the first one', async ({ page, context }) => {
  const user = await player('wdunheard');
  await signIn(context, user);
  await page.goto('/wallet');
  const form = await openForm(page);
  await lose(page);
  await expect((await ask(page)).getByRole('alert')).toBeVisible();
  await page.unroute(path);
  await context.clearCookies();
  const refused = page.waitForResponse((r) => path(new URL(r.url())) && r.request().method() === 'POST');
  await form.getByRole('button', { name: 'Withdraw $20.00' }).click();
  expect((await refused).status()).toBe(401);
  // No form is left up to send from while nobody is signed in.
  await expect(form).toHaveCount(0);
  await RETURNS['in another tab'](page, user);
  await openForm(page);
  await goes(page);
  expect([made(user), await balance(user)]).toEqual(['2000', '3000']);
});

test('another amount in between is its own withdrawal, and the lost one still goes once', async ({ page, context }) => {
  const user = await player('wdamounts');
  await signIn(context, user);
  await page.goto('/wallet');
  await openForm(page);
  await lose(page);
  await expect((await ask(page)).getByRole('alert')).toBeVisible();
  await page.unroute(path);
  await ended(page);
  await RETURNS['in another tab'](page, user);
  await openForm(page);
  await goes(page, '10');
  await page.goto('/wallet');
  await openForm(page);
  await goes(page);
  expect([made(user), await balance(user)]).toEqual(['2000,1000', '2000']);
});
