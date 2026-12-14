/**
 * The five categories opened on 2026-12-13 (Makeup, Wallets, Tech, Golf, LEGO): each pack opens
 * from its page, and a pull never takes anything out of the pool. Draws are with replacement (the
 * winner gets a new unit, bought from the retailer), so the pack's pool size and odds are the same
 * after a pull as before, and the pack stays on sale.
 */
import { expect, test } from '@playwright/test';
import { apiCall, createUser, deposit, signIn } from './support/backend';

interface PackRow {
  id: string;
  slug: string;
  categoryId: string;
  priceCents: string;
  status: string;
  poolSize: number;
  volatilities: { id: string; oddsVersion: string | null }[];
}

const OPENED = ['makeup-deuce', 'wallets-deuce', 'tech-deuce', 'golf-deuce', 'lego-deuce'];

test('the newly opened categories rip, and a pull leaves the pool as it was', async ({ page, context }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium-phone', 'API journey: one browser is enough');
  const user = createUser({ tag: 'open-cats' });
  await deposit(user, 1_000);
  const packs = async () => (await apiCall<{ packs: PackRow[] }>(user, 'GET', '/packs')).packs;

  for (const slug of OPENED) {
    const before = (await packs()).find((p) => p.slug === slug);
    expect(before, slug).toBeDefined();
    expect(before!.status, slug).toBe('active');
    for (let i = 0; i < 2; i++) {
      await apiCall(user, 'POST', `/packs/${before!.id}/purchase`, { expectedPriceCents: before!.priceCents }, true);
    }
    const after = (await packs()).find((p) => p.slug === slug)!;
    expect(after.status, slug).toBe('active');
    expect(after.poolSize, slug).toBe(before!.poolSize);
    expect(after.volatilities.map((v) => v.oddsVersion), slug).toEqual(before!.volatilities.map((v) => v.oddsVersion));
  }

  // From the page: a golf pack in the Vault has Rip pack, not "Not available yet".
  await signIn(context, user);
  await page.goto('/packs/golf-jack');
  await expect(page.getByRole('heading', { name: 'Jack', level: 2 })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Rip pack' })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Not available yet' })).toHaveCount(0);
});
