/**
 * Speed, from the 12 Dec 2026 user test (speed-01): opening a pack from the shelf drew a black
 * page with a spinner while its data came. The shelf now fetches ahead the page of the pack in
 * view and the next few on its shelf (not every pack: 2026-12-15, launch traffic).
 */
import { expect, test } from '@playwright/test';
import { crossSection } from '../src/features/packs/pool';
import { API_PORT } from './env';
import { askedStill, giveModels } from './support/models';
import { createUser, deposit, ripPack, signIn } from './support/backend';
import { openTab } from './support/ui';

test('a pack opened from the shelf draws at once, with no spinner', async ({ page }) => {
  const asked = new Set<string>();
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (u.port === String(API_PORT) && /^\/packs\/[^/]+$/.test(u.pathname)) asked.add(u.pathname);
  });
  await page.goto('/packs');
  const view = page.getByRole('button', { name: /^View pack, / });
  await expect(view).toBeVisible();
  // The page of the pack in view is fetched ahead, a moment after the shelf is up.
  await expect.poll(() => asked.size, { timeout: 10_000 }).toBeGreaterThanOrEqual(1);
  // From the tap on, the loading spinner never shows.
  let spun = false;
  await page.exposeFunction('__spun', () => (spun = true));
  await page.evaluate(() => {
    new MutationObserver(() => {
      if (document.querySelector('.early-status')) (window as unknown as { __spun: () => void }).__spun();
    }).observe(document.body, { subtree: true, childList: true });
  });
  await view.click();
  await expect(page.getByRole('heading', { level: 2 }).first()).toBeVisible();
  await expect(page.locator('.pk-pool-list')).toBeVisible();
  expect(spun).toBe(false);
  // And only the next few on its shelf, never the whole catalog (PREFETCH_MAX in prefetch.ts).
  expect(asked.size).toBeLessThanOrEqual(6);
});

test("a link straight to a pack asks for its page before the screen's script is in, and only once", async ({ page }) => {
  const asked: string[] = [];
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (u.port === String(API_PORT) && /^\/packs\/[^/]+$/.test(u.pathname)) asked.push(u.search);
  });
  let release = () => {};
  const held = new Promise<void>((done) => (release = done));
  await page.route(/\/PackDetailView[^/]*\.(tsx|js)/, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto('/packs/niche-reserve', { waitUntil: 'commit' });
  await expect.poll(() => asked.length, { timeout: 10_000 }).toBe(1);
  release();
  await expect(page.locator('.pk-pool-list')).toBeVisible();
  // The items it opens on first, then all of them: each asked for once.
  await expect.poll(() => asked.length).toBe(2);
  expect(asked).toEqual(['?odds=first', expect.stringMatching(/^\?offer=[\w-]+$/)]);
});

for (const signedIn of [false, true]) {
  test(`${signedIn ? 'Signed-in' : 'Signed-out'} Profile loads the tour only when opened`, async ({ page, context }) => {
    if (signedIn) await signIn(context, createUser({ tag: 'tour' }));
    const vault: string[] = [];
    page.on('request', (r) => /VaultLoop|HowItWorks\./.test(r.url()) && vault.push(r.url()));
    await page.goto('/profile');
    await expect(page.getByRole('button', { name: 'How it works' })).toBeVisible();
    expect(vault, 'nothing of How it works fetched before it is opened').toEqual([]);
    await page.getByRole('button', { name: 'How it works' }).click();
    const sheet = page.getByRole('dialog', { name: 'How it works' });
    await expect(sheet).toBeVisible();
    await expect(sheet.locator('.spinner')).toHaveCount(0, { timeout: 10_000 });
    await sheet.getByRole('button', { name: /Page 5 of 5/ }).click();
    await expect(sheet.getByRole('button', { name: 'Got it' })).toBeVisible();
    await sheet.getByRole('button', { name: 'Got it' }).click();
    await expect(sheet).toBeHidden();
    await expect(page.getByRole('main').getByRole('link', { name: 'Help', exact: true })).toHaveAttribute('href', 'https://ripwildcard.com/support');
  });
}

test('signed-out Packs draws without the vault code; How it works loads it when opened', async ({ page }) => {
  const vault: string[] = [];
  page.on('request', (r) => /VaultLoop|HowItWorks\./.test(r.url()) && vault.push(r.url()));
  await page.goto('/packs');
  await expect(page.getByRole('button', { name: 'How it works' })).toBeVisible();
  expect(vault, 'nothing of How it works fetched before it is opened').toEqual([]);
  await page.getByRole('button', { name: 'How it works' }).click();
  const sheet = page.getByRole('dialog', { name: 'How it works' });
  await expect(sheet.locator('.spinner')).toHaveCount(0, { timeout: 10_000 });
  await expect(sheet.getByRole('button', { name: 'Next' })).toBeVisible();
});

test('Collection plays its entrance once per visit, not on every return to the tab', async ({ page, context }) => {
  const user = createUser({ tag: 'entrance' });
  await deposit(user, 100);
  await ripPack(user, 'daily-wear');
  await signIn(context, user);
  await page.goto('/collection');
  await expect(page.locator('.shelf-bottle.is-visible').first()).toBeVisible();
  await expect(page.locator('.shelves.still')).toHaveCount(0);
  await openTab(page, 'Packs');
  await openTab(page, 'Collection');
  await expect(page.locator('.shelves.still')).toHaveCount(1);
});

/** The pool's photos past the rows on screen, grouped as the page groups them. */
function aheadPhotos(detail: { odds: { item: { title: string; subtitle?: string; fmvCents: string; badges: string[]; imageUrl?: string } }[]; topItems?: { imageUrl?: string }[] }): { ahead: string[]; shown: string[] } {
  const seen = new Set<string>();
  const urls: string[] = [];
  for (const { item } of detail.odds) {
    const key = [item.title, item.subtitle, item.fmvCents, item.badges.join(',')].join('|');
    if (seen.has(key)) continue;
    seen.add(key);
    if (item.imageUrl) urls.push(item.imageUrl);
  }
  const shown = urls.slice(0, 6);
  const elsewhere = new Set([...shown, ...(detail.topItems ?? []).flatMap((i) => i.imageUrl ?? [])]);
  return { ahead: urls.slice(6, 18).filter((u) => !elsewhere.has(u)), shown };
}

for (const saveData of [false, true]) {
  test(`a pack's pool photos past the screen are fetched ahead${saveData ? ' only without Data Saver' : ''}`, async ({ page }) => {
    if (saveData) {
      await page.addInitScript(() => {
        Object.defineProperty(Navigator.prototype, 'connection', { configurable: true, get: () => ({ saveData: true, effectiveType: '4g' }) });
      });
    }
    await giveModels(page);
    const asked = new Set<string>();
    page.on('request', (r) => asked.add(r.url()));
    const slug = 'her-niche-reserve';
    const loaded = page.waitForResponse((r) => {
      const u = new URL(r.url());
      // Asked for by id, not slug.
      return u.port === String(API_PORT) && /^\/packs\/[^/]+$/.test(u.pathname) && r.request().method() === 'GET';
    });
    await page.goto(`/packs/${slug}`);
    const detail = await (await loaded).json();
    const { ahead: past, shown } = aheadPhotos(detail);
    // What could be inside: the cards on screen get their pictures too; the ones off the side don't yet.
    const cards = page.locator('.pk-inside-card:not(:has(.pk-inside-blank))');
    await expect(cards.first()).toBeVisible();
    const onScreen = await cards.evaluateAll((els) => {
      const row = els[0]!.parentElement!.getBoundingClientRect();
      return els.filter((e) => e.getBoundingClientRect().left < Math.min(row.right, innerWidth)).length;
    });
    const inside = new Set(crossSection(detail, (i) => !!i.imageUrl).slice(0, onScreen).map((p) => p.row.item.imageUrl));
    const ahead = past.filter((u) => !inside.has(u));
    expect(ahead.length).toBeGreaterThan(0);
    // The rows on screen get theirs either way.
    await expect.poll(() => shown.filter((u) => askedStill(asked, u)).length, { timeout: 15_000 }).toBe(shown.length);
    if (!saveData) {
      await expect.poll(() => ahead.filter((u) => askedStill(asked, u)).length, { timeout: 15_000 }).toBe(ahead.length);
    } else {
      // Long enough for the fetch-ahead to have started if it were going to.
      await page.waitForTimeout(2_000);
      expect(ahead.filter((u) => askedStill(asked, u))).toEqual([]);
    }
  });
}

test("on Data Saver the shelf doesn't fetch a photo for every pack to warm the Vault tab", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'connection', { configurable: true, get: () => ({ saveData: true, effectiveType: '4g' }) });
  });
  await giveModels(page);
  const asked = new Set<string>();
  page.on('request', (r) => asked.add(r.url()));
  const listed = page.waitForResponse((r) => {
    const u = new URL(r.url());
    return u.port === String(API_PORT) && u.pathname === '/packs' && r.request().method() === 'GET';
  });
  await page.goto('/packs');
  const { packs } = (await (await listed).json()) as { packs: { topItems: { imageUrl?: string }[] }[] };
  const heroes = new Set(packs.flatMap((p) => p.topItems[0]?.imageUrl ?? []));
  await expect(page.getByRole('button', { name: /^View pack, / })).toBeVisible();
  // Idle long enough for the warm-up (it waits for an idle moment, up to 2 s).
  await page.waitForTimeout(4_000);
  const fetched = [...heroes].filter((u) => askedStill(asked, u)).length;
  // The shelf on screen draws its own few; not one per pack.
  expect(fetched).toBeLessThan(heroes.size / 2);
});

test("a pack link shows the pack, its name and price before the app's own script is in", async ({ page, viewport }) => {
  let release = () => {};
  const held = new Promise<void>((done) => (release = done));
  await page.route(/\/src\/main\.tsx/, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto('/packs/niche-reserve', { waitUntil: 'commit' });
  const first = page.locator('#early .early-pack');
  await expect(first.getByText('Ace', { exact: true })).toBeVisible();
  // A phone's price sits in the bar at the bottom; a wide page's is under the art, with the button.
  if (viewport!.width < 768) await expect(first.getByText('$250.00')).toBeVisible();
  await expect(first.locator('.early-hero')).toHaveAttribute('data-drawn', '');
  const early = (await first.locator('canvas').boundingBox())!;
  release();
  await expect(page.locator('.pk-pool-list')).toBeVisible();
  await expect(first).toBeHidden();
  // The page's own box is where that one was.
  const box = (await page.locator('.pk-hero-box').boundingBox())!;
  for (const k of ['x', 'y', 'width'] as const) expect(Math.abs(box[k] - early[k]), k).toBeLessThanOrEqual(3);
});

test('the app still opens when nothing could be asked for early', async ({ page }) => {
  await page.route('**/early.js', (route) => route.abort());
  await page.goto('/packs/niche-reserve');
  await expect(page.locator('.pk-pool-list')).toBeVisible();
});
