/**
 * A creator's link opened inside Instagram or TikTok: the way out to Safari or Chrome is on the pack
 * page, the sign-in sheet and the payment, and it works when the app blocks everything it tries (W7).
 */
import { expect, test, type Page } from '@playwright/test';
import { API_PORT } from './env';
import { createUser, ops, signIn, uniqueEmail } from './support/backend';
import { enterCode, expectPacks, gate, submitEmailAndPassword } from './support/ui';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 357.0.0.25.101';
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 7; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0 Mobile Safari/537.36 BytedanceWebview/d8a21c6';
const PACK = '/packs/her-niche-reserve';

/** The app's browser, with or without a clipboard. */
async function inside(page: Page, userAgent: string, clipboard: boolean): Promise<void> {
  await page.addInitScript(
    ([ua, ok]) => {
      Object.defineProperty(navigator, 'userAgent', { get: () => ua });
      const writeText = async (text: string) => {
        if (!ok) throw new Error('blocked');
        (window as unknown as { copied: string }).copied = text;
      };
      Object.defineProperty(navigator, 'clipboard', { get: () => ({ writeText }) });
    },
    [userAgent, clipboard] as const,
  );
}

test('Instagram on iPhone: the pack page and the sign-in sheet both lead to Safari, with the link copied', async ({ page }) => {
  await inside(page, IPHONE, true);
  await page.goto(`${PACK}?utm_source=creator`);
  const way = page.getByRole('main').getByRole('group', { name: 'Open in Safari' });
  await expect(way).toContainText('Apple Pay and one-tap sign-in work there.');
  await way.getByRole('button', { name: 'Open in Safari' }).click();
  await expect(way.getByRole('status')).toHaveText('Link copied. Paste it in Safari, or tap ••• here and open in browser.');
  expect(await page.evaluate(() => (window as unknown as { copied: string }).copied)).toContain(`${PACK}?utm_source=creator`);

  await page.getByRole('button', { name: 'Rip pack' }).click();
  await expect(gate(page).getByRole('button', { name: 'Open in Safari' })).toBeVisible();
  // Email still works here, for anyone who stays.
  await expect(gate(page).getByRole('textbox', { name: 'Email' })).toBeVisible();
});

test('TikTok on Android, no clipboard: it says how to get to Chrome, and the payment has it too', async ({ page, context }) => {
  await inside(page, ANDROID, false);
  await signIn(context, createUser({ tag: 'inapp' }));
  await page.goto('/wallet?sheet=deposit');
  const way = page.getByRole('dialog', { name: 'Add funds' }).getByRole('group', { name: 'Open in Chrome' });
  await expect(way).toContainText('Google Pay works there. You’ll sign in again.');
  await way.getByRole('button', { name: 'Open in Chrome' }).click();
  await expect(way.getByRole('status')).toHaveText('Tap ••• at the top, then open in browser.');
});

/** From a creator's link to an account, and what the sign-up said about whose link it was. */
async function signUp(page: Page, tag: string): Promise<{ creator?: string }> {
  const email = uniqueEmail(tag);
  ops('invite:add', email);
  const started = await submitEmailAndPassword(page, email, 'a long password');
  const made = page.waitForRequest((r) => r.url().endsWith('/auth/email/verify'));
  await enterCode(page, email, started);
  return (await made).postDataJSON() as { creator?: string };
}

test('a creator’s link: the first one counts, through other pages and visits, and goes only with the sign-up', async ({ page }) => {
  const told: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes(`:${API_PORT}/`) && `${r.url()} ${r.postData() ?? ''}`.includes('maya')) told.push(new URL(r.url()).pathname);
  });
  await page.goto('/?c=Maya.Scents');
  await expectPacks(page);
  await page.goto('/packs/daily-wear?c=jo&utm_source=x');
  await expect(page.getByRole('button', { name: /^Rip pack$|to rip$/ })).toBeVisible();
  await page.goto('/packs/her-niche-reserve');
  await page.getByRole('button', { name: 'Rip pack' }).click();
  expect(told).toEqual([]);
  expect((await signUp(page, 'creator')).creator).toBe('maya.scents');
  expect(told).toEqual(['/auth/email/verify']);
});

test('no creator, no mention of one', async ({ page }) => {
  await page.goto(`${PACK}?c=%3Cscript%3E`);
  await page.getByRole('button', { name: 'Rip pack' }).click();
  expect('creator' in (await signUp(page, 'no-creator'))).toBe(false);
});

test('Instagram: the creator goes along to Safari, from any page, by our button or the app’s own menu', async ({ page, browser }) => {
  await inside(page, IPHONE, true);
  await page.goto('/packs?c=maya');
  await expectPacks(page);
  // Around the site, by its own links: the address loses its ?c= on the way.
  await page.getByRole('button', { name: /^View pack, / }).first().click();
  const way = page.getByRole('main').getByRole('group', { name: 'Open in Safari' });
  await expect(way).toBeVisible();
  await expect(page).toHaveURL(/\/packs\/[^?]+\?(.*&)?c=maya$/);
  await way.getByRole('button', { name: 'Open in Safari' }).click();
  await expect(way.getByRole('status')).toContainText('Link copied.');
  const link = await page.evaluate(() => (window as unknown as { copied: string }).copied);
  expect(link).toBe(page.url());

  // The phone's own browser, which has never been here.
  const safari = await browser.newContext({ viewport: page.viewportSize() });
  const there = await safari.newPage();
  await there.goto(link);
  await there.getByRole('button', { name: /^Rip pack$|to rip$/ }).click();
  expect((await signUp(there, 'carried')).creator).toBe('maya');
  await safari.close();
});

test('a real browser never sees it', async ({ page }) => {
  await page.goto(PACK);
  await expect(page.getByRole('button', { name: 'Rip pack' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Open in (Safari|Chrome)$/ })).toHaveCount(0);
});
