import { expect, test } from '@playwright/test';
import { API_PORT } from './env';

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
  await pool.getByRole('button', { name: 'Add to want list' }).click();
  await page.reload();
  await pool.getByRole('button', { name: 'Want list (1)' }).click();
  await expect(pool.locator('.pk-row')).toHaveCount(1);
  await expect(first.locator('.pk-row-title')).toHaveText(name);
  await pool.getByRole('searchbox').fill('zzzzzz');
  await expect(pool.getByRole('status')).toContainText('No matching products');
  await pool.getByRole('searchbox').clear();
  await first.click();
  await pool.getByRole('button', { name: 'Remove from want list' }).click();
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
  await pool.getByRole('button', { name: 'Want list (1)' }).click();
  await expect(pool.locator('.pk-row-title')).toHaveText('Apple Vision Pro');
  await pool.getByRole('searchbox').fill('512GB');
  await expect(pool.getByRole('status')).toContainText('No matching products');
  await expect(pool.locator('.pk-row')).toHaveCount(0);
  await pool.getByRole('searchbox').fill('apple vision pro');
  await expect(pool.locator('.pk-row-sub')).toHaveText('On your want list. Headset · M5 · 256 GB');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('wildcard.savedProducts.v1')!))).toEqual(saved);
});

test('the list opens before all of it is in: counted right, never "no match" too early, and asked again when it fails', async ({ page }) => {
  let refuse = true;
  let refused = 0;
  // The pack's page asks for its first items (?odds=first), then for all of them.
  await page.route(
    (url) => url.port === String(API_PORT) && /\/packs\/[^/]+$/.test(url.pathname) && !url.search,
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
