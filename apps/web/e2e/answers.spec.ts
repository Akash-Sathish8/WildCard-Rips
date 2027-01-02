/**
 * Akash's answers to the open questions from the 12 Dec 2026 user test (13 Dec 2026):
 *  - first-timer-01: signed out, under the Packs title, "How it works" opens the tour (Akash,
 *    13 Dec 2026; it replaced the tagline "Rip Anything. Win Something Real.").
 *  - new-player-03: the wallet note reads "Rip $X more to unlock withdrawals."
 *  - new-player-14: Share your shelves says where they will be, and makes them public on Save;
 *    ripwildcard.com/u/<name> opens them.
 *  - chaos-16: the empty Wallet and Collection say what will show there (no new buttons).
 *  - first-timer-15/18: no Steady / Classic / Wild on the web; the odds list no 0% tier and say
 *    what a tier means.
 *  - Deleting with less than the $10 withdrawal minimum: a warning, then the money is given up.
 *  - The Terms are agreed to before the first rip: Continue stays off until the box is ticked.
 */
import { expect, test } from '@playwright/test';
import { createUser, deposit, ripPack, signIn, sql } from './support/backend';
import { expectPacks, gate } from './support/ui';

test.beforeEach(() => {
  test.skip(test.info().project.name.endsWith('-desktop'), 'phone');
});

for (const [width, height] of [
  [375, 548],
  [390, 660],
] as const) {
  test(`signed out, Packs has How it works, and View pack is still on the first screen (${width}x${height})`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/packs');
    await expectPacks(page);
    await expect(page.getByRole('button', { name: 'How it works' })).toBeVisible();
    // And says what a pack is, beside it.
    await expect(page.getByText('One random item per pack.')).toBeVisible();
    await expect(page.getByText('Rip Anything. Win Something Real.')).toHaveCount(0);
    const view = page.getByRole('button', { name: /^View pack/ });
    await expect(view).toBeInViewport({ ratio: 1 });
    // The one white button: Sign in waits in the corner.
    const bg = (l: typeof view) => l.evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(await bg(view)).toBe('rgb(255, 255, 255)');
    expect(await bg(page.getByRole('button', { name: 'Sign in' }))).not.toBe('rgb(255, 255, 255)');
    const bar = await page.locator('.tabbar').boundingBox();
    const box = await view.boundingBox();
    expect(box!.y + box!.height).toBeLessThanOrEqual(bar!.y);
  });
}

test('signed out, How it works on Packs walks through the tour and closes on Got it', async ({ page }) => {
  await page.goto('/packs');
  await expectPacks(page);
  await page.getByRole('button', { name: 'How it works' }).click();
  const sheet = page.getByRole('dialog', { name: 'How it works' });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Next' })).toBeVisible({ timeout: 10_000 });
  const pages = await sheet.locator('[aria-roledescription="slide"]').count();
  expect(pages).toBeGreaterThan(1);
  // Each Next lands on the next page before the next press (the label turns to Got it on the last).
  for (let i = 2; i <= pages; i++) {
    await sheet.getByRole('button', { name: 'Next' }).click();
    await expect(sheet.locator('[aria-roledescription="slide"]:not([aria-hidden])')).toHaveAttribute('aria-label', `${i} of ${pages}`);
  }
  await sheet.getByRole('button', { name: 'Got it' }).click();
  await expect(sheet).toBeHidden();
  await expectPacks(page);
});

test('what a pack is fits on one line with How it works, or steps aside', async ({ page }) => {
  await page.goto('/packs');
  const line = page.getByText('One random item per pack.');
  const how = page.getByRole('button', { name: 'How it works' });
  for (const width of [352, 360, 390, 1280]) {
    await page.setViewportSize({ width, height: 740 });
    await expect(line).toBeVisible();
    const [l, h] = [(await line.boundingBox())!, (await how.boundingBox())!];
    expect(h.x, `side by side at ${width}`).toBeGreaterThan(l.x + l.width);
    expect(h.x + h.width, `on the page at ${width}`).toBeLessThanOrEqual(width - 16);
  }
  await page.setViewportSize({ width: 320, height: 568 });
  await expect(line).toBeHidden();
  await expect(how).toBeVisible();
});

test('signed in, Packs has no How it works line', async ({ page, context }) => {
  await signIn(context, createUser({ tag: 'nohow' }));
  await page.goto('/packs');
  await expectPacks(page);
  await expect(page.getByRole('button', { name: /^View pack/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'How it works' })).toHaveCount(0);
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
  await expect(sheet.getByText('Anyone can see your shelves at ripwildcard.com/u/…')).toBeVisible();
  const name = `shelf${Date.now().toString(36)}`;
  await sheet.getByRole('textbox', { name: 'Username' }).fill(name);
  await expect(sheet.getByText(`Anyone can see your shelves at ripwildcard.com/u/${name}`)).toBeVisible();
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
    await expect(page.getByRole('main').getByText(/Steady|Wild/)).toHaveCount(0);
    for (const pct of await odds.locator('.vb-pct').allInnerTexts()) expect(pct, slug).not.toBe('0%');
  }
  // An old link to the volatility sheet just shows the page.
  await page.goto('/packs/minis?sheet=odds&volatility=wild');
  await expect(page.getByRole('button', { name: 'Rip pack' })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('deleting with less than $10 withdrawable: a warning, then it is given up', async ({ page, context }) => {
  const user = createUser({ tag: 'under10' });
  await deposit(user, 14);
  // $4.20 of the $14.00 is played (withdrawable): under the $10 minimum. The $9.80 unplayed buys no pack.
  sql(`update users set unplayed_deposit_cents = 980 where id = '${user.id}'`);
  await signIn(context, user);
  await page.goto('/profile');
  await page.getByRole('button', { name: 'Delete account' }).click();
  const confirm = page.getByRole('alertdialog', { name: 'Delete your account?' });
  await expect(confirm).toContainText("Withdrawals start at $10.00, so your $4.20 can't be withdrawn. You'll give up your $14.00 balance.");
  await expect(confirm.getByRole('button', { name: 'Withdraw first' })).toHaveCount(0);
  const deleted = page.waitForResponse((r) => r.url().endsWith('/me') && r.request().method() === 'DELETE');
  await confirm.getByRole('button', { name: 'Delete account' }).click();
  expect((await deleted).status()).toBe(200);
  expect(sql(`select (deleted_at is not null)::text from users where id = '${user.id}'`)).toBe('true');
});

test('deleting with $10 or more withdrawable: withdraw first', async ({ page, context }) => {
  const user = createUser({ tag: 'over10' });
  await deposit(user, 25);
  // $11 played; the $14 unplayed is under the cheapest pack, so only the withdrawal waits.
  sql(`update users set unplayed_deposit_cents = 1400 where id = '${user.id}'`);
  await signIn(context, user);
  await page.goto('/profile');
  await page.getByRole('button', { name: 'Delete account' }).click();
  const confirm = page.getByRole('alertdialog', { name: 'Delete your account?' });
  await expect(confirm).toContainText('Withdraw your $11.00 first, then delete your account.');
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
