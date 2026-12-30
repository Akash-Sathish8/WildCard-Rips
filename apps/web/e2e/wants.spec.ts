/**
 * The want list signed in: kept with the account, so it's there on another device; what this
 * browser saved before signing in joins it and leaves the browser; and it marks what it holds on
 * the shelf and the pack page. (Signed out: pack-explorer.spec.ts.)
 */
import { expect, test, type Page } from '@playwright/test';
import { API_PORT } from './env';
import { apiCall, createUser, signIn, type TestUser } from './support/backend';

const SAVED_KEY = 'wildcard.savedProducts.v1';
const pool = (page: Page) => page.getByRole('region', { name: 'Every item' });
const inBrowser = (page: Page) => page.evaluate((k) => localStorage.getItem(k), SAVED_KEY);
const onAccount = async (user: TestUser) => (await apiCall<{ keys: string[] }>(user, 'GET', '/me/wants')).keys;
const titleOf = (key: string) => (JSON.parse(key) as string[])[1];

/** Open the nth row and put it on the want list. */
async function want(page: Page, nth: number): Promise<void> {
  await pool(page).locator('.pk-row').nth(nth).click();
  await pool(page).getByRole('button', { name: 'Add to want list' }).click();
  await expect(pool(page).getByRole('button', { name: 'Remove from want list' })).toBeVisible();
  await pool(page).locator('.pk-row').nth(nth).click();
}

test('a want is on the account: another device has it, and taking it off there takes it off here', async ({ page, context, browser }) => {
  const user = createUser({ tag: 'wants' });
  await signIn(context, user);
  await page.goto('/packs/daily-wear');
  await want(page, 0);
  await expect(pool(page).getByRole('button', { name: 'Want list (1)' })).toBeVisible();
  await expect.poll(() => onAccount(user)).toHaveLength(1);
  expect(await inBrowser(page)).toBeNull();

  const other = await browser.newContext();
  await signIn(other, user);
  const second = await other.newPage();
  await second.goto('/packs/daily-wear');
  await pool(second).getByRole('button', { name: 'Want list (1)' }).click();
  await expect(pool(second).locator('.pk-row')).toHaveCount(1);
  await expect(pool(second).locator('.pk-row')).toContainText('On your want list');
  await pool(second).locator('.pk-row').click();
  await expect(pool(second)).toContainText('Never affects the odds.');
  await pool(second).getByRole('button', { name: 'Remove from want list' }).click();
  await expect(pool(second).locator('.pk-row')).toHaveCount(0);
  await expect.poll(() => onAccount(user)).toHaveLength(0);
  await other.close();
  await page.reload();
  await expect(pool(page).getByRole('button', { name: 'Want list', exact: true })).toBeVisible();
});

test('what this browser saved joins the account at sign-in, and is gone from here after signing out', async ({ page, context }) => {
  const user = createUser({ tag: 'wants-join' });
  await page.goto('/packs/daily-wear');
  await want(page, 0);
  await want(page, 1);
  expect(JSON.parse((await inBrowser(page))!)).toHaveLength(2);

  await signIn(context, user);
  await page.reload();
  await expect.poll(() => onAccount(user)).toHaveLength(2);
  await expect.poll(() => inBrowser(page)).toBeNull();
  await expect(pool(page).getByRole('button', { name: 'Want list (2)' })).toBeVisible();

  await context.clearCookies();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Sign in', exact: true }).first()).toBeVisible();
  await expect(pool(page).getByRole('button', { name: 'Want list', exact: true })).toBeVisible();
  await expect(pool(page)).not.toContainText('On your want list');
  expect(await onAccount(user)).toHaveLength(2);
});

test('the shelf says how much of the list a pack holds, and marks a top pull on it', async ({ page, context }) => {
  const user = createUser({ tag: 'wants-shelf' });
  const { packs } = await apiCall<{ packs: { id: string; slug: string; name: string; topItems: { categoryId: string; title: string; subtitle: string; badges: string[]; display: { fullLabel: string }; oneIn: number }[] }[] }>(user, 'GET', '/packs');
  const pack = packs.find((p) => p.slug === 'daily-wear')!;
  const top = pack.topItems[0]!;
  await apiCall(user, 'PUT', '/me/wants', { add: [JSON.stringify([top.categoryId, top.title, top.subtitle, top.badges])] });
  await signIn(context, user);
  // Seeing a pack's page puts the shelf on it.
  await page.goto('/packs/daily-wear');
  await expect(pool(page).getByRole('button', { name: 'Want list (1)' })).toBeVisible();
  await page.getByRole('button', { name: /^Back/ }).first().click();
  const pulls = page.locator('.pk-top').last();
  await expect(pulls).toContainText('1 on your want list');
  await expect(pulls.getByRole('listitem').first()).toHaveAccessibleName(`${top.display.fullLabel}, ${await price(pulls.getByRole('listitem').first())}, 1 in ${top.oneIn.toLocaleString('en-US')}, on your want list`);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

const price = async (row: import('@playwright/test').Locator) => /\$[\d,.]+\.\d\d/.exec(await row.innerText())![0];

test('a save the server refused is undone and says so; quick taps land in order', async ({ page, context }) => {
  const user = createUser({ tag: 'wants-fail' });
  await signIn(context, user);
  await page.goto('/packs/daily-wear');
  const mine = (url: URL) => url.port === String(API_PORT) && url.pathname === '/me/wants';
  await page.route(mine, (r) => (r.request().method() === 'PUT' ? r.fulfill({ status: 500, contentType: 'application/json', headers: { 'access-control-allow-origin': new URL(page.url()).origin, 'access-control-allow-credentials': 'true' }, body: '{"error":{"code":"INTERNAL","message":"x"}}' }) : r.continue()));
  await pool(page).locator('.pk-row').first().click();
  await pool(page).getByRole('button', { name: 'Add to want list' }).click();
  await expect(pool(page).getByRole('alert')).toHaveText("Couldn't save. Try again.");
  await expect(pool(page).getByRole('button', { name: 'Add to want list' })).toBeVisible();
  await page.unroute(mine);

  // The first change is held up; the second still waits for it.
  let held = true;
  await page.route(mine, async (r) => {
    if (r.request().method() === 'PUT' && held) {
      held = false;
      await new Promise((d) => setTimeout(d, 700));
    }
    await r.continue();
  });
  let saved = 0;
  page.on('response', (r) => void (mine(new URL(r.url())) && r.request().method() === 'PUT' && saved++));
  await pool(page).getByRole('button', { name: 'Add to want list' }).click();
  await pool(page).getByRole('button', { name: 'Remove from want list' }).click();
  await pool(page).getByRole('button', { name: 'Add to want list' }).click();
  // All three: the account already holds one after the first, and a reload would drop the last.
  await expect.poll(() => saved).toBe(3);
  expect((await onAccount(user)).map(titleOf)).toHaveLength(1);
  await page.reload();
  await expect(pool(page).getByRole('button', { name: 'Want list (1)' })).toBeVisible();
});

test('an API from before want lists and top odds: saves stay in the browser and nothing breaks', async ({ page, context }) => {
  const user = createUser({ tag: 'wants-old' });
  await signIn(context, user);
  await page.route((url) => url.port === String(API_PORT) && url.pathname === '/me/wants', (r) =>
    r.fulfill({ status: 404, contentType: 'application/json', headers: { 'access-control-allow-origin': new URL(page.url()).origin, 'access-control-allow-credentials': 'true' }, body: '{"error":{"code":"NOT_FOUND","message":"No route"}}' }));
  await page.route((url) => url.port === String(API_PORT) && url.pathname === '/packs', async (r) => {
    const response = await r.fetch();
    const json = await response.json();
    for (const p of json.packs) for (const i of p.topItems) delete i.oneIn;
    await r.fulfill({ response, json });
  });
  await page.goto('/packs/daily-wear');
  await want(page, 0);
  expect(JSON.parse((await inBrowser(page))!)).toHaveLength(1);
  await page.getByRole('button', { name: /^Back/ }).first().click();
  await expect(page.locator('.pk-top').last().getByRole('listitem')).toHaveCount(3);
  await expect(page.locator('.pk-top').last()).not.toContainText('1 in');
});
