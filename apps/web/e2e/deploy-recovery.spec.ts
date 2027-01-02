/** Only a build has Vite's preload wrapper and the hashed chunks it loads. */
import { expect, test, type Page } from '@playwright/test';
import { createUser, deposit, signIn } from './support/backend';
import { serveBuilt, type BuiltSite } from './support/built';
import { expectSignedOut, gate, openEmailSignIn } from './support/ui';

let site: BuiltSite;
test.describe.configure({ mode: 'default' });
test.beforeAll(async () => {
  site = await serveBuilt('recovery-' + test.info().project.name);
});
test.afterAll(() => site?.close());

const missing = { status: 404, body: 'Not found' };
const entry = /\/assets\/index-[\w-]+\.js$/;

function documents(page: Page) {
  let count = 0;
  page.on('request', (request) => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) count++;
  });
  return () => count;
}

test('the old page opens when its entry returns after five seconds', async ({ page }) => {
  const loads = documents(page);
  // Keep serving the same HTML throughout, as an edge still on the previous version does.
  const start = Date.now();
  await page.route(entry, (route) => Date.now() - start < 5000 ? route.fulfill(missing) : route.continue());
  await page.goto(site.url);
  await expectSignedOut(page);
  expect(loads()).toBe(3);
});

async function failTwice(page: Page) {
  const loads = documents(page);
  await page.route(entry, (route) => route.fulfill(missing));
  await page.goto(site.url);
  await page.waitForEvent('load', () => loads() === 2);
  return loads;
}

test('a blank page waits for connectivity and reloads once when back online', async ({ page, context }) => {
  const loads = await failTwice(page);
  await context.setOffline(true);
  await expect.poll(() => page.evaluate(() => navigator.onLine)).toBe(false);
  await page.waitForTimeout(6800);
  expect(loads()).toBe(2);
  await page.unroute(entry);
  await context.setOffline(false);
  await expectSignedOut(page);
  expect(loads()).toBe(3);
});

test('a blank page still gets its final reload after the phone slept', async ({ page }) => {
  const loads = await failTwice(page);
  await page.clock.setFixedTime(new Date(Date.now() + 60 * 60_000));
  await expect.poll(loads).toBe(3);
  // A late timer must not start another pair of reloads during an outage.
  await page.waitForTimeout(6800);
  expect(loads()).toBe(3);
});

test('a boot that recovered before its timer fired stays open', async ({ page }) => {
  const loads = await failTwice(page);
  await page.unroute(entry);
  const url = await page.locator('script[type=module][src^="/assets/index-"]').getAttribute('src');
  await page.addScriptTag({ type: 'module', url: site.url + url + '?retry' });
  await expectSignedOut(page);
  await page.waitForTimeout(6800);
  expect(loads()).toBe(2);
});

for (const action of ['Sign in', 'Add funds', 'opening a pack']) {
  test(`a repeated idle preload failure leaves ${action} alone`, async ({ page, context }) => {
    const loads = documents(page);
    if (action !== 'Sign in') {
      const user = createUser({ tag: 'skew' });
      await deposit(user, 100);
      await signIn(context, user);
    }
    await page.addInitScript(() => {
      window.addEventListener('vite:preloadError', () => { document.documentElement.dataset.preloadFailed = 'yes'; });
    });
    await page.route(/\/assets\/CollectionView-[\w-]+\.js$/, (route) => route.fulfill(missing));
    const path = action === 'Sign in' ? '/profile' : action === 'Add funds' ? '/wallet' : '/packs/daily-wear';
    await page.goto(site.url + path);
    await page.waitForEvent('load', () => loads() === 2);
    await expect(page.locator('html')).toHaveAttribute('data-preload-failed', 'yes');
    const email = gate(page).getByRole('textbox', { name: 'Email' });
    const amount = page.getByRole('dialog', { name: 'Add funds' }).getByRole('textbox', { name: 'Other amount' });
    if (action === 'Sign in') {
      await openEmailSignIn(page);
      await email.fill('player@rip.test');
    } else if (action === 'Add funds') {
      await page.getByRole('region', { name: 'Balance' }).getByRole('button', { name: 'Add funds' }).click();
      await amount.fill('37');
    } else {
      const purchase = page.waitForResponse((r) => r.url().endsWith('/purchase') && r.request().method() === 'POST');
      await page.getByRole('button', { name: 'Rip pack', exact: true }).click();
      expect((await purchase).status()).toBe(200);
    }
    await page.waitForTimeout(6800);
    expect(loads()).toBe(2);
    if (action === 'Sign in') await expect(email).toHaveValue('player@rip.test');
    else if (action === 'Add funds') await expect(amount).toHaveValue('37');
    else await expect(page.getByRole('dialog', { name: /^Opening / })).toBeVisible();
  });
}

test('a boot reload leaves a lazy chunk its own retry, and a successful retry stays open', async ({ page }) => {
  const loads = documents(page);
  await page.route(entry, (route) => loads() === 1 ? route.fulfill(missing) : route.continue());
  const chunk = /\/assets\/SignedOutProfile-[\w-]+\.js$/;
  await page.route(chunk, (route) => loads() === 2 ? route.fulfill(missing) : route.continue());
  await page.goto(site.url + '/profile');
  await expect(page.getByText('Your account, shipments and past pulls.')).toBeVisible();
  await page.waitForTimeout(6800);
  expect(loads()).toBe(3);
});

test('a lazy screen that recovers on its own stays open', async ({ page }) => {
  const loads = documents(page);
  // On the reload, the screen's stylesheet fails once. Its second import can then draw the screen.
  await page.route(/\/assets\/SignedOutProfile-[\w-]+\.js$/, (route) => loads() === 1 ? route.fulfill(missing) : route.continue());
  await page.route(/\/assets\/HowItWorksSheet-[\w-]+\.css$/, (route) => loads() === 2 ? route.fulfill(missing) : route.continue());
  await page.addInitScript(() => {
    window.addEventListener('vite:preloadError', () => { document.documentElement.dataset.preloadFailed = 'yes'; });
  });
  await page.goto(site.url + '/profile');
  await page.waitForEvent('load', () => loads() === 2);
  await expect(page.locator('html')).toHaveAttribute('data-preload-failed', 'yes');
  await expect(page.getByText('Your account, shipments and past pulls.')).toBeVisible();
  await page.waitForTimeout(6800);
  expect(loads()).toBe(2);
});
