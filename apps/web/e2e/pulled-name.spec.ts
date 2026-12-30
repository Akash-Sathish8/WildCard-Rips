/**
 * What you pulled is named on every phone. With larger text on an iPhone SE its name was cut in half after
 * the vault opened, and on a 320-wide one (Display Zoom, older phones) it wasn't there at all.
 */
import { expect, test, type Page } from '@playwright/test';
import { createUser, deposit, signIn } from './support/backend';
import { skipOpening } from './support/ui';

const PHONES = [
  { name: 'iPhone, larger text', viewport: { width: 390, height: 660 }, text: 20 },
  // Safari with its bars. 20px: the largest text the site follows (design/textSize.ts).
  { name: 'iPhone SE, larger text', viewport: { width: 375, height: 548 }, text: 20 },
  { name: '320 wide', viewport: { width: 320, height: 454 }, text: 16 },
  { name: '320 wide, larger text', viewport: { width: 320, height: 454 }, text: 20 },
];

for (const phone of PHONES)
  test.describe(phone.name, () => {
    test.use(process.env.WALK_SHOTS ? { viewport: phone.viewport, deviceScaleFactor: 2 } : { viewport: phone.viewport });

    for (const long of [false, true]) test(`the pull’s whole name is there, with the choices and after one${long ? ': the longest name' : ''}`, async ({ page, context }) => {
      test.skip(!test.info().project.name.endsWith('phone'), 'small phones');
      await page.addInitScript((px) => {
        new MutationObserver((_, o) => {
          document.documentElement.style.fontSize = `${px}px`;
          if (document.body) o.disconnect();
        }).observe(document, { childList: true, subtree: true });
      }, phone.text);
      const user = createUser({ tag: 'name' });
      await deposit(user, 60);
      await signIn(context, user);
      await page.goto('/packs/daily-wear');
      // The longest in the catalog takes two lines, and the draw rarely gives it.
      if (long)
        await page.route('**/purchase', async (route) => {
          const res = await route.fetch();
          const body = await res.json();
          body.pull.item.display.name = 'La Nuit De L’Homme Yves Saint Laurent Le Parfum';
          await route.fulfill({ response: res, json: body });
        });
      await page.getByRole('button', { name: 'Rip pack', exact: true }).click();
      const stage = page.getByRole('dialog', { name: 'Opening Jack' });
      await skipOpening(stage);
      await expect(stage.getByRole('button', { name: /^Sell back \$/ })).toBeVisible();
      await named(page, 'choices');
      // An ordinary iPhone has room for the rarity above it too.
      if (phone.viewport.height > 600) {
        // Both in one frame: the panel may still be settling, and they move together.
        const above = await page.locator('.decision-scroll').evaluate((frame) => frame.getBoundingClientRect().top - frame.querySelector('.decision-row')!.getBoundingClientRect().top);
        expect(above).toBeLessThanOrEqual(1);
      }
      await stage.getByRole('button', { name: /^Keep/ }).click();
      await expect(stage.getByText('In your collection')).toBeVisible();
      await named(page, 'kept');
    });

    /** The name, whole, between the panel's top and what's pinned under it. */
    async function named(page: Page, step: string) {
      if (process.env.WALK_SHOTS) {
        await page.waitForTimeout(1_500);
        await page.screenshot({ path: `${process.env.WALK_SHOTS}/${phone.name}-${test.info().title.endsWith("longest name") ? "long-" : ""}${step}.png` });
      }
      await expect(async () => {
        const at = async (css: string) => (await page.locator(css).boundingBox())!;
        const [name, frame] = [await at('.decision-title'), await at('.decision-scroll')];
        expect(name.y).toBeGreaterThanOrEqual(frame.y - 1);
        expect(frame.x + frame.width, 'the panel is on the screen').toBeLessThanOrEqual(phone.viewport.width);
        expect(name.y + name.height).toBeLessThanOrEqual(frame.y + frame.height + 1);
      }).toPass({ timeout: 5_000 });
    }
  });
