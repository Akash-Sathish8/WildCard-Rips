import { expect, test } from '@playwright/test';
import type { PackSummary } from '../src/api/types';
import { apiCall, createUser, deposit, signIn } from './support/backend';

const preview = process.env.JOKER_PREVIEW === '1';
test('standard seeding omits Joker and the explicit Joker seed charges $5 per rip', async ({ page, context }) => {
  const user = createUser({ tag: 'joker' });
  const { packs } = await apiCall<{ packs: PackSummary[] }>(user, 'GET', '/packs');
  const jokers = packs.filter((p) => p.tier === 'joker');
  if (!preview) {
    expect(jokers).toHaveLength(0);
    return;
  }
  expect(jokers.map((p) => p.slug).sort()).toEqual(['golf-joker', 'her-joker', 'joker']);
  expect(packs.filter((p) => p.tier === 'minis').length).toBeGreaterThanOrEqual(4);
  await page.goto('/');
  await expect(page.getByRole('radio', { name: 'For Him' })).toBeChecked();
  await expect(page.getByRole('radio', { name: 'Fragrances' })).toBeChecked();
  for (const slug of ['joker', 'her-joker']) {
    await page.goto('/packs/' + slug);
    await expect(page.locator('.pk-steps')).toContainText('vial or mini');
  }
  await deposit(user, 15);
  await signIn(context, user);
  let balance = 1500;
  for (const pack of jokers) {
    expect(pack.priceCents).toBe('500');
    expect(pack.volatilities?.map((v) => v.id).sort()).toEqual(['classic', 'steady', 'wild']);
    for (const mode of pack.volatilities!) {
      expect(mode.available).toBe(true);
      const target = { joker: 7160, 'her-joker': 7170, 'golf-joker': 7060 }[pack.slug]!;
      expect(Math.abs(mode.evRatioBps - target + (mode.id === 'steady' ? 200 : 0))).toBeLessThanOrEqual(10);
    }
    await page.goto('/packs/' + pack.slug);
    await expect(page.locator('h2.tier-joker')).toHaveText('Joker');
    await expect(page.locator('.pk-buybar-amount')).toHaveText('$5.00');
    await expect(page.locator('.pk-pool-list')).toBeVisible();
    const cards = page.locator('.pk-inside-card');
    await expect(cards.first()).toBeVisible();
    await expect(page.locator('.pk-inside-preview')).toHaveCount(await cards.count());
    if (pack.categoryId === 'fragrances') {
      await expect(page.locator('.vb-board')).toContainText('$4.99');
    }
    const purchase = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/purchase'));
    await page.getByRole('button', { name: 'Rip pack', exact: true }).click();
    const res = await purchase;
    expect(res.status()).toBe(200);
    balance -= 500;
    expect(Number((await res.json()).balanceCents)).toBe(balance);
    const stage = page.getByRole('dialog', { name: 'Opening Joker' });
    await stage.getByRole('button', { name: 'Skip', exact: true }).click();
    await expect(stage.getByRole('img', { name: /^Vault open\./ })).toBeVisible();
    await expect(stage.getByRole('button', { name: /^Sell back / })).toBeVisible();
  }
});
