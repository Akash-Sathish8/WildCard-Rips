/**
 * Collection on a small phone opens on what you own. On an iPhone SE the header filled the screen and the
 * first shelf stood behind the tab bar, only the caps showing.
 */
import { expect, test, type Page } from '@playwright/test';
import { createUser, deposit, ripPack, signIn } from './support/backend';

for (const phone of [
  { name: 'iPhone SE', viewport: { width: 375, height: 548 } },
  { name: 'small Android', viewport: { width: 360, height: 560 } },
])
  test.describe(phone.name, () => {
    test.use(process.env.WALK_SHOTS ? { viewport: phone.viewport, deviceScaleFactor: 2 } : { viewport: phone.viewport });

    test('Collection: the first shelf is above the tab bar, without scrolling', async ({ page, context }) => {
      test.skip(!test.info().project.name.endsWith('phone'), 'small phones');
      const user = createUser({ tag: 'shelf' });
      await deposit(user, 100);
      for (let i = 0; i < 3; i++) await ripPack(user, 'daily-wear');
      await signIn(context, user);
      await page.goto('/collection');
      const bottle = page.locator('.shelf-bottle').first();
      await expect(bottle).toBeVisible();
      await shot(page, 'one kind');
      const bar = (await page.getByRole('navigation').getByRole('link', { name: 'Wallet' }).boundingBox())!;
      const box = (await bottle.boundingBox())!;
      expect(box.y + box.height).toBeLessThanOrEqual(bar.y);
      // Nothing was dropped to make the room, and every control is still a full tap.
      await expect(page.getByText('3 items', { exact: true })).toBeVisible();
      await expect(page.getByLabel('Sort')).toBeVisible();
      expect((await page.getByRole('button', { name: 'Share your shelves' }).boundingBox())!.height).toBeGreaterThanOrEqual(44);
    });

    test('Collection with several kinds and one on the way: most of the first shelf is in view', async ({ page, context }) => {
      test.skip(!test.info().project.name.endsWith('phone'), 'small phones');
      const user = createUser({ tag: 'mixed' });
      await deposit(user, 200);
      for (const slug of ['daily-wear', 'lego-deuce', 'makeup-deuce']) await ripPack(user, slug);
      await signIn(context, user);
      await page.route(/\/shipments$/, async (route) => {
        const response = await route.fetch();
        await route.fulfill({ response, json: { ...(await response.json()), shipments: [{ id: 'one', status: 'shipped' }] } });
      });
      await page.goto('/collection');
      const bottle = page.locator('.shelf-bottle').first();
      await expect(bottle).toBeVisible();
      await expect(page.getByRole('link', { name: '1 item on the way' })).toBeVisible();
      await shot(page, 'mixed');
      const bar = (await page.getByRole('navigation').getByRole('link', { name: 'Wallet' }).boundingBox())!;
      const box = (await bottle.boundingBox())!;
      expect(box.y + box.height * 0.8).toBeLessThanOrEqual(bar.y);
      // Under the header, not over it.
      const share = (await page.getByRole('button', { name: 'Share your shelves' }).boundingBox())!;
      expect(box.y).toBeGreaterThanOrEqual(share.y + share.height);
    });

    async function shot(page: Page, name: string) {
      if (!process.env.WALK_SHOTS) return;
      await page.waitForTimeout(1_500);
      await page.screenshot({ path: `${process.env.WALK_SHOTS}/${phone.name} ${name}.png` });
    }
  });
