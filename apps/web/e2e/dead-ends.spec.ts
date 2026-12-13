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
import { createUser, deposit, ripPack, signIn } from './support/backend';
import { openTab } from './support/ui';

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

test('Rip another with too little left says Pay and rip, and opens Add funds without a rip', async ({ page, context }) => {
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
  await stage.getByRole('button', { name: 'Pay and rip · $25' }).click();
  // The pack page's own Pay and rip: the shortfall from a card, then the rip.
  const pay = page.getByRole('dialog', { name: PACK.name });
  await expect(pay.getByRole('button', { name: 'Pay $20.00' })).toBeVisible();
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
