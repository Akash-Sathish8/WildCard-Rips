/**
 * What shows round the bars on a phone. From the 12 Dec 2026 user test (real iPhone Safari):
 *  - iphone-03: on Packs the Top pulls row showed beside and under the floating tab bar (a stray
 *    "T" left of it); Wallet and Profile rows ran under it too.
 *  - iphone-04: a scrolled tab root ran its title under the status bar clock. iPhone Safari draws
 *    the page outside the viewport there, and carries only a real fixed element's colour out to
 *    it, so the bar edges are real elements now (checked in the simulator's Safari; a test
 *    browser has no status bar, so here: they are elements, and solid).
 *  - iphone-05: a pack page's text read through the bar behind its back button.
 *  - first-timer-06: a sheet's last line sat half under its pinned button with
 *    nothing to say the sheet scrolls.
 *  - sizes-05: "ml" alone on a line in a pool row at 320 wide.
 */
import { expect, test, type Page } from '@playwright/test';
import { createUser, deposit, ripPack, signIn } from './support/backend';

test.beforeEach(() => {
  test.skip(!test.info().project.name.endsWith('-phone'), 'phone bars');
});

/** The largest difference, in any channel, between the screen in `clip` (CSS px) and the page's own background. */
async function offBackground(page: Page, clip: { x: number; y: number; width: number; height: number }): Promise<number> {
  // The whole screen, cut in the page. Animations stay on: the top edge is a scroll-driven one,
  // and a screenshot that stops animations takes it away.
  const shot = await page.screenshot();
  const { worst, strip } = await page.evaluate(
    async ({ b64, clip }) => {
      const img = new Image();
      img.src = `data:image/png;base64,${b64}`;
      await img.decode();
      const k = img.naturalWidth / window.innerWidth;
      const [x, y, w, h] = [clip.x, clip.y, clip.width, clip.height].map((v) => Math.round(v * k)) as [number, number, number, number];
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const ctx = c.getContext('2d')!;
      ctx.drawImage(img, x, y, w, h, 0, 0, w, h);
      const px = ctx.getImageData(0, 0, w, h).data;
      const probe = document.createElement('div');
      probe.style.color = getComputedStyle(document.documentElement).getPropertyValue('--background');
      document.body.appendChild(probe);
      const [r, g, b] = getComputedStyle(probe).color.match(/\d+/g)!.map(Number) as [number, number, number];
      probe.remove();
      let worst = 0;
      for (let i = 0; i < px.length; i += 4) worst = Math.max(worst, Math.abs(px[i]! - r), Math.abs(px[i + 1]! - g), Math.abs(px[i + 2]! - b));
      return { worst, strip: c.toDataURL('image/png').split(',')[1]! };
    },
    { b64: shot.toString('base64'), clip },
  );
  await test.info().attach(`strip ${Math.round(clip.x)},${Math.round(clip.y)} ${Math.round(clip.width)}x${Math.round(clip.height)}`, { body: Buffer.from(strip, 'base64'), contentType: 'image/png' });
  return worst;
}

/** Beside the floating tab bar (its open sides), and the strip just above it: only the background. */
async function expectClearRoundTabBar(page: Page, what: string): Promise<void> {
  const bar = (await page.getByRole('navigation', { name: 'Main' }).boundingBox())!;
  const vw = page.viewportSize()!.width;
  // Left and right of the bar, its full height (the bar's corners are round: stay 2px off them).
  expect(await offBackground(page, { x: 0, y: bar.y, width: bar.x - 2, height: bar.height }), `${what}: left of the tab bar`).toBeLessThanOrEqual(3);
  expect(await offBackground(page, { x: bar.x + bar.width + 2, y: bar.y, width: vw - bar.x - bar.width - 2, height: bar.height }), `${what}: right of the tab bar`).toBeLessThanOrEqual(3);
  // Under it, down to the screen's edge.
  const vh = page.viewportSize()!.height;
  if (vh - (bar.y + bar.height) > 2) {
    expect(await offBackground(page, { x: 0, y: bar.y + bar.height + 1, width: vw, height: vh - bar.y - bar.height - 1 }), `${what}: under the tab bar`).toBeLessThanOrEqual(3);
  }
}

for (const size of [
  { width: 390, height: 660 },
  { width: 375, height: 548 },
] as const) {
  test.describe(`${size.width}x${size.height}`, () => {
    test.use({ viewport: size });

    test('tab roots: nothing shows beside or under the tab bar', async ({ page, context }) => {
      // Packs: the Top pulls row starts under the bar on the first screen.
      await page.goto('/packs');
      await expect(page.getByRole('button', { name: /^View pack/ })).toBeVisible();
      await page.waitForTimeout(800);
      await expectClearRoundTabBar(page, 'Packs');

      const user = createUser({ tag: 'bars' });
      await deposit(user, 500);
      for (let i = 0; i < 3; i++) await ripPack(user, 'minis');
      await signIn(context, user);
      await page.goto('/wallet');
      await expect(page.getByRole('heading', { name: 'Wallet' })).toBeVisible();
      await expect(page.getByText('Deuce pack').first()).toBeVisible();
      await page.waitForTimeout(600);
      await expectClearRoundTabBar(page, 'Wallet');
      await page.goto('/profile');
      await expect(page.getByRole('heading', { name: 'Profile' })).toBeVisible();
      await page.waitForTimeout(600);
      await expectClearRoundTabBar(page, 'Profile');
    });

    test('the top bar edge is a real element, solid once the page has scrolled', async ({ page }) => {
      await page.goto('/packs');
      await expect(page.getByRole('button', { name: /^View pack/ })).toBeVisible();
      const edge = page.locator('.app > .edge-top');
      await expect(edge).toHaveCount(1);
      // Nothing under it yet: not drawn.
      expect(Number(await edge.evaluate((e) => getComputedStyle(e).opacity))).toBe(0);
      await page.evaluate(() => window.scrollTo(0, 200));
      await expect.poll(() => edge.evaluate((e) => Number(getComputedStyle(e).opacity))).toBe(1);
      // Solid: the page's own colour, not a see-through tint.
      const [bg, root] = await edge.evaluate((e) => [getComputedStyle(e).backgroundColor, getComputedStyle(document.body).backgroundColor]);
      expect(bg).not.toMatch(/rgba\(.*,\s*0?\.\d+\)$/);
      expect(bg).toBe(root);
    });

    test('a scrolled pack page: no text reads through the bar behind Back', async ({ page }) => {
      await page.goto('/packs/minis');
      await expect(page.getByRole('heading', { name: 'Deuce', level: 2 })).toBeVisible();
      await page.evaluate(() => window.scrollTo(0, 420));
      await page.waitForTimeout(700);
      const back = (await page.getByRole('button', { name: 'Back to packs' }).boundingBox())!;
      // Where the title's letters start (its box is wider than its text).
      const textLeft = await page.locator('.pk-navbar-title').evaluate((h) => {
        const r = document.createRange();
        r.selectNodeContents(h);
        return r.getBoundingClientRect().left;
      });
      // Between the back button (and its glass shadow) and the title: only the bar.
      const x = back.x + back.width + 10;
      expect(textLeft - 6 - x, 'room to look at').toBeGreaterThan(20);
      expect(await offBackground(page, { x, y: back.y, width: textLeft - 6 - x, height: back.height })).toBeLessThanOrEqual(3);
    });
  });
}

test.describe('sheets', () => {
  test.use({ viewport: { width: 375, height: 548 } });

  test('a pinned button over more to scroll: the content fades into it, and not at the end', async ({ page, context }) => {
    const user = createUser({ tag: 'fade' });
    await deposit(user, 30);
    await ripPack(user, 'minis');
    await signIn(context, user);
    await page.goto('/collection?sheet=item');
    const sheet = page.getByRole('dialog').last();
    const cta = sheet.locator('.sheet-cta');
    await expect(cta).toBeVisible();
    const supported = await page.evaluate(() => CSS.supports('animation-timeline: scroll()'));
    test.skip(!supported, 'this browser has no scroll-driven animations; the sheet is as before');
    const fade = () => cta.evaluate((e) => Number(getComputedStyle(e, '::before').opacity));
    await expect.poll(fade).toBeGreaterThan(0.95);
    await sheet.evaluate((s) => s.scrollTo(0, s.scrollHeight));
    await expect.poll(fade).toBeLessThan(0.05);
  });
});

test.describe('320 wide', () => {
  test.use({ viewport: { width: 320, height: 568 } });

  test('a pool row never leaves "ml" alone on a line', async ({ page }) => {
    await page.goto('/packs/minis');
    await expect(page.locator('.pk-row-sub').first()).toBeVisible();
    const subs = await page.locator('.pk-row-sub').allInnerTexts();
    expect(subs.length).toBeGreaterThan(3);
    for (const s of subs) expect(s, s).not.toMatch(/\d ml/);
    // Wrapped or not, a size is one unit.
    expect(subs.some((s) => /\d\u00a0ml/.test(s))).toBe(true);
  });
});
