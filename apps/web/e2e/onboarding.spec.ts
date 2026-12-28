/**
 * Journey 1: browse first, sign up at Rip. A visitor sees every pack, opens one and reads its odds
 * without an account; Rip pack asks for one in a sheet over the pack. Invite-only here: an email
 * without an invite gets the same answer as any other (its inbox hears it is invite-only); once ops
 * invites it, it signs up with a password and the emailed code, says where it lives and that it's
 * 18+, and is back on the pack with the payment open (no balance yet). No tour. Plus: a blocked
 * state is refused at "Before you rip", and an account that never did that step browses freely
 * and does it at Rip.
 */
import { expect, test, type Page } from '@playwright/test';
import { createUser, ops, signIn, uniqueEmail } from './support/backend';
import { enterCode, expectPacks, expectSignedOut, gate, openTab, submitEmailAndPassword } from './support/ui';

const PASSWORD = 'e2e-new-account-1';
const PACK = { slug: 'her-niche-reserve', name: 'Ace' };

/** The state + 18+ step in the sheet: a state and the one checkbox, then Continue. */
async function eligibility(page: Page, state: string): Promise<void> {
  const sheet = gate(page);
  await expect(sheet.getByRole('heading', { name: 'Before you rip' })).toBeVisible();
  const cont = sheet.getByRole('button', { name: 'Continue', exact: true });
  // It starts on the state they're in (the page is told by the worker; vite in development).
  await expect(sheet.getByRole('combobox', { name: /State/ })).toHaveValue('NC');
  await expect(cont).toBeDisabled();
  await sheet.getByRole('combobox', { name: /State/ }).selectOption({ label: state });
  await sheet.getByRole('checkbox', { name: "I'm 18 or older and agree to the Terms and Privacy Policy" }).check();
  await cont.click();
}

test('signed out: browse packs and odds, personal tabs ask to sign in', async ({ page }) => {
  const calls: string[] = [];
  page.on('response', (r) => {
    if (r.status() === 401) calls.push(new URL(r.url()).pathname);
  });
  await page.goto('/');
  await expectPacks(page);
  await expectSignedOut(page);

  // A pack page: the box, its odds, Rip pack (no "Balance too low" without an account).
  await page.goto(`/packs/${PACK.slug}`);
  await expect(page.getByRole('button', { name: 'Rip pack' })).toBeVisible();
  await expect(page.getByText('Balance too low')).toBeHidden();
  await expect(page.getByText(/Every item/i).first()).toBeVisible();
  // What a pack is, for someone a link brought here: one line, what it can hold, and what happens.
  await expect(page.getByText(/^One bottle, picked at random\. \S/)).toBeInViewport();
  // What most pulls are worth, and how many fall short, before any picture of the best of it (W5).
  const facts = page.locator('.pk-facts > div');
  await expect(facts.nth(0)).toHaveText(/^Most likely\$\d[\d,]*( to \$\d[\d,]*)?[\d.]+% of pulls$/);
  await expect(facts.nth(0)).toBeInViewport();
  await expect(facts.nth(1)).toHaveText(/^Below pack price[\d.]+%of pulls$/);
  const inside = page.getByRole('list', { name: 'What could be inside' });
  // Every tier the board lists is in its first cards, not only the best.
  const tiers = await page.getByRole('list', { name: 'Odds by tier' }).getByRole('listitem').count();
  const first = await inside.locator('.pk-inside-tier').allTextContents();
  expect(new Set(first.slice(0, tiers)).size).toBe(tiers);
  await expect(page.getByRole('list', { name: 'How it works' }).getByRole('listitem')).toHaveCount(3);

  // The personal tabs: one line and Sign in, nothing loaded.
  await page.goto('/packs');
  for (const [tab, line] of [
    ['Collection', 'Sign in to see your collection.'],
    ['Wallet', 'Sign in to see your balance.'],
    ['Profile', 'Sign in to see your account.'],
  ] as const) {
    await openTab(page, tab);
    await expect(page.getByText(line)).toBeVisible();
  }
  // Only /me answers 401 for a visitor (how the app learns it's signed out).
  expect(calls.filter((p) => p !== '/me')).toEqual([]);
});

test('signed out, Collection shows its empty shelves, and Sign in there opens the sheet', async ({ page }) => {
  await page.goto('/collection');
  await expect(page.getByRole('heading', { level: 1, name: 'Collection' })).toBeVisible();
  await expect(page.locator('.shelf-row').first()).toBeVisible();
  await expect(page.getByText('Sign in to see your collection.')).toBeInViewport();
  await page.locator('.shelves-empty').getByRole('button', { name: 'Sign in' }).click();
  await expect(gate(page)).toBeVisible();
});

test('invite gate, then sign-up at Rip and back on the pack with the payment open', async ({ page }) => {
  const email = uniqueEmail('invite');
  await page.goto(`/packs/${PACK.slug}`);
  await expectSignedOut(page);

  await page.getByRole('button', { name: 'Rip pack' }).click();
  const sheet = gate(page);
  await expect(sheet.getByRole('heading', { name: 'Sign up or sign in' })).toBeVisible();
  // The pack stays in sight, with how many steps there are.
  await expect(sheet.getByText('$250.00')).toBeVisible();
  await expect(sheet.getByRole('list', { name: 'Step 1 of 3' })).toBeVisible();

  // No invite yet: the API answers as for anyone (the inbox gets the invite-only note, no code).
  const uninvited = await submitEmailAndPassword(page, email, PASSWORD);
  expect(uninvited.status()).toBe(200);
  expect(await uninvited.json()).toEqual({ ok: true });
  await expect(sheet.getByRole('heading', { name: 'Check your email' })).toBeVisible();

  // Ops invites the address.
  expect(ops('invite:add', email)).toContain('Invited 1 new');

  // Back to email: the same address now gets a code.
  await sheet.getByRole('button', { name: 'Change email' }).click();
  const started = await submitEmailAndPassword(page, email, PASSWORD);
  expect(started.status()).toBe(200);
  await enterCode(page, email, started);

  await expect(sheet.getByRole('list', { name: 'Step 2 of 3' })).toBeVisible();
  await eligibility(page, 'North Carolina');

  // Back on the same pack, the sheet gone, the payment for the pack open (the balance is $0).
  await expect(gate(page)).toBeHidden();
  await expect(page).toHaveURL(new RegExp(`/packs/${PACK.slug}`));
  await expect(page.getByRole('dialog', { name: PACK.name })).toBeVisible();

  // It opens on what the first payment needs, saying what for; then the price, and nothing is paid
  // before a tap on it (W9).
  const details = page.getByRole('dialog', { name: 'Your details' });
  await expect(details.getByTestId('identity-why')).toHaveText(`${PACK.name}, $250.00. Asked once, for card payments and withdrawals.`);
  let charged = false;
  page.on('request', (r) => {
    if (r.url().endsWith('/wallet/deposit') && r.method() === 'POST') charged = true;
  });
  await details.getByRole('textbox', { name: 'First name' }).fill('Avery');
  await details.getByRole('textbox', { name: 'Last name' }).fill('Tester');
  await details.getByLabel('Birthday').fill('04121990');
  await details.getByRole('textbox', { name: 'Street address' }).fill('100 E Franklin St');
  await details.getByRole('textbox', { name: 'City' }).fill('Chapel Hill');
  await details.getByRole('textbox', { name: 'ZIP code' }).fill('27514');
  await details.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(details).toBeHidden();
  await expect(page.getByRole('dialog', { name: PACK.name }).getByRole('button', { name: /^Pay \$250\.00/ })).toBeVisible();
  expect(charged).toBe(false);

  // The session survives a reload (the httpOnly cookie), past sign-up.
  await page.reload();
  await expect(page.getByRole('button', { name: /^Balance / })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toHaveCount(0);
});

test('a blocked state is refused at Before you rip (REGION_BLOCKED)', async ({ page, context }) => {
  const user = createUser({ tag: 'region', onboarded: false });
  await signIn(context, user);
  // An account without a state browses like anyone; Rip asks for the state.
  await page.goto('/');
  await expectPacks(page);
  await page.goto(`/packs/${PACK.slug}`);
  await page.getByRole('button', { name: /Rip pack|and rip$/i }).click();

  const sheet = gate(page);
  await expect(sheet.getByRole('heading', { name: 'Before you rip' })).toBeVisible();
  await sheet.getByRole('combobox', { name: /State/ }).selectOption({ label: 'Washington' });
  await sheet.getByRole('checkbox', { name: "I'm 18 or older and agree to the Terms and Privacy Policy" }).check();
  const saved = page.waitForResponse((r) => r.url().endsWith('/me/eligibility'));
  await sheet.getByRole('button', { name: 'Continue', exact: true }).click();
  expect((await saved).status()).toBe(451);
  await expect(sheet.getByRole('alert')).toHaveText('Not available in Washington yet.');
  // Continue stays off while the refused state is chosen (new-player-10).
  await expect(sheet.getByRole('button', { name: 'Continue', exact: true })).toBeDisabled();
  // Still here; another state goes through.
  await sheet.getByRole('combobox', { name: /State/ }).selectOption({ label: 'North Carolina' });
  await expect(sheet.getByText('Not available in Washington yet.')).toBeHidden();
  await sheet.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(gate(page)).toBeHidden();
  await expect(page.getByRole('dialog', { name: PACK.name })).toBeVisible();
});

test("Wallet's Add funds asks for the state and 18+ first, not \"Finish sign-up first\" with no way to", async ({ page, context }) => {
  const user = createUser({ tag: 'walletgate', onboarded: false });
  await signIn(context, user);
  await page.goto('/wallet');
  await expect(page.getByRole('heading', { level: 1, name: 'Wallet' })).toBeVisible();
  await page.getByRole('button', { name: 'Add funds', exact: true }).click();
  await expect(gate(page).getByRole('heading', { name: 'Before you rip' })).toBeVisible();
  await expect(page.getByText('Finish sign-up first.')).toHaveCount(0);
  // A link straight to Add funds goes the same way.
  await page.goto('/wallet?sheet=deposit');
  await expect(gate(page).getByRole('heading', { name: 'Before you rip' })).toBeVisible();
});

test("a creator's link to the bare domain keeps its tracking query on the way to the packs", async ({ page }) => {
  await page.goto('/?utm_source=creator&utm_campaign=launch#top');
  await expectPacks(page);
  const url = new URL(page.url());
  expect(url.pathname).toBe('/packs');
  expect(url.searchParams.get('utm_source')).toBe('creator');
  expect(url.searchParams.get('utm_campaign')).toBe('launch');
});
