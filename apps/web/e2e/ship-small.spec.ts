/** Ship it takes the shipping fee from the balance: on the smallest phones the address and the fee are on screen with the button. */
import { expect, test } from '@playwright/test';
import type { PackDetail, PackSummary } from '../src/api/types';
import { apiCall, createUser, deposit, ripPack, signIn } from './support/backend';
import { byName, giveModels } from './support/models';

// iPhone SE in Safari with its bars, and a small Android in Chrome.
for (const [name, viewport] of [['iPhone SE', { width: 375, height: 548 }], ['small Android', { width: 360, height: 616 }], ['long name', { width: 320, height: 568 }]] as const)
  test.describe(name, () => {
    test.use(process.env.WALK_SHOTS ? { viewport, deviceScaleFactor: 2 } : { viewport });
    test('Ship to me: who, where and the fee, without scrolling', async ({ page, context }, info) => {
      test.skip(!info.project.name.endsWith('phone'), 'small phones');
      const user = createUser({ tag: 'ship-small' });
      await deposit(user, 100);
      await ripPack(user, 'daily-wear');
      await signIn(context, user);
      if (name === 'long name') {
        const { packs } = await apiCall<{ packs: PackSummary[] }>(user, 'GET', '/packs');
        const jack = packs.find((p) => p.slug === 'makeup-jack')!;
        const { odds } = await apiCall<PackDetail>(user, 'GET', `/packs/${jack.id}`);
        const longest = odds.map((o) => o.item).sort((a, b) => b.display.fullLabel!.length - a.display.fullLabel!.length)[0]!;
        await giveModels(page, (item) => {
          Object.assign(item, { title: longest.title, display: longest.display, badges: longest.badges });
          return byName(longest);
        });
      }
      await page.goto('/collection');
      await page.getByRole('main').locator('.shelf-bottle').first().click();
      await page.getByRole('button', { name: /^Ship/ }).click();
      const sheet = page.getByRole('dialog', { name: 'Ship to me' });
      const button = sheet.getByRole('button', { name: 'Ship it' });
      await expect(button).toBeInViewport({ ratio: 1 });
      // Clear of the button's bar, which covers what runs under it.
      await expect(async () => {
        const bar = (await sheet.locator('.sheet-cta').boundingBox())!;
        for (const l of [sheet.getByText('Avery Tester'), sheet.getByText('$9.99', { exact: true }), sheet.getByText(/^Paid from your balance\./)]) {
          const b = (await l.boundingBox())!;
          expect(b.y + b.height).toBeLessThanOrEqual(bar.y);
        }
      }).toPass({ timeout: 5_000 });
      if (process.env.WALK_SHOTS) {
        await page.waitForTimeout(1_200);
        await page.screenshot({ path: `${process.env.WALK_SHOTS}/ship-${name}.png` });
      }
    });
  });
