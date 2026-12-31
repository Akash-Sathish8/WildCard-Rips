/**
 * What a phone player must be able to see and reach, at the heights a phone browser really gives
 * a page (Safari with its bars showing: 390x660 on an iPhone 15, 375x548 on an SE, 430x740 on a
 * Pro Max) and on small Android phones. From the 12 Dec 2026 user test:
 *  - first-timer-02: View pack sat under the tab bar at 390x660; at 375x548 the price did too.
 *  - new-player-02: Ship it with a balance under the fee showed its error behind the pinned button.
 *  - iphone-01: medium sheets (Provable Odds, Pull proof, Details) had no height in Safari.
 *  - speed-04: the Colognes / Perfumes slide made the page wider than the screen, which on Android
 *    Chrome moved the tab bar and the account pill for a third of a second.
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { createUser, deposit, ripPack, signIn } from './support/backend';

const SIZES = [
  { width: 390, height: 660 },
  { width: 375, height: 548 },
  { width: 430, height: 740 },
  { width: 320, height: 568 },
  { width: 360, height: 640 },
] as const;

test.beforeEach(() => {
  test.skip(!test.info().project.name.endsWith('-phone'), 'phone layouts');
});

/** The element's box, once it has stopped moving (two equal readings a frame apart). */
async function settledBox(el: Locator): Promise<{ x: number; y: number; width: number; height: number }> {
  let last = await el.boundingBox();
  for (let i = 0; i < 40; i++) {
    await el.page().waitForTimeout(100);
    const next = await el.boundingBox();
    if (last && next && Math.abs(next.y - last.y) < 0.5 && Math.abs(next.height - last.height) < 0.5) return next;
    last = next;
  }
  throw new Error('never settled');
}

/** Fully on screen and above the tab bar: something a player can see and tap without scrolling. */
async function expectAboveTabBar(page: Page, el: Locator, what: string): Promise<void> {
  const box = await settledBox(el);
  const bar = await settledBox(page.getByRole('navigation', { name: 'Main' }));
  expect(box.y, `${what} starts on screen`).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height, `${what} ends above the tab bar`).toBeLessThanOrEqual(bar.y);
}

/**
 * The first bottle's ship sheet, at its fee. A player whose home address was saved with their
 * legal name goes straight there (2026-12-15); one without a recipient confirms the address first.
 */
async function openShip(page: Page): Promise<Locator> {
  await page.goto('/collection?sheet=ship');
  const ship = page.getByRole('dialog', { name: 'Ship to me' });
  const fee = ship.getByText('$9.99', { exact: true });
  const confirmAddress = ship.getByRole('button', { name: 'Continue', exact: true });
  await expect(fee.or(confirmAddress).first()).toBeVisible();
  if (await confirmAddress.isVisible()) await confirmAddress.click();
  await expect(fee).toBeVisible();
  return ship;
}

for (const size of SIZES) {
  test.describe(`${size.width}x${size.height}`, () => {
    test.use({ viewport: size });

    test('Packs: the name, price and View pack are on the first screen', async ({ page, context }) => {
      for (const who of ['visitor', 'player'] as const) {
        if (who === 'player') {
          const user = createUser({ tag: 'first-screen' });
          await deposit(user, 1_234);
          await signIn(context, user);
        }
        for (const shelf of ['', '?shelf=fragrances:her']) {
          await page.goto(`/packs${shelf}`);
          const view = page.getByRole('button', { name: /^View pack/ });
          await expect(view).toBeVisible();
          await expectAboveTabBar(page, view, `${who}: View pack`);
          await expectAboveTabBar(page, page.locator('.pk-info-price').last(), `${who}: the price`);
          await expectAboveTabBar(page, page.locator('.pk-info-name').last(), `${who}: the name`);
          // And nothing was scrolled to get there.
          expect(await page.evaluate(() => window.scrollY)).toBe(0);
          // The box is still worth looking at.
          const box = await settledBox(page.locator('.pk-box-btn[tabindex="0"]'));
          expect(box.width).toBeGreaterThanOrEqual(110);
        }
      }
    });
  });
}

test('no label on Profile or Provable Odds runs off its card on a 320pt phone, and the city fits at 390', async ({ page, context }) => {
  const user = createUser({ tag: 'labels' });
  await deposit(user, 50); // Also saves an address in Chapel Hill.
  await signIn(context, user);
  const cut = (selector: string) => page.locator(selector).evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth || e.getBoundingClientRect().right > innerWidth - 32).map((e) => e.textContent));
  await page.setViewportSize({ width: 320, height: 568 });
  for (const path of ['/profile', '/profile/fairness']) {
    await page.goto(path);
    await expect(page.locator('.ls-title').first()).toBeVisible();
    await expect.poll(() => cut('.ls-title'), { message: path }).toEqual([]);
  }
  await page.setViewportSize({ width: 390, height: 660 });
  await page.goto('/profile');
  await expect(page.getByText('Chapel Hill', { exact: true })).toBeVisible();
  expect(await cut('.ls-value')).toEqual([]);
});

test.describe('390x660', () => {
  test.use({ viewport: { width: 390, height: 660 } });

  test('Ship it with a balance under the fee: says why, and offers Add funds', async ({ page, context }) => {
    // $15 in, one $15 pack ripped: a bottle worth under $100 (shipping $9.99) and $0.00 left.
    const user = createUser({ tag: 'ship-short' });
    await deposit(user, 15);
    await ripPack(user, 'minis');
    await signIn(context, user);
    const ship = await openShip(page);
    const why = ship.getByText('Shipping is $9.99. Your balance is $0.00.');
    await expect(why).toBeVisible();
    await expect(ship.getByRole('button', { name: 'Ship it' })).toHaveCount(0);
    const add = ship.getByRole('button', { name: 'Add funds' });
    // Both are in view, not behind the pinned footer or off the bottom of the screen.
    for (const el of [why, add]) {
      const box = await settledBox(el);
      expect(box.y + box.height).toBeLessThanOrEqual(660);
      expect(box.y).toBeGreaterThan(0);
    }
    expect((await settledBox(why)).y + (await settledBox(why)).height).toBeLessThanOrEqual((await settledBox(add)).y);

    // Add funds opens the deposit sheet over this one; once paid, Ship it is back and works.
    await add.click();
    const funds = page.getByRole('dialog', { name: 'Add funds' });
    await funds.getByRole('button', { name: '$15', exact: true }).click();
    await funds.getByRole('button', { name: 'Add $15.00' }).click();
    await expect(funds).toBeHidden();
    const go = ship.getByRole('button', { name: 'Ship it' });
    await expect(go).toBeEnabled();
    await expect(why).toHaveCount(0);
    await go.click();
    await expect(ship.getByText('On its way soon')).toBeVisible();
  });

  test('Ship it refused for funds by the server: the same message and Add funds', async ({ page, context }) => {
    // The balance on this page says $15.00; then it's spent elsewhere (another pack, by the API),
    // so the server refuses the fee and the page has to catch up.
    const user = createUser({ tag: 'ship-refused' });
    await deposit(user, 30);
    await ripPack(user, 'minis');
    await signIn(context, user);
    const ship = await openShip(page);
    const go = ship.getByRole('button', { name: 'Ship it' });
    await expect(go).toBeEnabled();
    await ripPack(user, 'minis');
    const refused = page.waitForResponse((r) => /\/pulls\/[^/]+\/ship$/.test(r.url()) && r.request().method() === 'POST');
    await go.click();
    expect((await refused).status()).toBe(402);
    await expect(ship.getByText('Shipping is $9.99. Your balance is $0.00.')).toBeVisible();
    await expect(ship.getByRole('button', { name: 'Add funds' })).toBeVisible();
    await expect(ship.getByRole('button', { name: 'Ship it' })).toHaveCount(0);
  });

  test('switching shelves never makes the page wider than the screen', async ({ page }) => {
    await page.goto('/packs');
    await expect(page.getByRole('button', { name: /^View pack/ })).toBeVisible();
    // Every frame of three switches: the document's width, and where the tab bar is.
    await page.evaluate(() => {
      const seen = { width: 0, tops: new Set<number>() };
      (window as unknown as { __seen: typeof seen }).__seen = seen;
      const bar = document.querySelector('nav[aria-label="Main"]')!;
      const tick = () => {
        seen.width = Math.max(seen.width, document.documentElement.scrollWidth);
        seen.tops.add(Math.round(bar.getBoundingClientRect().top));
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    const shelves = page.getByRole('radiogroup', { name: 'Shelf' });
    for (const shelf of ['Perfumes', 'LEGO', 'Colognes']) {
      await shelves.getByRole('radio', { name: shelf }).click();
      await expect(shelves.getByRole('radio', { name: shelf })).toBeChecked();
      await page.waitForTimeout(700);
    }
    const seen = await page.evaluate(() => {
      const s = (window as unknown as { __seen: { width: number; tops: Set<number> } }).__seen;
      return { width: s.width, tops: [...s.tops] };
    });
    expect(seen.width).toBe(390);
    expect(seen.tops).toHaveLength(1);
  });

  test('medium sheets open at a real height: Provable Odds, Pull proof, Details', async ({ page, context }) => {
    const user = createUser({ tag: 'sheets' });
    await deposit(user, 40);
    await ripPack(user, 'minis');
    await signIn(context, user);

    const expectOpen = async (name: string | RegExp) => {
      const sheet = page.getByRole('dialog', { name });
      await expect(sheet).toBeVisible();
      const box = await settledBox(sheet);
      expect(box.height, `${String(name)} has a height`).toBeGreaterThanOrEqual(300);
      expect(box.y, `${String(name)} is on screen`).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height).toBeLessThanOrEqual(660);
      // 8pt in from both sides: the scale is (W - 16) / W, a positive number.
      expect(box.x).toBeGreaterThan(6);
      expect(box.x).toBeLessThan(10);
      expect(box.width).toBeGreaterThan(390 - 20);
      expect(box.width).toBeLessThan(390 - 12);
    };

    await page.goto('/packs/niche-reserve?sheet=fairness');
    await expectOpen('Provable Odds');
    await page.goto('/profile/fairness?sheet=proof');
    await expectOpen('Pull proof');
    await page.goto('/wallet');
    await page.getByRole('region', { name: 'Activity' }).getByRole('listitem').first().click();
    await expectOpen('Details');
  });
});

/** How tall the part of a control is that a finger really hits, straight up and down from its middle. */
const tapHeight = (el: Locator) =>
  el.evaluate((node) => {
    const r = node.getBoundingClientRect();
    const x = r.x + r.width / 2;
    const y = r.y + r.height / 2;
    const mine = (at: number) => node.contains(document.elementFromPoint(x, at));
    let up = 0;
    let down = 0;
    while (up < 60 && mine(y - up - 0.5)) up += 0.5;
    while (down < 60 && mine(y + down + 0.5)) down += 0.5;
    return up + down;
  });

test('signed out, every control above the boxes takes a 44px tap', async ({ page }) => {
  for (const size of SIZES) {
    await page.setViewportSize(size);
    await page.goto('/packs');
    await expect(page.getByRole('button', { name: /^View pack|^See pack/ }).or(page.locator('.pk-box-btn')).first()).toBeVisible();
    const controls = [page.getByRole('button', { name: 'How It Works' }), ...(await page.locator('.pk-tabs button').all())];
    expect(controls.length).toBeGreaterThan(3);
    for (const c of controls) {
      await c.scrollIntoViewIfNeeded();
      await settledBox(c);
      expect(await tapHeight(c), `${await c.textContent()} at ${size.width}x${size.height}`).toBeGreaterThanOrEqual(43.5);
    }
  }
});
