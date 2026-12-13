/**
 * Journey 3: rip three packs. Each time: open, skip the vault once the pull is in (tap on a
 * phone, Space on desktop), then the decision panel. Keep → the bottle is in the collection.
 * Rip another → Sell back → the balance goes up by the offer. Rip another → Ship it → the
 * address (first shipment), the fee, Ship it → Profile > Shipments lists it.
 */
import { expect, test, type Page, type Response } from '@playwright/test';
import { createUser, deposit, signIn } from './support/backend';
import { openTab } from './support/ui';
import { formatUsd } from './support/money';

/**
 * The $250 For Her pack ("Ace"). Not the $15 minis: their pools put a fifth of the weight on one
 * cheap bottle, so the seeded pack leaves its EV band (and pauses itself) after a few pulls.
 */
const PACK = { slug: 'her-niche-reserve', name: 'Ace', price: 25_000 };

interface Pull {
  id: string;
  fmvAtRevealCents: string;
  item: { title: string; fmvCents: string };
  buyback: { available: boolean; offerCents: string };
}

const purchased = (page: Page) =>
  page.waitForResponse((r) => r.url().includes('/purchase') && r.request().method() === 'POST');

/**
 * The vault opening for one pull: the purchase answers, the vault reports the pull is in (its
 * accessible label turns to "Vault open. …"), then a tap or Space skips to the end and the
 * decision panel rises with the offer.
 */
async function openAndSkip(page: Page, isPhone: boolean, purchase: Promise<Response>): Promise<{ pull: Pull; balance: number }> {
  const res = await purchase;
  expect(res.status()).toBe(200);
  const body = (await res.json()) as { pull: Pull; balanceCents: string };
  const stage = page.getByRole('dialog', { name: `Opening ${PACK.name}` });
  const vault = stage.getByRole('img', { name: /^Vault open\./ });
  await expect(vault).toBeVisible();
  const sell = stage.getByRole('button', { name: new RegExp(`^Sell back ${formatUsd(BigInt(body.pull.buyback.offerCents)).replace(/[$.,]/g, '\\$&')} `) });
  // Skip. The tap goes to the upper part of the vault, which the panel (it stops 202px under the
  // top) never covers: on a slow machine the opening may already have ended
  // by now, and the tap is then a no-op instead of landing on the panel.
  if (isPhone) {
    const box = (await vault.boundingBox())!;
    await vault.tap({ position: { x: box.width / 2, y: box.height * 0.2 } });
  } else {
    await page.keyboard.press('Space');
  }
  await expect(sell).toBeVisible();
  await expect(stage.getByText('Retail value')).toBeVisible();
  return { pull: body.pull, balance: Number(body.balanceCents) };
}

test('keep, sell and ship three pulls', async ({ page, context }, testInfo) => {
  const isPhone = testInfo.project.name.endsWith('-phone');
  const user = createUser({ tag: 'rip' });
  await deposit(user, 1_000);
  await signIn(context, user);
  await page.goto(`/packs/${PACK.slug}`);
  await expect(page.getByRole('heading', { name: PACK.name, level: 2 })).toBeVisible();

  // 1. Rip pack → Keep.
  let purchase = purchased(page);
  await page.getByRole('button', { name: 'Rip pack' }).click();
  const first = await openAndSkip(page, isPhone, purchase);
  expect(first.balance).toBe(100_000 - PACK.price);
  const stage = page.getByRole('dialog', { name: `Opening ${PACK.name}` });
  await stage.getByRole('button', { name: /^Keep/ }).click();
  await expect(stage.getByText('In your collection')).toBeVisible();
  await expect(stage.getByText('Sell it back any time.')).toBeVisible();
  // The kept bottle stays on the stage (iphone-02: it dropped out of sight and read as vanished).
  await page.waitForTimeout(1200);
  const kept = await stage.locator('.vault-bottle').evaluate((e) => ({ v: getComputedStyle(e).visibility, o: Number(getComputedStyle(e).opacity) }));
  expect(kept.v).toBe('visible');
  expect(kept.o).toBeGreaterThan(0.9);

  // 2. Rip another → Sell back: the balance goes up by exactly the offer.
  purchase = purchased(page);
  await stage.getByRole('button', { name: `Rip another · ${formatUsd(BigInt(PACK.price), true)}` }).click();
  const second = await openAndSkip(page, isPhone, purchase);
  expect(second.balance).toBe(first.balance - PACK.price);
  const pill = stage.getByLabel(/^Balance \$/);
  await expect(pill).toHaveAccessibleName(`Balance ${formatUsd(BigInt(second.balance))}`);
  const offer = Number(second.pull.buyback.offerCents);
  const sold = page.waitForResponse((r) => r.url().endsWith(`/pulls/${second.pull.id}/sell`));
  await stage.getByRole('button', { name: /^Sell back \$/ }).click();
  expect((await sold).status()).toBe(200);
  await expect(stage.getByText(`Sold back for ${formatUsd(BigInt(offer))}`)).toBeVisible();
  await expect(stage.getByText('Added to your balance.')).toBeVisible();
  const afterSale = second.balance + offer;
  await expect(pill).toHaveAccessibleName(`Balance ${formatUsd(BigInt(afterSale))}`);

  // 3. Rip another → Ship it: the address the first time, then the fee, then Ship it.
  purchase = purchased(page);
  await stage.getByRole('button', { name: /^Rip another/ }).click();
  const third = await openAndSkip(page, isPhone, purchase);
  await stage.getByRole('button', { name: /^Ship it/ }).click();
  const ship = page.getByRole('dialog', { name: 'Ship to me' });
  await expect(ship.getByRole('heading', { name: 'Ship to' })).toBeVisible();
  await ship.getByRole('textbox', { name: 'Full name' }).fill('Avery Tester');
  await ship.getByRole('textbox', { name: 'Street address' }).fill('100 E Franklin St');
  await ship.getByRole('textbox', { name: 'Apt or suite (optional)' }).fill('Apt 2');
  await ship.getByRole('textbox', { name: 'City' }).fill('Chapel Hill');
  await ship.getByRole('combobox', { name: 'State' }).selectOption({ label: 'North Carolina' });
  await ship.getByRole('textbox', { name: 'ZIP code' }).fill('27514');
  await ship.getByRole('button', { name: 'Continue', exact: true }).click();

  // $9.99 from the balance, whatever the bottle is worth: nothing ships free.
  const fee = 999;
  await expect(ship.getByText('Ship to', { exact: true })).toBeVisible();
  await expect(ship.getByText('Avery Tester')).toBeVisible();
  await expect(ship.getByText('100 E Franklin St, Apt 2, Chapel Hill, NC 27514')).toBeVisible();
  await expect(ship.getByText('$9.99', { exact: true })).toBeVisible();
  await expect(ship.getByText('Paid from your balance. Ground shipping.')).toBeVisible();
  const shipped = page.waitForResponse((r) => r.url().endsWith(`/pulls/${third.pull.id}/ship`));
  await ship.getByRole('button', { name: 'Ship it' }).click();
  expect((await shipped).status()).toBe(200);
  await expect(ship.getByRole('status')).toContainText('On its way soon');
  await expect(ship.getByRole('status')).toContainText('Find it under Profile, Shipments.');
  await ship.getByRole('button', { name: 'Done' }).last().click();
  // The sheet animates away, then leaves the page (hidden from assistive tech while it goes).
  await expect(page.getByRole('dialog', { name: 'Ship to me', includeHidden: true })).toHaveCount(0);
  await expect(stage.getByText('On its way soon')).toBeVisible();
  await expect(pill).toHaveAccessibleName(`Balance ${formatUsd(BigInt(third.balance - fee))}`);
  await stage.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(stage).toBeHidden();

  // The kept bottle is in the collection (the sold and shipped ones aren't).
  await openTab(page, 'Collection');
  await expect(page.getByRole('button', { name: new RegExp(`^${escape(first.pull.item.title)}, `) })).toBeVisible();
  if (second.pull.item.title !== first.pull.item.title) {
    await expect(page.getByRole('button', { name: new RegExp(`^${escape(second.pull.item.title)}, `) })).toHaveCount(0);
  }

  // Profile > Shipments has the shipment, getting ready, to that address.
  await openTab(page, 'Profile');
  await page.getByRole('link', { name: /Shipments/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Shipments' })).toBeVisible();
  const row = page.getByRole('listitem').filter({ hasText: 'Getting ready' });
  await expect(row).toHaveCount(1);
  await expect(row).toContainText('100 E Franklin St, Apt 2, Chapel Hill, NC 27514');

  // And the wallet shows the money moves.
  await openTab(page, 'Wallet');
  await expect(page.getByRole('region', { name: 'Balance' })).toContainText(formatUsd(BigInt(third.balance - fee)));
  const activity = page.getByRole('region', { name: 'Activity' });
  // Pack purchases lead with the pack: "<Pack> pack".
  await expect(activity.getByText(/^\S.* pack$/)).toHaveCount(3);
  await expect(activity.getByText('Sell-back')).toHaveCount(1);
  await expect(activity.getByRole('button', { name: /^Shipping .* -\$9\.99$/ })).toHaveCount(1);
});

function escape(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
