/**
 * A creator's link opened inside Instagram or TikTok: the way out to Safari or Chrome is on the pack
 * page, the sign-in sheet and the payment, and it works when the app blocks everything it tries (W7).
 */
import { expect, test, type Page } from '@playwright/test';
import { createUser, signIn } from './support/backend';
import { gate } from './support/ui';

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

test('a real browser never sees it', async ({ page }) => {
  await page.goto(PACK);
  await expect(page.getByRole('button', { name: 'Rip pack' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Open in (Safari|Chrome)$/ })).toHaveCount(0);
});
