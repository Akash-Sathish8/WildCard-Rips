/**
 * No dead ends on money screens. From the 12 Dec 2026 user test:
 *  - new-player-01: Rip another stayed bright with too little balance; the vault started, then failed.
 *  - chaos-01: a server error on a rip showed "Something went wrong" and no button.
 *  - chaos-02: Collection kept "Can't connect" after the signal came back.
 *  - chaos-03: a rip left by Back mid-opening was charged and nothing said where it went.
 *  - chaos-04, new-player-07: junk in an amount field kept paying the last amount.
 *  - new-player-05: the Collection sheet's Sell back sat on "Offer updating…".
 */
import { expect, test, type Page } from '@playwright/test';
import { API_PORT } from './env';
import { apiCall, createUser, deposit, ripPack, signIn, sql } from './support/backend';
import { gate, openEmailSignIn, openTab } from './support/ui';

/** The $25 Jack (For Him): cheap, and its pool stays in band after a few pulls. */
const PACK = { slug: 'daily-wear', name: 'Jack', price: 2_500 };

test.beforeEach(() => {
  test.skip(!test.info().project.name.endsWith('-phone'), 'phone first');
});

async function openPackAndRip(page: Page): Promise<void> {
  await page.goto(`/packs/${PACK.slug}`);
  await expect(page.getByRole('heading', { name: PACK.name, level: 2 })).toBeVisible();
  await page.getByRole('button', { name: 'Rip pack' }).click();
}

test('Rip another with too little left says Add funds and rip, and opens Add funds without a rip', async ({ page, context }) => {
  const user = createUser({ tag: 'short-again' });
  await deposit(user, 30);
  await signIn(context, user);
  await openPackAndRip(page);
  const stage = page.getByRole('dialog', { name: `Opening ${PACK.name}` });
  const vault = stage.getByRole('img', { name: /^Vault open\./ });
  await expect(vault).toBeVisible();
  const box = (await vault.boundingBox())!;
  await vault.tap({ position: { x: box.width / 2, y: box.height * 0.2 } });
  await stage.getByRole('button', { name: /^Keep/ }).click();
  await expect(stage.getByText('In your collection')).toBeVisible();

  // $5 left for a $25 pack.
  let purchases = 0;
  page.on('request', (r) => {
    if (r.url().includes('/purchase')) purchases++;
  });
  await expect(stage.getByRole('button', { name: /^Rip another/ })).toHaveCount(0);
  await stage.getByRole('button', { name: 'Add funds and rip · $25' }).click();
  // The pack page's own Pay and rip: the shortfall from a card, then the rip.
  const pay = page.getByRole('dialog', { name: PACK.name });
  // Tax is added on top: the button doesn't promise less than the card is charged.
  await expect(pay.getByRole('button', { name: 'Pay $20.00 + tax' })).toBeVisible();
  expect(purchases, 'no rip was tried').toBe(0);
});

test('a rip refused by a server error has Try again', async ({ page, context }) => {
  const user = createUser({ tag: 'rip-500' });
  await deposit(user, 100);
  await signIn(context, user);
  let fail = true;
  await page.route(
    (url) => url.port === String(API_PORT) && url.pathname.endsWith('/purchase'),
    (route) => (fail ? route.fulfill({ status: 500, json: { error: { code: 'INTERNAL', message: 'Internal Server Error' } } }) : route.fallback()),
  );
  await openPackAndRip(page);
  const stage = page.getByRole('dialog', { name: `Opening ${PACK.name}` });
  await expect(stage.getByText('Something went wrong on our side.')).toBeVisible();
  fail = false;
  await stage.getByRole('button', { name: 'Try again' }).click();
  await expect(stage.getByRole('img', { name: /^Vault open\./ })).toBeVisible();
});

test('Collection loads by itself when the connection comes back', async ({ page, context }) => {
  const user = createUser({ tag: 'offline' });
  await deposit(user, 100);
  await ripPack(user, PACK.slug);
  await signIn(context, user);
  // The screen's code is in (a first visit), then the signal goes and it is opened again.
  await page.goto('/collection');
  await expect(page.getByRole('heading', { name: 'Collection', level: 1 })).toBeVisible();
  await openTab(page, 'Packs');
  await context.setOffline(true);
  await openTab(page, 'Collection');
  await expect(page.getByText(/Can.t connect/)).toBeVisible();
  await context.setOffline(false);
  await expect(page.getByText(/Can.t connect/)).toHaveCount(0, { timeout: 10_000 });
  await expect(page.locator('main')).toContainText('$');
});

test('a rip left undecided: the pack page says the bottle is waiting and opens it', async ({ page, context }) => {
  const user = createUser({ tag: 'waiting' });
  await deposit(user, 100);
  await ripPack(user, PACK.slug);
  await signIn(context, user);
  await page.goto(`/packs/${PACK.slug}`);
  const note = page.getByRole('status').filter({ hasText: 'Your bottle is waiting' });
  await expect(note).toBeVisible();
  await note.getByRole('button', { name: 'Open' }).click();
  await expect(page).toHaveURL(/\/collection\?pull=/);
  await expect(page.getByRole('dialog').filter({ hasText: /Sell back/ })).toBeVisible();
});

test('Add funds: an amount that is not dollars and cents is refused with a reason', async ({ page, context }) => {
  const user = createUser({ tag: 'amount' });
  await deposit(user, 100);
  await signIn(context, user);
  await page.goto('/wallet');
  await page.getByRole('region', { name: 'Balance' }).getByRole('button', { name: 'Add funds' }).click();
  const sheet = page.getByRole('dialog', { name: 'Add funds' });
  const field = sheet.getByRole('textbox', { name: 'Other amount' });
  for (const junk of ['abc', '-10', '10.001']) {
    await field.fill(junk);
    await expect(sheet.getByText('Enter dollars and cents, like 25 or 25.50')).toBeVisible();
    await expect(sheet.getByRole('button', { name: 'Add funds', exact: true })).toBeDisabled();
  }
  await field.fill('');
  await field.fill('3');
  await expect(sheet.getByText('Minimum $10.00')).toBeVisible();
  await field.fill('');
  await field.fill('25.50');
  await expect(sheet.getByRole('button', { name: 'Add $25.50' })).toBeEnabled();
  expect(await field.getAttribute('maxlength')).toBe('10');
});

test('the Collection sheet asks for the new sell offer when the window ends', async ({ page, context }) => {
  const user = createUser({ tag: 'offer' });
  await deposit(user, 100);
  await ripPack(user, PACK.slug);
  await signIn(context, user);
  // The offer's window ends two seconds after the sheet opens.
  await page.route(
    (url) => url.port === String(API_PORT) && url.pathname === '/vault',
    async (route) => {
      const res = await route.fetch();
      const body = (await res.json()) as { items: { buyback: { nextChangeAt: string | null } }[] };
      for (const i of body.items) i.buyback.nextChangeAt = new Date(Date.now() + 2000).toISOString();
      await route.fulfill({ response: res, json: body });
    },
  );
  await page.goto('/collection?sheet=item');
  await expect(page.getByRole('dialog').filter({ hasText: /Sell back/ })).toBeVisible();
  const asked = await page.waitForRequest((r) => /\/pulls\/[^/]+$/.test(new URL(r.url()).pathname) && r.method() === 'GET', { timeout: 8000 });
  expect(asked).toBeTruthy();
});

test('a short password is caught beside the field, before Continue', async ({ page }) => {
  await page.goto('/profile');
  await openEmailSignIn(page);
  const sheet = gate(page);
  await sheet.getByRole('textbox', { name: 'Email' }).fill('someone@example.com');
  await sheet.getByLabel('Password', { exact: true }).fill('abc12');
  await expect(sheet.getByText('At least 8 characters.')).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Continue', exact: true })).toBeDisabled();
  await sheet.getByLabel('Password', { exact: true }).fill('abc12345');
  await expect(sheet.getByRole('button', { name: 'Continue', exact: true })).toBeEnabled();
});

test('a bottle sold in another tab: the sheet says Sold back, with no dead buttons', async ({ page, context }) => {
  const user = createUser({ tag: 'two-tabs' });
  await deposit(user, 100);
  await ripPack(user, PACK.slug);
  await signIn(context, user);
  await page.goto('/collection?sheet=item');
  const sheet = page.getByRole('dialog').filter({ hasText: /Sell back/ });
  await expect(sheet).toBeVisible();
  // The other tab sells it.
  const { pulls } = await apiCall<{ pulls: { id: string }[] }>(user, 'GET', '/pulls?limit=1');
  await apiCall(user, 'POST', `/pulls/${pulls[0]!.id}/sell`, {}, true);
  await sheet.getByRole('button', { name: /^Sell back/ }).click();
  const after = page.getByRole('dialog').filter({ hasText: 'Sold back' });
  await expect(after).toBeVisible();
  await expect(after.getByRole('button', { name: /^Sell back/ })).toHaveCount(0);
  await expect(after.getByRole('button', { name: 'Ship it' })).toHaveCount(0);
  await expect(after.getByRole('alert')).toHaveCount(0);
});

test('the session ends on the decision panel: Sign in, not OK', async ({ page, context }) => {
  const user = createUser({ tag: 'ended' });
  await deposit(user, 100);
  await signIn(context, user);
  await openPackAndRip(page);
  const stage = page.getByRole('dialog', { name: `Opening ${PACK.name}` });
  const vault = stage.getByRole('img', { name: /^Vault open\./ });
  await expect(vault).toBeVisible();
  const box = (await vault.boundingBox())!;
  await vault.tap({ position: { x: box.width / 2, y: box.height * 0.2 } });
  const sell = stage.getByRole('button', { name: /^Sell back \$/ });
  await expect(sell).toBeVisible();
  await context.clearCookies();
  await sell.click();
  await stage.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(gate(page)).toBeVisible();
  await expect(stage).toBeHidden();
  // The sign-in sheet opened while the stage still held the page still: once both are gone,
  // the page scrolls again (it used to stay frozen until a reload).
  await page.keyboard.press('Escape');
  await expect(gate(page)).toBeHidden();
  await expect.poll(() => page.evaluate(() => document.body.style.overflow)).toBe('');
});

test('Delete account offers Withdraw first when there is money to take out', async ({ page, context }) => {
  const user = createUser({ tag: 'delete-money' });
  await deposit(user, 100);
  // Played and sold back: withdrawable (a pull is random, so sell until it passes $10).
  const { packs } = await apiCall<{ packs: { id: string; priceCents: string }[] }>(user, 'GET', '/packs');
  const pack = packs.find((p) => p.priceCents === '2500')!;
  let sold = 0n;
  for (let i = 0; i < 4 && sold < 1000n; i++) {
    const { pull } = await apiCall<{ pull: { id: string } }>(user, 'POST', `/packs/${pack.id}/purchase`, { expectedPriceCents: pack.priceCents }, true);
    const { soldForCents } = await apiCall<{ soldForCents: string }>(user, 'POST', `/pulls/${pull.id}/sell`, {}, true);
    sold += BigInt(soldForCents);
  }
  // The rest of the $100 played too (added funds that still buy a pack go on rips first).
  sql(`update users set unplayed_deposit_cents = 0 where id = '${user.id}'`);
  await signIn(context, user);
  await page.goto('/profile');
  await page.getByRole('button', { name: 'Delete account' }).click();
  const confirm = page.getByRole('alertdialog', { name: 'Delete your account?' });
  await confirm.getByRole('button', { name: 'Withdraw first' }).click();
  await expect(page).toHaveURL(/\/wallet$/);
});

test('Home address: a short ZIP says why, and 00000 is refused', async ({ page, context }) => {
  await signIn(context, createUser({ tag: 'zip' }));
  await page.goto('/wallet');
  await page.getByRole('region', { name: 'Balance' }).getByRole('button', { name: 'Add funds' }).click();
  const sheet = page.getByRole('dialog', { name: 'Add funds' });
  await sheet.getByRole('button', { name: '$100', exact: true }).click();
  await sheet.getByRole('button', { name: 'Add $100.00' }).click();
  const details = page.getByRole('dialog', { name: 'Your details' });
  await details.getByRole('textbox', { name: 'First name' }).fill('Avery');
  await details.getByRole('textbox', { name: 'Last name' }).fill('Tester');
  await details.getByLabel('Birthday').fill('1990-04-12');
  await details.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(details.getByRole('heading', { name: 'Home address' })).toBeVisible();
  const zip = details.getByRole('textbox', { name: 'ZIP code' });
  await zip.fill('2751');
  await expect(details.getByText('ZIP codes have 5 digits.')).toBeVisible();
  await zip.fill('00000');
  await expect(details.getByText('Enter a real ZIP code.')).toBeVisible();
  expect(await details.getByRole('textbox', { name: 'City' }).getAttribute('maxlength')).toBe('60');
});

test('a legal name that is not letters is caught beside the field', async ({ page, context }) => {
  await signIn(context, createUser({ tag: 'emoji' }));
  await page.goto('/wallet');
  await page.getByRole('region', { name: 'Balance' }).getByRole('button', { name: 'Add funds' }).click();
  const sheet = page.getByRole('dialog', { name: 'Add funds' });
  await sheet.getByRole('button', { name: 'Add $100.00' }).click();
  const details = page.getByRole('dialog', { name: 'Your details' });
  await details.getByRole('textbox', { name: 'First name' }).fill('😀');
  await details.getByRole('textbox', { name: 'Last name' }).fill('Tester');
  await expect(details.getByText('Use letters as on your ID.')).toBeVisible();
});

test("Share inside Instagram's own browser says what it could do, beside the icon, and never claims a save", async ({ page, context }) => {
  // An app's browser on Android: no share sheet, downloads ignored, and here no clipboard either.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'userAgent', { get: () => 'Mozilla/5.0 (Linux; Android 14; wv) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36 Instagram 350.0' });
    Object.defineProperty(navigator, 'share', { value: undefined });
    Object.defineProperty(navigator, 'canShare', { value: undefined });
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.reject(new DOMException('denied', 'NotAllowedError')) } });
  });
  const user = createUser({ tag: 'share-in-app' });
  await deposit(user, 100);
  await signIn(context, user);
  await openPackAndRip(page);
  const stage = page.getByRole('dialog', { name: `Opening ${PACK.name}` });
  const vault = stage.getByRole('img', { name: /^Vault open\./ });
  await expect(vault).toBeVisible();
  const box = (await vault.boundingBox())!;
  await vault.tap({ position: { x: box.width / 2, y: box.height * 0.2 } });
  await stage.getByRole('button', { name: /^Sell back \$/ }).click();
  await expect(stage.getByText(/^Sold back for /)).toBeVisible();
  let downloaded = false;
  page.on('download', () => (downloaded = true));
  await stage.getByRole('button', { name: 'Share this pull' }).click();
  await expect(stage.getByText('Can’t share from here. Open the site in your browser.', { exact: true }).first()).toBeVisible();
  await expect(stage.getByText('Card saved. Link copied.')).toHaveCount(0);
  expect(downloaded).toBe(false);
});

test('a screen reader hears full value ending 30 s ahead, and the sale once the sheet closes', async ({ page, context }) => {
  const user = createUser({ tag: 'heard' });
  await deposit(user, 100);
  await ripPack(user, PACK.slug);
  await signIn(context, user);
  // Full value has 32 s left on the copy this page gets (the server's own window is longer).
  await page.route(new RegExp(`:${API_PORT}/(vault|pulls)(\\?|/|$)`), async (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    const res = await route.fetch();
    const body = (await res.json()) as unknown;
    const soon = new Date(Date.now() + 32_000).toISOString();
    const walk = (v: unknown): void => {
      if (Array.isArray(v)) return v.forEach(walk);
      if (v && typeof v === 'object') {
        const o = v as Record<string, unknown>;
        const b = o.buyback as { bps?: number; nextChangeAt?: string | null } | undefined;
        if (b && b.bps === 10_000 && b.nextChangeAt) b.nextChangeAt = soon;
        Object.values(o).forEach(walk);
      }
    };
    walk(body);
    await route.fulfill({ response: res, json: body });
  });
  await page.goto('/collection?sheet=item');
  const sheet = page.getByRole('dialog').filter({ hasText: /Sell back/ });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByTestId('offer-warning')).toHaveText('Full value ends in 30 seconds. Then 90%.', { timeout: 10_000 });
  await sheet.getByRole('button', { name: /^Sell back/ }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByTestId('announcer')).toHaveText(/^Sold back for \$\d/);
});
