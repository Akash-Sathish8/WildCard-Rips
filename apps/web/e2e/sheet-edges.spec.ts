/**
 * A sheet is black on a black page, so its hairline is all that sets it apart. An inset line was
 * painted over by the sheet's own bar and pinned action: Sign in, Pay and How it works had no top
 * edge, and cut the page behind them mid-word (27 Dec 2026).
 */
import { expect, test, type Locator } from '@playwright/test';

/** The hairline is drawn outside the sheet, where nothing inside it can paint over it. */
async function expectEdge(sheet: Locator): Promise<void> {
  await expect(sheet).toBeVisible();
  await expect.poll(() => sheet.evaluate((el) => getComputedStyle(el).boxShadow)).toMatch(/0px 0px 0px 1px(?! inset)/);
}

test('the sheet for an account has an edge', async ({ page }) => {
  await page.goto('/packs/designer-edit');
  await page.getByRole('button', { name: 'Rip pack' }).click();
  await expectEdge(page.getByRole('dialog', { name: 'Create account' }));
});

test('a medium and a large sheet have an edge', async ({ page }) => {
  await page.goto('/packs/designer-edit?sheet=fairness');
  await expectEdge(page.getByRole('dialog', { name: 'Provable Odds' }));
  await page.goto('/packs');
  await page.getByRole('button', { name: 'How It Works' }).click();
  await expectEdge(page.getByRole('dialog', { name: 'How it works' }));
});
