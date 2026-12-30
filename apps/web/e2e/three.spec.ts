/**
 * The 3D preview, /3d (src/art/three), by touch alone: anywhere turns the view to any angle, a
 * moving part moves under the finger, and nothing is drawn at rest. Reads window.__three.
 */
import { expect, test, type Page } from '@playwright/test';
import { aModel } from './support/models';
import { passedItems } from '../scripts/three-items.mjs';

interface State {
  [key: string]: any; // eslint-disable-line @typescript-eslint/no-explicit-any -- what each item reports is its own
}
type Spot = [number, number];
interface Hook {
  state(): State;
  where(part: string): Spot;
  face(yaw: number, pitch: number): void;
}
const state = (page: Page) => page.evaluate(() => (window as unknown as { __three: Hook }).__three.state());
const where = (page: Page, part: string) => page.evaluate((p) => (window as unknown as { __three: Hook }).__three.where(p), part);
const tab = (page: Page, name: string) => page.getByRole('group', { name: 'Item', exact: true }).getByRole('button', { name });
const atRest = (page: Page) => expect.poll(async () => (await state(page)).idle, { timeout: 30_000 }).toBe(true);
const becomes = (page: Page, key: string, value: unknown) => expect.poll(async () => (await state(page))[key], { timeout: 30_000 }).toBe(value);

async function face(page: Page, yaw: number, pitch = 0.12) {
  await page.evaluate(([y, p]) => (window as unknown as { __three: Hook }).__three.face(y!, p!), [yaw, pitch]);
  await atRest(page);
}

async function open(page: Page, item: 'Bottle' | 'Wallet' | 'Bag') {
  await page.goto('/3d');
  await tab(page, item).click();
  await becomes(page, 'item', item.toLowerCase());
  // The part has stirred once and lies still again.
  await page.waitForTimeout(1500);
  await atRest(page);
  await face(page, 0);
}

async function drag(page: Page, from: Spot, by: Spot, hold = 0) {
  await page.mouse.move(...from);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) {
    await page.mouse.move(from[0] + (by[0] * i) / 12, from[1] + (by[1] * i) / 12);
    await page.waitForTimeout(8);
  }
  if (hold) await page.waitForTimeout(hold);
  await page.mouse.up();
}

/** A quick swipe, quick however slowly this machine draws: moves 8 ms apart with no picture in between. */
const swipe = (page: Page, from: Spot, by: Spot) =>
  page.evaluate(
    ([from, by]) => {
      const canvas = document.querySelector('.three-canvas')!;
      const real = canvas.setPointerCapture;
      canvas.setPointerCapture = () => {};
      const send = (type: string, k: number) => canvas.dispatchEvent(new PointerEvent(type, { pointerId: 9, pointerType: 'touch', clientX: from![0]! + by![0]! * k, clientY: from![1]! + by![1]! * k }));
      send('pointerdown', 0);
      for (let i = 1; i <= 6; i++) {
        const t = performance.now();
        while (performance.now() - t < 8);
        send('pointermove', i / 6);
      }
      send('pointerup', 1);
      canvas.setPointerCapture = real;
    },
    [from, by],
  );

/** A spot on the canvas with nothing under it. */
const empty = async (page: Page): Promise<Spot> => {
  const b = (await page.getByRole('application').boundingBox())!;
  return [b.x + 24, b.y + b.height * 0.5];
};

test('replacing the 3D stage releases its renderer', async ({ page }) => {
  // The hand-built bottle needs no downloaded stills. Changing motion replaces the stage in place.
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  type Preview = { __three: { renderer: object; frames: number } };
  await page.goto('/3d');
  await page.waitForFunction(() => (window as unknown as Preview).__three?.frames > 0);
  const old = await page.evaluateHandle(() => new WeakRef((window as unknown as Preview).__three.renderer));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect.poll(async () => {
    await page.requestGC();
    return old.evaluate((ref) => ref.deref() === undefined);
  }).toBe(true);
  await becomes(page, 'item', 'bottle');
});

test('a drag turns the view to any angle, it keeps turning, then nothing is drawn at rest', async ({ page }) => {
  await open(page, 'Bottle');
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
  // No buttons for what a finger does.
  await expect(page.getByRole('button', { name: /toss|stand/i })).toHaveCount(0);
  const from = await empty(page);
  await swipe(page, from, [90, 0]);
  const let_go = await state(page);
  expect(let_go.yaw).toBeGreaterThan(0.3);
  await expect.poll(async () => (await state(page)).yaw).toBeGreaterThan(let_go.yaw + 0.1);
  await atRest(page);

  // From above, from below, and a soft stop at each end.
  for (const [dy, end] of [[1, 1.5], [-1, -1.3]] as const) {
    for (let i = 0; i < 4; i++) await swipe(page, from, [0, dy * 220]);
    await atRest(page);
    const { pitch } = await state(page);
    expect(Math.abs(pitch - end)).toBeLessThan(0.12);
  }
  const { frames } = await state(page);
  await page.waitForTimeout(500);
  expect((await state(page)).frames).toBe(frames);
});

test('the bottle: pull the cap, spray, put it back', async ({ page }) => {
  await open(page, 'Bottle');
  // Turning works from the glass too.
  await drag(page, await where(page, 'glass'), [40, 0]);
  await atRest(page);
  expect((await state(page)).yaw).not.toBe(0);
  expect((await state(page)).cap).toBe('on');
  await face(page, 0);

  const { hint } = await state(page);
  expect(hint).toBe('Pull the cap');
  await drag(page, await where(page, 'cap'), [75, -90], 250);
  await becomes(page, 'cap', 'free');
  await atRest(page);
  let s = await state(page);
  expect(s.yaw).toBe(0);
  // On the floor, beside the bottle.
  expect(s.capPosition[1]).toBeLessThan(0.25);
  expect(Math.hypot(s.capPosition[0], s.capPosition[2])).toBeGreaterThan(0.3);
  expect(s.capPosition[1]).toBeGreaterThan(0.1);

  // Hold: it sprays on. A finger 15 px off still finds the nozzle.
  const [nx, ny] = await where(page, 'nozzle');
  await page.mouse.move(nx - 12, ny - 9);
  await page.mouse.down();
  await expect.poll(async () => (await state(page)).droplets, { timeout: 30_000 }).toBeGreaterThan(90);
  s = await state(page);
  expect(s.nozzle).toBeGreaterThan(0.02);
  await page.mouse.up();
  await becomes(page, 'droplets', 0);
  await atRest(page);
  s = await state(page);
  expect(s.clear).toBeLessThan(3);
  expect(s.nozzle).toBeLessThan(0.002);
  expect(s.fill).toBeLessThan(0.9);
  expect(s.hint).toBe('');

  // A tap is a short puff, from above as well.
  await face(page, 0.8, 0.9);
  await page.mouse.click(...(await where(page, 'nozzle')));
  await expect.poll(async () => (await state(page)).droplets).toBeGreaterThan(0);
  await atRest(page);

  // A tap puts the cap back, and takes it off again.
  await face(page, 0);
  await page.mouse.click(...(await where(page, 'cap')));
  await becomes(page, 'cap', 'on');
  await atRest(page);
  await page.mouse.click(...(await where(page, 'nozzle')));
  expect((await state(page)).droplets).toBe(0);
  await becomes(page, 'cap', 'free');
  await atRest(page);

  // Carried back by hand.
  const c = await where(page, 'cap');
  const n = await where(page, 'nozzle');
  await drag(page, c, [n[0] - c[0], n[1] - c[1] - 10], 500);
  await becomes(page, 'cap', 'on');
});

test('the wallet follows the finger and settles open or shut', async ({ page }) => {
  await open(page, 'Wallet');
  const edge = await where(page, 'cover-edge');
  const spine = await where(page, 'cover');
  const w = edge[0] - spine[0];
  // Part of the way, held: it is where the finger is. Let go near shut: it shuts.
  await page.mouse.move(...edge);
  await page.mouse.down();
  await page.mouse.move(edge[0] - w * 0.1, edge[1], { steps: 4 });
  await page.mouse.move(edge[0] - w * 0.2, edge[1], { steps: 4 });
  await expect.poll(async () => (await state(page)).hinge).toBeGreaterThan(0.3);
  expect((await state(page)).hinge).toBeLessThan(1.2);
  await page.waitForTimeout(400);
  await page.mouse.up();
  await atRest(page);
  let s = await state(page);
  expect(s.yaw).toBe(0);
  if (s.open) {
    await page.mouse.click(...(await where(page, 'cover')));
    await atRest(page);
  }
  expect((await state(page)).hinge).toBeLessThan(0.05);

  await drag(page, edge, [-w * 1.4, 0], 200);
  await atRest(page);
  s = await state(page);
  expect(s.open).toBe(true);
  expect(s.hinge).toBeGreaterThan(2.5);
  expect(s.hinge).toBeLessThanOrEqual(s.hingeMax);

  // Back over by its edge, then a tap.
  const far = await where(page, 'cover-edge');
  const near = await where(page, 'cover');
  await drag(page, far, [Math.abs(near[0] - far[0]) * 3.2, 0], 200);
  await atRest(page);
  expect((await state(page)).open).toBe(false);
  await page.mouse.click(...(await where(page, 'cover')));
  await atRest(page);
  expect((await state(page)).open).toBe(true);
});

test('the bag: its mouth opens and shuts, handle and knot pull and swing back', async ({ page }) => {
  await open(page, 'Bag');
  const rim = await where(page, 'mouth');
  await drag(page, rim, [0, 110], 200);
  await atRest(page);
  let s = await state(page);
  expect(s.open).toBe(true);
  expect(s.mouth).toBeGreaterThan(0.95);
  // The view rises to look inside.
  expect(s.pitch).toBeGreaterThan(0.6);
  await page.mouse.click(...(await where(page, 'bag')));
  await atRest(page);
  s = await state(page);
  expect(s.open).toBe(false);
  expect(s.mouth).toBeLessThan(0.03);

  await face(page, 0, 0.3);
  const h = await where(page, 'handle-top');
  await page.mouse.move(...h);
  await page.mouse.down();
  await page.mouse.move(h[0], h[1] + 15, { steps: 4 });
  await page.mouse.move(h[0], h[1] + 35, { steps: 6 });
  await expect.poll(async () => Math.abs((await state(page)).handle)).toBeGreaterThan(0.3);
  await page.mouse.up();
  await atRest(page);
  s = await state(page);
  expect(Math.abs(s.handle)).toBeLessThan(0.05);

  await face(page, 0);
  const rest = (await state(page)).knot[1];
  const k = await where(page, 'knot');
  await page.mouse.move(...k);
  await page.mouse.down();
  await page.mouse.move(k[0], k[1] - 20, { steps: 4 });
  await page.mouse.move(k[0], k[1] - 45, { steps: 6 });
  await expect.poll(async () => (await state(page)).knot[1]).toBeGreaterThan(rest + 0.1);
  await page.mouse.up();
  await atRest(page);
  s = await state(page);
  expect(Math.abs(s.knot[1] - rest)).toBeLessThan(0.08);
  expect(s.strapStretch).toBeLessThan(0.1);
  expect(s.yaw).toBe(0);
});

test('works from the keyboard, and the name never touches the item', async ({ page }) => {
  await open(page, 'Bottle');
  const name = (await page.getByRole('heading').boundingBox())!;
  const top = await page.evaluate(() => (window as unknown as { __three: { where(p: string): Spot } }).__three.where('cap-top'));
  expect(top[1]).toBeGreaterThan(name.y + name.height + 4);
  await page.getByRole('application').focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('+');
  await atRest(page);
  const s = await state(page);
  expect(s.yaw).toBeGreaterThan(0.2);
  expect(s.pitch).toBeGreaterThan(0.2);
  expect(s.zoom).toBeGreaterThan(1);
  const cap = page.getByRole('button', { name: 'Cap off' });
  await cap.focus();
  await page.keyboard.press('Enter');
  await becomes(page, 'cap', 'free');
  await atRest(page);
  await page.getByRole('button', { name: 'Spray' }).focus();
  await page.keyboard.down(' ');
  await expect.poll(async () => (await state(page)).droplets).toBeGreaterThan(20);
  await page.keyboard.up(' ');
  await atRest(page);
});

test('Reduce Motion: it turns only by hand and sprays one soft puff', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page, 'Bottle');
  await swipe(page, await empty(page), [80, 40]);
  await atRest(page);
  const { yaw } = await state(page);
  await page.waitForTimeout(200);
  expect((await state(page)).yaw).toBe(yaw);
  await page.mouse.click(...(await where(page, 'cap')));
  await becomes(page, 'cap', 'free');
  await page.mouse.move(...(await where(page, 'nozzle')));
  await page.mouse.down();
  await expect.poll(async () => (await state(page)).droplets).toBeGreaterThan(5);
  // Still held, and it is over.
  await becomes(page, 'droplets', 0);
  await page.mouse.up();
});

test('no WebGL: the still, or a line of text', async ({ page }) => {
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null;
  });
  await page.goto('/3d');
  await expect(page.getByRole('img', { name: 'Dior Sauvage' })).toHaveAttribute('src', /dior-sauvage-edt-100/);
  await tab(page, 'Bag').click();
  await expect(page.getByText('3D needs a newer browser.')).toBeVisible();
});

/** Catalog items: one that passed from each generator. */
test.describe('catalog items', () => {
  const passes = passedItems();
  const load = async (page: Page, kind: string) => {
    const item = passes.find((p) => p.id === aModel(kind))!;
    await page.goto(`/3d?item=${item.id}`);
    await expect(page.getByRole('heading', { name: item.title })).toBeVisible();
    await page.waitForTimeout(1500);
    await atRest(page);
    await face(page, 0);
    return item;
  };

  for (const kind of ['bottle', 'round bottle'])
    test(`a ${kind} opens and sprays`, async ({ page }) => {
      await load(page, kind);
      if ((await state(page)).cap === 'on') {
        await page.mouse.click(...(await where(page, 'cap')));
        await becomes(page, 'cap', 'free');
        await atRest(page);
      }
      await page.mouse.move(...(await where(page, 'nozzle')));
      await page.mouse.down();
      await expect.poll(async () => (await state(page)).droplets, { timeout: 30_000 }).toBeGreaterThan(40);
      await page.mouse.up();
      await becomes(page, 'droplets', 0);
      await atRest(page);
      if ((await state(page)).cap === 'none') return;
      await page.mouse.click(...(await where(page, 'cap')));
      await becomes(page, 'cap', 'on');
    });

  test('a card slides out of the card holder and back', async ({ page }) => {
    await load(page, 'card holder');
    const { cards } = await state(page);
    const name = `card ${cards - 1}`;
    await page.getByRole('application').focus();
    await page.getByRole('button', { name: 'Card out' }).focus();
    await page.keyboard.press('Enter');
    await atRest(page);
    let s = await state(page);
    expect(s.open).toBe(true);
    expect(s.out).toBeCloseTo(s.far, 1);
    const c = await where(page, name);
    // Its upper part is the part that shows.
    await drag(page, [c[0], c[1] - 15], [0, 160], 150);
    await atRest(page);
    s = await state(page);
    expect(s.open).toBe(false);
    expect(s.out).toBeLessThan(0.02);
  });

  for (const kind of ['folding wallet', 'money clip'])
    test(`the ${kind} opens and shuts`, async ({ page }) => {
      await load(page, kind);
      await page.mouse.click(...(await where(page, 'cover-edge')));
      await atRest(page);
      let s = await state(page);
      expect(s.open).toBe(true);
      expect(s.hinge).toBeGreaterThan(s.hingeMax - 0.3);
      await page.mouse.click(...(await where(page, 'cover-edge')));
      await atRest(page);
      s = await state(page);
      expect(s.hinge).toBeLessThan(0.08);
    });

  test('the picker finds an item and steps through them', async ({ page }) => {
    await page.goto('/3d');
    const pick = page.getByRole('group', { name: 'All items' });
    const first = passes[0]!;
    await pick.getByRole('searchbox').fill(first.title);
    await pick.getByRole('button', { name: first.title, exact: true }).click();
    await expect(page.getByRole('heading', { name: first.title })).toBeVisible();
    await pick.getByRole('button', { name: 'Next item' }).click();
    await expect(page.getByRole('heading', { name: passes[1]!.title })).toBeVisible();
  });
});

test('the shop itself loads nothing of this', async ({ page }) => {
  const asked: string[] = [];
  page.on('request', (r) => asked.push(new URL(r.url()).pathname));
  await page.goto('/packs');
  await page.waitForLoadState('networkidle');
  expect(asked.length).toBeGreaterThan(5);
  // A pack UUID can start with 3d. Only the /3d route (or its descendants) is the preview.
  expect(asked.filter((p) => /three|cannon|^\/3d(?:\/|$)|LiveItem/i.test(p) && !/vault/i.test(p))).toEqual([]);
});
