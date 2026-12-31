/**
 * An item is only ever seen as its 3D model: live where one is shown large (the pull once the
 * opening is over, the item's sheet, the open item in a pack), its still everywhere else, a gift
 * box where there is no model yet. No product photo is ever asked for.
 */
import { existsSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { createUser, deposit, ripPack, signIn } from './support/backend';
import { aModel, aSet, address, byName, giveModels, only } from './support/models';
import { packModels } from '../src/art/modelIndex';
import { skipOpening } from './support/ui';

const PACK = { slug: 'her-niche-reserve', name: 'Ace' };
const SHOTS = process.env.SHOTS;
const shot = (page: Page, name: string) => (SHOTS ? page.screenshot({ path: `${SHOTS}/${test.info().project.name}-${name}.png` }) : null);

type Spot = [number, number];
interface Hook {
  state(): Record<string, unknown>;
  where(part: string): Spot;
  opened: boolean;
  act(id: string): void;
}
const live = (page: Page) => page.locator('.live-item[data-ready]');
const three = <T>(page: Page, fn: (s: Hook) => T) => page.evaluate(`(${fn})(window.__three)`) as Promise<T>;
const atRest = (page: Page) => expect.poll(() => three(page, (s) => s.state().idle), { timeout: 30_000 }).toBe(true);

test.beforeEach(async ({ page }) => {
  const photos: string[] = [];
  page.on('request', (r) => /img\.(example|ripwildcard)|dev-img/.test(r.url()) && photos.push(r.url()));
  (page as unknown as { photos: string[] }).photos = photos;
  // Last: the check after each test reads the list even when the test is skipped.
  test.skip(!existsSync(new URL('../three-stills/_index.json', import.meta.url)), 'no stills here: pnpm --filter @rip/web three:stills');
});
test.afterEach(async ({ page }) => {
  expect((page as unknown as { photos: string[] }).photos, 'no product photo').toEqual([]);
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});

/** Where the model stands on screen, from its own pixels (the canvas is clear round it). */
const inkBox = (page: Page, selector: string) =>
  page.evaluate(async (selector) => {
    const c = [...document.querySelectorAll<HTMLCanvasElement>(selector)].find((c) => c.width > 1)!;
    const s = (window as unknown as { __three?: { draw(): void; canvas: HTMLCanvasElement } }).__three;
    if (s?.canvas === c) s.draw();
    const g = Object.assign(document.createElement('canvas'), { width: c.width, height: c.height }).getContext('2d')!;
    g.drawImage(c, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    let [l, t, r, b] = [c.width, c.height, 0, 0];
    for (let i = 3; i < d.length; i += 4) {
      if (d[i]! < 128) continue;
      const [x, y] = [((i - 3) / 4) % c.width, Math.floor((i - 3) / 4 / c.width)];
      [l, t, r, b] = [Math.min(l, x), Math.min(t, y), Math.max(r, x + 1), Math.max(b, y + 1)];
    }
    const box = c.getBoundingClientRect();
    const k = box.width / c.width;
    return [box.left + l * k, box.top + t * k, box.left + r * k, box.top + b * k];
  }, selector);

test('the pull: a still through the opening, then the item itself in the same place', async ({ page, context }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const user = createUser({ tag: 'live' });
  await deposit(user, 1_000);
  await signIn(context, user);
  await giveModels(page, only(aModel('bottle')));
  await page.goto(`/packs/${PACK.slug}`);
  await page.getByRole('button', { name: 'Rip pack' }).click();
  const stage = page.getByRole('dialog', { name: `Opening ${PACK.name}` });
  await expect(stage.getByRole('button', { name: /^Sell back \$/ })).toBeVisible();
  await expect(live(page)).toBeVisible();
  // Out of a rip a LEGO set is still in its box.
  expect(await three(page, (s) => s.opened)).toBe(false);
  // Reduced motion: no turn, the cap is simply off. Back on, it is the bottle of the still.
  await expect.poll(() => three(page, (s) => s.state().cap)).toBe('free');
  await atRest(page);
  await three(page, (s) => s.act('cap'));
  await expect.poll(() => three(page, (s) => s.state().cap)).toBe('on');
  await atRest(page);
  await page.waitForTimeout(600);
  const a = await inkBox(page, '.vault-bottle .art-layer > div > div > canvas');
  const b = await inkBox(page, '.live-item canvas');
  for (let i = 0; i < 4; i++) expect(Math.abs(a[i]! - b[i]!), `edge ${i}: ${a} ${b}`).toBeLessThan(2.5);
  await shot(page, 'pull');

  // The choice needs no touch of the item.
  await stage.getByRole('button', { name: /^Keep/ }).click();
  await expect(stage.getByText('In your collection')).toBeVisible();
});

test('a bottle just ripped goes round once, sets its cap down beside it and sprays twice', async ({ page, context }) => {
  const user = createUser({ tag: 'live-show' });
  await deposit(user, 1_000);
  await signIn(context, user);
  await giveModels(page, only(aModel('bottle')));
  await page.goto(`/packs/${PACK.slug}`);
  await page.getByRole('button', { name: 'Rip pack' }).click();
  const stage = page.getByRole('dialog', { name: `Opening ${PACK.name}` });
  await skipOpening(stage);
  await expect(live(page)).toBeVisible({ timeout: 30_000 });
  // Every press of the nozzle, and how far round it went, seen from inside.
  const seen = await page.evaluate(
    () =>
      new Promise<{ far: number; presses: number; drops: number; twice: number }>((done) => {
        const s = (window as unknown as { __three: Hook & { frames: number; item: { act(id: string, down: boolean): void } } }).__three;
        const out = { far: 0, presses: 0, drops: 0, twice: 0 };
        let drawn = s.frames;
        const act = s.item.act.bind(s.item);
        s.item.act = (id, down) => {
          if (id === 'spray' && down) out.presses++;
          act(id, down);
        };
        let began = false;
        const look = () => {
          const now = s.state() as { showing: boolean; yaw: number; droplets: number };
          began ||= now.showing;
          if (s.frames > drawn + 1) out.twice++;
          drawn = s.frames;
          out.far = Math.max(out.far, now.yaw);
          out.drops = Math.max(out.drops, now.droplets);
          if (began && !now.showing) done(out);
          else requestAnimationFrame(look);
        };
        look();
      }),
  );
  expect(seen.far).toBeGreaterThan(5.5);
  expect(seen.presses).toBe(2);
  expect(seen.drops).toBeGreaterThan(100);
  // Each picture is drawn once, also when a part moves in the middle of it.
  expect(seen.twice).toBeLessThan(3);
  await atRest(page);
  const end = await three(page, (s) => s.state());
  expect(end.cap).toBe('free');
  // Facing front again, the cap standing to its right and on the screen.
  expect(Math.abs(end.yaw as number)).toBeLessThan(0.3);
  const [x] = await three(page, (s) => s.where('cap-top'));
  const box = (await live(page).boundingBox())!;
  expect(x).toBeGreaterThan(box.x + box.width / 2);
  expect(x).toBeLessThan(page.viewportSize()!.width);
  await shot(page, 'pull-shown');
  await expect(stage.getByRole('button', { name: /^Keep/ })).toBeEnabled();
});

test('Rip another in the middle of it: the bottle stops there, and the next pack opens', async ({ page, context }) => {
  const user = createUser({ tag: 'live-again' });
  await deposit(user, 1_000);
  await signIn(context, user);
  await giveModels(page, only(aModel('bottle')));
  await page.goto(`/packs/${PACK.slug}`);
  await page.getByRole('button', { name: 'Rip pack' }).click();
  const stage = page.getByRole('dialog', { name: `Opening ${PACK.name}` });
  await skipOpening(stage);
  await expect.poll(() => page.evaluate('window.__three?.state().showing'), { timeout: 30_000 }).toBe(true);
  // While its panel leaves (380 ms), the last quarter of a second before it is gone.
  const after = page.evaluate(
    () =>
      new Promise<number>((done) => {
        const s = (window as unknown as { __three: Hook & { frames: number; canvas: HTMLCanvasElement } }).__three;
        const drawn: [at: number, frames: number][] = [];
        const look = () => {
          const now = performance.now();
          if (!s.canvas.isConnected) return done(s.frames - drawn.find(([at]) => now - at < 250)![1]);
          drawn.push([now, s.frames]);
          requestAnimationFrame(look);
        };
        look();
      }),
  );
  await stage.getByRole('button', { name: /^Rip another, keep this/ }).click();
  expect(await after).toBe(0);
  await skipOpening(stage);
  await expect(live(page)).toBeVisible({ timeout: 30_000 });
  await expect(stage.getByRole('button', { name: /^Sell back \$/ })).toBeEnabled();
});

test('a bottle touched before it is shown off is left to the player', async ({ page, context }) => {
  const user = createUser({ tag: 'live-first' });
  await deposit(user, 1_000);
  await signIn(context, user);
  await giveModels(page, only(aModel('bottle')));
  await page.goto(`/packs/${PACK.slug}`);
  // The moment it is there, before its own timer.
  await page.evaluate(() => {
    const look = () => {
      const s = (window as unknown as { __three?: Hook }).__three;
      if (s) s.act('cap');
      else requestAnimationFrame(look);
    };
    look();
  });
  await page.getByRole('button', { name: 'Rip pack' }).click();
  await skipOpening(page.getByRole('dialog', { name: `Opening ${PACK.name}` }));
  await expect(live(page)).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(700);
  expect(await three(page, (s) => s.state().showing)).toBe(false);
  await atRest(page);
  expect(await three(page, (s) => s.state().cap)).toBe('free');
});

test('sold in the middle of it: the bottle neither turns nor sprays on its way', async ({ page, context }) => {
  const user = createUser({ tag: 'live-sold' });
  await deposit(user, 1_000);
  await signIn(context, user);
  await giveModels(page, only(aModel('bottle')));
  await page.goto(`/packs/${PACK.slug}`);
  await page.getByRole('button', { name: 'Rip pack' }).click();
  const stage = page.getByRole('dialog', { name: `Opening ${PACK.name}` });
  await skipOpening(stage);
  await expect.poll(() => page.evaluate('window.__three?.state().showing'), { timeout: 30_000 }).toBe(true);
  await stage.getByRole('button', { name: /^Sell back \$/ }).click();
  await expect(stage.getByRole('button', { name: /^Rip another ·/ })).toBeVisible();
  const end = await page.evaluate(() => {
    const s = (window as unknown as { __three?: Hook }).__three;
    return s ? s.state().showing : false;
  });
  expect(end).toBe(false);
});

test('sold before the bottle is there: it never comes', async ({ page, context }) => {
  const user = createUser({ tag: 'live-early' });
  await deposit(user, 1_000);
  await signIn(context, user);
  await giveModels(page, only(aModel('bottle')));
  // The 3D code arrives only once it is sold.
  let give = () => {};
  const sold = new Promise<void>((r) => (give = r));
  await page.route(/\/LiveItem[^/]*$/, async (route) => {
    await sold;
    await route.continue();
  });
  await page.goto(`/packs/${PACK.slug}`);
  await page.getByRole('button', { name: 'Rip pack' }).click();
  const stage = page.getByRole('dialog', { name: `Opening ${PACK.name}` });
  await skipOpening(stage);
  await stage.getByRole('button', { name: /^Sell back \$/ }).click();
  await expect(stage.getByRole('button', { name: /^Rip another ·/ })).toBeVisible();
  give();
  await page.waitForTimeout(3_000);
  await expect(page.locator('.live-item')).toHaveCount(0);
});

test('out of sight in the middle of a spray: still two sprays', async ({ page, context }) => {
  const user = createUser({ tag: 'live-away' });
  await deposit(user, 1_000);
  await signIn(context, user);
  await giveModels(page, only(aModel('bottle')));
  await page.goto(`/packs/${PACK.slug}`);
  await page.getByRole('button', { name: 'Rip pack' }).click();
  await skipOpening(page.getByRole('dialog', { name: `Opening ${PACK.name}` }));
  await expect(live(page)).toBeVisible({ timeout: 30_000 });
  const presses = await page.evaluate(
    () =>
      new Promise<number>((done) => {
        const s = (window as unknown as { __three: Hook & { item: { act(id: string, down: boolean): void } } }).__three;
        let presses = 0;
        const act = s.item.act.bind(s.item);
        s.item.act = (id, down) => {
          act(id, down);
          if (id !== 'spray' || !down || ++presses > 1) return;
          setTimeout(() => {
            Object.defineProperty(document, 'hidden', { value: true, configurable: true });
            document.dispatchEvent(new Event('visibilitychange'));
            Object.defineProperty(document, 'hidden', { value: false, configurable: true });
          });
        };
        const look = () => (presses > 0 && !s.state().showing ? done(presses) : requestAnimationFrame(look));
        look();
      }),
  );
  expect(presses).toBe(2);
});

test('the pull turns under a finger; the vault behind it does not take the drag', async ({ page, context }) => {
  const user = createUser({ tag: 'live-turn' });
  await deposit(user, 1_000);
  await signIn(context, user);
  await giveModels(page, only(aModel('bottle')));
  await page.goto(`/packs/${PACK.slug}`);
  await page.getByRole('button', { name: 'Rip pack' }).click();
  await skipOpening(page.getByRole('dialog', { name: `Opening ${PACK.name}` }));
  await expect(live(page)).toBeVisible({ timeout: 30_000 });
  const box = (await live(page).boundingBox())!;
  const [x, y] = [box.x + box.width / 2, box.y + box.height * 0.6];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 60, y, { steps: 6 });
  await page.mouse.up();
  expect(Math.abs((await three(page, (s) => s.state().yaw)) as number)).toBeGreaterThan(0.2);
  // It is theirs from the first touch: nothing turns or opens it after that.
  expect(await three(page, (s) => s.state().showing)).toBe(false);
  await shot(page, 'pull-turned');
});

test('the collection: stills on the shelf, the item itself in its sheet, put away on close', async ({ page, context }) => {
  const user = createUser({ tag: 'live-shelf' });
  await deposit(user, 1_000);
  for (let i = 0; i < 3; i++) await ripPack(user, PACK.slug);
  await signIn(context, user);
  await giveModels(page);
  await page.goto('/collection');
  const first = page.locator('button.shelf-bottle').first();
  await expect(first.locator('canvas').first()).toBeVisible();
  await page.waitForTimeout(900);
  await shot(page, 'collection');
  await expect(page.locator('.live-item')).toHaveCount(0);
  await first.click();
  await expect(live(page)).toBeVisible({ timeout: 30_000 });
  expect(await three(page, (s) => s.opened)).toBe(true);
  await expect(page.getByRole('button', { name: /view in 3d/i })).toHaveCount(0);
  await page.waitForTimeout(1600);
  await atRest(page);
  await shot(page, 'sheet');

  // The keyboard reaches it.
  await live(page).focus();
  await page.keyboard.press('ArrowRight');
  await atRest(page);
  expect((await three(page, (s) => s.state().yaw)) as number).toBeGreaterThan(0.2);

  // A wheel over it scrolls the sheet.
  const scrolls = page.locator('.item-stage');
  const top = (await scrolls.boundingBox())!;
  await page.mouse.move(top.x + top.width / 2, top.y + top.height / 2);
  await page.mouse.wheel(0, 120);
  await expect.poll(async () => (await scrolls.boundingBox())!.y).toBeLessThan(top.y - 20);

  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.locator('.live-item')).toHaveCount(0);
  expect(await page.evaluate(() => '__three' in window)).toBe(false);
});

test('a pack: stills in the list, the open row live, one at a time', async ({ page }) => {
  await giveModels(page);
  await page.goto(`/packs/${PACK.slug}`);
  const rows = page.locator('.pk-pool-list .pk-row');
  await expect(rows.first().locator('canvas').first()).toBeVisible();
  await rows.first().scrollIntoViewIfNeeded();
  await shot(page, 'pack');
  await rows.nth(0).click();
  await expect(live(page)).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1500);
  await shot(page, 'pack-open');
  await rows.nth(1).click();
  await expect(live(page)).toHaveCount(1);
  await expect(page.locator('.live-item canvas')).toHaveCount(1);
});

test('no model: the gift box, in 3D', async ({ page }) => {
  await giveModels(page, () => null);
  await page.goto(`/packs/${PACK.slug}`);
  await page.locator('.pk-pool-list .pk-row').first().click();
  await expect(live(page)).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('.item-stage [data-gift]')).toHaveCount(1);
  await shot(page, 'no-model');
});

test('no WebGL: the still stays', async ({ page }) => {
  await page.addInitScript(() => {
    const real = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
      return /webgl/.test(type) ? null : (real as (...a: unknown[]) => unknown).call(this, type, ...rest);
    } as typeof real;
  });
  await giveModels(page);
  await page.goto(`/packs/${PACK.slug}`);
  await page.locator('.pk-pool-list .pk-row').first().click();
  await expect(page.locator('.item-stage .art-layer canvas').first()).toBeVisible();
  await page.waitForTimeout(1500);
  await expect(live(page)).toHaveCount(0);
  await expect(page.locator('.item-stage .art-layer canvas').first()).toBeVisible();
});

test('a LEGO set (a stand-in: a palette marked as boxed) comes out of a rip in its box', async ({ page, context }) => {
  const id = aModel('palette');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route(/__x00__models/, (r) => r.fulfill({ contentType: 'text/javascript', body: `export default ${JSON.stringify(packModels([{ id, hash: '0', box: true }]))}` }));
  const asked: string[] = [];
  await page.route('**/assets/stills/**', (r) => {
    asked.push(new URL(r.request().url()).pathname);
    return r.fallback({ url: r.request().url().replace('.b.webp', '.webp') });
  });
  const user = createUser({ tag: 'live-lego' });
  await deposit(user, 1_000);
  await signIn(context, user);
  await giveModels(page, only(id));
  await page.goto(`/packs/${PACK.slug}`);
  await page.getByRole('button', { name: 'Rip pack' }).click();
  await expect(page.getByRole('dialog', { name: `Opening ${PACK.name}` }).getByRole('button', { name: /^Sell back \$/ })).toBeVisible();
  expect(asked).toContain(`/assets/stills/${id}.0.b.webp`);
  expect(address(id)).toContain(id);
});

test('a LEGO set: its box out of the rip, swiped away, and the set stands built', async ({ page, context }) => {
  test.skip(!aSet(), 'no LEGO set has passed yet');
  const id = aSet()!;
  const user = createUser({ tag: 'live-set' });
  await deposit(user, 1_000);
  await signIn(context, user);
  await giveModels(page, only(id));
  await page.goto(`/packs/${PACK.slug}`);
  await page.getByRole('button', { name: 'Rip pack' }).click();
  const stage = page.getByRole('dialog', { name: `Opening ${PACK.name}` });
  await skipOpening(stage);
  await expect(live(page)).toBeVisible({ timeout: 30_000 });
  await atRest(page);
  const box = () => three(page, (s) => s.state().box);
  expect(await box()).toBe('closed');
  // The choice is there with the box still shut.
  await expect(stage.getByRole('button', { name: /^Sell back \$/ })).toBeEnabled();
  await expect(stage.getByRole('button', { name: /^Keep/ })).toBeEnabled();
  await shot(page, 'lego-1-box');

  const [l, t, r, b] = await inkBox(page, '.live-item canvas');
  const [x, y] = [(l! + r!) / 2, (t! + b!) / 2];
  const pull = async (dx: number, name?: string, at = y) => {
    await page.mouse.move(x, at);
    await page.mouse.down();
    await page.mouse.move(x + dx, at, { steps: 8 });
    await page.waitForTimeout(250);
    if (name) await shot(page, name);
    await page.mouse.up();
  };
  // A small pull lets it come back.
  await pull(30);
  await atRest(page);
  expect(await box()).toBe('closed');

  // Well above the box a drag turns it, and the box stays.
  const yaw = () => three(page, (s) => s.state().yaw as number);
  const was = await yaw();
  await pull(60, undefined, t! - 70);
  await atRest(page);
  expect(Math.abs((await yaw()) - was)).toBeGreaterThan(0.2);
  expect(await box()).toBe('closed');

  // Just above it is still the box: that is where a first swipe often starts.
  const [, top] = await inkBox(page, '.live-item canvas');
  await pull(150, 'lego-2-swipe', top! - 25);
  await expect.poll(box).toBe('building');
  await page.waitForTimeout(150);
  await shot(page, 'lego-3-building');
  await expect.poll(box, { timeout: 10_000 }).toBe('opened');
  await atRest(page);
  await page.waitForTimeout(400);
  await shot(page, 'lego-4-built');
  await stage.getByRole('button', { name: /^Keep/ }).click();
  await expect(stage.getByText('In your collection')).toBeVisible();

  // From the collection it is already built.
  await page.goto('/collection');
  await page.locator('button.shelf-bottle').first().click();
  await expect(live(page)).toBeVisible({ timeout: 30_000 });
  expect(await box()).toBe('opened');
  await atRest(page);
  await page.waitForTimeout(900);
  await shot(page, 'lego-5-collection');
});

test('What could be inside opens the tapped product in 3D and returns to the carousel', async ({ page }) => {
  const models = new Set(['card holder', 'folding wallet', 'money clip'].map(aModel));
  await giveModels(page, (item) => {
    const id = byName(item);
    return id && models.has(id) ? id : null;
  });
  await page.goto('/packs/wallets-jack');
  const cards = page.locator('.pk-inside-card button');
  for (const index of [0, 1, 2]) {
    const card = cards.nth(index);
    await expect(card).toBeVisible();
    const title = (await card.getAttribute('aria-label'))!.slice(5, -6);
    await card.click();
    const preview = page.getByRole('dialog', { name: title, exact: true });
    await expect(preview.getByRole('heading', { name: title, exact: true })).toBeVisible();
    await expect(preview.getByRole('application')).toHaveAccessibleName(`${title} in 3D. Arrow keys turn it, plus and minus zoom, Tab for its parts.`);
    await expect(preview.locator('.live-item[data-ready] canvas')).toBeVisible({ timeout: 30_000 });
    await preview.getByRole('button', { name: 'Done' }).click();
    await expect(preview).toBeHidden();
  }
});
