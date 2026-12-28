/**
 * How it works on a small phone: every picture is whole. On an iPhone SE the Keep, Sell back, Ship it card
 * was cut off at the top, under the title bar.
 */
import { expect, test } from '@playwright/test';

const PAGES = ['Pick a pack', 'Rip it open', 'Keep, sell back, or ship', 'Brand new', 'Provable Odds'];

for (const phone of [
  { name: 'iPhone SE', viewport: { width: 375, height: 548 } },
  { name: 'small Android', viewport: { width: 360, height: 560 } },
  { name: '320 wide', viewport: { width: 320, height: 454 } },
])
  test.describe(phone.name, () => {
    test.use(process.env.WALK_SHOTS ? { viewport: phone.viewport, deviceScaleFactor: 2 } : { viewport: phone.viewport });

    test('How it works: every card is whole, and nothing is behind the dots', async ({ page }) => {
      test.skip(!test.info().project.name.endsWith('phone'), 'small phones');
      await page.goto('/');
      await page.getByRole('button', { name: 'How it works' }).first().click();
      const sheet = page.getByRole('dialog', { name: 'How it works' });
      for (const [i, title] of PAGES.entries()) {
        const slide = sheet.locator('.hiw-page').nth(i);
        await expect(slide).toBeInViewport({ ratio: 0.99 });
        await expect(slide.getByRole('heading', { name: title })).toBeVisible();
        if (process.env.WALK_SHOTS) {
          await page.waitForTimeout(900);
          await page.screenshot({ path: `${process.env.WALK_SHOTS}/${phone.name}-${i + 1}.png` });
        }
        // The dots have their own place: the page's words, however long, end above them.
        const dots = (await sheet.getByRole('group', { name: 'Pages' }).boundingBox())!;
        const words = (await slide.locator('.hiw-page-scroll').boundingBox())!;
        expect(words.y + words.height, `${title}: the words end above the dots`).toBeLessThanOrEqual(dots.y + dots.height / 2 - 4);
        const card = slide.locator('.hiw-card');
        if (await card.count()) {
          const [frame, box, heading] = [(await slide.boundingBox())!, (await card.boundingBox())!, (await slide.locator('.hiw-title').boundingBox())!];
          expect(box.y, `${title}: the card's top`).toBeGreaterThanOrEqual(frame.y);
          expect(box.y + box.height, `${title}: the card ends above its title`).toBeLessThan(heading.y);
        }
        if (i < PAGES.length - 1) await sheet.getByRole('button', { name: 'Next' }).click();
      }
    });
  });
