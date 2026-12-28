/**
 * The first screen a visitor sees ends in "View pack", whatever the phone. With larger text on an iPhone SE
 * the button was behind the tab bar, and on a 320-wide phone the price was too.
 */
import { expect, test } from '@playwright/test';

for (const phone of [
  // 20px: the largest text the site follows (design/textSize.ts).
  { name: 'iPhone SE, larger text', viewport: { width: 375, height: 548 }, text: 20 },
  { name: 'small Android, larger text', viewport: { width: 360, height: 560 }, text: 20 },
  { name: '320 wide', viewport: { width: 320, height: 454 }, text: 16 },
])
  test.describe(phone.name, () => {
    test.use(process.env.WALK_SHOTS ? { viewport: phone.viewport, deviceScaleFactor: 2 } : { viewport: phone.viewport });

    test('a visitor sees the pack, its price and View pack, without scrolling', async ({ page }) => {
      test.skip(!test.info().project.name.endsWith('phone'), 'small phones');
      await page.addInitScript((px) => {
        new MutationObserver((_, o) => {
          document.documentElement.style.fontSize = `${px}px`;
          if (document.body) o.disconnect();
        }).observe(document, { childList: true, subtree: true });
      }, phone.text);
      await page.goto('/');
      const view = page.getByRole('button', { name: /^View pack/ });
      await expect(view).toBeVisible();
      if (process.env.WALK_SHOTS) {
        await page.waitForTimeout(1_500);
        await page.screenshot({ path: `${process.env.WALK_SHOTS}/${phone.name}.png` });
      }
      await expect(async () => {
        const bar = (await page.locator('.tabbar').boundingBox())!;
        for (const it of [page.locator('.pk-info-price').last(), view]) {
          const box = (await it.boundingBox())!;
          expect(box.y + box.height).toBeLessThanOrEqual(bar.y);
        }
      }).toPass({ timeout: 5_000 });
      // Still a pack worth looking at, and a full tap.
      expect((await page.locator('.pk-box-btn[tabindex="0"]').boundingBox())!.width).toBeGreaterThanOrEqual(72);
      expect((await view.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await expect(page.getByRole('button', { name: 'How it works' }).first()).toBeVisible();
      if (phone.viewport.width > 351) await expect(page.getByText('One random item per pack.')).toBeVisible();
    });
  });
