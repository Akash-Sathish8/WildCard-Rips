/**
 * Journey 4: Profile > Provable Odds. Pulls made under the active seed show "Seed active";
 * rotating reveals the server seed (its sha256 matches the hash shown before), and the browser
 * then re-runs each draw: the recent pulls read "Verified".
 */
import { expect, test } from '@playwright/test';
import { createUser, deposit, ripPack, signIn } from './support/backend';
import { expectPacks, openTab } from './support/ui';

test('rotate and reveal the server seed: recent pulls verify', async ({ page, context }) => {
  const user = createUser({ tag: 'fair' });
  await deposit(user, 300);
  // Two pulls (the $100 King pack) to check, made through the API.
  const pulls = [await ripPack(user, 'designer-edit'), await ripPack(user, 'designer-edit')];
  await signIn(context, user);
  await page.goto('/');
  await expectPacks(page);

  await openTab(page, 'Profile');
  await page.getByRole('link', { name: 'Provable Odds' }).click();
  await expect(page.getByRole('heading', { name: 'Provable Odds' })).toBeVisible();
  // The page's list sections, by their headers.
  const section = (name: string) => page.locator('section').filter({ has: page.getByRole('heading', { name, exact: true }) });
  const seeds = section('Your seeds');
  const hash = seeds.getByLabel(/^[0-9a-f]{64}$/);
  await expect(seeds.getByText('Active server seed hash')).toBeVisible();
  const hashBefore = (await hash.getAttribute('aria-label'))!;
  await expect(seeds.getByText('Next nonce')).toBeVisible();
  await expect(seeds.getByLabel('2', { exact: true })).toBeVisible();

  // Before the reveal, the pulls can't be checked yet.
  const recent = section('Recent pulls').getByRole('button');
  await expect(recent).toHaveCount(2);
  for (const p of pulls) await expect(recent.filter({ hasText: p.title }).first()).toBeVisible();
  await expect(recent.filter({ hasText: 'Seed active' })).toHaveCount(2);

  const rotated = page.waitForResponse((r) => r.url().endsWith('/fairness/rotate'));
  await seeds.getByRole('button', { name: 'Rotate and reveal server seed' }).click();
  const revealed = ((await (await rotated).json()) as { revealed: { serverSeed: string; serverSeedHash: string } }).revealed;
  expect(revealed.serverSeedHash).toBe(hashBefore);

  const justRevealed = section('Just revealed');
  await expect(justRevealed.getByText('Server seed', { exact: true })).toBeVisible();
  await expect(justRevealed.getByLabel(revealed.serverSeed, { exact: true })).toBeVisible();
  await expect(justRevealed.getByText('sha256 matches the hash you were shown (2 pulls)')).toBeVisible();
  // Each draw re-run in the browser against the revealed seed.
  await expect(recent.filter({ hasText: 'Verified' })).toHaveCount(2);
  await expect(recent.filter({ hasText: /Mismatch|Seed active/ })).toHaveCount(0);
  // A new commitment is active, nothing drawn from it yet.
  await expect(hash).not.toHaveAttribute('aria-label', hashBefore);
  await expect(seeds.getByLabel('0', { exact: true })).toBeVisible();
});
