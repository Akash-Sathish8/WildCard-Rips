/**
 * Journey 2: Wallet → Add funds → $100 → the first deposit asks for the legal name, birthday and
 * home address → the deposit carries on → the balance and the activity show it.
 */
import { expect, test } from '@playwright/test';
import { createUser, deposit, signIn } from './support/backend';
import { API_PORT } from './env';
import { expectPacks, openTab } from './support/ui';

test('add $100 with the fake provider: balance and activity update', async ({ page, context }) => {
  await signIn(context, createUser({ tag: 'deposit' }));
  await page.goto('/');
  await expectPacks(page);
  await openTab(page, 'Wallet');

  const balance = page.getByRole('region', { name: 'Balance' });
  await expect(balance).toContainText('$0.00');
  await expect(page.getByText('No activity yet')).toBeVisible();

  await balance.getByRole('button', { name: 'Add funds' }).click();
  const sheet = page.getByRole('dialog', { name: 'Add funds' });
  await expect(sheet).toBeVisible();
  await sheet.getByRole('button', { name: '$100', exact: true }).click();
  await expect(sheet.getByRole('button', { name: '$100', exact: true })).toHaveAttribute('aria-pressed', 'true');

  const depositCall = () => page.waitForResponse((r) => r.url().endsWith('/wallet/deposit') && r.request().method() === 'POST');
  const asked = depositCall();
  await sheet.getByRole('button', { name: 'Add $100.00' }).click();
  expect((await asked).status()).toBe(409);
  const key = (await asked).request().headers()['idempotency-key'];

  // The first deposit: legal name, birthday and home address, on one page.
  const details = page.getByRole('dialog', { name: 'Your details' });
  await expect(details.getByRole('heading', { name: 'Your details' })).toBeVisible();
  // Why it asks, before a stranger is asked for their name as on their ID.
  await expect(details.getByTestId('identity-why')).toHaveText('Asked once, for card payments and withdrawals.');
  await details.getByRole('textbox', { name: 'First name' }).fill('Avery');
  await details.getByRole('textbox', { name: 'Last name' }).fill('Tester');
  await details.getByLabel('Birthday').fill('1990-04-12');
  await details.getByRole('textbox', { name: 'Street address' }).fill('100 E Franklin St');
  await details.getByRole('textbox', { name: 'City' }).fill('Chapel Hill');
  // The state picked at sign-up is already there.
  await expect(details.getByRole('combobox', { name: 'State' })).toHaveValue('NC');
  await details.getByRole('textbox', { name: 'ZIP code' }).fill('27514');
  const paid = depositCall();
  await details.getByRole('button', { name: 'Continue', exact: true }).click();

  // Then the same deposit carries on by itself.
  const res = await paid;
  expect(res.status()).toBe(200);
  expect(res.request().headers()['idempotency-key']).toBe(key);
  expect(key).toMatch(/^deposit-/);
  expect(((await res.json()) as { deposit: { status: string } }).deposit.status).toBe('succeeded');

  // The fake provider settles on the spot: the sheet closes on the new balance.
  await expect(sheet).toBeHidden();
  await expect(balance).toContainText('$100.00');
  const activity = page.getByRole('region', { name: 'Activity' });
  await expect(activity.getByRole('listitem')).toHaveCount(1);
  await expect(activity.getByRole('listitem').first()).toContainText('Added funds');
  await expect(activity.getByRole('listitem').first()).toContainText('+$100.00');

  // Still there after a reload (it's the server's balance, not local state).
  await page.reload();
  await expect(page.getByRole('region', { name: 'Balance' })).toContainText('$100.00');
});

test('wallet activity filter chips meet the 44x44px touch target rule on phone', async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(context, createUser({ tag: 'wallet-filter-chips' }));
  const now = new Date().toISOString();
  await page.route(
    (url) => url.port === String(API_PORT) && url.pathname === '/wallet',
    async (route) => {
      if (route.request().method() !== 'GET') return route.fallback();
      const res = await route.fetch().catch(() => null);
      const body = res && ((await res.json().catch(() => null)) as Record<string, unknown> | null);
      if (!res || !body) return;
      await route
        .fulfill({
          response: res,
          json: {
            ...body,
            balanceCents: '11500',
            transactions: [
              { id: 'tx-1', kind: 'deposit', description: 'Added funds', amountCents: '10000', createdAt: now },
              { id: 'tx-2', kind: 'pack_purchase', description: 'Jack pack', amountCents: '-2500', createdAt: now, detail: { itemTitle: 'Creed Aventus' } },
              { id: 'tx-3', kind: 'buyback', description: 'Sold back', amountCents: '5000', createdAt: now, detail: { itemTitle: 'Creed Aventus' } },
              { id: 'tx-4', kind: 'shipping_fee', description: 'Shipping', amountCents: '-1000', createdAt: now },
            ],
          },
        })
        .catch(() => undefined);
    },
  );

  await page.goto('/wallet');
  const filters = page.getByRole('radiogroup', { name: 'Show activity' });
  const chips = filters.getByRole('radio');
  await expect(chips).toHaveText(['All', 'Funds', 'Rips', 'Sales', 'Shipping']);

  const count = await chips.count();
  for (let i = 0; i < count; i++) {
    const chip = chips.nth(i);
    await chip.scrollIntoViewIfNeeded();
    const box = await chip.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.width).toBeGreaterThanOrEqual(44);
    expect(box!.height).toBeGreaterThanOrEqual(44);
  }

  await chips.filter({ hasText: 'Rips' }).click();
  await expect(chips.filter({ hasText: 'Rips' })).toHaveAttribute('aria-checked', 'true');
  const activity = page.getByRole('region', { name: 'Activity' });
  await expect(activity.getByRole('listitem')).toHaveCount(1);
  await expect(activity.getByRole('listitem').first()).toContainText('Jack pack');
});

test('with Apple Pay / Google Pay on, the first deposit comes back priced after the details, not straight to the card', async ({ page, context }) => {
  await signIn(context, createUser({ tag: 'deposit-priced' }));
  // The processor takes wallet payments (the fake one doesn't): the sheet asks for quotes.
  await page.route(
    (url) => url.port === String(API_PORT) && url.pathname === '/wallet',
    async (route) => {
      if (route.request().method() !== 'GET') return route.fallback();
      // A read the app called off (a newer one replaced it) is disposed under us: nothing to
      // answer, and its replacement comes through here too (a flake under a loaded machine).
      const res = await route.fetch().catch(() => null);
      const body = res && ((await res.json().catch(() => null)) as Record<string, unknown> | null);
      if (!res || !body) return;
      await route.fulfill({ response: res, json: { ...body, depositMethods: ['card', 'wallet'] } }).catch(() => undefined);
    },
  );
  let addressSaved = false;
  page.on('response', (r) => {
    if (r.url().endsWith('/me/address') && r.request().method() === 'PUT' && r.ok()) addressSaved = true;
  });
  // As the server does: no quote before the details, then the amount plus its sales tax.
  await page.route(
    (url) => url.port === String(API_PORT) && url.pathname === '/wallet/deposit/quote',
    (route) =>
      addressSaved
        ? route.fulfill({ json: { quoteId: 'quote-1', totalCents: '10700', accountId: 'biz_test', environment: 'sandbox' } })
        : route.fulfill({
            status: 409,
            json: { error: { code: 'IDENTITY_DETAILS_REQUIRED', message: 'Add your legal name, birthday and address first.', details: { missing: ['name', 'birthday', 'address'] } } },
          }),
  );

  await page.goto('/wallet');
  const balance = page.getByRole('region', { name: 'Balance' });
  await balance.getByRole('button', { name: 'Add funds' }).click();
  const sheet = page.getByRole('dialog', { name: 'Add funds' });
  await sheet.getByRole('button', { name: '$100', exact: true }).click();
  // No address yet, so no tax to show.
  await expect(sheet.getByText('At checkout')).toBeVisible();
  await sheet.getByRole('button', { name: 'Add $100.00' }).click();

  const details = page.getByRole('dialog', { name: 'Your details' });
  await details.getByRole('textbox', { name: 'First name' }).fill('Avery');
  await details.getByRole('textbox', { name: 'Last name' }).fill('Tester');
  await details.getByLabel('Birthday').fill('1990-04-12');
  await details.getByRole('textbox', { name: 'Street address' }).fill('100 E Franklin St');
  await details.getByRole('textbox', { name: 'City' }).fill('Chapel Hill');
  await details.getByRole('textbox', { name: 'ZIP code' }).fill('27514');
  let charged = false;
  page.on('request', (r) => {
    if (r.url().endsWith('/wallet/deposit') && r.method() === 'POST') charged = true;
  });
  await details.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(details).toBeHidden();

  // Back on the sheet with the total, so Apple Pay can be offered and nothing is paid unseen.
  await expect(sheet.getByText('Total')).toBeVisible();
  await expect(sheet).toContainText('$107.00');
  expect(charged).toBe(false);

  await sheet.getByRole('button', { name: /^(Add \$100\.00|Pay by card)$/ }).click();
  await expect(sheet).toBeHidden();
  await expect(balance).toContainText('$100.00');
});

test('Add funds says the withdrawal rule before the money goes in', async ({ page, context }) => {
  await signIn(context, createUser({ tag: 'deposit-rule' }));
  await page.goto('/wallet');
  await page.getByRole('region', { name: 'Balance' }).getByRole('button', { name: 'Add funds' }).click();
  const sheet = page.getByRole('dialog', { name: 'Add funds' });
  await expect(sheet.getByTestId('deposit-rule')).toHaveText('Added funds are for rips. Sell-backs can be withdrawn.');
});

test("Add funds from a pack's balance pill comes back to that pack after a hosted checkout, and never opens it by itself", async ({ page, context }) => {
  await signIn(context, createUser({ tag: 'deposit-pill' }));
  // A processor whose checkout is a page of its own: the deposit is pending until it's paid there.
  await page.route(
    (url) => url.port === String(API_PORT) && url.pathname === '/wallet/deposit',
    (route) =>
      route.request().method() === 'POST'
        ? route.fulfill({ json: { deposit: { id: 'dep-hosted', status: 'pending', amountCents: '10000' }, balanceCents: '0', checkoutUrl: '/terms.html' } })
        : route.fallback(),
  );
  await page.goto('/packs/her-niche-reserve');
  await page.getByRole('button', { name: /^Balance .*Add funds$/ }).click();
  const sheet = page.getByRole('dialog', { name: 'Add funds' });
  await sheet.getByRole('button', { name: '$250 1 pack' }).click();
  await sheet.getByRole('button', { name: 'Add $250.00' }).click();
  await page.waitForURL((u) => u.pathname === '/terms.html');
  const stored = await page.evaluate(() => ({ pending: sessionStorage.getItem('wallet.pendingDeposit'), resume: sessionStorage.getItem('wallet.resumeOpen') }));
  expect(JSON.parse(stored.pending ?? '{}')).toMatchObject({ depositId: 'dep-hosted', resumeTo: '/packs/her-niche-reserve' });
  // Only "Pay and rip" may open the box on return; plain Add funds only comes back.
  expect(stored.resume).toBeNull();
});

test('a payment still going through survives a reload: Add funds says so instead of offering a second payment', async ({ page, context }) => {
  const user = createUser({ tag: 'deposit-in-flight' });
  await signIn(context, user);
  // Whop hasn't settled it yet; then it does.
  let settled = false;
  await page.route(
    (url) => url.port === String(API_PORT) && url.pathname === '/wallet/deposits/dep-flight',
    (route) =>
      route.fulfill({
        json: { deposit: { id: 'dep-flight', status: settled ? 'succeeded' : 'pending', amountCents: '10000' }, balanceCents: settled ? '10000' : '0' },
      }),
  );
  // The wallet the server would show once it's credited.
  await page.route(
    (url) => url.port === String(API_PORT) && url.pathname === '/wallet',
    async (route) => {
      if (route.request().method() !== 'GET' || !settled) return route.fallback();
      const res = await route.fetch().catch(() => null);
      const body = res && ((await res.json().catch(() => null)) as Record<string, unknown> | null);
      if (!res || !body) return;
      await route.fulfill({ response: res, json: { ...body, balanceCents: '10000' } }).catch(() => undefined);
    },
  );
  await page.goto('/wallet');
  // As the app keeps it once Apple Pay / Google Pay (or the checkout) says it's processing.
  await page.evaluate((userId) => localStorage.setItem('wallet.depositInFlight', JSON.stringify({ depositId: 'dep-flight', userId, since: Date.now() })), user.id);
  await page.reload();

  const balance = page.getByRole('region', { name: 'Balance' });
  await balance.getByRole('button', { name: 'Add funds' }).click();
  const sheet = page.getByRole('dialog', { name: 'Add funds' });
  await expect(sheet.getByTestId('deposit-in-flight')).toContainText('Payment processing');
  await expect(sheet.getByRole('button', { name: 'Add $100.00' })).toHaveCount(0);
  await sheet.getByRole('button', { name: 'Done' }).click();
  await expect(sheet).toBeHidden();

  // Another reload: still remembered, still no second payment offered.
  await page.reload();
  await page.getByRole('region', { name: 'Balance' }).getByRole('button', { name: 'Add funds' }).click();
  await expect(sheet.getByTestId('deposit-in-flight')).toBeVisible();

  // Credited: the balance shows it, and Add funds is back to normal.
  settled = true;
  await expect(page.getByRole('region', { name: 'Balance' })).toContainText('$100.00');
  await expect(sheet.getByTestId('deposit-in-flight')).toHaveCount(0);
  await expect(sheet.getByRole('button', { name: 'Add $100.00' })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('wallet.depositInFlight'))).toBeNull();
});

test("Whop's checkout that never loads stops spinning after 20 s, says so with Try again, and ops hear", async ({ page, context }) => {
  // 20 s on the clock, after Whop's code loads (slow on a loaded machine's dev server).
  test.setTimeout(180_000);
  await signIn(context, createUser({ tag: 'checkout-stuck' }));
  // A processor with Whop's embedded checkout, and Whop's script that never arrives.
  await page.route(
    (url) => url.port === String(API_PORT) && url.pathname === '/wallet/deposit',
    (route) =>
      route.request().method() === 'POST'
        ? route.fulfill({ json: { deposit: { id: 'dep-stuck', status: 'pending', amountCents: '10000' }, balanceCents: '0', checkoutId: 'ch_stuck' } })
        : route.fallback(),
  );
  await page.route('https://cdn.whop.com/**', () => new Promise<void>(() => {}));
  const reported = page.waitForRequest((r) => r.url().endsWith('/client/problems') && r.method() === 'POST', { timeout: 120_000 });

  await page.goto('/wallet');
  await page.getByRole('region', { name: 'Balance' }).getByRole('button', { name: 'Add funds' }).click();
  const sheet = page.getByRole('dialog', { name: 'Add funds' });
  await sheet.getByRole('button', { name: 'Add $100.00' }).click();
  await expect(sheet.locator('.deposit-checkout-loading')).toBeVisible();

  const alert = sheet.getByRole('alert');
  await expect(alert).toContainText('The checkout didn’t load.', { timeout: 90_000 });
  await expect(sheet.locator('.deposit-checkout-loading')).toHaveCount(0);
  expect((await reported).postDataJSON()).toMatchObject({ kind: 'pay', step: 'whop_load' });

  // Try again: a fresh checkout, spinning again while it loads.
  await alert.getByRole('button', { name: 'Try again' }).click();
  await expect(sheet.getByRole('alert')).toHaveCount(0);
  await expect(sheet.locator('.deposit-checkout-loading')).toBeVisible();
});

test('when GET /wallet returns 500, Balance shows an unavailable state instead of fake $0.00 and recovers on Try again', async ({ page, context }) => {
  await signIn(context, createUser({ tag: 'wallet-500' }));
  let failWallet = true;
  await page.route(
    (url) => url.port === String(API_PORT) && url.pathname === '/wallet',
    (route) => {
      if (route.request().method() !== 'GET') return route.fallback();
      if (!failWallet) return route.fallback();
      return route.fulfill({
        status: 500,
        json: { error: { code: 'INTERNAL', message: 'Internal server error' } },
      });
    },
  );

  await page.goto('/wallet');

  const activity = page.getByRole('region', { name: 'Activity' });
  const retry = activity.getByRole('button', { name: 'Try again' });
  await expect(retry).toBeVisible();

  const balance = page.getByRole('region', { name: 'Balance' });
  await expect(balance).not.toContainText('$0.00');
  await expect(balance).toContainText('—');
  await expect(balance).toContainText('Balance unavailable.');
  await expect(balance.getByRole('button', { name: 'Withdraw' })).toBeDisabled();

  failWallet = false;
  await retry.click();

  await expect(balance).toContainText('$0.00');
  await expect(balance).not.toContainText('Balance unavailable.');
  await expect(activity.getByText('No activity yet')).toBeVisible();
});

test('Your details: typing before the sheet has stopped, the cursor stays where they put it', async ({ page, context }) => {
  await signIn(context, createUser({ tag: 'early-typing' }));
  // A quick thumb: in City two frames after the form appears, while the sheet is still sliding.
  await page.addInitScript(() => {
    const look = new MutationObserver(() => {
      const city = document.querySelector<HTMLInputElement>('input[aria-label="City"]');
      if (!city) return;
      look.disconnect();
      requestAnimationFrame(() => requestAnimationFrame(() => city.focus()));
    });
    look.observe(document, { childList: true, subtree: true });
  });
  await page.goto('/packs/her-niche-reserve');
  await page.getByRole('button', { name: 'Rip pack', exact: true }).or(page.getByRole('button', { name: /^Add funds/ })).last().click();
  const details = page.getByRole('dialog', { name: 'Your details' });
  await expect(details.getByRole('textbox', { name: 'City' })).toBeFocused();
  // Longer than the slide.
  await page.waitForTimeout(1_500);
  await page.keyboard.type('Chapel Hill');
  await expect(details.getByRole('textbox', { name: 'City' })).toHaveValue('Chapel Hill');
  await expect(details.getByRole('textbox', { name: 'First name' })).toHaveValue('');
});

test('Your details: a missing birthday is pointed at, and a refused address keeps what was typed', async ({ page, context }) => {
  await signIn(context, createUser({ tag: 'details' }));
  await page.goto('/wallet?sheet=deposit');
  await page.getByRole('dialog', { name: 'Add funds' }).getByRole('button', { name: 'Add $100.00' }).click();
  const details = page.getByRole('dialog', { name: 'Your details' });
  await details.getByRole('textbox', { name: 'First name' }).fill('Avery');
  await details.getByRole('textbox', { name: 'Last name' }).fill('Tester');
  await details.getByRole('textbox', { name: 'Street address' }).fill('100 E Franklin St');
  await details.getByRole('textbox', { name: 'City' }).fill('Chapel Hill');
  await details.getByRole('textbox', { name: 'ZIP code' }).fill('27514');
  const saves: string[] = [];
  page.on('request', (r) => {
    if (r.method() === 'PUT') saves.push(new URL(r.url()).pathname);
  });
  const go = details.getByRole('button', { name: 'Continue', exact: true });
  await go.click();
  await expect(details.getByText('Enter your date of birth.')).toBeVisible();
  await expect(details.getByLabel('Birthday')).toBeFocused();
  expect(saves).toEqual([]);

  // The address fails once: the name isn't sent again, and nothing has to be typed twice.
  await page.route('**/me/address', (r) => r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":{"code":"internal","message":"Try that again."}}' }), { times: 1 });
  await details.getByLabel('Birthday').fill('1990-04-12');
  await go.click();
  await expect(details.getByRole('alert')).toContainText('Try that again.');
  await expect(details.getByRole('textbox', { name: 'Street address' })).toHaveValue('100 E Franklin St');
  await go.click();
  await expect(details).toBeHidden();
  expect(saves).toEqual(['/me/profile', '/me/address', '/me/address']);
});

test('Add funds: the real balance, before and after, and amounts that fit the pack in view', async ({ page, context }) => {
  const user = createUser({ tag: 'presets' });
  await deposit(user, 100);
  await signIn(context, user);
  await page.goto('/wallet?sheet=deposit');
  const sheet = page.getByRole('dialog', { name: 'Add funds' });
  await sheet.getByRole('button', { name: '$25', exact: true }).click();
  await expect(sheet).toContainText('Balance now$100.00');
  await expect(sheet).toContainText('After$125.00');

  // Ace is $250: $150 more opens one, counting the $100 already there.
  await page.goto('/packs/her-niche-reserve');
  await page.getByRole('button', { name: /^Balance .*Add funds$/ }).click();
  await expect(sheet.getByRole('group', { name: 'Amount' }).getByRole('button')).toHaveText(['$150 1 pack', '$400 2 packs', '$650 3 packs']);
  await expect(sheet.getByRole('button', { name: '$150 1 pack' })).toHaveAttribute('aria-pressed', 'true');
  await expect(sheet).toContainText('After$250.00');
});
