/**
 * Budgets for a cheap Android phone on a slow line (docs/qa/slow-phone-2026-12-27.md), on the site as
 * it is built for production: how much a first visit downloads, how soon a pack can be tapped,
 * what the opening paints, and what 30 rips in a row leave behind. Over one of these, find what grew;
 * raise a number only on purpose. Chromium only: the slowed processor and line are its tools.
 */
import { expect, test } from '@playwright/test';
import { createUser, deposit, signIn } from './support/backend';
import { cheapPhone, serveBuilt, type BuiltSite } from './support/built';

const BUDGET = {
  /**
   * Compressed, everything a visit fetches without a tap, the quiet loading ahead of the other screens
   * included: 473 KB, as on a phone. 433 on a computer with Inter or Helvetica Neue installed, which
   * doesn't need the site's copy. (Counted up to the tap, a slower machine counted more of it.)
   */
  downloadKB: { '/packs': 490, '/packs/daily-wear': 490 },
  /** From the link to a button that takes a tap, ms. About 3 s on a quiet machine. */
  tappableMs: 5_000,
  layoutShift: 0.05,
  /**
   * Canvas pixels repainted by an opening on a phone that can't keep up, in millions. The heaviest frame
   * is 2.05 on any machine. The average is 0.45 to 0.63: a slower machine has fewer frames with nothing
   * to repaint, so it only catches a scene that never rests.
   */
  heaviestFrame: 2.2,
  averageFrame: 0.9,
  /**
   * Only the floor under a disaster: with no graphics card it is 15 to 30 on a quiet machine and 8 on
   * GitHub's. What we control is what a frame paints, above, the same everywhere.
   */
  framesPerSecond: 5,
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
    let last = Date.now();
    cdp.on('Network.requestWillBeSent', () => (last = Date.now()));
    cdp.on('Network.loadingFinished', (e) => {
      bytes += e.encodedDataLength;
      last = Date.now();
    });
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
    // Done: nothing asked for in longer than the app waits before it loads ahead (preloadWhenIdle).
    await expect.poll(() => Date.now() - last, { timeout: 60_000 }).toBeGreaterThan(7_000);
    const kb = Math.round(bytes / 1024);
    test.info().annotations.push({ type: 'measured', description: `${ms} ms, ${kb} KB` });
    expect.soft(kb, 'KB for a first visit').toBeLessThanOrEqual(BUDGET.downloadKB[path]);
    expect.soft(ms, 'ms before it can be tapped').toBeLessThanOrEqual(BUDGET.tappableMs);
    expect(await page.evaluate(() => (window as unknown as { shift: number }).shift), 'nothing jumps while it loads').toBeLessThanOrEqual(BUDGET.layoutShift);
  });
}

test('the opening stays light on a phone that can’t keep up', async ({ page, context }) => {
  const user = createUser({ tag: 'frames' });
  await deposit(user, 100);
  await signIn(context, user);
  await page.addInitScript(() => {
    const w = window as unknown as { seen: { frames: number; painted: number; now: number; most: number } };
    w.seen = { frames: 0, painted: 0, now: 0, most: 0 };
    const tick = () => {
      w.seen.frames++;
      w.seen.most = Math.max(w.seen.most, w.seen.now);
      w.seen.now = 0;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    // Every repaint of the opening's canvases starts by clearing one.
    const clear = CanvasRenderingContext2D.prototype.clearRect;
    CanvasRenderingContext2D.prototype.clearRect = function (...args) {
      w.seen.painted += this.canvas.width * this.canvas.height;
      w.seen.now += this.canvas.width * this.canvas.height;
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
  await page.evaluate(() => Object.assign((window as unknown as { seen: object }).seen, { frames: 0, painted: 0, now: 0, most: 0 }));
  const from = Date.now();
  await page.getByRole('button', { name: /^Rip another ·/ }).click();
  await expect(offer).toBeVisible({ timeout: 60_000 });
  const seen = await page.evaluate(() => (window as unknown as { seen: { frames: number; painted: number; most: number } }).seen);
  const fps = seen.frames / ((Date.now() - from) / 1000);
  const average = seen.painted / seen.frames / 1e6;
  const heaviest = seen.most / 1e6;
  test.info().annotations.push({ type: 'measured', description: `${fps.toFixed(1)} fps, million pixels a frame: ${average.toFixed(2)}, at most ${heaviest.toFixed(2)}` });
  expect.soft(heaviest, 'million canvas pixels in the heaviest frame').toBeLessThanOrEqual(BUDGET.heaviestFrame);
  expect.soft(average, 'million canvas pixels a frame').toBeLessThanOrEqual(BUDGET.averageFrame);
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
