/**
 * A sign-in that takes the page away brings the player back to what they tapped: Google in the whole tab
 * (a blocked popup, the Home Screen app), and a tab Safari dropped while the code was read in Mail.
 * Back to it, never past it: nothing is charged or ripped without a tap of its own.
 */
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { apiCall, createUser, deposit, ops, signIn, uniqueEmail, type TestUser } from './support/backend';
import { gate, submitEmailAndPassword } from './support/ui';

const PACK = { slug: 'designer-edit', name: 'King' };
const pay = (page: Page) => page.getByRole('dialog', { name: PACK.name, exact: true });

/** Every call that would move money or open a pack. */
function moves(page: Page): string[] {
  const seen: string[] = [];
  page.on('request', (r) => {
    if (r.method() === 'POST' && /\/(purchase|wallet\/deposit)/.test(r.url())) seen.push(r.url());
  });
  return seen;
}

/** The tab goes to Google and comes back, as GoogleButton leaves it when the popup is blocked (no Google here). */
async function throughGoogle(page: Page, context: BrowserContext, user: TestUser, answer = 'id_token=e2e') {
  await page.route('**/auth/google', async (route) => {
    await signIn(context, user);
    await route.fulfill({ json: await apiCall(user, 'GET', '/me') });
  });
  await page.evaluate(() =>
    sessionStorage.setItem('rip.google.pending', JSON.stringify({ state: 'e2e-state', rawNonce: 'e2e-nonce', mode: 'redirect', at: Date.now(), returnTo: location.pathname + location.search })),
  );
  await page.goto(`/auth/google/callback#${answer}&state=e2e-state`);
}

async function tapRip(page: Page) {
  await page.goto(`/packs/${PACK.slug}`);
  await page.getByRole('button', { name: 'Rip pack' }).click();
  await expect(gate(page)).toBeVisible();
}

async function eligible(page: Page) {
  const sheet = gate(page);
  await expect(sheet.getByRole('heading', { name: 'Before you rip' })).toBeVisible();
  // The pack they were on is still in sight.
  await expect(sheet.getByText('$100.00')).toBeVisible();
  await sheet.getByRole('checkbox').check();
  await sheet.getByRole('button', { name: 'Continue', exact: true }).click();
}

test('Google in the whole tab, a new account: on to the state, then the payment for that pack', async ({ page, context }) => {
  const moved = moves(page);
  await tapRip(page);
  await throughGoogle(page, context, createUser({ tag: 'g-new', onboarded: false }));
  await eligible(page);
  await expect(pay(page)).toBeVisible();
  await page.waitForTimeout(1_000);
  expect(moved).toEqual([]);
});

test('Google in the whole tab, a player short of the price: the payment for that pack, once', async ({ page, context }) => {
  const moved = moves(page);
  await tapRip(page);
  const user = createUser({ tag: 'g-back' });
  await deposit(user, 10);
  await throughGoogle(page, context, user);
  await expect(pay(page)).toBeVisible();
  // Closed, it stays closed: a reload doesn't bring it back.
  await page.keyboard.press('Escape');
  await expect(pay(page)).toBeHidden();
  await page.reload();
  await expect(page.getByRole('button', { name: /^Balance / })).toBeVisible();
  await page.waitForTimeout(1_000);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(moved).toEqual([]);
});

test('Google in the whole tab, a player with the money: the pack, and only their tap rips it', async ({ page, context }) => {
  const moved = moves(page);
  const user = createUser({ tag: 'g-rich' });
  await deposit(user, 100);
  await tapRip(page);
  await throughGoogle(page, context, user);
  await expect(page.getByRole('button', { name: 'Balance $100.00. Add funds' })).toBeVisible();
  await page.waitForTimeout(1_500);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(moved).toEqual([]);
  await expect(page.getByRole('button', { name: 'Rip pack' })).toBeEnabled();
});

test('backing out at Google: the pack, with nothing opened over it', async ({ page, context }) => {
  await tapRip(page);
  await throughGoogle(page, context, createUser({ tag: 'g-no' }), 'error=access_denied');
  await expect(page.getByRole('button', { name: 'Rip pack' })).toBeVisible();
  await page.waitForTimeout(1_000);
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('the tab reloaded while the code was in Mail: the code, the state, then the payment', async ({ page }) => {
  const moved = moves(page);
  const email = uniqueEmail('mail');
  ops('invite:add', email);
  await tapRip(page);
  const started = await submitEmailAndPassword(page, email, 'a long password');
  const { devCode } = (await started.json()) as { devCode: string };
  await expect(gate(page).getByRole('heading', { name: 'Check your email' })).toBeVisible();
  await page.reload();
  await gate(page).getByRole('textbox', { name: '6-digit code' }).fill(devCode);
  await eligible(page);
  await expect(pay(page)).toBeVisible();
  await page.waitForTimeout(1_000);
  expect(moved).toEqual([]);
});

test('Sign in to verify, through Google: on to past pulls', async ({ page, context }) => {
  await page.goto(`/packs/${PACK.slug}`);
  await page.getByRole('button', { name: 'Provable Odds' }).first().click();
  await page.getByRole('button', { name: 'Sign in to verify' }).click();
  await expect(gate(page)).toBeVisible();
  await throughGoogle(page, context, createUser({ tag: 'g-verify' }));
  await expect(page).toHaveURL(/\/profile\/fairness$/);
});

test('an email typed before Google took the whole tab is still there after backing out, the password nowhere', async ({ page }) => {
  // This server has no Google client: give the page one, and a Google that says the visitor backed out.
  await page.route('**/src/features/auth/google.ts*', async (route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res, body: (await res.text()).replace(/"VITE_GOOGLE_CLIENT_ID":\s*""/, '"VITE_GOOGLE_CLIENT_ID":"e2e"') });
  });
  await page.route('https://accounts.google.com/**', async (route) => {
    const q = new URL(route.request().url()).searchParams;
    const back = `${q.get('redirect_uri')}#error=access_denied&state=${q.get('state')}`;
    await route.fulfill({ contentType: 'text/html', body: `<script>location.replace(${JSON.stringify(back)})</script>` });
  });
  await page.addInitScript(() => (window.open = () => null));
  await tapRip(page);
  await gate(page).getByRole('button', { name: 'Continue with email' }).click();
  await gate(page).getByRole('textbox', { name: 'Email' }).fill('typed@example.com');
  await gate(page).getByLabel('Password', { exact: true }).fill('a long password');
  await gate(page).getByRole('button', { name: 'Other options' }).click();
  await gate(page).getByRole('button', { name: 'Continue with Google' }).click();
  await expect(page.getByRole('button', { name: 'Rip pack' })).toBeVisible();
  await expect(gate(page)).toBeHidden();
  const kept = await page.evaluate(() => JSON.stringify({ ...sessionStorage, ...localStorage }));
  expect(kept).toContain('typed@example.com');
  expect(kept).not.toContain('a long password');
  await page.getByRole('button', { name: 'Rip pack' }).click();
  await gate(page).getByRole('button', { name: 'Continue with email' }).click();
  await expect(gate(page).getByRole('textbox', { name: 'Email' })).toHaveValue('typed@example.com');
});
