/**
 * Back closes what's on top (design/backDismiss.ts): the browser's Back, Android's back gesture
 * and Safari's edge swipe close a sheet or the rip stage instead of leaving the page under it, and
 * a sheet closed from inside leaves no dead history entry behind it.
 */
import { expect, test, type Page } from '@playwright/test';
import { createUser, deposit, signIn } from './support/backend';
import { expectPacks } from './support/ui';

const path = (page: Page) => new URL(page.url()).pathname;

test.beforeEach(async ({ page, context }) => {
  const user = createUser({ tag: 'back' });
  await deposit(user, 200);
  await signIn(context, user);
  await page.goto('/packs');
  await expectPacks(page);
});

test('Back closes the volatility sheet, then the Provable Odds sheet, and the page stays', async ({ page }) => {
  // Phones: on wide screens the volatility switch sits on the page, not in a sheet.
  test.skip(!test.info().project.name.endsWith('phone'), 'volatility is a sheet on phones only');
  await page.goto('/packs/designer-edit');
  await page.getByRole('button', { name: /^Volatility, /i }).first().click();
  const odds = page.getByRole('dialog', { name: 'Choose your volatility' });
  await expect(odds).toBeVisible();
  await page.goBack();
  await expect(odds).toBeHidden();
  expect(path(page)).toBe('/packs/designer-edit');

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
