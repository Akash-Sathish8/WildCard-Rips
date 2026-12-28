/**
 * The first screen with a small phone on its side. Wide phones had the box beside its name, price and View
 * pack; under 768px wide the page kept the upright layout, and all three were below the screen.
 */
import { expect, test } from '@playwright/test';
import { createUser, deposit, signIn } from './support/backend';

for (const phone of [
  { name: 'iPhone SE on its side', viewport: { width: 667, height: 331 } },
  { name: 'small Android on its side', viewport: { width: 640, height: 304 } },
])
  test.describe(phone.name, () => {
    test.use(process.env.WALK_SHOTS ? { viewport: phone.viewport, deviceScaleFactor: 2 } : { viewport: phone.viewport });

    test('the box, its name, price and View pack are all there, without scrolling', async ({ page, context }) => {
      test.skip(!test.info().project.name.endsWith('phone'), 'phones');
      for (const who of ['visitor', 'player']) {
        if (who === 'player') {
          const user = createUser({ tag: 'side-home' });
          await deposit(user, 100);
          await signIn(context, user);
        }
        await page.goto('/packs');
        const view = page.getByRole('button', { name: /^View pack/ });
        await expect(view).toBeVisible();
        await expect(page.getByRole('button', { name: who === 'visitor' ? 'Sign in' : /^Balance/ }).first()).toBeVisible();
        if (process.env.WALK_SHOTS) {
          await page.waitForTimeout(1_500);
          await page.screenshot({ path: `${process.env.WALK_SHOTS}/${phone.name}-${who}.png` });
        }
        await expect(async () => {
          const bar = (await page.locator('.tabbar').boundingBox())!;
          for (const css of ['.pk-info-name', '.pk-info-price', '.pk-view-pack']) {
            const box = (await page.locator(css).last().boundingBox())!;
            expect(box.y, `${who}: ${css}`).toBeGreaterThanOrEqual(0);
            expect(box.y + box.height, `${who}: ${css}`).toBeLessThanOrEqual(bar.y);
          }
        }).toPass({ timeout: 5_000 });
        expect((await page.locator('.pk-box-btn[tabindex="0"]').boundingBox())!.width).toBeGreaterThanOrEqual(64);
        await expect(page.getByRole('heading', { name: 'Packs', level: 1 })).toHaveCount(1);
      }
    });
  });
