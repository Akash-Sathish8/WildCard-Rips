/**
 * The For Her shelf's vanity look: switching shelves turns the whole page (cross-faded, never a
 * flash), the picker brings a pack to the middle, its price opens the pack in the mirror, and
 * leaving for another tab goes back to the brand's dark. With reduced motion the look just changes.
 */
import { expect, test, type Page } from '@playwright/test';
import { createUser, deposit, signIn } from './support/backend';
import { expectPacks, openTab } from './support/ui';

const look = (page: Page) => page.evaluate(() => document.documentElement.dataset.look ?? 'dark');
const themeColor = (page: Page) => page.locator('meta[name="theme-color"]').getAttribute('content');
/** How many view transitions the page has started. */
const fades = (page: Page) => page.evaluate(() => (window as unknown as { __fades: number }).__fades);

async function start(page: Page, context: Parameters<typeof signIn>[0], tag: string): Promise<void> {
  const user = createUser({ tag });
  await deposit(user, 100);
  await signIn(context, user);
  await page.addInitScript(() => {
    const w = window as unknown as { __fades: number };
    w.__fades = 0;
    const real = document.startViewTransition?.bind(document);
    if (real) {
      document.startViewTransition = ((arg: Parameters<typeof real>[0]) => {
        w.__fades += 1;
        return real(arg);
      }) as typeof document.startViewTransition;
    }
  });
  await page.goto('/packs?shelf=fragrances:him');
  await expectPacks(page);
}

test('For Her: the vanity look, the picker, the mirror, and back to dark', async ({ page, context }) => {
  await start(page, context, 'vanity');
  expect(await look(page)).toBe('dark');
  const crossFades = await page.evaluate(() => typeof document.startViewTransition === 'function');

  await page.getByRole('radio', { name: 'For Her' }).click();
  await expect.poll(() => look(page)).toBe('vanity');
  await expect.poll(() => themeColor(page)).toBe('#F7E9E6');
  if (crossFades) expect(await fades(page)).toBe(1);

  // The picker: every pack as a tile; a tap brings it to the middle.
  const picker = page.getByRole('group', { name: 'Packs' });
  await expect(picker.getByRole('button')).toHaveCount(4);
  await expect(picker.getByRole('button', { name: /^Deuce, 2 · \$15$/ })).toHaveAttribute('aria-pressed', 'true');
  await picker.getByRole('button', { name: /^King, K · \$100$/ }).click();
  await expect(picker.getByRole('button', { name: /^King/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('heading', { level: 2, name: 'King' })).toBeVisible();
  // No average return or payout anywhere on the shelf.
  await expect(page.locator('main')).not.toContainText(/average return|payout|expected value/i);

  // Its price opens the pack, in the mirror; the look stays.
  await page.getByRole('button', { name: 'View pack, King, $100.00' }).click();
  await expect(page.getByRole('img', { name: 'King pack' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Rip pack/ })).toBeVisible();
  expect(await look(page)).toBe('vanity');

  // Back on the shelf, on the same pack; then another tab is dark again.
  await page.getByRole('button', { name: 'Back to packs' }).click();
  await expect(picker.getByRole('button', { name: /^King/ })).toHaveAttribute('aria-pressed', 'true');
  const before = await fades(page);
  await openTab(page, 'Collection');
  await expect.poll(() => look(page)).toBe('dark');
  await expect.poll(() => themeColor(page)).toBe('#050806');
  if (crossFades) expect(await fades(page)).toBe(before + 1);
});

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('the look changes without a cross-fade', async ({ page, context }) => {
    await start(page, context, 'vanity-still');
    await page.getByRole('radio', { name: 'For Her' }).click();
    await expect.poll(() => look(page)).toBe('vanity');
    await openTab(page, 'Wallet');
    await expect.poll(() => look(page)).toBe('dark');
    expect(await fades(page)).toBe(0);
  });
});
