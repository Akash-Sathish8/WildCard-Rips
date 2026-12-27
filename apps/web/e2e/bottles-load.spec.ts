/**
 * How bottles arrive on screen. From the 12 Dec 2026 user test:
 *  - speed-08, bottles-06: a pack box was drawn with the seal in its middle, then cross-faded to
 *    a second box with the bottle and the name at another height: two titles for a moment.
 *  - bottles-05, chaos-15: pool rows showed a drawn generic bottle, then popped to the photo.
 *  - speed-14: "Show all" opened on empty tiles; its photos were asked for only then.
 *  - first-timer-17, desktop-14: a black bottle in the dark box window was a silhouette.
 *  - bottles-04: sample vials were lines 3 to 6 px wide in the 40 px tile.
 * The seeded items have no photos (the apps draw them), so the test gives them photo addresses
 * and answers those itself, when it chooses.
 */
import { readFileSync } from 'node:fs';
import { expect, test, type Page, type Route } from '@playwright/test';
import { API_PORT, WEB_URL } from './env';

/** Served by the test from the page's own origin, so a canvas the photo is drawn on can be read. */
const PHOTOS = `${WEB_URL}/__e2e_photos/`;
/** A 24x48 cutout: a plain block standing on the bottom edge. */
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAABgAAAAwCAYAAAALiLqjAAAAQElEQVR42u3PsRUAEBBEQdSnAnUoQx0q0B8xKbL54QU770KQFM/DaGXeDObat830+wMAAAAAAAAAAAAAAADetQBwUgRQ9b3RlAAAAABJRU5ErkJggg==', 'base64');

/** A real catalog cutout (WebP, 400x640): big enough that it loads before it has decoded. */
const REAL = readFileSync(new URL('./fixtures/bottle.webp', import.meta.url));

/** A 12x120 cutout: a sample vial's shape (1:10). */
const VIAL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAwAAAB4CAYAAADGxhMwAAAAbklEQVR4nO3LoQHAMBDDwI8GKs7+KLgLpdRQ5T4srZmZc947wt7PYn6ig4CJUgcDVYUOBqoKHQxUFToYqCp0MFBV6GCgqtDBQFWhg4GqQgcDVYUOBqoKHQxUFToYqCp0MFBV6GCgqtDBQFWhwwgfjloE8Jiur7UAAAAASUVORK5CYII=', 'base64');

interface Item {
  id: string;
  imageUrl: string | null;
}
interface PackBody {
  topItems?: Item[];
  odds?: { item: Item }[];
}

test.beforeEach(() => {
  test.skip(!test.info().project.name.endsWith('-phone'), 'phone first');
});

/** How many of the first six pool tiles have a photo painted on them (not only the light over it). */
async function paintedTiles(page: Page): Promise<number> {
  return page.evaluate(() =>
    [...document.querySelectorAll('.pk-pool-list .pk-thumb')].slice(0, 6).filter((tile) => {
      const canvas = tile.querySelector<HTMLCanvasElement>('.art-layer canvas');
      const ctx = canvas?.getContext('2d');
      if (!canvas || !ctx || !canvas.width) return false;
      const px = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      // The photo is opaque; the light drawn over it is a faint white (alpha under 0.25).
      let solid = 0;
      for (let i = 3; i < px.length; i += 4) if (px[i]! > 200) solid++;
      return solid > 20;
    }).length,
  );
}

/** Every item the pack endpoints return gets a photo address of its own. */
async function givePhotos(page: Page): Promise<void> {
  await page.route(
    (url) => url.port === String(API_PORT) && url.pathname.startsWith('/packs'),
    async (route) => {
      if (route.request().method() !== 'GET') return route.fallback();
      const res = await route.fetch();
      if (!res.ok()) return route.fulfill({ response: res });
      const body = (await res.json()) as PackBody & { packs?: PackBody[] };
      const stamp = (item: Item) => {
        item.imageUrl = `${PHOTOS}${item.id}.png`;
      };
      for (const pack of body.packs ?? [body]) {
        pack.topItems?.forEach(stamp);
        pack.odds?.forEach((row) => stamp(row.item));
      }
      await route.fulfill({ response: res, json: body });
    },
  );
}

/** The first box's photo is asked for before the page's load event, which waits for it: with photos held, don't wait for that. */
const HELD = { waitUntil: 'domcontentloaded' } as const;

/** Photo requests wait until `release()`; with `fail` they are then refused. */
async function holdPhotos(page: Page, opts: { fail?: boolean } = {}): Promise<{ asked: Set<string>; release: () => Promise<void> }> {
  const asked = new Set<string>();
  const waiting: Route[] = [];
  let open = false;
  const answer = (route: Route) => (opts.fail ? route.fulfill({ status: 404, body: '' }) : route.fulfill({ status: 200, contentType: 'image/png', body: PNG }));
  await page.route(`${PHOTOS}**`, async (route) => {
    asked.add(route.request().url());
    if (open) await answer(route);
    else waiting.push(route);
  });
  return {
    asked,
    release: async () => {
      open = true;
      await Promise.all(waiting.splice(0).map(answer));
    },
  };
}

// The app prefetches packs in the background: one still being answered when a test ends is not a failure.
test.afterEach(({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));

test('a pack box is one box while its bottle loads: the window empty, then the bottle in it', async ({ page }) => {
  await givePhotos(page);
  const photos = await holdPhotos(page);
  await page.goto('/packs', HELD);
  const boxes = page.locator('.art-box');
  await expect(boxes.first()).toBeVisible();
  await expect(boxes.first().locator('canvas').first()).toBeAttached();
  const count = await boxes.count();
  const canvases = await boxes.first().locator('canvas').count();

  // While the photos are on their way: the box with its bottle window, never the seal box.
  for (let i = 0; i < 5; i++) {
    expect(await page.locator('.art-box[data-front="seal"]').count(), 'no box with the seal as its centrepiece').toBe(0);
    expect(await page.locator('.art-box[data-front="window"]').count()).toBe(count);
    expect(await page.locator('.art-box img').count(), 'no bottle yet').toBe(0);
    await page.waitForTimeout(100);
  }

  await photos.release();
  await expect(page.locator('.art-box[data-front="bottle"]')).toHaveCount(count);
  // The bottle came in on its own layer; the box under it was not drawn a second time.
  const bottle = boxes.first().locator('img').first();
  await expect(bottle).toBeVisible();
  await expect.poll(() => bottle.evaluate((el) => getComputedStyle(el).opacity)).toBe('1');
  expect(await boxes.first().locator('canvas').count(), 'still one drawing of the box').toBe(canvases);
  // In a dark box the bottle has a rim of light: black glass is not a hole in the window.
  expect(await bottle.evaluate((el) => getComputedStyle(el).filter)).toContain('drop-shadow');
});

test('pool rows: a plain tile while the photo loads, then the photo; never a drawn stand-in', async ({ page }) => {
  await givePhotos(page);
  const photos = await holdPhotos(page);
  await page.goto('/packs/minis', HELD);
  const rows = page.locator('.pk-pool-list > li');
  await expect(rows).toHaveCount(6);
  const tiles = page.locator('.pk-pool-list .pk-thumb');
  await expect.poll(() => photos.asked.size, 'the photos on screen are asked for').toBeGreaterThanOrEqual(6);
  expect(await tiles.locator('.art-layer').count(), 'nothing drawn in a tile while its photo loads').toBe(0);

  await photos.release();
  await expect(tiles.locator('.art-layer canvas').first()).toBeVisible();
  await expect.poll(() => tiles.locator('.art-layer').count()).toBe(6);
  // And the photo is really on them: WebKit paints nothing for an image drawn before it has
  // decoded (blank tiles in Safari, 12 Dec 2026, live).
  await expect.poll(() => paintedTiles(page), 'tiles showing the photo').toBe(6);
});

test('pool rows: a photo that never comes leaves the tile plain', async ({ page }) => {
  await givePhotos(page);
  const photos = await holdPhotos(page, { fail: true });
  await page.goto('/packs/minis', HELD);
  await expect(page.locator('.pk-pool-list > li')).toHaveCount(6);
  await expect.poll(() => photos.asked.size).toBeGreaterThanOrEqual(6);
  await photos.release();
  await page.waitForTimeout(500);
  expect(await page.locator('.pk-pool-list .pk-thumb .art-layer').count()).toBe(0);
});

test('Show all opens on photos: the next rows are fetched before the tap', async ({ page }) => {
  await givePhotos(page);
  const photos = await holdPhotos(page);
  await page.goto('/packs/minis', HELD);
  await expect(page.locator('.pk-pool-list > li')).toHaveCount(6);
  const showAll = page.getByRole('button', { name: 'Show all' });
  await expect(showAll).toBeVisible();
  // The rows on screen go first: nothing further is asked for while they wait.
  await expect.poll(() => photos.asked.size).toBeGreaterThanOrEqual(6);
  await page.waitForTimeout(300);
  const first = photos.asked.size;
  expect(first, 'only the box and the six rows so far').toBeLessThanOrEqual(10);

  await photos.release();
  // Then two screens of the rows behind Show all, with no tap.
  await expect.poll(() => photos.asked.size, 'photos fetched ahead').toBeGreaterThanOrEqual(first + 12);
  await page.waitForLoadState('networkidle');

  await showAll.click();
  const seventh = page.locator('.pk-pool-list > li').nth(6).locator('.pk-thumb');
  await expect(seventh).toBeVisible();
  // Already in memory: the photo is there in the frame the row appears, with no fade-in.
  await expect(seventh.locator('.art-layer canvas')).toBeVisible({ timeout: 500 });
  expect(await seventh.locator('.art-blur-in').count(), 'no late arrival').toBe(0);
});

test('a vial is never a hairline in its tile', async ({ page }) => {
  await givePhotos(page);
  await page.route(`${PHOTOS}**`, (route) => route.fulfill({ status: 200, contentType: 'image/png', body: VIAL }));
  await page.goto('/packs/minis');
  const tile = page.locator('.pk-pool-list .pk-thumb').first();
  const photo = tile.locator('.art-layer canvas').first();
  await expect(photo).toBeVisible();
  const [tileBox, photoBox] = [await tile.boundingBox(), await photo.boundingBox()];
  // Fitted by height it would be 3 px wide; it is a quarter of the tile, shown from its top.
  expect(photoBox!.width).toBeGreaterThanOrEqual(tileBox!.width * 0.25 - 0.5);
  expect(photoBox!.y).toBeGreaterThanOrEqual(tileBox!.y);
  expect(photoBox!.y - tileBox!.y).toBeLessThan(8);
});

test('pool rows: a real photo is painted on its tile, in every engine', async ({ page }) => {
  // In WebKit a photo drawn after it loaded but before it decoded painted nothing: blank tiles
  // in Safari (live, 12 Dec 2026).
  await givePhotos(page);
  await page.route(`${PHOTOS}**`, (route) => route.fulfill({ status: 200, contentType: 'image/webp', body: REAL }));
  await page.goto('/packs/minis');
  await expect(page.locator('.pk-pool-list > li')).toHaveCount(6);
  await expect.poll(() => paintedTiles(page), 'tiles showing the photo').toBe(6);
});
