/**
 * A rip with the phone on its side. On a small iPhone the panel used the upright layout: no name, Keep and
 * Ship it off the screen, and after Keep no way to close.
 */
import { expect, test, type Page } from '@playwright/test';
import { createUser, deposit, signIn } from './support/backend';
import { skipOpening } from './support/ui';

for (const phone of [
  { name: 'iPhone SE on its side', viewport: { width: 667, height: 331 } },
  { name: 'small Android on its side', viewport: { width: 640, height: 304 } },
  { name: 'iPhone 13 mini on its side', viewport: { width: 812, height: 331 } },
])
  test.describe(phone.name, () => {
    test.use(process.env.WALK_SHOTS ? { viewport: phone.viewport, deviceScaleFactor: 2 } : { viewport: phone.viewport });

    test('the name and every choice are on the screen, and so is the way out', async ({ page, context }) => {
      test.skip(!test.info().project.name.endsWith('phone'), 'phones');
      const user = createUser({ tag: 'side' });
      await deposit(user, 60);
      await signIn(context, user);
      await page.goto('/packs/daily-wear');
      await page.getByRole('button', { name: 'Rip pack', exact: true }).click();
      const stage = page.getByRole('dialog', { name: 'Opening Jack' });
      await skipOpening(stage);
      const keep = stage.getByRole('button', { name: /^Keep/ });
      await expect(keep).toBeVisible();
      await shot(page, 'choices');
      for (const it of [stage.getByRole('heading', { level: 2 }), stage.getByRole('button', { name: /^Sell back \$/ }), keep, stage.getByRole('button', { name: /^Ship it/ })])
        await expect(it).toBeInViewport({ ratio: 0.95 });
      await keep.click();
      await expect(stage.getByText('In your collection')).toBeVisible();
      await shot(page, 'kept');
      for (const it of [stage.getByRole('heading', { level: 2 }), stage.getByRole('button', { name: 'Done' }), stage.getByRole('button', { name: /^Rip another/ })])
        await expect(it).toBeInViewport({ ratio: 0.95 });
      await stage.getByRole('button', { name: 'Done' }).click();
      await expect(stage).toBeHidden();
    });

    async function shot(page: Page, step: string) {
      if (!process.env.WALK_SHOTS) return;
      await page.waitForTimeout(1_500);
      await page.screenshot({ path: `${process.env.WALK_SHOTS}/${phone.name}-${step}.png` });
    }
  });
