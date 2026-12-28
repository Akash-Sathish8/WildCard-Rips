/**
 * Back closes what's on top (design/backDismiss.ts): the browser's Back, Android's back gesture
 * and Safari's edge swipe close a sheet or the rip stage instead of leaving the page under it, and
 * a sheet closed from inside leaves no dead history entry behind it.
 */
import { expect, test, type Page } from '@playwright/test';
import { createUser, deposit, signIn } from './support/backend';
import { expectPacks, skipOpening } from './support/ui';

const path = (page: Page) => new URL(page.url()).pathname;

test.beforeEach(async ({ page, context }) => {
  const user = createUser({ tag: 'back' });
  await deposit(user, 200);
  await signIn(context, user);
  await page.goto('/packs');
  await expectPacks(page);
});

test('Back closes the Provable Odds sheet, and the page stays', async ({ page }) => {
  await page.goto('/packs/designer-edit');
  await page.getByRole('button', { name: 'Provable Odds' }).first().click();
  const fair = page.getByRole('dialog', { name: 'Provable Odds' });
  await expect(fair).toBeVisible();
  await page.goBack();
  await expect(fair).toBeHidden();
  expect(path(page)).toBe('/packs/designer-edit');
});

test('a sheet closed with Done leaves no entry: one Back leaves the page', async ({ page }) => {
  await page.goto('/wallet');
  await page.getByRole('region', { name: 'Balance' }).getByRole('button', { name: 'Add funds' }).click();
  const sheet = page.getByRole('dialog', { name: 'Add funds' });
  await expect(sheet).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await page.goBack();
  await expect.poll(() => path(page)).toBe('/packs');
});

test('Back closes the rip stage and stays on the pack', async ({ page }) => {
  await page.goto('/packs/minis');
  await page.getByRole('button', { name: /^Rip pack/i }).first().click();
  const stage = page.getByRole('dialog', { name: /^Opening / });
  await expect(stage).toBeVisible();
  await page.goBack();
  await expect(stage).toBeHidden();
  expect(path(page)).toBe('/packs/minis');
});

// Someone who came straight to the pack by a link: nothing of ours is behind it, so a Back that still
// counted the opening's own entry did nothing, or left the site (for the 0.3 s of its fade, 2026-12-28).
for (const wait of [0, 150, 250])
  test(`Done, then Back ${wait} ms later: the packs, not nothing and not off the site`, async ({ page }) => {
    await page.goto('/packs/minis?c=maya');
    await page.getByRole('button', { name: /^Rip pack/i }).first().click();
    const stage = page.getByRole('dialog', { name: /^Opening / });
    await skipOpening(stage);
    await stage.getByRole('button', { name: /^Keep/ }).click();
    await expect(stage.getByRole('button', { name: 'Done' })).toBeVisible();
    // In the page: a test's own taps are too slow to land this close together.
    await page.evaluate(async (ms) => {
      [...document.querySelectorAll('button')].find((b) => b.textContent === 'Done')!.click();
      await new Promise((r) => setTimeout(r, ms));
      // Not waited for: this click may change the page under it.
      setTimeout(() => document.querySelector<HTMLElement>('[aria-label="Back to packs"]')!.click());
    }, wait);
    await expectPacks(page);
    expect(path(page)).toBe('/packs');
    await expect(stage).toHaveCount(0);
  });

// Closing a sheet takes its entry off the history a moment later, longer on a slow phone. A sheet opened
// inside that moment was closed again by that late step back, so the tap seemed to do nothing (2026-12-28).
test('a sheet opened right after another is closed stays open, and Back still closes it', async ({ page }) => {
  await page.addInitScript(() => {
    const go = history.go.bind(history);
    history.go = (n) => void setTimeout(() => go(n), 400);
  });
  await page.goto('/wallet');
  const addFunds = page.getByRole('region', { name: 'Balance' }).getByRole('button', { name: 'Add funds' });
  const sheet = page.getByRole('dialog', { name: 'Add funds' });
  await addFunds.click();
  await expect(sheet).toBeVisible();
  await page.keyboard.press('Escape');
  await addFunds.click();
  // Past the late step back, and the sheet's own way out.
  await page.waitForTimeout(1_200);
  await expect(sheet).toBeVisible();

  await page.goBack();
  await expect(sheet).toBeHidden();
  expect(path(page)).toBe('/wallet');
  await page.goBack();
  await expect.poll(() => path(page)).toBe('/packs');
});
