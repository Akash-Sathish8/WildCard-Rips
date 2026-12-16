/**
 * Wording, ways back and accessibility. From the 12 Dec 2026 user test:
 *  - new-player-12, iphone-07: one idea, several words ("Deposit and Rip", "Pay and rip"; "vault" and "collection").
 *  - iphone-06: a break-even pull (+$0.00, 1.0x) was dressed as a win: green, and the Big W stamp.
 *  - desktop-06, first-timer-09: an unknown address became Packs without a word; an unknown pack said
 *    "isn't on the shelf any more" with a wifi icon and Try again.
 *  - desktop-10, first-timer-08: Verify past pulls, signed out, went to a bare "Sign in to see your account."
 *  - first-timer-10, desktop-13: Back after a refresh lost the pack you were on; Back lost Show all.
 *  - chaos-17: the decision panel had aria-label on a plain div, and Sell back's name dropped its visible text.
 *  - first-timer-16: no way to see the password being typed.
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { createUser, deposit, ripPack, signIn } from './support/backend';
import { API_PORT } from './env';
import { gate, openEmailSignIn } from './support/ui';

/** The $25 Jack (For Him): cheap, and its pool stays in band after a few pulls. */
const JACK = { slug: 'daily-wear', name: 'Jack' };
const KING = { slug: 'designer-edit', name: 'King' };

const DESK = 'a mouse and a keyboard (desktop-08, desktop-09)';
test.beforeEach(() => {
  if (test.info().titlePath.includes(DESK)) return;
  test.skip(!test.info().project.name.endsWith('-phone'), 'phone first');
});

/** Rip Jack with the purchase answer rewritten: the pull worth `fmv` cents against the pack's price. */
async function ripWithValue(page: Page, fmv: (price: bigint) => bigint, rarity?: string): Promise<void> {
  await page.route('**/purchase', async (route) => {
    const res = await route.fetch();
    const body = (await res.json()) as { pull: { fmvAtRevealCents: string; priceCents: string; rarity: string } };
    body.pull.fmvAtRevealCents = String(fmv(BigInt(body.pull.priceCents)));
    if (rarity) body.pull.rarity = rarity;
    await route.fulfill({ response: res, json: body });
  });
  await page.goto(`/packs/${JACK.slug}`);
  await page.getByRole('button', { name: 'Rip pack' }).click();
  const stage = page.getByRole('dialog', { name: `Opening ${JACK.name}` });
  const vault = stage.getByRole('img', { name: /^Vault open\./ });
  await expect(vault).toBeVisible();
  const box = (await vault.boundingBox())!;
  await vault.tap({ position: { x: box.width / 2, y: box.height * 0.2 } });
  await expect(stage.getByText('Retail value')).toBeVisible();
  // The value has run up and the result has landed.
  await expect(stage.locator('.decision-verdict.landed')).toBeVisible();
}

test('a break-even pull is plain: no green, no plus, no Big W', async ({ page, context }) => {
  const user = createUser({ tag: 'even' });
  await deposit(user, 100);
  await signIn(context, user);
  await ripWithValue(page, (price) => price, 'rare');
  const stage = page.getByRole('dialog', { name: `Opening ${JACK.name}` });
  const delta = stage.locator('.decision-delta');
  await expect(delta).toHaveText(/^\$0\.00/);
  await expect(delta).not.toHaveClass(/\bwon\b/);
  await expect(stage.locator('.decision-stamp')).toHaveCount(0);
});

test('a pull worth more than the pack still lands as a win, with its stamp', async ({ page, context }) => {
  const user = createUser({ tag: 'win' });
  await deposit(user, 100);
  await signIn(context, user);
  await ripWithValue(page, (price) => price + 1_000n, 'rare');
  const stage = page.getByRole('dialog', { name: `Opening ${JACK.name}` });
  await expect(stage.locator('.decision-delta')).toHaveText(/^\+\$10\.00/);
  await expect(stage.locator('.decision-delta')).toHaveClass(/\bwon\b/);
  const stamp = stage.locator('.decision-stamp');
  await expect(stamp).toBeVisible();
  // Not cut by the panel's scroller (the tour caught 6px of it clipped on a 660-tall phone).
  const s = (await stamp.boundingBox())!;
  const c = (await stage.locator('.decision-scroll').boundingBox())!;
  expect(s.y + s.height).toBeLessThanOrEqual(c.y + c.height + 0.5);
});

test('the decision panel passes axe: no label on a plain div, Sell back named by what it says', async ({ page, context }) => {
  const user = createUser({ tag: 'axe-panel' });
  await deposit(user, 100);
  await signIn(context, user);
  await ripWithValue(page, (price) => price + 500n);
  const res = await new AxeBuilder({ page }).include('.decision').analyze();
  const ids = res.violations.map((v) => v.id);
  expect(ids).not.toContain('aria-prohibited-attr');
  expect(ids).not.toContain('label-content-name-mismatch');
  // The amount is still read out once, as a figure.
  await expect(page.locator('.decision-value')).toContainText('$');
});

test('one word for one idea: Add funds and rip, In your collection', async ({ page, context }) => {
  const user = createUser({ tag: 'words' });
  await deposit(user, 30);
  await ripPack(user, JACK.slug);
  await signIn(context, user);
  // Balance $5: under every pack.
  await page.goto(`/packs/${JACK.slug}`);
  await expect(page.getByRole('button', { name: 'Add funds and rip' })).toBeVisible();
  await page.goto('/collection?sheet=item');
  await expect(page.getByText('In your collection').first()).toBeVisible();
  await expect(page.getByText(/In your vault/)).toHaveCount(0);
});

test('an unknown pack says so and offers the packs', async ({ page }) => {
  await page.goto('/packs/not-a-pack');
  await expect(page.getByRole('heading', { name: 'Pack not found' })).toBeVisible();
  await expect(page.getByText(/shelf any more/)).toHaveCount(0);
  await page.getByRole('link', { name: 'See packs' }).click();
  await expect(page).toHaveURL(/\/packs$/);
});

test("a pack link opened where nothing is on sale says so, not that the pack doesn't exist", async ({ page }) => {
  // A state we don't serve gets an empty catalog (the creator's link still lands here).
  await page.route(
    (url) => url.port === String(API_PORT) && url.pathname === '/packs',
    (route) => route.fulfill({ json: { packs: [], categories: [] } }),
  );
  await page.goto(`/packs/${JACK.slug}`);
  await expect(page.getByRole('heading', { name: 'No packs in your area yet' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Pack not found' })).toHaveCount(0);
});

test('an unknown address says so instead of turning into Packs', async ({ page }) => {
  await page.goto('/nope');
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
  await expect(page).toHaveURL(/\/nope$/);
  await page.getByRole('link', { name: 'See packs' }).click();
  await expect(page).toHaveURL(/\/packs$/);
});

test('Verify past pulls, signed out, asks you to sign in to verify', async ({ page }) => {
  await page.goto(`/packs/${JACK.slug}?sheet=fairness`);
  const sheet = page.getByRole('dialog', { name: 'Provable Odds' });
  await expect(sheet).toBeVisible();
  await sheet.getByRole('button', { name: 'Sign in to verify' }).click();
  await expect(gate(page).getByRole('heading', { name: 'Sign in to verify' })).toBeVisible();
});

test('Back after a refresh lands on the pack you were on', async ({ page }) => {
  await page.goto('/packs');
  await expect(page.locator('.pk-info-name').last()).toHaveText('Deuce');
  await page.goto(`/packs/${KING.slug}`);
  await expect(page.getByRole('heading', { name: KING.name, level: 2 })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: KING.name, level: 2 })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/packs$/);
  await expect(page.locator('.pk-info-name').last()).toHaveText(KING.name);
});

test('Back to a pack keeps Show all open and the place you were', async ({ page }) => {
  await page.goto(`/packs/${KING.slug}`);
  await page.getByRole('button', { name: 'Show all' }).click();
  await expect(page.getByRole('button', { name: 'Show less' })).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 2400));
  await page.waitForTimeout(300);
  const before = await page.evaluate(() => window.scrollY);
  expect(before).toBeGreaterThan(1500);
  // Away inside the app (a pushed screen has no tab bar on a phone: go by the app's router).
  await page.evaluate(() => {
    history.pushState({ usr: null, key: 'away', idx: 99 }, '', '/profile');
    dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect(page).toHaveURL(/\/profile$/);
  await expect(page.getByRole('heading', { name: 'Profile' }).first()).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`/packs/${KING.slug}$`));
  await expect(page.getByRole('button', { name: 'Show less' })).toBeAttached();
  await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 4000 }).toBeGreaterThan(before - 200);
});

test('the password can be shown while typing it', async ({ page }) => {
  await page.goto('/profile');
  await openEmailSignIn(page);
  const sheet = gate(page);
  const field = sheet.getByLabel('Password', { exact: true });
  await field.fill('secret-words');
  await expect(field).toHaveAttribute('type', 'password');
  await sheet.getByRole('button', { name: 'Show password' }).click();
  await expect(field).toHaveAttribute('type', 'text');
  await expect(field).toHaveValue('secret-words');
  await sheet.getByRole('button', { name: 'Hide password' }).click();
  await expect(field).toHaveAttribute('type', 'password');
});

test('each page has its own tab title', async ({ page }) => {
  await page.goto('/packs');
  await expect(page).toHaveTitle('Packs · Wildcard');
  await page.goto(`/packs/${KING.slug}`);
  await expect(page).toHaveTitle('King · For Him · Wildcard');
  await page.getByRole('button', { name: 'Back to packs' }).click();
  await expect(page).toHaveTitle('Packs · Wildcard');
  await page.goto('/collection');
  await expect(page).toHaveTitle('Collection · Wildcard');
});

test('the browser text size reaches the app, up to a quarter larger (sizes-12)', async ({ page }) => {
  await page.goto('/packs');
  const size = () => page.evaluate(() => parseFloat(getComputedStyle(document.body).fontSize));
  expect(await size()).toBe(17);
  await page.addStyleTag({ content: 'html { font-size: 20px !important; }' });
  expect(await size()).toBeCloseTo(21.25, 1);
  await page.addStyleTag({ content: 'html { font-size: 28px !important; }' });
  expect(await size()).toBeCloseTo(21.25, 1);
});

test.describe(DESK, () => {
  test.beforeEach(() => {
    test.skip(!test.info().project.name.endsWith('-desktop'), 'desktop');
  });

  test('the top bar comes first, Home and End move the carousel, Enter lands on the pack', async ({ page, browserName }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/packs');
    const box = page.locator('.pk-box-btn[tabindex="0"]');
    await expect(box).toBeVisible();
    // Safari's Tab skips links unless the player turns that on; Option-Tab reaches them.
    await page.keyboard.press(browserName === 'webkit' ? 'Alt+Tab' : 'Tab');
    await expect(page.locator('.tabbar-brand')).toBeFocused();
    await box.focus();
    await page.keyboard.press('End');
    await expect(page.locator('.pk-info-name').last()).toHaveText('Ace');
    await page.keyboard.press('Home');
    await expect(page.locator('.pk-info-name').last()).toHaveText('Deuce');
    await page.locator('.pk-box-btn[tabindex="0"]').focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/packs\/minis$/);
    await expect.poll(() => page.evaluate(() => document.activeElement?.tagName)).toMatch(/^H[12]$/);
  });

  test('⌘-click on View pack opens the pack in a new tab', async ({ page, context }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/packs');
    const view = page.getByRole('button', { name: /^View pack/ });
    await expect(view).toBeVisible();
    const opened = context.waitForEvent('page');
    await view.click({ modifiers: [process.platform === 'darwin' ? 'Meta' : 'Control'] });
    const tab = await opened;
    await tab.waitForLoadState();
    expect(new URL(tab.url()).pathname).toBe('/packs/minis');
    await expect(page).toHaveURL(/\/packs$/);
  });

  test('tabs, the switch and the arrows answer a hover', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/packs');
    await expect(page.locator('.pk-box-btn[tabindex="0"]')).toBeVisible();
    const look = (sel: string) => page.locator(sel).first().evaluate((el) => `${getComputedStyle(el).backgroundColor}|${getComputedStyle(el).color}|${getComputedStyle(el).filter}`);
    for (const sel of ['.tab:not([aria-current="page"])', '.pk-segmented button[aria-checked="false"]', '.pk-carousel-arrow.next', '.sign-in-pill']) {
      await page.mouse.move(0, 0);
      await page.waitForTimeout(250);
      const before = await look(sel);
      await page.locator(sel).first().hover();
      await page.waitForTimeout(250);
      expect(await look(sel), sel).not.toBe(before);
    }
  });
});
