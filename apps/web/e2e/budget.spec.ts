/**
 * Budgets for a cheap Android phone on a slow line (docs/qa/slow-phone-2026-12-27.md), on the site as
 * it is built for production: how much it downloads before a pack can be tapped, how long that takes,
 * what the opening paints, and what 30 rips in a row leave behind. Over one of these, find what grew;
 * raise a number only on purpose. Chromium only: the slowed processor and line are its tools.
 */
import { expect, test } from '@playwright/test';
import { createUser, deposit, signIn } from './support/backend';
import { cheapPhone, serveBuilt, type BuiltSite } from './support/built';

const BUDGET = {
  /** Compressed, everything, when the button can be tapped. */
  downloadKB: { '/packs': 340, '/packs/daily-wear': 355 },
  /** From the link to a button that takes a tap, ms. 2.7 s on a quiet machine. */
  tappableMs: 5_000,
  layoutShift: 0.05,
  /** Canvas pixels repainted per frame of an opening on a phone that can't keep up, in millions. */
  paintedPerFrame: 0.6,
  /** 30 on a quiet machine with no graphics card at all; this is only the floor under a disaster. */
  framesPerSecond: 10,
  /** From the 5th rip in a row to the 30th. */
  heapGrowthMB: 4,
  nodeGrowth: 80,
};

let site: BuiltSite;
// One at a time (they measure), and one over its budget doesn't hide the next.
test.describe.configure({ mode: 'default' });
test.skip(({ browserName, viewport }) => browserName !== 'chromium' || (viewport?.width ?? 0) > 600, 'a phone in Chromium');
test.beforeAll(async ({ browserName, viewport }) => {
  if (browserName === 'chromium' && (viewport?.width ?? 0) <= 600) site = await serveBuilt('budget');
});
test.afterAll(() => site?.close());

for (const [path, name] of [
  ['/packs', /^View pack, /],
  ['/packs/daily-wear', /^Rip pack$|to rip$/],
] as const) {
  test(`${path} can be tapped soon, on little data`, async ({ page }) => {
    const cdp = await cheapPhone(page);
    let bytes = 0;
    cdp.on('Network.loadingFinished', (e) => (bytes += e.encodedDataLength));
    await page.addInitScript(() => {
      const w = window as unknown as { shift: number };
      w.shift = 0;
      new PerformanceObserver((list) => {
        for (const e of list.getEntries() as unknown as { value: number; hadRecentInput: boolean }[]) if (!e.hadRecentInput) w.shift += e.value;
      }).observe({ type: 'layout-shift', buffered: true });
    });
    const from = Date.now();
    await page.goto(site.url + path, { waitUntil: 'commit' });
    await page.getByRole('button', { name }).first().click({ trial: true, timeout: 60_000 });
    const ms = Date.now() - from;
    const kb = Math.round(bytes / 1024);
    test.info().annotations.push({ type: 'measured', description: `${ms} ms, ${kb} KB` });
    expect.soft(kb, 'KB before it can be tapped').toBeLessThanOrEqual(BUDGET.downloadKB[path]);
    expect.soft(ms, 'ms before it can be tapped').toBeLessThanOrEqual(BUDGET.tappableMs);
    await page.waitForLoadState('networkidle');
    expect(await page.evaluate(() => (window as unknown as { shift: number }).shift), 'nothing jumps while it loads').toBeLessThanOrEqual(BUDGET.layoutShift);
  });
}

test('the opening stays light on a phone that can’t keep up', async ({ page, context }) => {
  const user = createUser({ tag: 'frames' });
  await deposit(user, 100);
  await signIn(context, user);
  await page.addInitScript(() => {
    const w = window as unknown as { seen: { frames: number; painted: number } };
    w.seen = { frames: 0, painted: 0 };
    const tick = () => {
      w.seen.frames++;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    // Every repaint of the opening's canvases starts by clearing one.
    const clear = CanvasRenderingContext2D.prototype.clearRect;
    CanvasRenderingContext2D.prototype.clearRect = function (...args) {
      w.seen.painted += this.canvas.width * this.canvas.height;
      clear.apply(this, args);
    };
  });
  const cdp = await cheapPhone(page, { cpu: 6, network: false });
  // Two pixels to a point, like the phones this is for.
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: false });
  await page.goto(`${site.url}/packs/daily-wear`);
  const offer = page.getByRole('button', { name: /^Sell back \$/ });
  await page.getByRole('button', { name: 'Rip pack', exact: true }).click();
  await expect(offer).toBeVisible({ timeout: 60_000 });
  await page.getByRole('button', { name: /^Keep/ }).click();
  // It knows the phone now: this one is drawn for it from the start.
  await page.evaluate(() => Object.assign((window as unknown as { seen: object }).seen, { frames: 0, painted: 0 }));
  const from = Date.now();
  await page.getByRole('button', { name: /^Rip another ·/ }).click();
  // Its steel has fewer pixels than the screen (SLOW_DPR in VaultOpening.tsx).
  const sharpness = await page.locator('.vault-door canvas').first().evaluate(async (c: HTMLCanvasElement) => {
    while (!c.clientWidth || c.width <= 300) await new Promise(requestAnimationFrame);
    return c.width / c.clientWidth;
  });
  expect.soft(sharpness, 'canvas pixels to a point').toBeLessThan(1.6);
  await expect(offer).toBeVisible({ timeout: 60_000 });
  const seen = await page.evaluate(() => (window as unknown as { seen: { frames: number; painted: number } }).seen);
  const fps = seen.frames / ((Date.now() - from) / 1000);
  const painted = seen.painted / seen.frames / 1e6;
  test.info().annotations.push({ type: 'measured', description: `${fps.toFixed(1)} fps, ${painted.toFixed(2)} million pixels a frame` });
  expect.soft(painted, 'million canvas pixels a frame').toBeLessThanOrEqual(BUDGET.paintedPerFrame);
  expect(fps, 'frames a second').toBeGreaterThanOrEqual(BUDGET.framesPerSecond);
});

test('30 rips in a row leave nothing behind', async ({ page, context }) => {
  test.setTimeout(300_000);
  const user = createUser({ tag: 'thirty' });
  await deposit(user, 1_000);
  await signIn(context, user);
  const cdp = await context.newCDPSession(page);
  await cdp.send('Performance.enable');
  const measure = async () => {
    for (let i = 0; i < 3; i++) await cdp.send('HeapProfiler.collectGarbage');
    const m = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((x) => [x.name, x.value]));
    return { heapMB: m.JSHeapUsedSize! / 1e6, nodes: m.Nodes! };
  };
  await page.goto(`${site.url}/packs/daily-wear`);
  await page.getByRole('button', { name: 'Rip pack', exact: true }).click();
  const offer = page.getByRole('button', { name: /^Sell back \$/ });
  const skip = page.getByRole('button', { name: 'Skip', exact: true });
  let early = { heapMB: 0, nodes: 0 };
  for (let i = 1; i <= 30; i++) {
    await expect(offer.or(skip).first()).toBeVisible({ timeout: 30_000 });
    // Gone by itself between the look and the tap: the pull is already out.
    if (await skip.isVisible()) await skip.click({ timeout: 2_000 }).catch(() => {});
    await page.getByRole('button', { name: /^Keep/ }).click();
    const again = page.getByRole('button', { name: /^Rip another ·/ });
    await expect(again).toBeVisible();
    if (i === 5) early = await measure();
    if (i < 30) await again.click();
  }
  const late = await measure();
  test.info().annotations.push({ type: 'measured', description: `heap ${early.heapMB.toFixed(1)} to ${late.heapMB.toFixed(1)} MB, ${early.nodes} to ${late.nodes} nodes` });
  expect.soft(late.heapMB - early.heapMB, 'MB of heap').toBeLessThanOrEqual(BUDGET.heapGrowthMB);
  expect(late.nodes - early.nodes, 'page elements').toBeLessThanOrEqual(BUDGET.nodeGrowth);
});
