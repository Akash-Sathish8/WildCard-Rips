/**
 * Every screen, for someone who can't see it, can't use a mouse, or needs it larger: axe's WCAG A and
 * AA rules, the keyboard's focus never under the bars, and nothing cut off with the browser's text at
 * its largest or on a 320px phone.
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { createUser, deposit, ripPack, signIn } from './support/backend';

const OUT = ['/packs', '/packs/her-niche-reserve', '/collection', '/wallet', '/profile'];
const IN = [...OUT, '/packs?shelf=vault', '/collection?sheet=item', '/wallet?sheet=deposit', '/profile/shipments', '/profile/address', '/profile/username'];

async function check(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await expect(page.locator('main, [role=dialog]').first()).toBeVisible();
  await expect(page.locator('[aria-busy=true]')).toHaveCount(0);
  await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.timeline === document.timeline && a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => undefined))));
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  expect(violations.map((v) => `${path} ${v.id}: ${v.nodes[0]!.target.join(' ')}`)).toEqual([]);

  const width = page.viewportSize()!.width;
  await page.addStyleTag({ content: 'html { font-size: 24px !important; }' });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth), { message: `${path}: large text fits` }).toBeLessThanOrEqual(width);
  if (width < 768) {
    await page.setViewportSize({ width: 320, height: 640 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth), { message: `${path}: 320px fits` }).toBeLessThanOrEqual(320);
    await page.setViewportSize({ width, height: 844 });
  }
}

test('signed out', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const path of OUT) await test.step(path, () => check(page, path));
});

test('signed in', async ({ page, context }) => {
  test.slow();
  const user = createUser({ tag: 'access' });
  await deposit(user, 300);
  await ripPack(user, 'her-niche-reserve');
  await signIn(context, user);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const path of IN) await test.step(path, () => check(page, path));
});

for (const path of ['/profile', '/packs/her-niche-reserve', '/collection?sheet=item'])
  test(`${path}: the keyboard's focus is never under a bar`, async ({ page, context, browserName }) => {
    test.skip(browserName === 'webkit', "Safari's Tab skips links and buttons unless the person turns it on");
    const user = createUser({ tag: 'keys' });
    await deposit(user, 300);
    await ripPack(user, 'her-niche-reserve');
    await signIn(context, user);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(path);
    await expect(page.locator('main button, [role=dialog] button').first()).toBeVisible();
    const hidden: string[] = [];
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press('Tab');
      const name = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        if (!el || el === document.body) return null;
        const r = el.getBoundingClientRect();
        const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return at && !el.contains(at) && !at.contains(el) ? (el.getAttribute('aria-label') ?? el.innerText).slice(0, 40) : null;
      });
      if (name) hidden.push(name);
    }
    expect(hidden).toEqual([]);
  });

test('collection sort and sign-in legal links meet 44px touch targets', async ({ page, context }) => {
  await page.goto('/profile');
  await page.getByRole('button', { name: 'Sign in' }).click();
  const terms = page.locator('.acct-footer a', { hasText: 'Terms' });
  const privacy = page.locator('.acct-footer a', { hasText: 'Privacy Policy' });
  await expect(terms).toBeVisible();
  for (const link of [terms, privacy]) {
    const box = await link.boundingBox();
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
  }
  // Their touch area sticks out of the text: it must not make a sheet that fits scroll.
  const scrolls = await page.locator('.acct-footer').evaluate((el) => {
    for (let box = el.parentElement; box; box = box.parentElement) {
      if (/auto|scroll/.test(getComputedStyle(box).overflowY)) return box.scrollHeight - box.clientHeight;
    }
    return 'no scroller';
  });
  expect(scrolls).toBe(0);

  const user = createUser({ tag: 'targets' });
  await deposit(user, 500);
  await ripPack(user, 'designer-edit');
  await ripPack(user, 'designer-edit');
  await signIn(context, user);
  await page.goto('/collection');
  const sort = page.locator('.collection-sort select');
  await expect(sort).toBeVisible();
  await expect(page.locator('main .collection-toolbar')).toHaveCount(1);
  const sortBox = await sort.boundingBox();
  expect(sortBox?.width ?? 0).toBeGreaterThanOrEqual(44);
  expect(sortBox?.height ?? 0).toBeGreaterThanOrEqual(44);
});

async function measureHitArea(locator: Locator): Promise<{ width: number; height: number }> {
  return locator.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const hits = (x: number, y: number) => {
      const target = document.elementFromPoint(x, y);
      return target !== null && (target === el || el.contains(target));
    };
    const minX = Math.floor(r.left) - 24;
    const maxX = Math.ceil(r.right) + 24;
    let left = cx;
    let right = cx;
    for (let x = Math.round(cx); x >= minX; x--) {
      if (hits(x, cy)) left = x;
      else break;
    }
    for (let x = Math.round(cx); x <= maxX; x++) {
      if (hits(x, cy)) right = x;
      else break;
    }
    const minY = Math.floor(r.top) - 24;
    const maxY = Math.ceil(r.bottom) + 24;
    let top = cy;
    let bottom = cy;
    for (let y = Math.round(cy); y >= minY; y--) {
      if (hits(cx, y)) top = y;
      else break;
    }
    for (let y = Math.round(cy); y <= maxY; y++) {
      if (hits(cx, y)) bottom = y;
      else break;
    }
    return { width: right - left + 1, height: bottom - top + 1 };
  });
}

test('reveal Provable Odds, Share this pull, and sign-in Show password have 44px hit areas', async ({ page, context }, testInfo) => {
  // 1. Sign-in: Show password at default size and at 320x568 with 24px root font-size (no overlap with Forgot?)
  await page.goto('/profile');
  await page.getByRole('button', { name: 'Sign in' }).click();
  const showPassword = page.getByRole('button', { name: 'Show password' });
  const forgot = page.getByRole('button', { name: 'Forgot password?' });
  await expect(showPassword).toBeVisible();
  await expect.poll(async () => (await measureHitArea(showPassword)).width).toBeGreaterThanOrEqual(44);
  await expect.poll(async () => (await measureHitArea(showPassword)).height).toBeGreaterThanOrEqual(44);

  const originalViewport = page.viewportSize()!;
  await page.setViewportSize({ width: 320, height: 568 });
  await page.addStyleTag({ content: 'html { font-size: 24px !important; }' });
  await expect.poll(async () => (await measureHitArea(showPassword)).width).toBeGreaterThanOrEqual(44);
  await expect.poll(async () => (await measureHitArea(showPassword)).height).toBeGreaterThanOrEqual(44);
  const [eyeBox, forgotBox] = await Promise.all([showPassword.boundingBox(), forgot.boundingBox()]);
  expect(eyeBox!.x + eyeBox!.width).toBeLessThanOrEqual(forgotBox!.x + 0.5);
  await page.setViewportSize(originalViewport);

  // 2. Reveal: Provable Odds and Share this pull (poll until the panel's entrance animation settles)
  const user = createUser({ tag: 'reveal-targets' });
  await deposit(user, 500);
  await signIn(context, user);
  await page.goto('/packs/her-niche-reserve');
  await expect(page.getByRole('heading', { name: 'Ace', level: 2 })).toBeVisible();
  await page.getByRole('button', { name: 'Rip pack' }).click();
  const stage = page.getByRole('dialog', { name: 'Opening Ace' });
  const skip = stage.getByRole('button', { name: 'Skip', exact: true });
  await expect(skip).toBeVisible();
  if (testInfo.project.name.endsWith('-phone')) await skip.tap();
  else await page.keyboard.press('Enter');

  const verify = stage.getByRole('button', { name: 'Provable Odds' });
  const share = stage.getByRole('button', { name: 'Share this pull' });
  await expect(verify).toBeVisible();
  await expect(share).toBeVisible();

  await expect.poll(async () => (await measureHitArea(verify)).width).toBeGreaterThanOrEqual(44);
  await expect.poll(async () => (await measureHitArea(verify)).height).toBeGreaterThanOrEqual(44);
  await expect.poll(async () => (await measureHitArea(share)).width).toBeGreaterThanOrEqual(44);
  await expect.poll(async () => (await measureHitArea(share)).height).toBeGreaterThanOrEqual(44);
});
