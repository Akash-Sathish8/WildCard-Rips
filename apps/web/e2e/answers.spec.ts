/**
 * Akash's answers to the open questions from the 12 Dec 2026 user test (13 Dec 2026):
 *  - first-timer-01: signed out, Packs says what this is: "Rip Anything. Win Something Real."
 *  - new-player-03: the wallet note reads "Rip $X more to unlock withdrawals."
 *  - new-player-14: Share your shelves says where they will be, and makes them public on Save;
 *    ripwildcard.com/u/<name> opens them.
 *  - chaos-16: the empty Wallet and Collection say what will show there (no new buttons).
 *  - first-timer-15/18: no Steady / Classic / Wild on the web; the odds list no 0% tier and say
 *    what a tier means.
 *  - desktop-12: on a wide screen the row starts at the left, the name and View pack under the
 *    focused pack.
 *  - Deleting with less than the $10 withdrawal minimum: a warning, then the money is given up.
 *  - The Terms are agreed to before the first rip: Continue stays off until the box is ticked.
 */
import { expect, test } from '@playwright/test';
import { createUser, deposit, ripPack, signIn, sql } from './support/backend';
import { expectPacks, gate } from './support/ui';

const DESK = 'a wide screen (desktop-12)';

test.beforeEach(() => {
  const desk = test.info().titlePath.includes(DESK);
  test.skip(desk !== test.info().project.name.endsWith('-desktop'), desk ? 'desktop' : 'phone');
});

for (const [width, height] of [
  [375, 548],
  [390, 660],
] as const) {
  test(`signed out, Packs says what this is, and View pack is still on the first screen (${width}x${height})`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/packs');
    await expectPacks(page);
    await expect(page.getByText('Rip Anything. Win Something Real.')).toBeVisible();
    const view = page.getByRole('button', { name: /^View pack/ });
    await expect(view).toBeInViewport({ ratio: 1 });
    const bar = await page.locator('.tabbar').boundingBox();
    const box = await view.boundingBox();
    expect(box!.y + box!.height).toBeLessThanOrEqual(bar!.y);
  });
}

test('signed in, Packs has no intro line', async ({ page, context }) => {
  await signIn(context, createUser({ tag: 'noline' }));
  await page.goto('/packs');
  await expectPacks(page);
  await expect(page.getByRole('button', { name: /^View pack/ })).toBeVisible();
  await expect(page.getByText('Rip Anything. Win Something Real.')).toHaveCount(0);
});

test('the wallet note says how much more to rip, and an empty activity says what goes there', async ({ page, context }) => {
  const user = createUser({ tag: 'note' });
  await signIn(context, user);
  await page.goto('/wallet');
  await expect(page.getByText('No activity yet. Deposits, rips and sell-backs show up here.')).toBeVisible();
  await deposit(user, 25);
  await page.reload();
  await expect(page.getByText('Rip $25.00 more to unlock withdrawals.')).toBeVisible();
  await expect(page.getByText(/to go before you can withdraw/)).toHaveCount(0);
});

test('an empty collection says what lands there', async ({ page, context }) => {
  await signIn(context, createUser({ tag: 'emptyshelf' }));
  await page.goto('/collection');
  await expect(page.getByText('Keep one from a rip and it lands on this shelf.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Rip a pack' })).toBeVisible();
});

test('Share your shelves says where they will be, makes them public, and the link opens them', async ({ page, context }) => {
  const user = createUser({ tag: 'shelves' });
  await deposit(user, 30);
  await ripPack(user, 'minis');
  await signIn(context, user);
  await page.goto('/collection');
  await page.getByRole('button', { name: 'Share your shelves' }).click();
  const sheet = page.getByRole('dialog', { name: 'Username' });
  await expect(sheet.getByText('Your shelves will be at ripwildcard.com/u/…')).toBeVisible();
  const name = `shelf${Date.now().toString(36)}`;
  await sheet.getByRole('textbox', { name: 'Username' }).fill(name);
  await expect(sheet.getByText(`Your shelves will be at ripwildcard.com/u/${name}`)).toBeVisible();
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(sheet).toBeHidden();
  await expect.poll(() => sql(`select collection_public::text from users where id = '${user.id}'`)).toBe('true');

  await page.goto(`/u/${name}`);
  await expect(page).toHaveURL(new RegExp(`/collection\\?collector=${name}$`));
  await expect(page.getByRole('dialog').getByText(`@${name}`).first()).toBeVisible();
});

test('the odds: no volatility choice, no 0% tier, and what a tier means', async ({ page }) => {
  for (const slug of ['minis', 'niche-reserve']) {
    await page.goto(`/packs/${slug}`);
    const odds = page.getByRole('region', { name: 'Odds' });
    await expect(odds.getByRole('list', { name: 'Odds by tier' })).toBeVisible();
    await expect(odds).toContainText('Tiers compare a bottle’s value to the pack price.');
    await expect(page.getByRole('button', { name: /^Volatility/ })).toHaveCount(0);
    await expect(page.getByText(/Steady|Wild/)).toHaveCount(0);
    for (const pct of await odds.locator('.vb-pct').allInnerTexts()) expect(pct, slug).not.toBe('0%');
  }
  // An old link to the volatility sheet just shows the page.
  await page.goto('/packs/minis?sheet=odds&volatility=wild');
  await expect(page.getByRole('button', { name: 'Rip pack' })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('deleting with less than $10 withdrawable: a warning, then it is given up', async ({ page, context }) => {
  const user = createUser({ tag: 'under10' });
  await deposit(user, 25);
  // $4.20 of the $25.00 is played (withdrawable): under the $10 minimum.
  sql(`update users set unplayed_deposit_cents = 2080 where id = '${user.id}'`);
  await signIn(context, user);
  await page.goto('/profile');
  await page.getByRole('button', { name: 'Delete account' }).click();
  const confirm = page.getByRole('alertdialog', { name: 'Delete your account?' });
  await expect(confirm).toContainText("Withdrawals start at $10.00, so your $4.20 can't be withdrawn. You'll give up your $25.00 balance.");
  await expect(confirm.getByRole('button', { name: 'Withdraw first' })).toHaveCount(0);
  const deleted = page.waitForResponse((r) => r.url().endsWith('/me') && r.request().method() === 'DELETE');
  await confirm.getByRole('button', { name: 'Delete account' }).click();
  expect((await deleted).status()).toBe(200);
  expect(sql(`select (deleted_at is not null)::text from users where id = '${user.id}'`)).toBe('true');
});

test('deleting with $10 or more withdrawable: withdraw first', async ({ page, context }) => {
  const user = createUser({ tag: 'over10' });
  await deposit(user, 25);
  sql(`update users set unplayed_deposit_cents = 1500 where id = '${user.id}'`);
  await signIn(context, user);
  await page.goto('/profile');
  await page.getByRole('button', { name: 'Delete account' }).click();
  const confirm = page.getByRole('alertdialog', { name: 'Delete your account?' });
  await expect(confirm).toContainText('Withdraw your $10.00 first, then delete your account.');
  await expect(confirm.getByRole('button', { name: 'Withdraw first' })).toBeVisible();
  await expect(confirm.getByRole('button', { name: 'Delete account' })).toHaveCount(0);
});

test('the Terms are agreed to before the first rip: Continue stays off until the box is ticked', async ({ page, context }) => {
  await signIn(context, createUser({ tag: 'termsgate', onboarded: false }));
  await page.goto('/packs/minis');
  await page.getByRole('button', { name: /Rip pack|and rip$/i }).click();
  const sheet = gate(page);
  await expect(sheet.getByRole('heading', { name: 'Before you rip' })).toBeVisible();
  const cont = sheet.getByRole('button', { name: 'Continue', exact: true });
  await sheet.getByRole('combobox', { name: /State/ }).selectOption({ label: 'North Carolina' });
  await expect(cont).toBeDisabled();
  await sheet.getByRole('checkbox', { name: "I'm 18 or older and agree to the Terms and Privacy Policy" }).check();
  await expect(cont).toBeEnabled();
});

test.describe(DESK, () => {
  test('the row starts at the left, and the name and View pack stand under the focused pack', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/packs');
    const first = page.locator('.pk-box-btn').first();
    await expect(first).toBeVisible();
    await page.waitForTimeout(400);
    const frame = (await page.locator('.pk-carousel').boundingBox())!;
    const box = (await first.boundingBox())!;
    const mid = (r: { x: number; width: number }) => r.x + r.width / 2;
    // The first pack is in the left part of the row, not the middle.
    expect(mid(box)).toBeLessThan(frame.x + frame.width * 0.35);
    const head = (await page.locator('.pk-info-head').first().boundingBox())!;
    expect(Math.abs(mid(head) - mid(box))).toBeLessThan(24);
    // End: the last pack is focused, the row moves only as far as it needs to.
    await page.locator('.pk-box-btn[tabindex="0"]').focus();
    await page.keyboard.press('End');
    await expect(page.locator('.pk-info-name').last()).toHaveText('Ace');
    await page.waitForTimeout(800);
    const last = (await page.locator('.pk-box-btn').last().boundingBox())!;
    const head2 = (await page.locator('.pk-info-head').first().boundingBox())!;
    expect(Math.abs(mid(head2) - mid(last))).toBeLessThan(24);
    expect(last.x + last.width).toBeLessThanOrEqual(frame.x + frame.width + 1);
  });
});
