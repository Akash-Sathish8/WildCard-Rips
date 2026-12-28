/** No connection, said on every screen: the pull was drawn over the note, so Sell back just spun, and a sheet's title was behind it. */
import { expect, test, type Page } from '@playwright/test';
import { createUser, deposit, ripPack, signIn } from './support/backend';
import { skipOpening } from './support/ui';

const shot = (page: Page, name: string) => (process.env.WALK_SHOTS ? page.screenshot({ path: `${process.env.WALK_SHOTS}/${name}.png` }) : null);

/** The note is what's drawn there, and it isn't over `words`. */
async function said(page: Page, name: string, ...words: ReturnType<Page['locator']>[]) {
  const note = page.locator('.offline-pill');
  await expect(note).toBeVisible();
  await page.waitForTimeout(700);
  await shot(page, name);
  const n = (await note.boundingBox())!;
  const on = await page.evaluate(([x, y]) => {
    const pill = document.querySelector<HTMLElement>('.offline-pill')!;
    pill.style.pointerEvents = 'auto';
    const top = document.elementFromPoint(x, y);
    pill.style.pointerEvents = '';
    return pill.contains(top);
  }, [n.x + n.width / 2, n.y + n.height / 2] as const);
  expect(on, 'nothing is drawn over it').toBe(true);
  for (const word of words) {
    const w = (await word.boundingBox())!;
    const apart = n.y >= w.y + w.height || n.y + n.height <= w.y || n.x >= w.x + w.width || n.x + n.width <= w.x;
    expect(apart, `clear of ${await word.textContent()}`).toBe(true);
  }
}

test('the connection drops over a pull: it says so, and Sell back goes through once it is back', async ({ page, context }) => {
  const user = createUser({ tag: 'nonet' });
  await deposit(user, 25);
  await signIn(context, user);
  await page.goto('/packs/daily-wear');
  await page.getByRole('button', { name: 'Rip pack', exact: true }).click();
  const stage = page.getByRole('dialog', { name: /^Opening/ });
  await skipOpening(stage);
  const sell = stage.getByRole('button', { name: /^Sell back \$/ });
  await expect(sell).toBeVisible();
  await context.setOffline(true);
  await sell.click();
  await said(page, 'pull', stage.getByText('Jack', { exact: true }).first(), stage.getByRole('button', { name: 'Close' }));
  await context.setOffline(false);
  await expect(stage.getByText(/^Sold back for/)).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.offline-pill')).toBeHidden();
});

test('the connection drops over a sheet: it says so, clear of the title', async ({ page, context }) => {
  const user = createUser({ tag: 'nonet2' });
  await deposit(user, 50);
  await ripPack(user, 'daily-wear');
  await signIn(context, user);
  await page.goto('/collection');
  await page.locator('.shelf-bottle').first().click();
  await page.getByRole('dialog').getByRole('button', { name: /^Ship it/ }).click();
  const sheet = page.getByRole('dialog', { name: 'Ship to me' });
  await expect(sheet).toBeVisible();
  await context.setOffline(true);
  await said(page, 'sheet', sheet.getByRole('heading', { name: 'Ship to me' }), sheet.getByRole('button', { name: 'Cancel' }));
});
