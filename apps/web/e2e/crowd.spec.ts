/**
 * A launch crowd on bad phones: double taps, Back and refresh mid-rip, two tabs, a session that ends,
 * a connection that drops after the server has already done it, a pack that changes while it's open,
 * and a deploy in the middle. Whatever happens, one tap is one charge, and the player can always see
 * what they paid for or won. The server's own record is checked each time, not only the screen.
 */
import { expect, test, type Page, type Route } from '@playwright/test';
import { API_PORT } from './env';
import { apiCall, createSession, createUser, deposit, revokeSession, ripPack, signIn, sql, type TestUser } from './support/backend';
import { hear, skipOpening, taken } from './support/ui';

/** The $25 Jack (Colognes): cheap, and its pool stays in band after a few pulls. */
const PACK = { slug: 'daily-wear', name: 'Jack', price: 2_500 };

test.beforeEach(() => {
  test.skip(!test.info().project.name.endsWith('-phone'), 'phone first');
});

const stageOf = (page: Page) => page.getByRole('dialog', { name: `Opening ${PACK.name}` });
const ripButton = (page: Page) => page.getByRole('button', { name: 'Rip pack', exact: true });
const pulls = (user: TestUser) => Number(sql(`select count(*) from pulls where user_id = '${user.id}'`));
const count = (table: string, user: TestUser) => Number(sql(`select count(*) from ${table} where user_id = '${user.id}'`));
const balance = async (user: TestUser) => Number((await apiCall<{ balanceCents: string }>(user, 'GET', '/wallet')).balanceCents);
const waiting = (page: Page) => page.getByRole('status').filter({ hasText: 'is waiting' });

async function openPack(page: Page): Promise<void> {
  await page.goto(`/packs/${PACK.slug}`);
  await expect(ripButton(page)).toBeEnabled();
}

/** Two taps in the same instant, before the page can answer the first. */
const doubleTap = (page: Page, name: string | RegExp, within: string) =>
  page.getByRole('dialog', { name: within }).getByRole('button', { name }).evaluate((el: HTMLElement) => {
    el.click();
    el.click();
  });

const onPath = (end: string) => (url: URL) => url.port === String(API_PORT) && url.pathname.endsWith(end);

/** The server does it, and the answer never arrives. `times`: how many answers are lost. */
async function loseAnswers(page: Page, end: string, times = Infinity): Promise<{ restore: () => void; sent: () => number }> {
  let left = times;
  let sent = 0;
  await page.route(onPath(end), async (route: Route) => {
    if (route.request().method() === 'OPTIONS') return route.fallback();
    if (route.request().method() === 'GET') return route.fallback();
    sent++;
    if (left <= 0) return route.fallback();
    left--;
    await route.fetch().catch(() => undefined);
    await route.abort('connectionreset').catch(() => undefined);
  });
  return { restore: () => (left = 0), sent: () => sent };
}

async function ready(tag: string, dollars: number, page: Page): Promise<TestUser> {
  const user = createUser({ tag });
  await deposit(user, dollars);
  await signIn(page.context(), user);
  return user;
}

test.describe('double taps', () => {
  test('Rip pack, Keep, Rip another, Sell back: one of each', async ({ page }) => {
    const user = await ready('dbl-rip', 100, page);
    await openPack(page);
    await ripButton(page).evaluate((el: HTMLElement) => {
      el.click();
      el.click();
    });
    const stage = stageOf(page);
    await skipOpening(stage);
    expect(pulls(user)).toBe(1);
    await doubleTap(page, /^Keep/, `Opening ${PACK.name}`);
    await expect(stage.getByText('In your collection')).toBeVisible();
    await doubleTap(page, /^Rip another/, `Opening ${PACK.name}`);
    await skipOpening(stage);
    expect(pulls(user)).toBe(2);
    expect(await balance(user)).toBe(5_000);
    await doubleTap(page, /^Sell back/, `Opening ${PACK.name}`);
    await expect(stage.getByText(/^Sold back for/)).toBeVisible();
    const sold = Number(sql(`select sum(sold_for_cents) from pulls where user_id = '${user.id}' and status = 'sold'`));
    expect(await balance(user)).toBe(5_000 + sold);
  });

  test('Ship it: one shipment, one fee', async ({ page }) => {
    const user = await ready('dbl-ship', 100, page);
    await ripPack(user, PACK.slug);
    const id = sql(`select id from pulls where user_id = '${user.id}'`);
    await page.goto(`/collection?pull=${id}&sheet=ship`);
    await expect(page.getByRole('dialog', { name: 'Ship to me' }).getByText('$9.99', { exact: true })).toBeVisible();
    await doubleTap(page, 'Ship it', 'Ship to me');
    await expect(page.getByRole('dialog', { name: 'Ship to me' }).getByText('On its way soon')).toBeVisible();
    expect(count('shipments', user)).toBe(1);
    expect(await balance(user)).toBe(10_000 - PACK.price - 999);
  });

  test('Add funds: one payment', async ({ page }) => {
    const user = await ready('dbl-funds', 10, page);
    await page.goto('/wallet?sheet=deposit');
    await page.getByRole('dialog', { name: 'Add funds' }).getByRole('button', { name: '$25', exact: true }).click();
    await doubleTap(page, 'Add $25.00', 'Add funds');
    await expect(page.getByRole('dialog', { name: 'Add funds' })).toBeHidden();
    expect(await balance(user)).toBe(3_500);
  });
});

test.describe('the answer to a purchase is lost', () => {
  test('refresh, then Rip pack: the same pull comes back, charged once', async ({ page }) => {
    const user = await ready('lost-refresh', 100, page);
    await openPack(page);
    const net = await loseAnswers(page, '/purchase');
    // The pack page can't say it is waiting either: that answer is lost too.
    await page.route(onPath('/pulls'), (r) => r.abort());
    await ripButton(page).click();
    await expect.poll(() => pulls(user)).toBe(1);
    await page.reload();
    await expect(ripButton(page)).toBeEnabled();
    net.restore();
    await ripButton(page).click();
    await skipOpening(stageOf(page));
    expect(pulls(user), 'one pull for one tap').toBe(1);
    expect(await balance(user)).toBe(10_000 - PACK.price);
    // And that rip is over: the next one is a new pack.
    await doubleTap(page, /^Keep/, `Opening ${PACK.name}`);
    await stageOf(page).getByRole('button', { name: /^Rip another/ }).click();
    await skipOpening(stageOf(page));
    expect(pulls(user)).toBe(2);
  });

  test('Back while it is still buying, then Rip pack: charged once', async ({ page }) => {
    const user = await ready('lost-back', 100, page);
    await openPack(page);
    let release = () => {};
    const held = new Promise<void>((r) => (release = r));
    await page.route(onPath('/purchase'), async (route) => {
      await held;
      await route.fallback();
    });
    await ripButton(page).click();
    await expect(stageOf(page)).toBeVisible();
    await page.goBack();
    await expect(stageOf(page)).toHaveCount(0);
    release();
    // It lands after they left: the page says so, without a refresh.
    await expect(waiting(page)).toBeVisible();
    expect(pulls(user)).toBe(1);
    await waiting(page).getByRole('button', { name: 'Open' }).click();
    await expect(page.getByRole('button', { name: /^Sell back/ })).toBeVisible();
  });

  test('the session ends on the retry: signed in again, Rip pack gives the same pull', async ({ page, context }) => {
    const user = await ready('lost-session', 100, page);
    await openPack(page);
    const net = await loseAnswers(page, '/purchase', 1);
    await page.route(onPath('/pulls'), (r) => r.abort());
    page.on('requestfailed', (r) => {
      if (r.url().endsWith('/purchase')) revokeSession(user.token);
    });
    await ripButton(page).click();
    const stage = stageOf(page);
    await expect(stage.getByRole('button', { name: 'Sign in' })).toBeVisible();
    expect(net.sent()).toBeGreaterThan(1);
    // Signed in again (the form itself is covered elsewhere).
    user.token = createSession(user.id);
    await signIn(context, user);
    await page.reload();
    await ripButton(page).click();
    await skipOpening(stageOf(page));
    expect(pulls(user)).toBe(1);
    expect(await balance(user)).toBe(10_000 - PACK.price);
  });

  test('the pack got dearer before they tried again: still the pull they paid for', async ({ page }) => {
    const user = await ready('lost-dearer', 100, page);
    await openPack(page);
    const net = await loseAnswers(page, '/purchase');
    await page.route(onPath('/pulls'), (r) => r.abort());
    await ripButton(page).click();
    await expect.poll(() => pulls(user)).toBe(1);
    // The next visit shows other terms than the ones that were bought.
    await page.route(
      (url) => url.port === String(API_PORT) && /^\/packs\/[^/]+$/.test(url.pathname),
      async (route) => {
        const res = await route.fetch();
        const body = (await res.json()) as { volatilities: { offerVersion: string }[] };
        body.volatilities.forEach((v) => (v.offerVersion = 'e'.repeat(64)));
        await route.fulfill({ response: res, json: body });
      },
    );
    await page.reload();
    await expect(ripButton(page)).toBeEnabled();
    net.restore();
    await ripButton(page).click();
    await skipOpening(stageOf(page));
    expect(pulls(user)).toBe(1);
  });

  test('it never answers at all: it says so, and that they pay once', async ({ page }) => {
    await ready('hung', 100, page);
    await openPack(page);
    await page.route(onPath('/purchase'), () => undefined);
    await ripButton(page).click();
    await expect(stageOf(page).getByText('Taking longer than usual. You’re only charged once.')).toBeVisible({ timeout: 12_000 });
    await expect(stageOf(page).getByRole('button', { name: 'Close' })).toBeEnabled();
  });
});

test.describe('the answer is lost everywhere else', () => {
  test('selling: Try again finishes it, sold once', async ({ page }) => {
    const user = await ready('lost-sell', 100, page);
    await openPack(page);
    await ripButton(page).click();
    const stage = stageOf(page);
    await skipOpening(stage);
    const net = await loseAnswers(page, '/sell');
    await stage.getByRole('button', { name: /^Sell back/ }).click();
    await expect.poll(() => sql(`select status from pulls where user_id = '${user.id}'`)).toBe('sold');
    await expect(stage.getByText('Can\'t connect. Check your connection.')).toBeVisible({ timeout: 20_000 });
    net.restore();
    await page.getByRole('button', { name: /^(OK|Try again)$/ }).first().click();
    if (await stage.getByRole('button', { name: /^Sell back/ }).isVisible()) await stage.getByRole('button', { name: /^Sell back/ }).click();
    await expect(stage.getByText(/^Sold back for/)).toBeVisible();
    const sold = Number(sql(`select sold_for_cents from pulls where user_id = '${user.id}'`));
    expect(await balance(user)).toBe(10_000 - PACK.price + sold);
  });

  test('shipping, then the sheet is closed: opened again it says it is on its way', async ({ page }) => {
    const user = await ready('lost-ship', 100, page);
    await ripPack(user, PACK.slug);
    const id = sql(`select id from pulls where user_id = '${user.id}'`);
    await page.goto(`/collection?pull=${id}&sheet=ship`);
    const sheet = page.getByRole('dialog', { name: 'Ship to me' });
    const net = await loseAnswers(page, '/ship');
    await sheet.getByRole('button', { name: 'Ship it' }).click();
    await expect.poll(() => count('shipments', user)).toBe(1);
    await expect(sheet.getByRole('alert')).toBeVisible({ timeout: 20_000 });
    await sheet.getByRole('button', { name: 'Cancel' }).click();
    await expect(sheet).toHaveCount(0);
    net.restore();
    await page.getByRole('button', { name: 'Ship it' }).click();
    await sheet.getByRole('button', { name: 'Ship it' }).click();
    await expect(sheet.getByText('On its way soon')).toBeVisible();
    expect(count('shipments', user)).toBe(1);
    expect(await balance(user)).toBe(10_000 - PACK.price - 999);
  });

  test('adding funds: tapped again, one payment', async ({ page }) => {
    const user = await ready('lost-funds', 10, page);
    await page.goto('/wallet?sheet=deposit');
    const sheet = page.getByRole('dialog', { name: 'Add funds' });
    await sheet.getByRole('button', { name: '$25', exact: true }).click();
    const net = await loseAnswers(page, '/wallet/deposit');
    await sheet.getByRole('button', { name: 'Add $25.00' }).click();
    await expect(sheet.getByRole('alert')).toBeVisible({ timeout: 20_000 });
    net.restore();
    await sheet.getByRole('button', { name: 'Add $25.00' }).click();
    await expect(sheet).toBeHidden();
    expect(await balance(user)).toBe(3_500);
  });

  test('withdrawing, then the sheet is closed: asked again, it goes once', async ({ page }) => {
    const user = await ready('lost-withdraw', 100, page);
    // $60 from a sell-back, ready to go.
    sql(`update users set unplayed_deposit_cents = 0, kyc_status = 'verified' where id = '${user.id}'`);
    await page.goto('/wallet');
    const open = async () => {
      await page.getByRole('region', { name: 'Balance' }).getByRole('button', { name: 'Withdraw', exact: true }).click();
      await page.getByRole('dialog', { name: 'Withdraw' }).getByRole('textbox', { name: 'Amount' }).fill('20');
    };
    const sheet = page.getByRole('dialog', { name: 'Withdraw' });
    await open();
    const net = await loseAnswers(page, '/wallet/withdrawals');
    await sheet.getByRole('button', { name: 'Withdraw $20.00' }).click();
    await expect.poll(() => count('withdrawals', user)).toBe(1);
    await expect(sheet.getByRole('alert')).toBeVisible({ timeout: 20_000 });
    await sheet.getByRole('button', { name: 'Cancel' }).click();
    await expect(sheet).toHaveCount(0);
    net.restore();
    await open();
    await sheet.getByRole('button', { name: 'Withdraw $20.00' }).click();
    await expect(sheet.getByRole('status')).toContainText(/Withdrawal in progress|On its way/);
    expect(count('withdrawals', user)).toBe(1);
    expect(await balance(user)).toBe(8_000);
  });
});

/** The opening's code, on its way until the returned call. */
async function holdStage(page: Page): Promise<() => void> {
  let arrive = () => {};
  const held = new Promise<void>((r) => (arrive = r));
  await page.route(/\/features\/rip\/RipStage\.tsx/, async (r) => {
    await held;
    await r.continue();
  });
  return arrive;
}

const packId = () => sql(`select id from packs where slug = '${PACK.slug}'`);

/** The pack as this page shows it at a price it no longer has; the returned call lets the real one through. */
async function oldPrice(page: Page, priceCents: number): Promise<() => void> {
  let old = true;
  await page.route(onPath(`/packs/${packId()}`), async (r) => {
    if (!old || r.request().method() !== 'GET') return r.fallback();
    const response = await r.fetch();
    await r.fulfill({ response, json: { ...((await response.json()) as object), priceCents: String(priceCents) } });
  });
  return () => (old = false);
}

/** What a Pay and rip notes down as the offer it was tapped at (lib/volatility.ts, offerOf). */
async function offerNow(user: TestUser): Promise<string> {
  const pack = await apiCall<{ priceCents: string; volatilities?: { id: string; oddsVersion?: string | null; offerVersion?: string | null }[] }>(user, 'GET', `/packs/${packId()}`);
  const classic = pack.volatilities?.find((v) => v.id === 'classic');
  return [pack.priceCents, classic?.oddsVersion ?? '', classic?.offerVersion ?? ''].join(' ');
}

/** Back on the pack from a hosted checkout that was paid and credited. */
async function backFromCheckout(page: Page, user: TestUser, offer: string) {
  await page.goto('/terms.html');
  await page.evaluate((token) => sessionStorage.setItem('wallet.resumeOpen', JSON.stringify(token)), { depositId: 'dep', path: `/packs/${PACK.slug}`, credited: true, userId: user.id, offer });
  await page.goto(`/packs/${PACK.slug}?resume=open`);
}

test.describe('the offer is the one that was tapped', () => {
  // The page asks for the pack again once it is 15 s old.
  const STALE_MS = 15_500;
  test.slow();

  test('a rip whose screen was still loading as the price went up: nothing bought, and it says so', async ({ page }) => {
    const user = await ready('offer-rip', 100, page);
    const arrive = await holdStage(page);
    const change = await oldPrice(page, 1_500);
    await openPack(page);
    await ripButton(page).click();
    change();
    await page.waitForTimeout(STALE_MS);
    const fresh = page.waitForResponse((r) => onPath(`/packs/${packId()}`)(new URL(r.url())));
    await hear(page);
    await fresh;
    await page.waitForTimeout(300);
    arrive();
    await expect(stageOf(page).getByRole('alert')).toBeVisible();
    expect(pulls(user)).toBe(0);
    expect(await balance(user)).toBe(10_000);
    await stageOf(page).getByRole('button', { name: 'Back to pack' }).click();
    // At the price it has now, with a tap of its own.
    await ripButton(page).click();
    await skipOpening(stageOf(page));
    expect(await balance(user)).toBe(10_000 - PACK.price);
  });

  test('Pay and rip, and the price goes up on the payment: the money stays in the balance', async ({ page }) => {
    const user = await ready('offer-pay', 20, page);
    const change = await oldPrice(page, 2_100);
    await page.goto(`/packs/${PACK.slug}`);
    await page.getByRole('button', { name: 'Add funds and rip' }).click();
    const pay = page.getByRole('dialog', { name: PACK.name, exact: true }).getByRole('button', { name: /^Pay/ });
    await expect(pay).toBeEnabled();
    change();
    await page.waitForTimeout(STALE_MS);
    const fresh = page.waitForResponse((r) => onPath(`/packs/${packId()}`)(new URL(r.url())));
    await hear(page);
    await fresh;
    await pay.click();
    await expect(stageOf(page).getByRole('alert')).toBeVisible();
    expect(pulls(user)).toBe(0);
    expect(await balance(user)).toBe(3_000);
  });

  test('back from the checkout: opens by itself at the same offer, and not at a changed one', async ({ page }) => {
    const user = await ready('offer-resume', 100, page);
    const offer = await offerNow(user);
    await backFromCheckout(page, user, offer.replace(/^\d+/, '1500'));
    const said = page.getByRole('alertdialog', { name: PACK.name });
    await expect(said).toContainText('It changed while you paid, so it wasn’t opened. Your money is in your balance.');
    await said.getByRole('button', { name: 'OK' }).click();
    expect(pulls(user)).toBe(0);
    await backFromCheckout(page, user, offer);
    await skipOpening(stageOf(page));
    expect(pulls(user)).toBe(1);
  });
});

test.describe('someone else signs in meanwhile', () => {
  /** A rip the server did, whose answer never came; the pack page can't say it is waiting either. */
  async function lostRip(page: Page, a: TestUser) {
    await openPack(page);
    const net = await loseAnswers(page, '/purchase');
    await page.route(onPath('/pulls'), (r) => r.abort());
    await ripButton(page).click();
    await expect.poll(() => pulls(a)).toBe(1);
    return net;
  }
  /** Back as the first one: Rip pack is that same rip, not another. */
  async function onceFor(page: Page, a: TestUser) {
    await signIn(page.context(), a);
    await openPack(page);
    await ripButton(page).click();
    await skipOpening(stageOf(page));
    expect(pulls(a), 'one pull for one tap').toBe(1);
    expect(await balance(a)).toBe(10_000 - PACK.price);
  }

  for (const theirs of ['goes through', 'is refused'] as const) {
    test(`their rip of the same pack in this tab ${theirs}: the first one's lost rip is still charged once`, async ({ page }) => {
      const [b, a] = [await ready('swap-b', 30, page), await ready('swap-a', 100, page)];
      const net = await lostRip(page, a);
      net.restore();
      await signIn(page.context(), b);
      await openPack(page);
      // Spent elsewhere since the page loaded.
      if (theirs === 'is refused') await ripPack(b, PACK.slug);
      await ripButton(page).click();
      if (theirs === 'is refused') await expect(stageOf(page).getByRole('button', { name: 'Add funds' })).toBeVisible();
      else await skipOpening(stageOf(page));
      expect(pulls(b)).toBe(1);
      await onceFor(page, a);
    });
  }

  test('a rip saved before a new version of the page: still charged once', async ({ page }) => {
    const a = await ready('swap-old', 100, page);
    const net = await lostRip(page, a);
    // The page before 2026-12-31, and after a rollback, looks under one name per pack: it's there too.
    const kept = await page.evaluate((id) => {
      const own = Object.keys(sessionStorage).find((k) => k.startsWith('attempt.purchase.') && k.endsWith(`.${id}`))!;
      const both = [own, own.slice(0, -id.length - 1)].map((k) => sessionStorage.getItem(k));
      // As that page leaves it.
      sessionStorage.removeItem(own);
      return both;
    }, a.id);
    expect(kept[1]).toBe(kept[0]);
    expect(JSON.parse(kept[1]!)).toMatchObject({ key: sql(`select key from idempotency_keys where principal = 'user:${a.id}' and scope like '%purchase%'`), userId: a.id });
    net.restore();
    await onceFor(page, a);
  });

  test('their newer pull, seen by this page before it hears of the switch, is not taken for this rip’s answer', async ({ page }) => {
    const [b, a] = [await ready('swap-seen-b', 30, page), await ready('swap-seen-a', 100, page)];
    const net = await lostRip(page, a);
    await page.reload();
    await expect(ripButton(page)).toBeEnabled();
    await signIn(page.context(), b);
    await ripPack(b, PACK.slug);
    await page.route(onPath('/me'), (r) => r.abort());
    await page.unroute(onPath('/pulls'));
    await page.route(onPath('/pulls'), (r) => r.continue());
    const seen = page.waitForResponse((r) => onPath('/pulls')(new URL(r.url())));
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange', { bubbles: true })));
    expect(await (await seen).json()).toMatchObject({ pulls: [{ status: 'revealed' }] });
    await page.waitForTimeout(500);
    await page.unrouteAll();
    await page.route(onPath('/pulls'), (r) => r.abort());
    net.restore();
    await onceFor(page, a);
  });

  test('Try again on the first one’s failed rip buys nothing for them', async ({ page }) => {
    const [b, a] = [await ready('swap-try-b', 100, page), await ready('swap-try-a', 100, page)];
    await openPack(page);
    let down = true;
    await page.route(onPath('/purchase'), (r) => (down ? r.abort() : r.fallback()));
    await ripButton(page).click();
    const stage = stageOf(page);
    await expect(stage.getByRole('button', { name: 'Try again' })).toBeVisible({ timeout: 20_000 });
    down = false;
    await signIn(page.context(), b);
    await stage.getByRole('button', { name: 'Try again' }).click();
    await taken(page, 'Another account is signed in now. Sign back in and check your collection.');
    expect([pulls(a), pulls(b)]).toEqual([0, 0]);
    expect(await balance(b)).toBe(10_000);
    await onceFor(page, a);
  });

  test('a rip tapped before they signed in, whose screen was still loading: bought for neither', async ({ page }) => {
    const [b, a] = [await ready('swap-chunk-b', 100, page), await ready('swap-chunk-a', 100, page)];
    const arrive = await holdStage(page);
    await openPack(page);
    await ripButton(page).click();
    await signIn(page.context(), b);
    await hear(page);
    arrive();
    await taken(page);
    await expect(stageOf(page)).toHaveCount(0);
    await page.waitForTimeout(1_500);
    expect([pulls(a), pulls(b)]).toEqual([0, 0]);
    await expect(ripButton(page)).toBeEnabled();
  });

  test('a Pay and rip waiting for its money never opens a pack with theirs', async ({ page }) => {
    const [b, a] = [await ready('swap-resume-b', 100, page), await ready('swap-resume-a', 10, page)];
    await backFromCheckout(page, a, await offerNow(a));
    await expect(page.getByRole('button', { name: 'Add funds and rip' })).toBeEnabled();
    await signIn(page.context(), b);
    await hear(page);
    await taken(page);
    await expect(ripButton(page)).toBeEnabled();
    await page.waitForTimeout(1_500);
    expect([pulls(a), pulls(b)]).toEqual([0, 0]);
  });

  test('a rip that came up short, and an open payment: both close, and neither is theirs to pay', async ({ page }) => {
    const [b, a] = [await ready('swap-short-b', 10, page), await ready('swap-short-a', 30, page)];
    await openPack(page);
    await ripPack(a, PACK.slug);
    await ripButton(page).click();
    await expect(stageOf(page).getByRole('button', { name: 'Add funds' })).toBeVisible();
    await signIn(page.context(), b);
    await hear(page);
    await taken(page);
    await expect(stageOf(page)).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Balance \$10\.00/ })).toBeVisible();

    // The payment itself, from a link.
    await page.goto(`/packs/${PACK.slug}?sheet=pay`);
    const pay = page.getByRole('dialog', { name: PACK.name, exact: true });
    await expect(pay.getByRole('button', { name: /^Pay/ })).toBeEnabled();
    await signIn(page.context(), a);
    await hear(page);
    await taken(page);
    await page.waitForTimeout(700);
    await expect(pay).toHaveCount(0);
    expect([await balance(a), await balance(b)]).toEqual([500, 1_000]);
  });

  for (const also of ['', '&resume=open']) {
    test(`a payment link is read once: on a busy phone the switch does not open it again for them${also && `, nor ${also}`}`, async ({ page }) => {
      const [a, b] = [await ready('swap-link-a', 15, page), await ready('swap-link-b', 10, page)];
      // The moment the link leaves the address, the other account is heard, and React's next turn waits
      // for that answer. The router's own update is the less urgent of the two, so it comes second.
      await page.addInitScript(() => {
        const w = window as unknown as { swap(): Promise<void>; turns(): void };
        const post = MessagePort.prototype.postMessage;
        const replace = history.replaceState;
        let held: (() => void)[] | null = null;
        w.turns = () => {
          held?.forEach((go) => go());
          held = null;
        };
        MessagePort.prototype.postMessage = function (this: MessagePort, ...args: unknown[]) {
          const go = () => Reflect.apply(post, this, args);
          if (held) held.push(go);
          else go();
        };
        history.replaceState = function (...args) {
          const linked = location.search.includes('sheet=pay');
          replace.apply(history, args);
          if (!linked || location.search.includes('sheet=pay')) return;
          history.replaceState = replace;
          held = [];
          void w.swap().then(() => setTimeout(w.turns, 300));
        };
      });
      await page.exposeFunction('swap', async () => {
        await signIn(page.context(), a);
        const me = page.waitForResponse((r) => new URL(r.url()).port === String(API_PORT) && new URL(r.url()).pathname === '/me');
        await hear(page);
        await (await me).finished();
      });
      await page.goto(`/packs/${PACK.slug}?sheet=pay${also}`);
      await taken(page);
      await expect(page.getByRole('button', { name: /^Balance \$15\.00/ })).toBeVisible();
      // The pack is in and nothing is still loading: a payment that was going to open has.
      await expect(page.getByRole('button', { name: 'Add funds and rip' })).toBeEnabled();
      await page.waitForLoadState('networkidle');
      await page.waitForTimeout(1_000);
      await expect(page.getByRole('dialog', { name: PACK.name, exact: true })).toHaveCount(0);
      expect([await balance(a), await balance(b)]).toEqual([1_500, 1_000]);
    });
  }

  test('an answer between hearing of the switch and drawing it leaves their balance alone', async ({ page }) => {
    // Slow CI machines hit that instant by themselves (31 Dec 2026): the new one saw the last one's balance.
    await page.addInitScript(() => {
      const real = window.fetch.bind(window);
      let heard = () => {};
      const switched = new Promise<void>((r) => (heard = r));
      window.fetch = async (...args) => {
        const res = await real(...args);
        const path = new URL(res.url).pathname;
        if (!path.endsWith('/purchase') && path !== '/me') return res;
        const text = await res.text();
        const body = async () => {
          if (path === '/me') {
            if ((window as unknown as { switching?: boolean }).switching) heard();
          } else {
            await switched;
            // After the page has taken in who is here, before it draws: no more than promises in between.
            for (let i = 0; i < 40; i++) await null;
          }
          return text;
        };
        return new Proxy(res, { get: (r, k) => (k === 'text' ? body : typeof r[k as 'clone'] === 'function' ? r[k as 'clone'].bind(r) : r[k as 'clone']) });
      };
    });
    const [b, a] = [await ready('swap-between-b', 40, page), await ready('swap-between-a', 100, page)];
    await openPack(page);
    await ripButton(page).click();
    await expect.poll(() => pulls(a)).toBe(1);
    await signIn(page.context(), b);
    await page.evaluate(() => ((window as unknown as { switching: boolean }).switching = true));
    await hear(page);
    await taken(page);
    await expect(page.getByRole('button', { name: /^Balance \$40\.00/ })).toBeVisible();
    expect([pulls(a), pulls(b)]).toEqual([1, 0]);
  });

  test('an answer that comes after the switch opens nothing and leaves their balance alone', async ({ page }) => {
    const [b, a] = [await ready('swap-late-b', 40, page), await ready('swap-late-a', 100, page)];
    await openPack(page);
    let answer = () => {};
    const held = new Promise<void>((r) => (answer = r));
    await page.route(onPath('/purchase'), async (r) => {
      if (r.request().method() !== 'POST') return r.fallback();
      const response = await r.fetch();
      await held;
      await r.fulfill({ response });
    });
    await ripButton(page).click();
    await expect.poll(() => pulls(a)).toBe(1);
    await signIn(page.context(), b);
    await hear(page);
    answer();
    await taken(page);
    await page.waitForTimeout(700);
    await expect(page.getByRole('button', { name: /^Balance \$40\.00/ })).toBeVisible();
    expect([pulls(a), pulls(b)]).toEqual([1, 0]);
  });

  for (const choice of ['Keep', 'Sell back'] as const) {
    test(`${choice} on the first one's pull: says who is signed in, not that it isn't found`, async ({ page }) => {
      const [b, a] = [await ready('swap-pull-b', 40, page), await ready('swap-pull-a', 100, page)];
      await openPack(page);
      await ripButton(page).click();
      await skipOpening(stageOf(page));
      await signIn(page.context(), b);
      await stageOf(page).getByRole('button', { name: new RegExp(`^${choice}`) }).click();
      await taken(page);
      await expect(stageOf(page)).toHaveCount(0);
      await expect(page.getByRole('button', { name: /^Balance \$40\.00/ })).toBeVisible();
      expect(sql(`select status from pulls where user_id = '${a.id}'`)).toBe('revealed');
    });
  }

  for (const choice of ['Sell back', 'Ship it'] as const) {
    test(`${choice} from the first one's collection: the same`, async ({ page }) => {
      const [b, a] = [await ready('swap-shelf-b', 65, page), await ready('swap-shelf-a', 100, page)];
      await ripPack(a, PACK.slug);
      // They have a bottle too, which the link must not open.
      await ripPack(b, PACK.slug);
      const id = sql(`select id from pulls where user_id = '${a.id}'`);
      await page.goto(`/collection?pull=${id}${choice === 'Ship it' ? '&sheet=ship' : ''}`);
      const button = page.getByRole('dialog').last().getByRole('button', { name: new RegExp(`^${choice}`) });
      if (choice === 'Ship it') await expect(page.getByRole('dialog', { name: 'Ship to me' })).toBeVisible();
      await expect(button).toBeEnabled();
      await signIn(page.context(), b);
      await button.click();
      await taken(page);
      await expect(page.getByRole('button', { name: /^Balance \$40\.00/ })).toBeVisible();
      // Their shelf loads, and a linked shipping form opens half a second after its bottle.
      await expect(page.locator('.shelf-bottle')).toBeVisible();
      await page.waitForTimeout(1_000);
      await expect(page.getByRole('dialog')).toHaveCount(0);
      expect(sql(`select status from pulls where user_id = '${a.id}'`)).toBe('revealed');
      expect([await balance(a), await balance(b)]).toEqual([7_500, 4_000]);
    });
  }

  test('Add funds opened by the first one adds nothing to theirs', async ({ page }) => {
    const [b, a] = [await ready('swap-funds-b', 10, page), await ready('swap-funds-a', 10, page)];
    await page.goto('/wallet?sheet=deposit');
    const sheet = page.getByRole('dialog', { name: 'Add funds' });
    await sheet.getByRole('button', { name: '$25', exact: true }).click();
    await signIn(page.context(), b);
    await sheet.getByRole('button', { name: 'Add $25.00' }).click();
    await taken(page, 'Another account is signed in now. Sign back in to add funds.');
    await expect(sheet).toHaveCount(0);
    expect([await balance(a), await balance(b)]).toEqual([1_000, 1_000]);
    await signIn(page.context(), a);
    await page.goto('/wallet?sheet=deposit');
    await sheet.getByRole('button', { name: '$25', exact: true }).click();
    await sheet.getByRole('button', { name: 'Add $25.00' }).click();
    await expect(sheet).toBeHidden();
    expect([await balance(a), await balance(b)]).toEqual([3_500, 1_000]);
  });
});

test.describe('two tabs or two phones', () => {
  test('sold on one, still open on the other: it says so, and never a dead button', async ({ page, context }) => {
    const user = await ready('two', 100, page);
    await openPack(page);
    await ripButton(page).click();
    const stage = stageOf(page);
    await skipOpening(stage);
    const id = sql(`select id from pulls where user_id = '${user.id}'`);
    await apiCall(user, 'POST', `/pulls/${id}/sell`, {}, true);
    await stage.getByRole('button', { name: /^Keep/ }).click();
    await expect(stage.getByText(/^Sold back for/)).toBeVisible();
    await expect(stage.getByRole('button', { name: /^(Keep|Ship it|Sell back)/ })).toHaveCount(0);
    expect(context.pages()).toHaveLength(1);
  });

  test('sold on one while the other is about to ship it: nothing charged, and it says so', async ({ page }) => {
    const user = await ready('two-ship', 100, page);
    await ripPack(user, PACK.slug);
    const id = sql(`select id from pulls where user_id = '${user.id}'`);
    await page.goto(`/collection?pull=${id}&sheet=ship`);
    const sheet = page.getByRole('dialog', { name: 'Ship to me' });
    await expect(sheet.getByRole('button', { name: 'Ship it' })).toBeEnabled();
    await apiCall(user, 'POST', `/pulls/${id}/sell`, {}, true);
    const had = await balance(user);
    await sheet.getByRole('button', { name: 'Ship it' }).click();
    await expect(sheet.getByRole('alert')).toHaveText('It’s no longer in your collection.');
    expect(count('shipments', user)).toBe(0);
    expect(await balance(user)).toBe(had);
  });

  test('the money was spent on the other one: Add funds, with the real balance', async ({ page }) => {
    const user = await ready('two-spent', 30, page);
    await openPack(page);
    await ripPack(user, PACK.slug);
    await ripButton(page).click();
    const stage = stageOf(page);
    await expect(stage.getByRole('button', { name: 'Add funds' })).toBeVisible();
    expect(pulls(user)).toBe(1);
    await stage.getByRole('button', { name: 'Add funds' }).click();
    await expect(page.getByRole('dialog', { name: PACK.name }).getByRole('button', { name: /^(Pay|Add) \$20\.00/ })).toBeVisible();
  });
});

test.describe('the pack moves while it is open', () => {
  test('taken off sale: nothing charged, and a way back', async ({ page }) => {
    const user = await ready('paused', 100, page);
    await openPack(page);
    await page.route(onPath('/purchase'), (r) =>
      r.request().method() === 'OPTIONS' ? r.fallback() : r.fulfill({ status: 409, json: { error: { code: 'PACK_UNAVAILABLE', message: 'This pack is not on sale right now' } } }),
    );
    await ripButton(page).click();
    await expect(stageOf(page).getByRole('alert')).toContainText('This pack is not on sale right now');
    await stageOf(page).getByRole('button', { name: 'Back to pack' }).click();
    await expect(ripButton(page)).toBeVisible();
    expect(await balance(user)).toBe(10_000);
  });

  test('a pull its store no longer has: still theirs, and it ships', async ({ page }) => {
    const user = await ready('sold-out', 100, page);
    await openPack(page);
    await ripButton(page).click();
    await skipOpening(stageOf(page));
    // The nightly store check finds it sold out.
    sql(`insert into product_prices (product_key, as_of, updated_at, in_stock, retail_cents, source)
         select i.product_key, now(), now(), false, i.fmv_cents, 'e2e' from pulls p join items i on i.id = p.item_id where p.user_id = '${user.id}' and i.product_key is not null
         on conflict do nothing`);
    await stageOf(page).getByRole('button', { name: /^Ship it/ }).click();
    const sheet = page.getByRole('dialog', { name: 'Ship to me' });
    await sheet.getByRole('button', { name: 'Ship it' }).click();
    await expect(sheet.getByText('On its way soon')).toBeVisible();
  });
});

test.describe('a deploy in the middle', () => {
  const down = (r: Route) => (r.request().method() === 'OPTIONS' ? r.fallback() : r.fulfill({ status: 503, contentType: 'text/html', body: '<html>upstream</html>' }));

  test('a rip through two 503s: it opens by itself, charged once', async ({ page }) => {
    const user = await ready('deploy-rip', 100, page);
    await openPack(page);
    let left = 2;
    await page.route(onPath('/purchase'), (r) => (r.request().method() !== 'OPTIONS' && left-- > 0 ? down(r) : r.fallback()));
    await ripButton(page).click();
    await skipOpening(stageOf(page));
    expect(pulls(user)).toBe(1);
  });

  test('down for longer: it says so, and Try again opens it, charged once', async ({ page }) => {
    const user = await ready('deploy-long', 100, page);
    await openPack(page);
    let up = false;
    await page.route(onPath('/purchase'), (r) => (up ? r.fallback() : down(r)));
    await ripButton(page).click();
    const again = stageOf(page).getByRole('button', { name: 'Try again' });
    await expect(again).toBeVisible({ timeout: 20_000 });
    up = true;
    await again.click();
    await skipOpening(stageOf(page));
    expect(pulls(user)).toBe(1);
  });

  test('everything is down as they arrive: it says so, and Try again opens the site, still signed in', async ({ page }) => {
    await ready('deploy-all', 100, page);
    let up = false;
    let asked = Date.now();
    await page.route((url) => url.port === String(API_PORT), (r) => {
      asked = Date.now();
      return up ? r.fallback() : down(r);
    });
    await page.goto(`/packs/${PACK.slug}`);
    const again = page.getByRole('button', { name: 'Try again' });
    await expect(again).toBeVisible({ timeout: 20_000 });
    // Every try of its own has ended (they are at most 2 s apart; in development React loads twice), so
    // only the tap can bring the site back.
    await expect.poll(() => Date.now() - asked, { timeout: 60_000 }).toBeGreaterThan(5_000);
    up = true;
    await again.click();
    await expect(ripButton(page)).toBeEnabled();
    await expect(page.getByText('$100.00').first()).toBeVisible();
  });

  test('keeping through a 503: it is kept', async ({ page }) => {
    const user = await ready('deploy-keep', 100, page);
    await openPack(page);
    await ripButton(page).click();
    await skipOpening(stageOf(page));
    let left = 1;
    await page.route(onPath('/vault'), (r) => (r.request().method() === 'POST' && left-- > 0 ? down(r) : r.fallback()));
    await stageOf(page).getByRole('button', { name: /^Keep/ }).click();
    await expect(stageOf(page).getByText('In your collection')).toBeVisible();
    expect(sql(`select status from pulls where user_id = '${user.id}'`)).toBe('vaulted');
  });
});
