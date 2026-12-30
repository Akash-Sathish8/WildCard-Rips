/**
 * The shelf's first packs inside the page itself (scripts/early-boxes.mjs, index.html, public/early.js), on
 * the site as it is built: up without the app, exactly where the app then puts them, with an intro that
 * plays once a visit, smoothly (the app draws nothing meanwhile), and ends at a tap.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { API_URL } from './env';
import { createUser, signIn } from './support/backend';
import { serveBuilt, type BuiltSite } from './support/built';

let site: BuiltSite;
test.describe.configure({ mode: 'default' });
test.skip(({ viewport }) => (viewport?.width ?? 0) > 600, 'sets its own sizes');
test.beforeAll(async ({ browserName }, info) => {
  if ((info.project.use.viewport?.width ?? 0) > 600) return;
  const boxes = info.outputPath('early-boxes.json');
  writeFileSync(boxes, '');
  const drawn = spawnSync('node', ['scripts/early-boxes.mjs', '--api', API_URL, '--out', boxes, '--no-photos'], { encoding: 'utf8' });
  if (drawn.status !== 0) throw new Error(`${drawn.stdout}${drawn.stderr}`);
  site = await serveBuilt(`instant-${browserName}`, boxes);
});
test.afterAll(() => site?.close());

const root = (page: Page, name: string) => page.evaluate((n) => document.documentElement.getAttribute(n), name);
/** Holds the app back until the returned function is called: its script, and (Safari takes that from its memory, unasked) who is signed in. */
async function holdApp(page: Page): Promise<() => void> {
  let release = () => {};
  const held = new Promise<void>((done) => (release = done));
  for (const what of [/\/assets\/index-[^/]*\.js/, /\/me$/])
    await page.route(what, async (route) => {
      await held;
      await route.continue();
    });
  return release;
}
/** Every box: its middle, its width as drawn, how clear it is. */
const boxes = (page: Page, selector: string) =>
  page.locator(selector).evaluateAll((all) =>
    all.slice(0, 3).map((el) => {
      let o = 1;
      for (let n: Element | null = el; n; n = n.parentElement) o *= Number(getComputedStyle(n).opacity);
      const r = el.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, o };
    }),
  );

const SIZES = [[390, 844], [390, 664], [360, 640], [320, 568], [430, 932], [768, 1024], [1024, 768], [1280, 800], [1920, 1080]] as const;
for (const signedIn of [false, true]) {
  test(`the packs are where the page then puts them, ${signedIn ? 'signed in' : 'signed out'}`, async ({ page, context }) => {
    test.setTimeout(180_000);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    if (signedIn) {
      await signIn(context, createUser({ tag: 'instant' }));
      // Once, so that the next first screen knows.
      await page.goto(site.url);
      await expect(page.getByLabel(/^Balance \$/).first()).toBeVisible();
    }
    for (const [width, height] of SIZES) {
      await page.setViewportSize({ width, height });
      const release = await holdApp(page);
      await page.goto(site.url, { waitUntil: 'commit' });
      await expect(page.locator('.early-box').first()).toBeVisible();
      const early = await boxes(page, '.early-box');
      const name = (await page.locator('.early-boxes h3').boundingBox())!;
      release();
      await expect(page.locator('.pk-info-name')).toBeVisible();
      await expect(page.locator('#early')).toBeHidden();
      const real = await boxes(page, '.pk-carousel .pk-box');
      const at = `${width}x${height}`;
      real.forEach((r, i) => {
        // Off the screen, or not showing: anywhere will do.
        if (r.o < 0.05 || r.x - r.w / 2 > width) return;
        for (const k of ['x', 'y', 'w'] as const) expect.soft(Math.abs(r[k] - early[i]![k]), `${at}, box ${i + 1}: ${k}, ${early[i]![k]} then ${r[k]}`).toBeLessThanOrEqual(2);
        expect.soft(Math.abs(r.o - early[i]!.o), `${at}, box ${i + 1}: how clear`).toBeLessThanOrEqual(0.05);
      });
      const real2 = (await page.locator('.pk-info-name').boundingBox())!;
      expect.soft(Math.abs(real2.y - name.y), `${at}: the name`).toBeLessThanOrEqual(3);
      await page.unrouteAll({ behavior: 'ignoreErrors' });
    }
  });
}

test('are up with no script of the app in, and the live price joins them', async ({ page }) => {
  const release = await holdApp(page);
  await page.goto(site.url, { waitUntil: 'commit' });
  await expect(page.locator('.early-box img').first()).toBeVisible();
  await expect(page.locator('#early [data-fill="first-price"]')).toHaveText(/^\$\d/);
  // Nothing in the page itself says a price: it would be yesterday's.
  const html = await (await page.request.get(site.url)).text();
  expect(html.slice(html.indexOf('<body'))).not.toMatch(/\$\d/);
  release();
  await expect(page.getByRole('button', { name: /^View pack, / })).toBeVisible();
});

test('the intro plays once a visit, and leaves nothing', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { began: string[] };
    w.began = [];
    document.addEventListener('animationstart', (e) => w.began.push(e.animationName));
  });
  const began = () => page.evaluate(() => (window as unknown as { began: string[] }).began.filter((n) => n === 'intro-drop').length);
  await page.goto(site.url);
  await expect.poll(() => root(page, 'data-intro')).toBeNull();
  // Once, not again when the page took over.
  expect(await began()).toBe(1);
  await expect(page.locator('#early')).toBeHidden();
  for (const a of ['data-early', 'data-intro', 'data-boxes', 'data-early-tap']) expect(await root(page, a), a).toBeNull();
  await expect.poll(async () => (await boxes(page, '.pk-carousel .pk-box'))[0]!.o).toBeGreaterThan(0.95);
  await page.reload();
  await expect(page.getByRole('button', { name: /^View pack, / })).toBeVisible();
  expect(await began()).toBe(0);
});

/** Slow enough to be caught in the act. */
const slowly = (page: Page) =>
  page.addInitScript(() => document.addEventListener('DOMContentLoaded', () => document.head.insertAdjacentHTML('beforeend', '<style>[data-intro] .early-boxes *, [data-intro] .early-boxes *::after { animation-duration: 60s !important; animation-delay: 0s !important; }</style>')));

test('nothing is built while the packs fall, and the page is there right after', async ({ page }) => {
  // Everything the page got while the intro played, but for the empty first screen's own two notes.
  await page.addInitScript(() => {
    const w = window as unknown as { during: number };
    w.during = 0;
    const look = () => {
      if (document.documentElement?.dataset.intro !== undefined) w.during = Math.max(w.during, document.querySelectorAll('#root *').length);
      requestAnimationFrame(look);
    };
    look();
  });
  await page.goto(site.url);
  await expect(page.getByRole('button', { name: /^View pack, / })).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { during: number }).during)).toBeLessThanOrEqual(4);
});

test('an intro that never ends holds the page up for no more than a second', async ({ page }) => {
  await slowly(page);
  await page.goto(site.url, { waitUntil: 'commit' });
  await expect(page.getByRole('button', { name: /^View pack, / })).toBeVisible({ timeout: 5_000 });
  expect(await root(page, 'data-intro')).toBeNull();
});

test('a tap during the intro ends it, and opens the pack it was on', async ({ page }) => {
  await slowly(page);
  const release = await holdApp(page);
  await page.goto(site.url, { waitUntil: 'commit' });
  const box = page.locator('.early-box').first();
  await expect(box).toBeAttached();
  const slug = await box.getAttribute('data-slug');
  expect(await root(page, 'data-intro')).toBe('');
  await box.dispatchEvent('pointerdown');
  expect(await root(page, 'data-intro')).toBeNull();
  await box.click({ force: true });
  release();
  await expect(page).toHaveURL(new RegExp(`/packs/${slug}$`));
});

test('a pack tapped before the app is in opens as soon as it is', async ({ page }) => {
  const release = await holdApp(page);
  await page.goto(site.url, { waitUntil: 'commit' });
  const box = page.locator('.early-box').first();
  const slug = await box.getAttribute('data-slug');
  // Landed: a moving pack is the player's to hit.
  await expect.poll(() => root(page, 'data-intro')).toBeNull();
  await box.click({ force: true });
  expect(await root(page, 'data-early-tap')).toBe(slug);
  release();
  await expect(page).toHaveURL(new RegExp(`/packs/${slug}$`));
  await expect(page.locator('.pk-pool-list')).toBeVisible();
  // Back is the shelf, and it stays there.
  await page.goBack();
  await expect(page.getByRole('button', { name: /^View pack, / })).toBeVisible();
  await expect(page).toHaveURL(/\/packs$/);
});

test('with Reduce Motion the packs are just there', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const release = await holdApp(page);
  await page.goto(site.url, { waitUntil: 'commit' });
  await expect(page.locator('.early-box').first()).toBeVisible();
  expect(await root(page, 'data-intro')).toBeNull();
  release();
  await expect(page.getByRole('button', { name: /^View pack, / })).toBeVisible();
});

test('a pack that has changed since the build is never left up', async ({ page }) => {
  await page.route(/\/packs$/, async (route) => {
    if (route.request().resourceType() === 'document') return route.continue();
    const res = await route.fetch();
    const body = (await res.json()) as { packs: { name: string }[] };
    body.packs.forEach((p) => (p.name = `New ${p.name}`));
    await route.fulfill({ response: res, json: body });
  });
  const release = await holdApp(page);
  await page.goto(site.url, { waitUntil: 'commit' });
  await expect.poll(() => root(page, 'data-boxes')).toBeNull();
  await expect(page.locator('.early-boxes')).toBeHidden();
  await expect(page.locator('#early [data-fill="first-name"]')).toHaveText(/^New /);
  release();
  await expect(page.locator('.pk-info-name')).toHaveText(/^New /);
});

test('another shelf, picked or linked to, never shows these packs first', async ({ page }) => {
  const release = await holdApp(page);
  await page.goto(`${site.url}/?shelf=fragrances:her`, { waitUntil: 'commit' });
  await expect.poll(() => root(page, 'data-early')).toBe('shelf');
  expect(await root(page, 'data-boxes')).toBeNull();
  release();
  await expect(page.getByRole('button', { name: /^View pack, / })).toBeVisible();
  // It is remembered: the shelf's own address opens on it too, the bare domain from the start.
  await page.goto(`${site.url}/packs`, { waitUntil: 'commit' });
  await expect.poll(() => root(page, 'data-early')).toBe('shelf');
  expect(await root(page, 'data-boxes')).toBeNull();
});

test('weigh little', () => {
  const html = readFileSync(`test-results/built-instant-${test.info().project.name.split('-')[0]}/index.html`, 'utf8');
  const kb = (/<div class="early-boxes">[\s\S]*?<\/div>/.exec(html)?.[0].length ?? 0) / 1024;
  expect(kb).toBeGreaterThan(5);
  expect(kb).toBeLessThanOrEqual(50);
});
