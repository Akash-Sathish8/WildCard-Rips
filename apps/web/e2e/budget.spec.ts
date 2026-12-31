/**
 * Budgets for a cheap Android phone on a slow line (docs/qa/slow-phone-2026-12-27.md), on the site as
 * it is built for production: how much a first visit downloads, what stands between a link and the first
 * tap, what the opening costs, and what 30 rips in a row leave behind. Over one of these, find what grew;
 * raise a number only on purpose. Chromium only: the slowed processor and line are its tools.
 *
 * Nothing here is held to a clock: a deploy waits for these, and GitHub's machines can be busy. They count
 * what makes a phone slow instead (round trips, KB, processor time, painted pixels), which come out the
 * same on any machine. The seconds and frames a second are only reported.
 */
import { existsSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { createUser, deposit, signIn } from './support/backend';
import { browserProcessor, cheapPhone, firstVisit, fixedFrame, serveBuilt, type BuiltSite } from './support/built';

const BUDGET = {
  /**
   * Compressed, everything a visit fetches without a tap, the quiet loading ahead of the other screens
   * included: 473 KB, as on a phone. 433 on a computer with Inter or Helvetica Neue installed, which
   * doesn't need the site's copy. (Counted up to the tap, a slower machine counted more of it.)
   * Since 2026-12-29 about 28 KB less (docs/qa/fast-load-2026-12-29.md), and so is the limit.
   * Without the items' pictures (their 3D models' stills): they are only on a machine that has drawn them.
   */
  downloadKB: { '/packs': 465, '/packs/daily-wear': 465 },
  /**
   * From the link to a button that takes a tap: 3 trips, 259 and 270 KB, 125 to 156 ms of processor. On slow
   * 4G and a processor four times slower, all of this budget is about 3 s (0.45 + 1.5 + 1), about what it takes now.
   * 290 KB until 2026-12-31: the list of which items have a 3D model (art/modelIndex.ts) then took in every
   * product anyone can own, 1,230 more, for 3 KB.
   */
  tappable: { trips: 3, kb: 295, cpuMs: 250 },
  layoutShift: 0.05,
  /**
   * Canvas pixels repainted by an opening on a phone that can't keep up, in millions. The heaviest frame
   * is 2.05 on any machine. The average is 0.45 to 0.63: a slower machine has fewer frames with nothing
   * to repaint, so it only catches a scene that never rests.
   */
  heaviestFrame: 2.2,
  averageFrame: 0.9,
  /**
   * Everything one frame of that opening costs, our code and the drawing of it, in frames of a fixed drawing
   * made on the same machine just before and after (support/built.ts).
   * 0.90 to 1.13 on ten of GitHub's machines, busy, where the same frame took 34 to 58 ms; 1.33 and up there with
   * the lighter opening for slow phones taken out, or a blur over the vault.
   */
  frameWork: 1.25,
  /** From the 5th rip in a row to the 30th. */
  heapGrowthMB: 4,
  nodeGrowth: 80,
};

/** In the report and in the log: what it came to, to compare when one goes over. */
const measured = (what: string) => {
  test.info().annotations.push({ type: 'measured', description: what });
  console.log(`      measured: ${what}`);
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
  test(`${path} can be tapped soon`, async ({ page }) => {
    const cdp = await cheapPhone(page, { cpu: 1, network: false });
    const button = page.getByRole('button', { name }).first();
    const seen = await firstVisit(page, cdp, site.url + path, async () => (await button.isVisible()) && (await button.isEnabled()));
    await button.click({ trial: true, timeout: 60_000 });
    measured(`${seen.trips} round trips, ${seen.kb} KB, ${seen.cpuMs} ms of processor`);
    expect.soft(seen.trips, 'round trips in a row before it can be tapped').toBeLessThanOrEqual(BUDGET.tappable.trips);
    expect.soft(seen.kb, 'KB before it can be tapped').toBeLessThanOrEqual(BUDGET.tappable.kb);
    expect(seen.cpuMs, 'ms of processor before it can be tapped').toBeLessThanOrEqual(BUDGET.tappable.cpuMs);
  });

  test(`${path} arrives on little data, and nothing jumps`, async ({ page }) => {
    const cdp = await cheapPhone(page);
    let bytes = 0;
    let last = Date.now();
    const stills = new Set<string>();
    cdp.on('Network.requestWillBeSent', (e) => {
      last = Date.now();
      if (e.request.url.includes('/assets/stills/')) stills.add(e.requestId);
    });
    cdp.on('Network.loadingFinished', (e) => {
      if (!stills.has(e.requestId)) bytes += e.encodedDataLength;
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
    measured(`${ms} ms, ${kb} KB`);
    expect.soft(kb, 'KB for a first visit').toBeLessThanOrEqual(BUDGET.downloadKB[path]);
    expect(await page.evaluate(() => (window as unknown as { shift: number }).shift), 'nothing jumps while it loads').toBeLessThanOrEqual(BUDGET.layoutShift);
  });
}

test('the opening stays light on a phone that can’t keep up', async ({ page, context, browser }) => {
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
  const cdp = await cheapPhone(page, { cpu: 1, network: false });
  // Two pixels to a point, like the phones this is for.
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: false });
  const spent = await browserProcessor(browser);
  const fixed = [await fixedFrame(page, spent)];
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 });
  await page.goto(`${site.url}/packs/daily-wear`);
  const offer = page.getByRole('button', { name: /^Sell back \$/ });
  await page.getByRole('button', { name: 'Rip pack', exact: true }).click();
  await expect(offer).toBeVisible({ timeout: 60_000 });
  await page.getByRole('button', { name: /^Keep/ }).click();
  // It knows the phone now: this one is drawn for it from the start, on any machine.
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  // The bottle before it has been shown off (a turn, a spray): its 3D is not the opening's to pay for.
  // CI has no models, so no bottle there.
  if (existsSync(new URL('../three-stills/_index.json', import.meta.url))) {
    await expect(page.locator('.live-item[data-ready]')).toBeVisible({ timeout: 30_000 });
    const idle = () => page.evaluate(() => (window as unknown as { __three: { state(): { idle: boolean } } }).__three.state().idle);
    await page.waitForTimeout(500);
    await expect.poll(idle, { timeout: 60_000 }).toBe(true);
  }
  await page.evaluate(() => Object.assign((window as unknown as { seen: object }).seen, { frames: 0, painted: 0, now: 0, most: 0 }));
  const before = await spent();
  const from = Date.now();
  await page.getByRole('button', { name: /^Rip another ·/ }).click();
  await expect(offer).toBeVisible({ timeout: 60_000 });
  const seen = await page.evaluate(() => (window as unknown as { seen: { frames: number; painted: number; most: number } }).seen);
  const frame = ((await spent()) - before) / seen.frames;
  const fps = seen.frames / ((Date.now() - from) / 1000);
  fixed.push(await fixedFrame(page, spent));
  const work = frame / ((fixed[0]! + fixed[1]!) / 2);
  const average = seen.painted / seen.frames / 1e6;
  const heaviest = seen.most / 1e6;
  measured(`${fps.toFixed(1)} fps, a frame is ${work.toFixed(2)} of the fixed drawing's (${frame.toFixed(1)} ms of processor to ${fixed.map((f) => f.toFixed(1)).join(' and ')}), million pixels a frame: ${average.toFixed(2)}, at most ${heaviest.toFixed(2)}`);
  expect.soft(heaviest, 'million canvas pixels in the heaviest frame').toBeLessThanOrEqual(BUDGET.heaviestFrame);
  expect.soft(average, 'million canvas pixels a frame').toBeLessThanOrEqual(BUDGET.averageFrame);
  expect(work, 'the work of a frame, in frames of the fixed drawing').toBeLessThanOrEqual(BUDGET.frameWork);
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
  measured(`heap ${early.heapMB.toFixed(1)} to ${late.heapMB.toFixed(1)} MB, ${early.nodes} to ${late.nodes} nodes`);
  expect.soft(late.heapMB - early.heapMB, 'MB of heap').toBeLessThanOrEqual(BUDGET.heapGrowthMB);
  expect(late.nodes - early.nodes, 'page elements').toBeLessThanOrEqual(BUDGET.nodeGrowth);
});
