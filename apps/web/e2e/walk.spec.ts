/**
 * The whole site as a new player, in one go: a creator's link, sign-up, the first payment, rips, one sold,
 * one kept, one shipped, then money out. Every step has its own test elsewhere; this one is for what
 * falls between them. Pictures of each screen are in the report (WALK_SHOTS=folder: there too).
 */
import { expect, test, type Page } from '@playwright/test';
import { watchLeaving } from '../paycheck/leaving.mjs';
import { ops, uniqueEmail } from './support/backend';
import { enterCode, expectPacks, gate, openTab, skipOpening, submitEmailAndPassword } from './support/ui';

if (process.env.WALK_SHOTS) test.use({ deviceScaleFactor: 2 });

test('a new player, from a creator’s link to money out', async ({ page }) => {
  test.setTimeout(240_000);
  let n = 0;
  const shot = async (name: string) => {
    // As it settles, not on its way in.
    await page.waitForTimeout(700);
    const file = `${String(++n).padStart(2, '0')}-${name}`;
    const body = await page.screenshot(process.env.WALK_SHOTS ? { path: `${process.env.WALK_SHOTS}/${test.info().project.name}-${file}.png` } : {});
    await test.info().attach(file, { body, contentType: 'image/png' });
  };
  const broken: string[] = [];
  // Safari reports a request it dropped because the page was left as an error; only those are let go.
  const leaving = watchLeaving(page);
  page.on('pageerror', (e) => {
    if (!leaving.isDropped(e.message)) broken.push(e.message);
  });

  // A creator's link, to the home page and then to the pack in the video.
  await leaving.leave(() => page.goto('/?c=walk.creator'));
  await expectPacks(page);
  await expect(page.getByRole('button', { name: /^View pack, / }).first()).toBeVisible();
  await shot('home');
  await leaving.leave(() => page.goto('/packs/daily-wear?c=walk.creator'));
  await expect(page.getByRole('button', { name: 'Rip pack', exact: true })).toBeVisible();
  await shot('pack');
  await page.getByRole('button', { name: 'Rip pack', exact: true }).click();

  // An account.
  const email = uniqueEmail('walk');
  ops('invite:add', email);
  await expect(gate(page).getByRole('heading', { name: 'Sign up or sign in' })).toBeVisible();
  await shot('sign-up');
  const made = page.waitForRequest((r) => r.url().endsWith('/auth/email/verify'));
  await enterCode(page, email, await submitEmailAndPassword(page, email, 'a long password'));
  expect(((await made).postDataJSON() as { creator?: string }).creator).toBe('walk.creator');
  await gate(page).getByRole('combobox', { name: /State/ }).selectOption({ label: 'North Carolina' });
  await gate(page).getByRole('checkbox', { name: "I'm 18 or older and agree to the Terms and Privacy Policy" }).check();
  await shot('before-you-rip');
  await gate(page).getByRole('button', { name: 'Continue', exact: true }).click();

  // The first payment.
  await details(page);
  await shot('your-details');
  await page.getByRole('dialog', { name: 'Your details' }).getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Your details' })).toBeHidden();
  const pay = page.getByRole('dialog', { name: 'Jack' }).getByRole('button', { name: /^Pay \$25\.00/ });
  await expect(pay).toBeVisible();
  await shot('pay');
  await pay.click();

  // The first rip, sold back.
  const stage = page.getByRole('dialog', { name: 'Opening Jack' });
  const offer = stage.getByRole('button', { name: /^Sell back \$/ });
  let sold = 0;
  const sell = async () => {
    const [, dollars] = /\$([\d,.]+)/.exec((await offer.textContent())!)!;
    sold += Number(dollars!.replace(',', ''));
    await offer.click();
    await expect(stage.getByText(`Sold back for $${dollars}`)).toBeVisible();
  };
  await skipOpening(stage);
  await expect(offer).toBeVisible();
  await shot('first-pull');
  await sell();
  await shot('sold');
  await stage.getByRole('button', { name: 'Done' }).click();
  await expect(stage).toBeHidden();

  // More money, from the wallet.
  await openTab(page, 'Wallet');
  await page.getByRole('region', { name: 'Balance' }).getByRole('button', { name: 'Add funds' }).click();
  const funds = page.getByRole('dialog', { name: 'Add funds' });
  await funds.getByRole('button', { name: '$100', exact: true }).click();
  await shot('add-funds');
  await funds.getByRole('button', { name: /^Add \$100\.00/ }).click();
  await expect(funds).toBeHidden();
  const wallet = page.getByRole('region', { name: 'Balance' });
  await expect(wallet).toContainText(`$${(100 + sold).toFixed(2)}`);
  await shot('wallet');

  // Another, kept. Then rips sold back until there is $10 to withdraw after the $9.99 shipping, which
  // comes out of the same money.
  await leaving.leave(() => page.goto('/packs/daily-wear'));
  await page.getByRole('button', { name: 'Rip pack', exact: true }).click();
  await skipOpening(stage);
  const kept = /^Vault open\. (.*), \w+$/.exec((await stage.getByRole('img', { name: /^Vault open\./ }).getAttribute('aria-label'))!)![1]!;
  await stage.getByRole('button', { name: /^Keep/ }).click();
  await expect(stage.getByText('In your collection')).toBeVisible();
  await shot('kept');
  let rips = 2;
  while (sold < 20 && rips < 5) {
    rips++;
    await stage.getByRole('button', { name: /^Rip another/ }).click();
    await expect(offer).toBeVisible({ timeout: 40_000 });
    await sell();
  }
  await stage.getByRole('button', { name: 'Done' }).click();

  // The one kept, shipped.
  await openTab(page, 'Collection');
  await shot('collection');
  await page.getByRole('main').getByRole('button', { name: kept }).first().click();
  const item = page.getByRole('dialog').last();
  await expect(item.getByRole('button', { name: /^Ship/ })).toBeVisible();
  await shot('item');
  await item.getByRole('button', { name: /^Ship/ }).click();
  const ship = page.getByRole('dialog', { name: 'Ship to me' });
  await expect(ship.getByText('$9.99', { exact: true })).toBeVisible();
  await shot('ship');
  await ship.getByRole('button', { name: 'Ship it' }).click();
  await expect(ship.getByText('On its way soon')).toBeVisible();
  await shot('shipped');
  await ship.getByRole('button', { name: 'Done' }).last().click();
  await leaving.leave(() => page.goto('/profile/shipments'));
  await expect(page.getByRole('listitem').filter({ hasText: 'Getting ready' })).toHaveCount(1);
  // No broken pictures: a photo that won't load (none do here) is a parcel instead.
  await expect.poll(() => page.locator('img').evaluateAll((all) => all.filter((i) => (i as HTMLImageElement).complete && !(i as HTMLImageElement).naturalWidth).length)).toBe(0);
  await shot('shipments');

  // Money out: the ID check, then the amount.
  await openTab(page, 'Wallet');
  await wallet.getByRole('button', { name: 'Withdraw', exact: true }).click();
  await page.getByRole('alertdialog', { name: 'Verify your ID' }).getByRole('button', { name: 'OK' }).click();
  await wallet.getByRole('button', { name: 'Withdraw', exact: true }).click();
  const out = page.getByRole('dialog', { name: 'Withdraw' });
  await out.getByRole('textbox', { name: 'Amount' }).fill('10');
  await shot('withdraw');
  await out.getByRole('button', { name: 'Withdraw $10.00' }).click();
  await expect(out.getByRole('status')).toContainText(/Withdrawal in progress|On its way/);
  await shot('withdrawn');
  await out.getByRole('button', { name: 'Done' }).click();

  // Every cent accounted for.
  await expect(wallet).toContainText(`$${(125 + sold - 25 * rips - 9.99 - 10).toFixed(2)}`);
  await expect(page.getByRole('region', { name: 'Activity' })).toContainText('-$10.00');
  await shot('activity');
  expect(broken, 'errors on the page').toEqual([]);
});

async function details(page: Page) {
  const sheet = page.getByRole('dialog', { name: 'Your details' });
  await sheet.getByRole('textbox', { name: 'First name' }).fill('Avery');
  await sheet.getByRole('textbox', { name: 'Last name' }).fill('Tester');
  await sheet.getByLabel('Birthday').fill('04121990');
  await sheet.getByRole('textbox', { name: 'Street address' }).fill('100 E Franklin St');
  await sheet.getByRole('textbox', { name: 'City' }).fill('Chapel Hill');
  await sheet.getByRole('textbox', { name: 'ZIP code' }).fill('27514');
}
