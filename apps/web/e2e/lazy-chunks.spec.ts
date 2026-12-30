/**
 * Lazy-chunk resilience on /packs/daily-wear:
 * - Blocking preview-only ItemStage never blocks Rip or Sign in, and focus lands inside the dialog.
 * - Delaying AccountStep / EligibilityStep still opens the Sign-in dialog immediately with focus inside.
 * - Delaying RipStage / DepositSheet still lets a funded player tap Rip (with odds & pool already visible)
 *   and opens the rip stage once the chunk arrives.
 */
import { expect, test, type Locator } from '@playwright/test';
import { createUser, deposit, signIn } from './support/backend';

const PACK_URL = '/packs/daily-wear';

async function expectFocusIn(dialog: Locator) {
  await expect
    .poll(() => dialog.evaluate((el) => el.contains(document.activeElement)), {
      message: 'focus should move inside the open dialog',
    })
    .toBe(true);
}

test('blocked ItemStage does not affect Rip or Sign in, and focus moves into the dialog', async ({ page }) => {
  await page.route(/\/ItemStage\.tsx/, (route) => route.abort());
  await page.goto(PACK_URL);

  // Odds board and pool are on the page before Rip is tapped.
  await expect(page.getByRole('button', { name: 'Provable Odds' })).toBeVisible();
  await expect(page.getByRole('heading', { name: /Every bottle in this pack|What’s in this pack|Pool/i }).or(page.locator('.pk-pool'))).toBeVisible();

  // Tapping Rip pack opens the sign-in dialog with focus inside.
  await page.getByRole('button', { name: /Rip pack/i }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expectFocusIn(dialog);
  await expect(dialog.getByRole('textbox', { name: 'Email' })).toBeVisible();

  // Dismiss and tap Sign in: dialog opens with focus inside.
  await dialog.getByRole('button', { name: /Close|Cancel/i }).click();
  await expect(dialog).toBeHidden();
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(dialog).toBeVisible();
  await expectFocusIn(dialog);
});

test('delayed AccountStep and EligibilityStep still open the dialog immediately with focus inside', async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(/\/(AccountStep|EligibilityStep)\.tsx/, async (route) => {
    await held;
    await route.continue();
  });

  await page.goto(PACK_URL);
  await expect(page.getByRole('button', { name: 'Provable Odds' })).toBeVisible();

  // Tap Rip pack while AccountStep is still in flight: dialog opens immediately with focus inside.
  await page.getByRole('button', { name: /Rip pack/i }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('status', { name: 'Loading' })).toBeVisible();
  await expectFocusIn(dialog);

  // Releasing the chunk renders the email input inside the same dialog.
  release();
  await expect(dialog.getByRole('textbox', { name: 'Email' })).toBeVisible();
  await expectFocusIn(dialog);
});

test('delayed RipStage and DepositSheet still allow Rip with odds visible and open once loaded', async ({ page }) => {
  const user = await createUser({ tag: 'lazy' });
  await deposit(user, 500);

  await signIn(page.context(), user);

  let releaseRip = () => {};
  const heldRip = new Promise<void>((resolve) => {
    releaseRip = resolve;
  });
  await page.route(/\/RipStage\.tsx/, async (route) => {
    await heldRip;
    await route.continue();
  });
  await page.route(/\/DepositSheet\.tsx/, async (route) => {
    await heldRip;
    await route.continue();
  });

  await page.goto(PACK_URL);
  await expect(page.getByRole('button', { name: 'Provable Odds' })).toBeVisible();
  await expect(page.locator('.pk-pool')).toBeVisible();

  // Tap Rip while RipStage is still held: loading state appears immediately without breaking the tap.
  await page.getByRole('button', { name: /Rip pack/i }).click();
  await expect(page.locator('.pk-stage-wait')).toBeVisible();

  // Release the lazy chunk: RipStage mounts and begins/completes the opening.
  releaseRip();
  await expect(page.locator('.pk-stage-wait')).toBeHidden({ timeout: 15_000 });
  await expect(page.locator('.rip-stage, [aria-label="Opening pack"], .pk-decision').first()).toBeVisible({ timeout: 15_000 });
});
