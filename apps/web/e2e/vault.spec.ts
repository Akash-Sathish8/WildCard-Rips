/**
 * The Vault tab: every category in one place. On for everyone (2026-11-25). No For Him / For Her
 * filter (13 Dec 2026). A category shows its section alone at the top, and a pack in a category
 * that isn't open says "Not available yet". Men's Wallets sit under For Him. Open: Fragrances, Makeup, Wallets, Tech, Golf, LEGO (2026-12-12).
 */
import { expect, test } from '@playwright/test';
import { expectPacks } from './support/ui';

const shelfSwitch = (page: import('@playwright/test').Page) => page.getByRole('radiogroup', { name: 'Shelf' });

test('the Vault tab: everything in one place', async ({ page }) => {
  await page.goto('/packs?shelf=fragrances:him');
  await expectPacks(page);
  await expect(shelfSwitch(page).getByRole('radio')).toHaveText(['For Him', 'For Her', 'Vault']);
  // Men's wallets sit under For Him, with what's for everyone (Tech, Golf, LEGO).
  await expect(page.getByRole('radiogroup', { name: 'Category' }).getByRole('radio')).toHaveText(['Fragrances', 'Wallets', 'Tech', 'Golf', 'LEGO']);

  await shelfSwitch(page).getByRole('radio', { name: 'Vault' }).click();
  const chips = page.getByRole('radiogroup', { name: 'Category' });
  // Open categories first, then the ones coming soon, which get their own section.
  await expect(chips.getByRole('radio')).toHaveText(['All', 'Fragrances', 'Makeup', 'Wallets', 'Tech', 'Golf', 'LEGO', 'Bags', 'Gold & Silver']);
  await expect(page.getByRole('region', { name: 'Fragrances' })).toBeVisible();
  const soon = page.getByRole('region', { name: 'Coming soon' });
  await expect(soon.getByRole('button', { name: 'Gold & Silver Coming soon' })).toBeVisible();

  // No For Him / For Her filter (13 Dec 2026).
  await expect(page.getByLabel('Show packs for')).toHaveCount(0);
  await expect(page.getByRole('combobox')).toHaveCount(0);

  // One category is its section from All, alone at the top, the boxes the same size.
  const allBox = await page.getByRole('region', { name: 'LEGO' }).locator('.vv-box').first().boundingBox();
  await chips.getByRole('radio', { name: 'LEGO' }).click();
  const lego = page.getByRole('region', { name: 'LEGO' });
  await expect(page.locator('.vv-section')).toHaveCount(1);
  await expect(lego.getByRole('heading', { name: 'LEGO' })).toBeVisible();
  const box = await lego.locator('.vv-box').first().boundingBox();
  expect(box!.width).toBeCloseTo(allBox!.width, 0);
  const bar = await chips.boundingBox();
  expect(box!.y - (bar!.y + bar!.height)).toBeLessThan(120);
  await chips.getByRole('radio', { name: 'All', exact: true }).click();

  // One category: its four packs; a Gold & Silver pack doesn't open yet.
  await chips.getByRole('radio', { name: 'Gold & Silver' }).click();
  await expect(page.getByRole('button', { name: /^Gold & Silver (Deuce|Jack|King|Ace), / })).toHaveCount(4);
  await page.getByRole('button', { name: /^Gold & Silver Deuce, / }).click();
  await expect(page.getByRole('heading', { name: 'Deuce', level: 2 })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Not available yet' })).toBeVisible();

  // Back from the pack: the Vault keeps the category. Leaving and tapping Vault again starts on All.
  await page.goBack();
  const selected = chips.getByRole('radio', { name: 'Gold & Silver' });
  await expect(selected).toHaveAttribute('aria-checked', 'true');
  await expect(selected).toBeInViewport({ ratio: 1 });
  await shelfSwitch(page).getByRole('radio', { name: 'For Him' }).click();
  await shelfSwitch(page).getByRole('radio', { name: 'Vault' }).click();
  await expect(chips.getByRole('radio', { name: 'All', exact: true })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByRole('region', { name: 'Fragrances' })).toBeVisible();
  // Tapped again from a category while open: back to All.
  await chips.getByRole('radio', { name: 'Golf' }).click();
  await shelfSwitch(page).getByRole('radio', { name: 'Vault' }).click();
  await expect(chips.getByRole('radio', { name: 'All', exact: true })).toHaveAttribute('aria-checked', 'true');
  await expect(chips.getByRole('radio', { name: 'All', exact: true })).toBeInViewport({ ratio: 1 });
});

test('Vault, For Him, Vault again on a slow phone: the Vault is there, never a blank page', async ({ page, browserName }) => {
  // Chromium only: the slow CPU comes from DevTools. The Vault's fade-out used to end just as it
  // came back and take it away, leaving an empty stage (16 Dec 2026, CI).
  test.skip(browserName !== 'chromium', 'CPU throttling is a Chromium DevTools feature');
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 });
  await page.goto('/packs?shelf=fragrances:him');
  await expectPacks(page);
  const chips = page.getByRole('radiogroup', { name: 'Category' });
  for (let round = 0; round < 3; round++) {
    await shelfSwitch(page).getByRole('radio', { name: 'Vault' }).click();
    await chips.getByRole('radio', { name: 'Gold & Silver' }).click();
    await page.getByRole('button', { name: /^Gold & Silver Deuce, / }).click();
    await expect(page.getByRole('heading', { name: 'Deuce', level: 2 })).toBeVisible();
    await page.goBack();
    await expect(chips.getByRole('radio', { name: 'Gold & Silver' })).toHaveAttribute('aria-checked', 'true');
    await shelfSwitch(page).getByRole('radio', { name: 'For Him' }).click();
    await shelfSwitch(page).getByRole('radio', { name: 'Vault' }).click();
    await expect(chips.getByRole('radio', { name: 'All', exact: true })).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByRole('region', { name: 'Fragrances' })).toBeVisible();
    await shelfSwitch(page).getByRole('radio', { name: 'For Him' }).click();
    await expect(page.getByRole('radiogroup', { name: 'Category' }).getByRole('radio')).toHaveText(['Fragrances', 'Wallets', 'Tech', 'Golf', 'LEGO']);
  }
});
