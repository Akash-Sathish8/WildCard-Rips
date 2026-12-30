/**
 * Every screen, as a screen reader finds its way round it: one main region, one page heading, and
 * nothing outside a region. Axe's own rules, on phone and desktop, signed out and in.
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { createUser, signIn } from './support/backend';

const RULES = ['page-has-heading-one', 'empty-heading', 'region', 'landmark-one-main', 'landmark-no-duplicate-main', 'landmark-no-duplicate-banner', 'landmark-unique'];

async function expectClean(page: Page, where: string) {
  const { violations } = await new AxeBuilder({ page }).withRules(RULES).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`), where).toEqual([]);
}

test('signed out: every screen has one main region and one heading', async ({ page }) => {
  for (const [path, heading] of [
    ['/packs', 'Packs'],
    ['/packs/daily-wear', 'Jack'],
    ['/packs/no-such-pack', 'Pack not found'],
    ['/does-not-exist', 'Page not found'],
    ['/collection', 'Collection'],
    ['/profile', 'Profile'],
  ] as const) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1, name: heading })).toHaveCount(1);
    await expectClean(page, path);
  }
});

test('signed in: so do the tabs and pushed screens', async ({ page, context }) => {
  await signIn(context, createUser({ tag: 'landmarks' }));
  for (const [path, heading] of [
    ['/collection', 'Collection'],
    ['/wallet', 'Wallet'],
    ['/profile', 'Profile'],
    ['/profile/fairness', 'Provable Odds'],
    ['/profile/shipments', 'Shipments'],
    ['/profile/address', 'Shipping address'],
  ] as const) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
    await expectClean(page, path);
  }
});

test('the sign-up step over Packs is a sheet, not a second page', async ({ page, context }) => {
  await signIn(context, createUser({ tag: 'landmarks-new', onboarded: false }));
  await page.goto('/packs/daily-wear');
  await page.getByRole('button', { name: 'Add funds and rip' }).click();
  await expect(page.getByRole('dialog').getByRole('heading', { name: 'Before you rip' })).toBeVisible();
  await expect(page.locator('main')).toHaveCount(1);
  await expectClean(page, 'Before you rip');
});
