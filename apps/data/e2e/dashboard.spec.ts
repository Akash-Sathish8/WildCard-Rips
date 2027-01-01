import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

/** The dashboard on made-up data (playwright.config.ts): its "now" is Dec 20, 2026, 1 PM Eastern. */
const PAGES = [['/', 'Overview'], ['/money', 'Money'], ['/profit', 'Profit'], ['/packs', 'Packs'], ['/players', 'Players'], ['/growth', 'Growth'], ['/operations', 'Operations'], ['/data', 'Data']] as const;

let problems: string[];
test.beforeEach(({ page }) => {
  problems = [];
  page.on('pageerror', (e) => problems.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('Failed to load resource')) problems.push(m.text()); });
});
test.afterEach(() => expect(problems).toEqual([]));

const status = async (page: Page, change: (s: Record<string, unknown>) => unknown) =>
  page.route('**/api/status', async (route) => {
    const res = await route.fetch();
    await route.fulfill({ json: change((await res.json()) as Record<string, unknown>) });
  });
const tile = (page: Page, name: string) => page.getByRole('group', { name, exact: true });

test('every page opens, fills in and fits the screen', async ({ page }) => {
  for (const [path, name] of PAGES) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
    await expect(page.locator('.page[aria-busy=false] .card').first()).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
    expect(await page.locator('body').innerText(), name).not.toMatch(/NaN|undefined|Infinity|\[object/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${name} scrolls sideways`).toBeLessThanOrEqual(0);
  }
  await expect(page.getByText('Sample data')).toBeVisible();
  await expect(page.getByText('Doesn’t match')).toHaveCount(0);
});

test('the dates follow you from page to page and survive a reload', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('Nov 21 – Dec 20, 2026')).toBeVisible();
  await page.getByRole('button', { name: '7 days' }).click();
  await expect(page.getByText('Dec 14 – Dec 20, 2026')).toBeVisible();
  await page.getByRole('link', { name: 'Money', exact: true }).click();
  await expect(page).toHaveURL(/\/money\?range=7d/);
  await page.reload();
  await expect(page.getByRole('button', { name: '7 days' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Custom' }).click();
  await page.getByLabel('From').fill('2026-12-01');
  await expect(page).toHaveURL(/from=2026-12-01&to=2026-12-20/);
  // A link with nonsense in it still opens.
  await page.goto('/money?range=custom&from=zzz&to=2026-12-20');
  await expect(tile(page, 'Deposits')).toContainText('$');
});

test('the same number is the same everywhere', async ({ page }) => {
  const sales = async (path: string) => {
    await page.goto(path);
    return tile(page, 'Pack sales').locator('.tile-value').innerText();
  };
  const overview = await sales('/');
  expect(overview).toMatch(/^\$[\d,]{4,}$/);
  expect(await sales('/packs')).toBe(overview);
  await page.goto('/');
  await expect(page.getByRole('region', { name: 'Where the money went' }).getByRole('row', { name: /^Pack sales/ })).toContainText(overview);
  const net = await tile(page, 'Net cash').locator('.tile-value').innerText();
  await page.goto('/money');
  await expect(tile(page, 'Net cash').locator('.tile-value')).toHaveText(net);
});

test('a chart can be read by keyboard and as a table', async ({ page }) => {
  await page.goto('/');
  const card = page.getByRole('region', { name: 'Trend' });
  await card.getByRole('button', { name: 'Deposits' }).click();
  await card.getByRole('img').focus();
  await page.keyboard.press('ArrowLeft');
  await expect(card.locator('.tip')).toContainText('Dec 20, so far');
  await page.keyboard.press('ArrowLeft');
  await expect(card.locator('.tip')).toContainText('Dec 19');
  const value = await card.locator('.tip strong').innerText();
  await card.getByRole('button', { name: 'Table' }).click();
  await expect(card.getByRole('row', { name: 'Dec 19' })).toContainText(value);
});

test('packs narrow to a category, and sort', async ({ page }) => {
  await page.goto('/packs');
  await page.getByRole('button', { name: 'Gaming', exact: true }).click();
  await expect(page).toHaveURL(/category=gaming/);
  const table = page.getByRole('region', { name: 'Every pack' });
  await expect(table.locator('tbody tr').first()).toContainText('Gaming');
  await expect(table.locator('tbody tr', { hasText: 'Fragrance' })).toHaveCount(0);
  await table.getByRole('button', { name: 'Price' }).click();
  await expect(table.getByRole('columnheader', { name: 'Price' })).toHaveAttribute('aria-sort', 'descending');
  await table.getByRole('button', { name: 'Price' }).click();
  await expect(table.getByRole('columnheader', { name: 'Price' })).toHaveAttribute('aria-sort', 'ascending');
});

test('a player opens from the list, with everything they did', async ({ page }) => {
  await page.goto('/players');
  const list = page.getByRole('region', { name: 'Every player' });
  await list.getByLabel('Stage').selectOption('active');
  await expect(page).toHaveURL(/stage=active/);
  await list.getByRole('button', { name: 'Packs', exact: true }).click();
  await expect(page).toHaveURL(/sort=rips/);
  await list.getByRole('link').first().click();
  await expect(page).toHaveURL(/\/players\/p_[0-9a-f]{24}/);
  const story = page.getByRole('region', { name: 'Everything they did' });
  await story.getByRole('button', { name: /^Show all/ }).click();
  await expect(story).toContainText('Signed up');
  await page.getByRole('link', { name: 'All players' }).click();
  await expect(list).toBeVisible();
  await page.goto('/players/p_000');
  await expect(page.getByRole('alert')).toContainText('No such player');
});

test('a table downloads as CSV and the download is on record', async ({ page }) => {
  await page.goto('/data?range=7d');
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Download Packs opened' }).click()]);
  expect(file.suggestedFilename()).toBe('wildcard-rips-2026-12-20.csv');
  const [head, ...rows] = readFileSync(await file.path(), 'utf8').trim().split('\r\n');
  expect(head).toContain('player_key');
  expect(rows.length).toBeGreaterThan(5);
  await page.reload();
  await expect(page.getByRole('region', { name: 'Latest downloads' }).getByRole('row', { name: 'rips' }).first()).toBeVisible();
});

test('old numbers, a failed refresh and a lost connection all say so', async ({ page }) => {
  await status(page, (s) => ({ ...s, source: 'live', checkedAt: new Date(Date.now() - 2 * 3_600_000).toISOString() }));
  await page.goto('/');
  await expect(page.getByRole('alert')).toContainText('Refreshes have stopped');
  await expect(page.getByText('Updated 2 hours ago')).toBeVisible();
  await page.unroute('**/api/status');
  await status(page, (s) => ({ ...s, source: 'live', checkedAt: new Date().toISOString(), error: { at: new Date().toISOString(), message: 'The main database couldn’t be read' } }));
  await page.reload();
  await expect(page.getByRole('alert')).toContainText('The last refresh failed (The main database couldn’t be read)');
  await page.unroute('**/api/status');
  await page.reload();
  await page.route('**/api/refresh', (route) => route.abort());
  await page.getByRole('button', { name: 'Refresh' }).click();
  await expect(page.getByRole('alert')).toContainText('offline or signed out');
  // The numbers stay on screen.
  await expect(tile(page, 'Pack sales')).toContainText('$');
});

test('the refresh button asks properly, and new numbers appear by themselves', async ({ page }) => {
  let asked = 0;
  await page.route('**/api/refresh', async (route) => {
    asked += route.request().method() === 'POST' && route.request().headers()['x-wildcard'] === '1' ? 1 : 0;
    await status(page, (s) => ({ ...s, checkedAt: '2026-12-20T18:10:00Z' }));
    await page.route('**/api/overview*', async (r) => {
      const res = await r.fetch();
      const body = (await res.json()) as { tiles: Record<string, unknown> };
      body.tiles.sales = { value: 123400, prev: 100000 };
      await r.fulfill({ json: body });
    });
    await route.fulfill({ json: { result: 'updated' } });
  });
  await page.goto('/');
  await expect(tile(page, 'Pack sales')).toContainText('$');
  await page.getByRole('button', { name: 'Refresh' }).click();
  await expect(tile(page, 'Pack sales')).toContainText('$1,234');
  await expect(tile(page, 'Pack sales')).toContainText('23% from $1,000');
  expect(asked).toBe(1);
});

test('a cost is entered, counted and removed', async ({ page }, info) => {
  await page.goto('/profit?range=7d');
  const costs = page.getByRole('region', { name: 'Costs entered' });
  // Both screen sizes write to the same sample database.
  const [note, amount] = info.project.name === 'desk' ? ['Post desk', '12.34'] : ['Post phone', '56.78'];
  await page.getByLabel('Amount').fill('nonsense');
  await page.getByRole('button', { name: 'Add cost' }).click();
  await expect(page.getByRole('alert')).toHaveText(/Enter an amount/);
  await page.getByLabel('Amount').fill(amount!);
  await page.getByLabel('Note').fill(note!);
  await page.getByRole('button', { name: 'Add cost' }).click();
  await expect(costs.getByText(note!)).toBeVisible();
  await expect(page.getByRole('region', { name: 'How profit adds up' })).toContainText('Creator pay');
  await costs.getByRole('button', { name: `Remove Creator pay $${amount}` }).click();
  await expect(costs.getByText(note!)).toHaveCount(0);
});

test('a parcel stops being missing once both its costs are in', async ({ page }, info) => {
  await page.goto('/profit?range=90d');
  const missing = page.getByRole('region', { name: 'Parcels with no cost yet' });
  const [row, shipping] = info.project.name === 'desk' ? [0, '5.11'] : [3, '5.22'];
  const parcel = missing.getByRole('form').nth(row as number);
  await parcel.getByLabel('Paid for the prize').fill('20');
  await parcel.getByLabel('Paid for shipping').fill(shipping as string);
  const saved = page.waitForResponse((r) => r.url().endsWith('/api/costs') && r.request().method() === 'POST');
  await parcel.getByRole('button', { name: 'Save' }).click();
  expect((await saved).status()).toBe(200);
  await expect(page.getByRole('region', { name: 'Costs entered' }).getByText(`$${shipping}`)).toBeVisible();
});

test('visits show where people come from, and creators whose link nobody has joined through', async ({ page }) => {
  await page.goto('/growth');
  await expect(tile(page, 'Visits')).toContainText(/\d/);
  await expect(page.getByRole('region', { name: 'Visits', exact: true })).toContainText('Counted by us since Dec 1');
  await expect(page.getByRole('region', { name: 'Where visits come from' })).toContainText('Creator: sample_scents');
  await expect(page.getByRole('region', { name: 'From visit to sign-up' })).toContainText('% of visits');
  await expect(page.getByRole('region', { name: 'Creators' }).getByRole('row', { name: /^sample_new/ })).toContainText('–');
});

test('is white even on a computer set to dark', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/');
  await expect(tile(page, 'Pack sales')).toBeVisible();
  for (const part of ['html', '.tile', 'nav']) await expect(page.locator(part).first()).toHaveCSS('background-color', 'rgb(255, 255, 255)');
});

test('before the first refresh it says so', async ({ page }) => {
  await status(page, () => null);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'No data yet' })).toBeVisible();
});
