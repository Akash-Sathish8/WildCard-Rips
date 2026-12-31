/**
 * Every gaming product with a 3D model shows it where a player opens the product: the open row of its
 * pack. Real seed, real API, nothing about the items made up; the category is on for this player only.
 * Local, with a graphics chip: pnpm --filter @rip/web gaming:test (SHOTS=<folder> keeps the pictures).
 */
import { expect, test, type Page } from '@playwright/test';
import type { PackDetail, PackSummary } from '../src/api/types';
import { itemLabel } from '../src/lib/itemLabel';
import { apiCall, createUser, signIn, type TestUser } from './support/backend';
import { gamingModels, gamingWaiting, jointsOf, showGaming } from './support/gaming';

const SHOTS = process.env.SHOTS;
test.skip(process.env.GAMING_PREVIEW !== '1', 'on a machine with a graphics chip: pnpm --filter @rip/web gaming:test');
test.use({ launchOptions: async ({ browserName }, use) => use(browserName === 'chromium' ? { args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] } : {}) });

interface Hook {
  state(): { idle: boolean; item: string; yaw: number; pitch: number; travel: number[] };
  draw(): void;
  canvas: HTMLCanvasElement;
}
const three = <T>(page: Page, fn: (s: Hook) => T) => page.evaluate(`(${fn})(window.__three)`) as Promise<T>;
const atRest = (page: Page) => expect.poll(() => three(page, (s) => s.state().idle), { timeout: 30_000 }).toBe(true);

/** What the canvas holds: how much of it is drawn on, and how many different colours. */
const drawn = (page: Page) =>
  page.evaluate(() => {
    const { __three: s } = window as unknown as { __three: Hook };
    s.draw();
    const c = Object.assign(document.createElement('canvas'), { width: 200, height: 200 });
    const g = c.getContext('2d')!;
    g.drawImage(s.canvas, 0, 0, 200, 200);
    const d = g.getImageData(0, 0, 200, 200).data;
    let ink = 0;
    const colours = new Set<number>();
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3]! < 200) continue;
      ink++;
      colours.add(((d[i]! >> 3) << 10) | ((d[i + 1]! >> 3) << 5) | (d[i + 2]! >> 3));
    }
    return { ink: ink / 40_000, colours: colours.size };
  });

let user: TestUser;
/** Model → the pack that holds it, and the title of its row. */
const where = new Map<string, { slug: string; title: string }>();
const slugs: string[] = [];
const idOf = (url: string | null | undefined) => url?.split('/').pop()?.split('.')[0] ?? '';

test.beforeAll(async () => {
  user = createUser({ tag: 'gaming' });
  showGaming(user);
  const { packs } = await apiCall<{ packs: PackSummary[] }>(user, 'GET', '/packs?category=gaming');
  for (const { id, slug } of packs) {
    slugs.push(slug);
    const pack = await apiCall<PackDetail>(user, 'GET', `/packs/${id}`);
    for (const { item } of pack.odds) if (!where.has(idOf(item.imageUrl))) where.set(idOf(item.imageUrl), { slug, title: itemLabel(item) });
  }
});

/** Everything that went wrong on the page, and every photo it asked for. */
function watch(page: Page) {
  const wrong: string[] = [];
  page.on('pageerror', (e) => wrong.push(`error: ${e.message}`));
  page.on('console', (m) => (m.type() === 'error' || (m.type() === 'warning' && /three|webgl|shader/i.test(m.text()))) && wrong.push(`console: ${m.text()} ${m.location().url}`));
  page.on('request', (r) => /img\.ripwildcard|dev-img/.test(r.url()) && wrong.push(`photo: ${r.url()}`));
  return wrong;
}

/** Opens the product's row in its pack and waits for its own model to be there. */
async function open(page: Page, id: string) {
  const at = where.get(id);
  expect(at, `${id} is in a gaming pack`).toBeDefined();
  await page.goto(`/packs/${at!.slug}`);
  await page.getByRole('searchbox', { name: 'Search products and brands' }).fill(at!.title);
  const rows = page.locator('.pk-pool-list .pk-row').filter({ has: page.locator('.pk-row-title') });
  await expect(rows.first()).toBeVisible();
  const n = await rows.count();
  // Two editions can share a title: the one whose model is asked for is the one.
  for (let i = 0; i < n; i++) {
    const asked = page.waitForRequest((r) => /\/three-items\/g-[\w-]+\.json$/.test(r.url()), { timeout: 15_000 });
    await rows.nth(i).click();
    if ((await asked).url().endsWith(`/${id}.json`)) return;
    await rows.nth(i).click();
  }
  throw new Error(`no row of ${at!.slug} asks for ${id}`);
}
const ready = (page: Page) => expect(page.locator('.pk-product .live-item[data-ready] canvas')).toBeVisible({ timeout: 30_000 });
const stage = (page: Page) => page.locator('.pk-product-stage');
const shot = async (page: Page, name: string) => {
  if (SHOTS) await stage(page).screenshot({ path: `${SHOTS}/${test.info().project.name.replace('chromium-', '')}/${name}.png` });
};

test('every product with a model is in a pack, and only this player sees them', async () => {
  expect(gamingModels.filter(({ id }) => !where.has(id))).toEqual([]);
  expect(gamingWaiting.filter((id) => !where.has(id))).toEqual([]);
  const other = createUser({ tag: 'no-gaming' });
  const { packs } = await apiCall<{ packs: PackSummary[] }>(other, 'GET', '/packs');
  expect(packs.filter((p) => p.categoryId === 'gaming')).toEqual([]);
});

for (const { id, title } of gamingModels)
  test(`${id} shows its model`, async ({ page, context }) => {
    const wrong = watch(page);
    await signIn(context, user);
    await open(page, id);
    await ready(page);
    expect(await three(page, (s) => s.state().item)).toBe(title);
    // The still has made way, and there is no plain tile.
    await expect(stage(page).locator('.art-none')).toHaveCount(0);
    await expect(stage(page).locator('.art-layer canvas').first()).toBeHidden();
    // Once the part that moves has stirred.
    await page.waitForTimeout(1000);
    await atRest(page);
    const { ink, colours } = await drawn(page);
    expect.soft(ink, 'share of the canvas drawn on').toBeGreaterThan(0.02);
    // A flat black mouse pad has four; a blank or broken picture has none or one.
    expect.soft(colours, 'different colours').toBeGreaterThan(2);
    await stage(page).scrollIntoViewIfNeeded();
    await shot(page, id);
    expect(wrong).toEqual([]);
  });

/** A spread of what is in the packs. */
const some = <T>(list: T[], n: number) => list.filter((_, i) => i % Math.max(1, Math.ceil(list.length / n)) === 0);
const TURNED = some(gamingModels.map((m) => m.id), 14);
for (const id of TURNED)
  test(`${id} turns under a finger`, async ({ page, context }) => {
    const wrong = watch(page);
    await signIn(context, user);
    await open(page, id);
    await ready(page);
    await page.waitForTimeout(1000);
    await atRest(page);
    await stage(page).scrollIntoViewIfNeeded();
    const was = await three(page, (s) => s.state().yaw);
    const b = (await page.locator('.live-item').boundingBox())!;
    // Beside the item: a finger on a moving part moves the part.
    const [x, y] = [b.x + 12, b.y + b.height * 0.5];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 150, y, { steps: 12 });
    await page.waitForTimeout(150);
    await page.mouse.up();
    await atRest(page);
    expect(Math.abs((await three(page, (s) => s.state().yaw)) - was)).toBeGreaterThan(0.4);
    expect((await drawn(page)).ink).toBeGreaterThan(0.02);
    await shot(page, `${id}~turned`);
    expect(wrong).toEqual([]);
  });

/** Lids, sticks, doors: products with a part that stays where it is put. */
for (const id of some(gamingModels.map((m) => m.id).filter((id) => jointsOf(id).some((j) => !j.press)), 14))
  test(`${id}: its parts move, and go back`, async ({ page, context }) => {
    const wrong = watch(page);
    await signIn(context, user);
    await open(page, id);
    await ready(page);
    await page.waitForTimeout(1000);
    await atRest(page);
    await stage(page).scrollIntoViewIfNeeded();
    const joints = jointsOf(id).filter((j) => !j.press);
    expect(joints.length).toBeGreaterThan(0);
    const buttons = page.locator('.pk-product .stage-keys button');
    await expect(buttons).toHaveText(joints.map((j) => j.label));
    for (const [goal, name] of [[1, 'open'], [0, 'shut']] as const) {
      for (let i = 0; i < joints.length; i++) {
        await buttons.nth(i).focus();
        await page.keyboard.press('Enter');
      }
      await expect.poll(() => three(page, (s) => s.state().travel), { timeout: 15_000 }).toEqual(jointsOf(id).map((j) => (j.press ? 0 : goal)));
      await atRest(page);
      // The key's button is seen only while it has the focus.
      await page.locator('.live-item').focus();
      await shot(page, `${id}~${name}`);
    }
    expect(wrong).toEqual([]);
  });

test('a product still waiting for its model is a plain tile with its name', async ({ page, context }) => {
  test.skip(!gamingWaiting.length, 'every product has its model');
  const wrong = watch(page);
  await signIn(context, user);
  const at = where.get(gamingWaiting[0]!)!;
  await page.goto(`/packs/${at.slug}`);
  await page.getByRole('searchbox', { name: 'Search products and brands' }).fill(at.title);
  await page.locator('.pk-pool-list .pk-row').first().click();
  await expect(stage(page).locator('.art-none')).not.toBeEmpty();
  await expect(page.locator('.live-item')).toHaveCount(0);
  await shot(page, '_waiting');
  expect(wrong).toEqual([]);
});

test('the pack’s own page: the row of what could be inside opens in 3D', async ({ page, context }) => {
  const wrong = watch(page);
  const families: string[] = [];
  page.on('request', (r) => /generators\/\w+\.ts|generators\/(index|dressed)/.test(r.url()) && families.push(r.url().split('/generators/')[1]!));
  await signIn(context, user);
  for (const slug of slugs) {
    await page.goto(`/packs/${slug}`);
    const cards = page.locator('.pk-inside-card');
    await expect(cards.first()).toBeVisible();
    await expect(page.locator('.pk-inside-card .art-none')).toHaveCount(0);
    // The category's own shapes come ahead of the tap, not another's.
    await expect.poll(() => families.some((f) => f.startsWith('gaming.ts')), { timeout: 15_000 }).toBe(true);
    expect(families.filter((f) => /^dressed/.test(f))).toEqual([]);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${test.info().project.name.replace('chromium-', '')}/_${slug}.png` });
    await cards.first().getByRole('button').click();
    await expect(page.locator('.pk-preview-body .live-item[data-ready] canvas')).toBeVisible({ timeout: 30_000 });
    await page.getByRole('button', { name: 'Done' }).click();
  }
  expect(wrong).toEqual([]);
});
