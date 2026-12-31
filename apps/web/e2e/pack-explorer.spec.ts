import { expect, test, type Page } from '@playwright/test';
import { API_PORT } from './env';
import { createUser, deposit, ops, signIn } from './support/backend';
import { skipOpening } from './support/ui';

test('browse the real pool, save a find and revisit it without paying', async ({ page }) => {
  const purchases: string[] = [];
  page.on('request', (r) => { if (r.url().endsWith('/purchase')) purchases.push(r.url()); });
  await page.goto('/packs/daily-wear');
  const pool = page.getByRole('region', { name: 'Every item' });
  await expect(page.locator('.pk-economics')).toHaveCount(0);
  await pool.getByRole('button', { name: 'Near price' }).click();
  await expect(pool.getByRole('status')).toContainText('$20–$30');
  const first = pool.locator('.pk-row').first();
  const name = await first.locator('.pk-row-title').innerText();
  await expect(first.locator('small')).toContainText('%');
  await first.click();
  await pool.getByRole('button', { name: 'Add to favorites' }).click();
  await page.reload();
  await pool.getByRole('button', { name: 'Favorites (1)' }).click();
  await expect(pool.locator('.pk-row')).toHaveCount(1);
  await expect(first.locator('.pk-row-title')).toHaveText(name);
  await pool.getByRole('searchbox').fill('zzzzzz');
  await expect(pool.getByRole('status')).toContainText('No matching products');
  await pool.getByRole('searchbox').clear();
  await first.click();
  await pool.getByRole('button', { name: 'Remove from favorites' }).click();
  await expect(pool.locator('.pk-row')).toHaveCount(0);
  expect(purchases).toEqual([]);
});

test('a tier under 1 in a million stays on the odds board and fits a phone', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const TIERS = ['legendary', 'epic', 'rare', 'uncommon', 'common'];
  const LABEL: Record<string, string> = { legendary: 'Legendary', epic: 'Epic', rare: 'Rare', uncommon: 'Uncommon', common: 'Common' };
  let shown: string[] = [];
  // The real pack, with its top tier under 1 in a million and its next tier unwinnable.
  await page.route(
    (url) => url.port === String(API_PORT) && /\/packs\/[^/]+$/.test(url.pathname),
    async (route) => {
      const response = await route.fetch();
      const detail = await response.json();
      if (!detail.rarityOdds) return route.fulfill({ response });
      const held = TIERS.filter((t) => detail.odds.some((o: { rarity: string }) => o.rarity === t));
      const [rarest, empty] = held;
      const reprice = (rows: { rarity: string; probabilityPpm: number; belowOnePpm: boolean }[] | null) =>
        rows?.map((r) => (r.rarity === rarest ? { ...r, probabilityPpm: 0, belowOnePpm: true } : r.rarity === empty ? { ...r, probabilityPpm: 0, belowOnePpm: false } : r)) ?? null;
      detail.rarityOdds = reprice(detail.rarityOdds);
      detail.rarityOddsBy.classic = reprice(detail.rarityOddsBy.classic);
      shown = held;
      await route.fulfill({ response, json: detail });
    },
  );
  await page.goto('/packs/daily-wear');
  const board = page.getByRole('list', { name: 'Odds by tier' });
  await expect(board).toBeVisible();
  expect(shown.length).toBeGreaterThanOrEqual(3);
  const [rarest, empty, ...rest] = shown;
  const row = board.getByRole('listitem', { name: new RegExp(`^${LABEL[rarest!]},`) });
  await expect(row).toHaveAccessibleName(/, less than 0\.0001% chance$/);
  await expect(row.locator('.vb-pct')).toHaveText('< 0.0001%');
  await expect(board.getByRole('listitem', { name: new RegExp(`^${LABEL[empty!]},`) })).toHaveCount(0);
  await expect(board.getByRole('listitem')).toHaveCount(rest.length + 1);
  await expect(board.locator('.vb-pct', { hasText: /^0%$/ })).toHaveCount(0);

  // On one line, clear of the tier's price range, inside the board, and the page doesn't scroll sideways.
  await row.scrollIntoViewIfNeeded();
  const pct = (await row.locator('.vb-pct').boundingBox())!;
  const left = (await row.locator('.vb-row-left').boundingBox())!;
  const box = (await board.boundingBox())!;
  expect(pct.height).toBeLessThan(30);
  expect(pct.x).toBeGreaterThanOrEqual(left.x + left.width);
  expect(pct.x + pct.width).toBeLessThanOrEqual(box.x + box.width);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await testInfo.attach('odds-board-390', { body: await board.screenshot(), contentType: 'image/png' });
});

test('a saved model keeps its original key and an unavailable variant stays out of the pool', async ({ page }) => {
  const saved = ['Headset', 'Headset · 512GB'].map((spec) => JSON.stringify(['tech', 'Apple Vision Pro', spec, []]));
  await page.addInitScript((keys) => localStorage.setItem('wildcard.savedProducts.v1', JSON.stringify(keys)), saved);
  await page.goto('/packs/tech-ace');
  const pool = page.getByRole('region', { name: 'Every item' });
  await pool.getByRole('searchbox').fill('MDYP4LL/A');
  await expect(pool.getByRole('status')).toContainText('No matching products');
  await pool.getByRole('searchbox').fill('iPad Pro 13-inch 1TB Silver');
  await expect(pool.locator('.pk-row-title')).toHaveText('Apple iPad Pro 13-inch 1TB Silver');
  await pool.getByRole('searchbox').clear();
  await pool.getByRole('button', { name: 'Favorites (1)' }).click();
  await expect(pool.locator('.pk-row-title')).toHaveText('Apple Vision Pro');
  await pool.getByRole('searchbox').fill('512GB');
  await expect(pool.getByRole('status')).toContainText('No matching products');
  await expect(pool.locator('.pk-row')).toHaveCount(0);
  await pool.getByRole('searchbox').fill('apple vision pro');
  await expect(pool.locator('.pk-row-sub')).toHaveText('In your favorites. Headset · M5 · 256 GB');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('wildcard.savedProducts.v1')!))).toEqual(saved);
});

test('the list opens before all of it is in: counted right, never "no match" too early, and asked again when it fails', async ({ page }) => {
  let refuse = true;
  let refused = 0;
  // The pack's page asks for its first items (?odds=first), then for all of them.
  await page.route(
    (url) => url.port === String(API_PORT) && /\/packs\/[^/]+$/.test(url.pathname) && url.searchParams.has('offer'),
    (route) => (refuse ? (refused++, route.abort()) : route.continue()),
  );
  await page.goto('/packs/daily-wear');
  const pool = page.getByRole('region', { name: 'Every item' });
  await expect(pool.locator('.pk-row')).toHaveCount(6);
  await expect(pool.getByRole('status')).toHaveText(/^\d{3} products · 100\.0% of all pulls$/);
  const products = (await pool.getByRole('status').innerText()).split(' ')[0]!;
  await pool.getByRole('searchbox').fill('acqua');
  await expect(pool.getByRole('status')).toHaveText('Couldn’t load every item.', { timeout: 15_000 });
  expect(refused).toBeGreaterThan(0);
  await expect(pool.locator('.pk-row')).toHaveCount(0);
  refuse = false;
  await pool.getByRole('button', { name: 'Try again' }).click();
  await expect(pool.getByRole('status')).toContainText(/^\d+ products? · /);
  await pool.getByRole('searchbox').clear();
  await expect(pool.getByRole('status')).toHaveText(`${products} products · 100.0% of all pulls`);
  await pool.getByRole('button', { name: 'Show all' }).click();
  await expect(pool.locator('.pk-row')).toHaveCount(Number(products));
});

test('ripped while the rest of the list is still out: one item, by the same name from the reveal to the order', async ({ page, context }) => {
  const user = createUser({ tag: 'partly' });
  await deposit(user, 100);
  await signIn(context, user);
  let held = 0;
  await page.route(
    (url) => url.port === String(API_PORT) && /\/packs\/[^/]+$/.test(url.pathname) && url.searchParams.has('offer'),
    (route) => (held++, route.abort()),
  );
  await page.goto('/packs/daily-wear');
  await expect(page.getByRole('region', { name: 'Every item' }).locator('.pk-row')).toHaveCount(6);
  const bought = page.waitForResponse((r) => r.url().endsWith('/purchase'));
  await page.getByRole('button', { name: 'Rip pack', exact: true }).click();
  const { pull } = (await (await bought).json()) as { pull: { item: { title: string; display: { name: string; fullLabel: string } } } };
  expect(held).toBeGreaterThan(0);
  const { name, fullLabel } = pull.item.display;
  const stage = page.getByRole('dialog', { name: 'Opening Jack' });
  await skipOpening(stage);
  await expect(stage.locator('.decision-title')).toContainText(name);
  await stage.getByRole('button', { name: /^Keep/ }).click();
  await expect(stage.getByText('In your collection')).toBeVisible();

  await page.goto('/collection');
  await page.getByRole('button', { name: `${fullLabel}, ` }).click();
  await page.getByRole('button', { name: /^Ship it/ }).click();
  const ship = page.getByRole('dialog', { name: 'Ship to me' });
  await ship.getByRole('button', { name: 'Ship it' }).click();
  await expect(ship.getByRole('status')).toContainText('On its way soon');
  await page.goto('/profile/shipments');
  await expect(page.locator('.shipment-title')).toHaveText(fullLabel);
  const order = ops('ship:list').split('\n');
  const to = order.findIndex((l) => l.includes(`<${user.email}>`));
  expect(order[to - 1]).toContain(fullLabel);
});

/**
 * The edge keeps the pack's first items and its full list as two copies, each up to 10 minutes old, so
 * after a reprice one can be the old offer and the other the new. `old` turns a real answer into the
 * offer before it: another version and price, its dearest item at $99,999 and far likelier.
 */
type Ask = 'first' | 'all' | 'fresh';
interface Detail { priceCents: string; odds: { item: { fmvCents: string }; weight: number }[]; volatilities: { offerVersion: string | null }[] }
async function answers(page: Page, isOld: (ask: Ask) => boolean, before?: (ask: Ask) => Promise<void>) {
  const asks: Ask[] = [];
  await page.route(
    (url) => url.port === String(API_PORT) && /\/packs\/[^/]+$/.test(url.pathname),
    async (route) => {
      const q = new URL(route.request().url()).searchParams;
      const ask: Ask = q.has('odds') ? 'first' : q.has('at') ? 'fresh' : 'all';
      asks.push(ask);
      await before?.(ask);
      const response = await route.fetch();
      const detail = (await response.json()) as Detail;
      if (isOld(ask)) {
        for (const v of detail.volatilities) if (v.offerVersion) v.offerVersion = 'a'.repeat(64);
        detail.priceCents = '12345';
        detail.odds[0]!.item.fmvCents = '9999900';
        detail.odds[0]!.weight *= 1000;
      }
      await route.fulfill({ response, json: detail });
    },
  );
  return asks;
}
/** A search needs every item, so it settles only once the full list is in. */
const settled = async (page: Page) => {
  const pool = page.getByRole('region', { name: 'Every item' });
  await pool.getByRole('searchbox').fill('a');
  await expect(pool.getByRole('status')).toContainText(/^\d+ products? · /);
  await pool.getByRole('searchbox').clear();
  return pool;
};

test('an old copy of the full list never shows under a new offer', async ({ page }) => {
  const asks = await answers(page, (ask) => ask === 'all');
  await page.goto('/packs/daily-wear');
  const pool = await settled(page);
  await expect(pool.locator('.pk-row-value').first()).not.toContainText('$99,999');
  expect(asks).toEqual(['first', 'all', 'fresh']);
});

test('when the page itself is the old copy, all of it moves to the new offer', async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((done) => (release = done));
  await answers(page, (ask) => ask === 'first', (ask) => (ask === 'first' ? Promise.resolve() : held));
  await page.goto('/packs/daily-wear');
  const value = page.getByRole('region', { name: 'Every item' }).locator('.pk-row-value').first();
  await expect(value).toContainText('$99,999');
  await expect(page.getByText('$123.45').first()).toBeVisible();
  release();
  await settled(page);
  await expect(value).not.toContainText('$99,999');
  // The price a rip would be bought at too, not only the list.
  await expect(page.getByText('$123.45')).toHaveCount(0);
});

test('a list of the old offer goes as soon as the page has the new one, however slow the new list', async ({ page }) => {
  let repriced = false;
  let release = () => {};
  const held = new Promise<void>((done) => (release = done));
  await answers(page, () => !repriced, (ask) => (repriced && ask !== 'first' ? held : Promise.resolve()));
  await page.clock.install();
  await page.goto('/packs/daily-wear');
  const pool = await settled(page);
  const value = pool.locator('.pk-row-value').first();
  await expect(value).toContainText('$99,999');
  repriced = true;
  // Back on the tab a minute later: the page asks again.
  await page.clock.fastForward(60_000);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange', { bubbles: true })));
  await expect(value).not.toContainText('$99,999');
  await pool.getByRole('button', { name: 'Near price' }).click();
  await expect(pool.getByRole('status')).toHaveText('Loading…');
  release();
  await expect(pool.getByRole('status')).toContainText(/\d+ products? · /);
});

test('favorites have no count until every item is in', async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((done) => (release = done));
  await page.goto('/packs/daily-wear');
  const pool = await settled(page);
  await pool.locator('.pk-row').first().click();
  await pool.getByRole('button', { name: 'Add to favorites' }).click();
  await answers(page, () => false, (ask) => (ask === 'first' ? Promise.resolve() : held));
  await page.reload();
  await expect(pool.locator('.pk-row')).toHaveCount(6);
  await expect(pool.getByRole('button', { name: /^Favorites/ })).toHaveText('Favorites');
  release();
  await expect(pool.getByRole('button', { name: /^Favorites/ })).toHaveText('Favorites (1)');
});
