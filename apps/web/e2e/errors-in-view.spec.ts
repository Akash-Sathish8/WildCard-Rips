/**
 * What went wrong is said where they're looking. With the keyboard up on a small phone, sign-up's errors came in
 * behind it: a wrong code, and nothing seemed to happen.
 */
import { expect, test, type Page } from '@playwright/test';
import { ops, uniqueEmail } from './support/backend';
import { gate, submitEmailAndPassword } from './support/ui';

/** iPhone SE in Safari with its bars; its keyboard covers the page, and only visualViewport says so. */
const SCREEN = { width: 375, height: 548 };
const KEYBOARD = 260;

test.use(process.env.WALK_SHOTS ? { viewport: SCREEN, deviceScaleFactor: 2 } : { viewport: SCREEN });

async function signUpWithKeyboard(page: Page) {
  await page.addInitScript((height) => {
    // Up from the first field on: as on an iPhone, tapping a button leaves it up.
    let up = false;
    Object.defineProperty(window.visualViewport!, 'height', { get: () => (up ? window.innerHeight - height : window.innerHeight) });
    const say = () => {
      up ||= !!document.activeElement?.matches('input');
      window.visualViewport!.dispatchEvent(new Event('resize'));
      const drawn = document.getElementById('e2e-keyboard') ?? document.documentElement.appendChild(Object.assign(document.createElement('div'), { id: 'e2e-keyboard' }));
      drawn.setAttribute('style', `position:fixed;inset:auto 0 0;height:${up ? height : 0}px;background:#3a3a55;z-index:9999;pointer-events:none`);
    };
    document.addEventListener('focusin', say);
  }, KEYBOARD);
  await page.goto('/packs/daily-wear');
  await page.getByRole('button', { name: 'Rip pack', exact: true }).click();
  await gate(page).getByRole('textbox', { name: 'Email' }).focus();
}

async function seen(page: Page, words: string | RegExp, name: string) {
  const alert = gate(page).getByRole('alert');
  await expect(alert).toHaveText(words);
  await expect(async () => {
    const b = (await alert.boundingBox())!;
    expect(b.y).toBeGreaterThanOrEqual(0);
    expect(b.y + b.height).toBeLessThanOrEqual(SCREEN.height - KEYBOARD);
  }).toPass({ timeout: 4_000 });
  // Still there once everything has settled.
  await page.waitForTimeout(900);
  if (process.env.WALK_SHOTS) await page.screenshot({ path: `${process.env.WALK_SHOTS}/${name}.png` });
  const b = (await alert.boundingBox())!;
  expect(b.y + b.height).toBeLessThanOrEqual(SCREEN.height - KEYBOARD);
}

test.describe('with the keyboard up on a small iPhone', () => {
  test.beforeEach(() => test.skip(!test.info().project.name.endsWith('phone'), 'a phone’s keyboard'));

  test('a wrong code says so above the keyboard, twice', async ({ page }) => {
    await signUpWithKeyboard(page);
    const email = uniqueEmail('oops');
    ops('invite:add', email);
    await submitEmailAndPassword(page, email, 'a long password');
    const code = gate(page).getByRole('textbox', { name: '6-digit code' });
    await expect(code).toBeVisible();
    await code.fill('000000');
    await seen(page, 'That code is invalid or expired', 'wrong-code');
    await code.fill('00000');
    await code.fill('000001');
    await seen(page, 'That code is invalid or expired', 'wrong-code-again');
  });

  test('a press that starts on the sheet and ends beside it leaves the sheet open; a tap beside it closes it', async ({ page }) => {
    await page.goto('/packs/daily-wear');
    await page.getByRole('button', { name: 'Rip pack', exact: true }).click();
    const sheet = gate(page);
    await expect(sheet.getByRole('textbox', { name: 'Email' })).toBeVisible();
    await page.waitForTimeout(700);
    const box = (await sheet.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + 60);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, box.y - 12);
    await page.mouse.up();
    await page.waitForTimeout(600);
    await expect(sheet).toBeVisible();
    await page.mouse.click(box.x + box.width / 2, box.y - 12);
    await expect(sheet).toHaveCount(0);
  });

  test('no connection: Continue says so above the keyboard', async ({ page }) => {
    await signUpWithKeyboard(page);
    await page.route('**/auth/email/start', (route) => (route.request().method() === 'POST' ? route.abort() : route.fallback()));
    const sheet = gate(page);
    await sheet.getByRole('textbox', { name: 'Email' }).fill('someone@example.com');
    await sheet.getByLabel('Password', { exact: true }).fill('a long password');
    // From the sheet's top, as in Safari: Chrome had scrolled it to the password, where the line happened to fit.
    await page.waitForTimeout(600);
    await sheet.getByRole('textbox', { name: 'Email' }).evaluate((el) => el.closest('.sheet')!.scrollTo(0, 0));
    // The keyboard's own Go.
    await page.keyboard.press('Enter');
    await seen(page, /\w/, 'no-connection');
  });
});
