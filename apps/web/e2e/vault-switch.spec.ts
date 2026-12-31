/**
 * Colognes / Perfumes ⇄ Vault (13 Dec 2026, Akash: "the switch to the Vault still renders slowly").
 * The Vault's boxes are drawn ahead while the shelf is idle, and any not drawn yet are drawn a frame
 * at a time after the switch, never all on the tap's frame. Every box ends up drawn either way.
 */
import { expect, test, type Page } from '@playwright/test';
import { expectPacks } from './support/ui';

const shelf = (page: Page) => page.getByRole('radiogroup', { name: 'Shelf' });

async function expectVaultDrawn(page: Page) {
  const cards = page.locator('.vv-card');
  await expect(cards.first()).toBeVisible();
  const n = await cards.count();
  expect(n).toBeGreaterThan(0);
  await expect(page.locator('.vv-card .art-box canvas[data-drawn]')).toHaveCount(n);
}

/** Long tasks from now on, in Chromium (WebKit has no long-task timing). */
async function watchLongTasks(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { __long: number[] };
    w.__long = [];
    try {
      new PerformanceObserver((l) => l.getEntries().forEach((e) => w.__long.push(Math.round(e.duration)))).observe({ type: 'longtask' });
    } catch {
      // Not supported here.
    }
  });
  return () => page.evaluate(() => (window as unknown as { __long: number[] }).__long);
}

for (const from of ['Colognes', 'Perfumes'] as const) {
  test(`${from} → Vault: every box drawn, and the switch holds no long task`, async ({ page }, info) => {
    await page.goto('/packs');
    await expectPacks(page);
    if (from === 'Perfumes') await shelf(page).getByRole('radio', { name: 'Perfumes' }).click();
    await expect(page.getByRole('button', { name: /^View pack/ })).toBeVisible();
    // The shelf sits idle a moment: the Vault's boxes are drawn then.
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(2500);
    const longTasks = await watchLongTasks(page);
    await shelf(page).getByRole('radio', { name: 'Vault' }).click();
    await expectVaultDrawn(page);
    // A dev build (unminified React) on a shared machine: generous, but far under the 550 ms+
    // the switch took when every face was drawn on the tap's frame.
    if (info.project.name.startsWith('chromium')) expect(Math.max(0, ...(await longTasks()))).toBeLessThan(250);

    await shelf(page).getByRole('radio', { name: 'Colognes' }).click();
    await expect(page.getByRole('button', { name: /^View pack/ })).toBeVisible();
    await expect(page.locator('.pk-box-btn .art-box canvas:not([data-drawn])')).toHaveCount(0);
  });
}

test('Vault tapped straight after load: every box still gets drawn', async ({ page }) => {
  await page.goto('/packs');
  await shelf(page).getByRole('radio', { name: 'Vault' }).click();
  await expectVaultDrawn(page);
});
