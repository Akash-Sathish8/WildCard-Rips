/**
 * Older history: the wallet and Shipments open on the newest, and Show older adds the rest under them,
 * with the filters, the keyboard, a dropped connection and a reload in the middle all accounted for.
 */
import { expect, test, type Page } from '@playwright/test';
import { API_PORT } from './env';
import { apiCall, createUser, deposit, ripPack, signIn, sql, type TestUser } from './support/backend';

/** A long history after the first deposit: `n` one-cent rips, a row in the ledger each, dated an hour apart. */
function manyRips(user: TestUser, n: number, tag = 'old') {
  sql(
    `with t as (insert into ledger_transactions (kind, idempotency_key, description, created_at)
       select 'pack_purchase', '${tag}-${user.id}-' || i, 'Old rip ' || i, now() - (${n} - i) * interval '1 hour' from generate_series(1, ${n}) i returning id, description, created_at),
     e as (select t.*, a.id as account, a.amount from t cross join lateral (
       select id, 1 as amount from ledger_accounts where code = 'user:${user.id}:cash'
       union all select id, -1 from ledger_accounts where code = 'system:platform_revenue') a)
     insert into ledger_entries (transaction_id, account_id, amount, created_at)
       select id, account, amount, created_at from e order by split_part(description, ' ', 3)::int, amount desc`,
  );
}

const older = (page: Page) => page.getByRole('button', { name: 'Show older' });

test('wallet: older activity comes in under the newest, to the very first deposit', async ({ page, context }) => {
  const user = createUser({ tag: 'older' });
  await deposit(user, 20);
  manyRips(user, 119);
  await signIn(context, user);
  await page.goto('/wallet');
  const list = page.getByRole('region', { name: 'Activity' });
  const rows = list.getByRole('listitem');
  await expect(rows).toHaveCount(50);
  await expect(rows.first()).toContainText('Old rip 119');

  await older(page).click();
  await expect(rows).toHaveCount(100);
  await expect(rows.nth(50)).toContainText('Old rip 69');
  // The next row, not the top of the page or nowhere.
  await expect(rows.nth(50).getByRole('button')).toBeFocused();

  // Something new while it is open: the older ones stay, and none goes missing between.
  manyRips(user, 3, 'new');
  await page.getByRole('button', { name: 'Add funds' }).first().click();
  await page.getByRole('dialog', { name: 'Add funds' }).getByRole('button', { name: /^(Cancel|Close|Done)$/ }).first().click();
  await expect(rows).toHaveCount(103);

  await older(page).click();
  await expect(rows).toHaveCount(123);
  await expect(rows.last()).toContainText('Added funds');
  await expect(older(page)).toHaveCount(0);
  await expect(rows.nth(103).getByRole('button')).toBeFocused();
  expect(new Set(await rows.allTextContents()).size).toBeGreaterThan(100);
});

test('wallet: a filter finds what is further back, and a failed read can be tried again', async ({ page, context }) => {
  const user = createUser({ tag: 'older-filter' });
  await deposit(user, 20);
  manyRips(user, 160);
  await signIn(context, user);
  await page.goto('/wallet');
  const list = page.getByRole('region', { name: 'Activity' });
  await expect(list.getByRole('listitem')).toHaveCount(50);
  await list.getByRole('radio', { name: 'Funds' }).click();
  await expect(list.getByRole('listitem')).toHaveText(['Nothing recent']);

  const history = (url: URL) => url.port === String(API_PORT) && url.pathname === '/wallet/transactions';
  await page.route(history, (r) => r.abort());
  await older(page).click();
  await expect(list.getByRole('alert')).toBeVisible();
  await page.unroute(history);
  await list.getByRole('button', { name: 'Try again' }).click();
  await expect(list.getByRole('listitem')).toHaveCount(1);
  await expect(list.getByRole('listitem')).toContainText('Added funds');
  await expect(older(page)).toHaveCount(0);
  // It all came in on the way.
  await list.getByRole('radio', { name: 'All' }).click();
  await expect(list.getByRole('listitem')).toHaveCount(161);
});

test('shipments: older ones under the newest, with their year', async ({ page, context }) => {
  const user = createUser({ tag: 'older-parcels' });
  await deposit(user, 300);
  await ripPack(user, 'her-niche-reserve');
  const { pulls } = await apiCall<{ pulls: { id: string }[] }>(user, 'GET', '/pulls?limit=1');
  const { quote } = await apiCall<{ quote: { feeCents: string } }>(user, 'GET', `/pulls/${pulls[0]!.id}/ship-quote`);
  await apiCall(user, 'POST', `/pulls/${pulls[0]!.id}/ship`, { expectedFeeCents: quote.feeCents }, true);
  sql(
    `insert into shipments (user_id, pull_id, item_id, status, fee_cents, recipient_name, line1, city, region, postal_code, created_at)
     select user_id, pull_id, item_id, 'canceled', 0, recipient_name, line1, city, region, postal_code, created_at - i * interval '30 days' from shipments, generate_series(1, 44) i where user_id = '${user.id}'`,
  );
  await signIn(context, user);
  await page.goto('/profile/shipments');
  const rows = page.locator('.shipments-list > li');
  await expect(rows).toHaveCount(20);
  await expect(rows.first()).toContainText('Getting ready');
  await older(page).click();
  await expect(rows).toHaveCount(40);
  await expect(rows.nth(20)).toBeFocused();
  // Back from the carrier's page: read again, all of them still here.
  sql(`update shipments set status = 'shipped', shipped_at = now(), carrier = 'UPS', tracking_number = '1Z999AA10123456784' where user_id = '${user.id}' and status = 'requested'`);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(rows.first()).toContainText('On its way');
  await expect(rows).toHaveCount(40);
  await older(page).click();
  await expect(rows).toHaveCount(45);
  await expect(rows.last()).toContainText(/Asked for \w{3} \d{1,2}, \d{4}/);
  await expect(older(page)).toHaveCount(0);
});
