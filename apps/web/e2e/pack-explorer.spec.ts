import { expect, test } from '@playwright/test';
import { API_PORT } from './env';

test('browse the real pool, save a find and revisit it without paying', async ({ page }) => {
  const purchases: string[] = [];
  page.on('request', (r) => { if (r.url().endsWith('/purchase')) purchases.push(r.url()); });
  await page.goto('/packs/daily-wear');
  const pool = page.getByRole('region', { name: 'Every item' });
  const stats = page.locator('.pk-economics');
  await expect(stats).toContainText('Below pack price');
  const before = await stats.innerText();
  await pool.getByRole('button', { name: 'Near price' }).click();
  await expect(pool.getByRole('status')).toContainText('$20–$30');
  const first = pool.locator('.pk-row').first();
  const name = await first.locator('.pk-row-title').innerText();
  await expect(first.locator('small')).toContainText('%');
  await first.click();
  await pool.getByRole('button', { name: 'Save item' }).click();
  await expect(stats).toHaveText(before.replace(/\n/g, ' '), { useInnerText: true });
  await page.reload();
  await pool.getByRole('button', { name: 'Saved', exact: true }).click();
  await expect(pool.locator('.pk-row')).toHaveCount(1);
  await expect(first.locator('.pk-row-title')).toHaveText(name);
  await pool.getByRole('searchbox').fill('zzzzzz');
  await expect(pool.getByRole('status')).toContainText('No matching products');
  await pool.getByRole('searchbox').clear();
  await first.click();
  await pool.getByRole('button', { name: 'Remove from saved' }).click();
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
