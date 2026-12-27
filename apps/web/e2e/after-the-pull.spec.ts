/**
 * After the pull: selling from the collection says what happened, a shipped item is findable from the
 * shelves it left, and a shipment shows how far it has got with one way to track it.
 */
import { expect, test } from '@playwright/test';
import { apiCall, createUser, deposit, ripPack, signIn, sql } from './support/backend';

const PACK = 'her-niche-reserve';

test('Sell back from the collection: the price and the new balance stay on screen until Done', async ({ page, context }) => {
  const user = createUser({ tag: 'sell-says' });
  await deposit(user, 250);
  await ripPack(user, PACK);
  await signIn(context, user);
  await page.goto('/collection?sheet=item');
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('button', { name: /^Sell back \$/ }).click();
  const sold = sheet.getByText(/^Sold back for \$[\d,.]+$/);
  await expect(sold).toBeVisible();
  const amount = /\$[\d,.]+/.exec((await sold.textContent())!)![0];
  // The whole $250 went on the pack: the balance is exactly the sale.
  await expect(sheet.getByText(`Balance ${amount}`)).toBeVisible();
  await expect(sheet.getByRole('button', { name: /^(Sell back|Ship it)/ })).toHaveCount(0);
  await sheet.getByRole('button', { name: 'Done' }).last().click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByText('Your items live here.')).toBeVisible();
});

test('a shipped item: from the shelves to its tracking, at every stage', async ({ page, context }) => {
  const user = createUser({ tag: 'track' });
  await deposit(user, 300);
  await ripPack(user, PACK);
  const { pulls } = await apiCall<{ pulls: { id: string }[] }>(user, 'GET', '/pulls?limit=1');
  const { quote } = await apiCall<{ quote: { feeCents: string } }>(user, 'GET', `/pulls/${pulls[0]!.id}/ship-quote`);
  await apiCall(user, 'POST', `/pulls/${pulls[0]!.id}/ship`, { expectedFeeCents: quote.feeCents }, true);
  await signIn(context, user);

  await page.goto('/collection');
  await page.getByRole('link', { name: '1 item on the way' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Shipments' })).toBeVisible();
  const row = page.getByRole('listitem');
  await expect(row).toContainText('Getting ready');
  await expect(row).toContainText('Tracking shows here once it ships.');
  await expect(row.getByRole('link')).toHaveCount(0);

  sql(`update shipments set status = 'shipped', shipped_at = now(), carrier = 'USPS', tracking_number = '9400111899223197428490' where user_id = '${user.id}'`);
  await page.reload();
  await expect(row).toContainText('On its way');
  await expect(row).toContainText('USPS 9400111899223197428490');
  await expect(row.getByRole('link', { name: 'Track with USPS' })).toHaveAttribute('href', /^https:\/\/tools\.usps\.com\/.*9400111899223197428490$/);

  // A carrier we have no page for: its number, and no link that goes nowhere.
  sql(`update shipments set carrier = 'Acme' where user_id = '${user.id}'`);
  await page.reload();
  await expect(row).toContainText('Acme 9400111899223197428490');
  await expect(row.getByRole('link')).toHaveCount(0);

  sql(`update shipments set status = 'delivered', delivered_at = now(), carrier = 'UPS' where user_id = '${user.id}'`);
  await page.reload();
  await expect(row).toContainText('Delivered');
  await page.goto('/collection');
  await expect(page.getByText('Your items live here.')).toBeVisible();
  await expect(page.getByRole('link', { name: /on the way/ })).toHaveCount(0);
});
