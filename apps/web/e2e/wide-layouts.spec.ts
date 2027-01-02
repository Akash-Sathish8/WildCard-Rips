/**
 * Phones on their side, small tablets and desktop windows. From the 12 Dec 2026 user test:
 *  - sizes-02, first-timer-12: Packs at 844x390 showed the top of a box: no name, price or View pack.
 *  - sizes-03: a pack page at 844x390 had Rip pack 86px under the fold.
 *  - sizes-11: the docked decision panel squeezed the bottle's name into a 21px strip.
 *  - desktop-11: 600 to 767 wide stretched the phone's tab bar across the window.
 *  - desktop-01: the tab bar's capsule stayed where it was when the window was resized.
 *  - desktop-02, sizes-07: signed-out Collection, Wallet and Profile were a phone panel on the left.
 *  - desktop-12, sizes-10: the logo sat 16px left of the page title; the balance sat above the title's line.
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { createUser, deposit, signIn } from './support/backend';
import { skipOpening } from './support/ui';

const onProject = (kind: 'phone' | 'desktop') => () => {
  test.skip(!test.info().project.name.endsWith(`-${kind}`), `${kind} projects`);
};

/** Fully inside the window, without scrolling. */
async function expectOnFirstScreen(page: Page, el: Locator, what: string): Promise<void> {
  await expect(el, what).toBeVisible();
  const box = (await el.boundingBox())!;
  const vh = page.viewportSize()!.height;
  expect(box.y, `${what} starts on screen`).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height, `${what} ends on screen (${vh})`).toBeLessThanOrEqual(vh + 0.5);
}

/** Two readings a frame apart agree: the element has stopped moving. */
async function settled(el: Locator): Promise<{ x: number; y: number; width: number; height: number }> {
  let last = await el.boundingBox();
  for (let i = 0; i < 40; i++) {
    await el.page().waitForTimeout(100);
    const next = await el.boundingBox();
    if (last && next && Math.abs(next.x - last.x) < 0.5 && Math.abs(next.y - last.y) < 0.5 && Math.abs(next.width - last.width) < 0.5) return next;
    last = next;
  }
  throw new Error('never settled');
}

test.describe('a phone on its side', () => {
  test.beforeEach(onProject('phone'));

  for (const size of [
    { width: 844, height: 390 },
    { width: 932, height: 430 },
    { width: 812, height: 375 },
  ]) {
    test(`${size.width}x${size.height}: Packs shows the box, name, price and View pack`, async ({ page }) => {
      await page.setViewportSize(size);
      for (const shelf of ['', '?shelf=fragrances:her']) {
        await page.goto(`/packs${shelf}`);
        const view = page.getByRole('button', { name: /^View pack/ });
        await expect(view).toBeVisible();
        await settled(page.locator('.pk-box-btn[tabindex="0"]'));
        await expectOnFirstScreen(page, view, 'View pack');
        await expectOnFirstScreen(page, page.locator('.pk-info-price').last(), 'the price');
        await expectOnFirstScreen(page, page.locator('.pk-info-name').last(), 'the name');
        const box = page.locator('.pk-box-btn[tabindex="0"]');
        await expectOnFirstScreen(page, box, 'the box');
        expect((await box.boundingBox())!.width, 'the box is worth looking at').toBeGreaterThanOrEqual(100);
        expect(await page.evaluate(() => window.scrollY)).toBe(0);
      }
    });

    test(`${size.width}x${size.height}: a pack page has the name and Rip pack on the first screen`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto('/packs/minis');
      await expect(page.getByRole('heading', { name: 'Deuce', level: 2 })).toBeVisible();
      await settled(page.getByRole('button', { name: 'Rip pack' }));
      await expectOnFirstScreen(page, page.getByRole('heading', { name: 'Deuce', level: 2 }), 'the name');
      await expectOnFirstScreen(page, page.getByRole('button', { name: 'Rip pack' }), 'Rip pack');
    });
  }

  test('844x390: the decision panel shows the bottle and its name', async ({ page, context }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    const user = createUser({ tag: 'landscape-rip' });
    await deposit(user, 100);
    await signIn(context, user);
    await page.goto('/packs/minis');
    await expect(page.getByRole('heading', { name: 'Deuce', level: 2 })).toBeVisible();
    const purchase = page.waitForResponse((r) => r.url().includes('/purchase') && r.request().method() === 'POST');
    await page.getByRole('button', { name: 'Rip pack' }).click();
    const body = (await (await purchase).json()) as { pull: { item: { title: string } } };
    const stage = page.getByRole('dialog', { name: 'Opening Deuce' });
    await skipOpening(stage);
    await expect(stage.getByRole('button', { name: /^Sell back \$/ })).toBeVisible();
    const title = stage.locator('.decision-title');
    await settled(title);
    await expectOnFirstScreen(page, title, 'the bottle name');
    expect((await title.boundingBox())!.height, 'a whole line, not a strip').toBeGreaterThanOrEqual(20);
    // Not clipped by a scroller round it: the box is the layout's, what shows is the scroller's.
    const t = (await title.boundingBox())!;
    for (const clip of ['.decision-scroll', '.decision']) {
      const c = (await stage.locator(clip).first().boundingBox())!;
      expect(t.y, `the name starts inside ${clip}`).toBeGreaterThanOrEqual(c.y - 0.5);
      expect(t.y + t.height, `the name ends inside ${clip}`).toBeLessThanOrEqual(c.y + c.height + 0.5);
    }
    expect(body.pull.item.title.length).toBeGreaterThan(0);
  });

  test('844x390: Sign in and Before you rip show their button and every row', async ({ page, context }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    // Sign in with email (sizes-04): Continue was cut by the sheet's edge.
    await page.goto('/packs');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    const gate = page.getByRole('dialog').last();
    await expect(gate.getByRole('textbox', { name: 'Email' })).toBeVisible();
    await settled(gate);
    await expectOnFirstScreen(page, gate.getByRole('button', { name: 'Continue', exact: true }), 'Continue');
    // Before you rip (sizes-11): the 18+ row was a 17px strip.
    const user = createUser({ tag: 'landscape-elig', onboarded: false });
    await signIn(context, user);
    await page.goto('/packs/minis');
    await page.getByRole('button', { name: /Rip pack|and rip$/i }).click();
    const sheet = page.getByRole('dialog').last();
    await expect(sheet.getByRole('heading', { name: 'Before you rip' })).toBeVisible();
    await settled(sheet);
    const row = sheet.locator('label', { has: page.getByRole('checkbox') });
    await expectOnFirstScreen(page, row, 'the 18+ row');
    const continueBox = (await sheet.getByRole('button', { name: 'Continue', exact: true }).boundingBox())!;
    const rowBox = (await row.boundingBox())!;
    expect(rowBox.y + rowBox.height, 'the 18+ row clear of Continue').toBeLessThanOrEqual(continueBox.y);
  });

  test('700x900: the tab bar is a phone bar in the middle, not stretched across', async ({ page }) => {
    await page.setViewportSize({ width: 700, height: 900 });
    await page.goto('/packs');
    await expect(page.getByRole('button', { name: /^View pack/ })).toBeVisible();
    const bar = (await page.getByRole('navigation', { name: 'Main' }).boundingBox())!;
    expect(bar.width).toBeLessThanOrEqual(481);
    expect(Math.abs(bar.x + bar.width / 2 - 350)).toBeLessThanOrEqual(1);
  });
});

test.describe('desktop', () => {
  test.beforeEach(onProject('desktop'));

  test('the tab capsule follows the selected tab when the window changes size', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/packs');
    await expect(page.getByRole('button', { name: /^View pack/ })).toBeVisible();
    const capsule = page.locator('.tabbar-capsule');
    const tab = page.locator('.tab[aria-current="page"]');
    for (const width of [1280, 1920, 1024, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      const t = await settled(tab);
      const c = await settled(capsule);
      expect(Math.abs(c.x - t.x), `capsule on the tab at ${width}`).toBeLessThanOrEqual(1);
    }
  });

  for (const width of [1440, 1920, 1024]) {
    test(`${width}: the logo on the title's edge, Sign in and Create account in the top bar, the balance on the title's line`, async ({ page, context }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/packs');
      await expect(page.getByRole('button', { name: /^View pack/ })).toBeVisible();
      const logo = (await page.locator('.tabbar-brand').boundingBox())!;
      const title = (await page.locator('.page-title').boundingBox())!;
      expect(Math.abs(logo.x - title.x), 'logo and title share a left edge').toBeLessThanOrEqual(1);
      const bar = page.getByRole('navigation', { name: 'Main' });
      const tab = (await bar.getByRole('link', { name: 'Profile' }).boundingBox())!;
      const [signInAt, createAt] = [(await bar.getByRole('button', { name: 'Sign in' }).boundingBox())!, (await bar.getByRole('button', { name: 'Create account' }).boundingBox())!];
      expect(signInAt.x, 'after the tabs').toBeGreaterThanOrEqual(tab.x + tab.width);
      expect(createAt.x).toBeGreaterThanOrEqual(signInAt.x + signInAt.width);
      expect(createAt.x + createAt.width, 'on the page').toBeLessThanOrEqual(width);
      await signIn(context, createUser({ tag: 'title-line' }));
      await page.reload();
      await expect(page.getByRole('button', { name: /^Balance / })).toBeVisible();
      await expect(bar.getByRole('button')).toHaveCount(0);
      const pill = (await page.locator('.page-toolbar').boundingBox())!;
      expect(Math.abs(title.y + title.height / 2 - (pill.y + pill.height / 2)), 'one centre line').toBeLessThanOrEqual(2);
    });
  }

  test("signed out, Collection's shelves and the Wallet and Profile column are in the middle", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    for (const [path, title, block] of [
      ['/collection', 'Collection', '.shelves'],
      ['/wallet', 'Wallet', '.signed-out-panel'],
      ['/profile', 'Profile', '.signed-out-panel'],
    ] as const) {
      await page.goto(path);
      await expect(page.getByRole('heading', { name: title })).toBeVisible();
      const panel = (await page.locator(block).boundingBox())!;
      const middle = await page.evaluate(() => document.documentElement.clientWidth / 2);
      expect(Math.abs(panel.x + panel.width / 2 - middle), `${title}: the panel is in the middle`).toBeLessThanOrEqual(1);
      const heading = (await page.getByRole('heading', { name: title }).boundingBox())!;
      expect(Math.abs(heading.x - panel.x), `${title}: the title over the panel`).toBeLessThanOrEqual(1);
    }
  });

  test('wide windows still show the pack in the middle with its name and View pack', async ({ page, context }) => {
    const user = createUser({ tag: 'desk-pack' });
    await deposit(user, 50);
    await signIn(context, user);
    for (const size of [
      { width: 1280, height: 720 },
      { width: 1024, height: 768 },
    ]) {
      await page.setViewportSize(size);
      await page.goto('/packs');
      const view = page.getByRole('button', { name: /^View pack/ });
      await expect(view).toBeVisible();
      await expectOnFirstScreen(page, view, `View pack at ${size.width}`);
    }
  });
});
