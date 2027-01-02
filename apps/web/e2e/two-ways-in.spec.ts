/**
 * Creating an account and signing in are two different things to the person doing them: each button opens
 * its own, each says which it is, and someone on the wrong one is told and taken to the other.
 */
import { expect, test } from '@playwright/test';
import { createUser, ops, signIn, uniqueEmail } from './support/backend';
import { enterCode, expectSignedOut, gate, submitEmailAndPassword } from './support/ui';

const PASSWORD = 'e2e-two-ways-1';

test('each button opens its own way in, and one line leads to the other', async ({ page }) => {
  await page.goto('/wallet');
  const panel = page.locator('.signed-out-panel');
  await panel.getByRole('button', { name: 'Create account' }).click();
  const sheet = gate(page);
  await expect(sheet.getByRole('heading', { name: 'Create your account' })).toBeVisible();
  await expect(sheet.getByLabel('Create a password')).toHaveAttribute('autocomplete', 'new-password');
  await expect(sheet.getByText('At least 8 characters.')).toBeVisible();
  // Nothing to have forgotten yet.
  await expect(sheet.getByRole('button', { name: 'Forgot password?' })).toHaveCount(0);

  // What was typed goes along.
  await sheet.getByRole('textbox', { name: 'Email' }).fill('someone@example.com');
  await sheet.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(sheet.getByRole('heading', { name: 'Sign in', exact: true })).toBeVisible();
  await expect(sheet.getByRole('textbox', { name: 'Email' })).toHaveValue('someone@example.com');
  await expect(sheet.getByLabel('Password', { exact: true })).toHaveAttribute('autocomplete', 'current-password');
  await expect(sheet.getByRole('button', { name: 'Forgot password?' })).toBeVisible();
  await sheet.getByRole('button', { name: 'Create an account' }).click();
  await expect(sheet.getByRole('heading', { name: 'Create your account' })).toBeVisible();

  await sheet.getByRole('button', { name: 'Close' }).click();
  await expect(sheet).toHaveCount(0);
  await panel.getByRole('button', { name: 'Sign in' }).click();
  await expect(sheet.getByRole('heading', { name: 'Sign in', exact: true })).toBeVisible();
});

test('Create account with an email that has one: on to Sign in, the email kept', async ({ page }) => {
  const user = createUser({ tag: 'has-one', password: true });
  await page.goto('/packs/daily-wear');
  // Rip, in a browser nobody has signed in on: a new account is the likelier.
  await page.getByRole('button', { name: 'Rip pack', exact: true }).click();
  const sheet = gate(page);
  await expect(sheet.getByRole('heading', { name: 'Create your account' })).toBeVisible();
  await enterCode(page, user.email, await submitEmailAndPassword(page, user.email, 'some other password'));
  await expect(sheet.getByRole('heading', { name: 'Sign in to rip' })).toBeVisible();
  await expect(sheet.getByRole('alert')).toHaveText('You may already have an account with this email. Sign in with its password, or tap Forgot?');
  await expect(sheet.getByRole('textbox', { name: 'Email' })).toHaveValue(user.email);
});

test('Sign in with an email that has no account: it says so, with the way back', async ({ page }) => {
  const email = uniqueEmail('no-account');
  ops('invite:add', email);
  await page.goto('/wallet');
  await page.locator('.signed-out-panel').getByRole('button', { name: 'Sign in' }).click();
  await enterCode(page, email, await submitEmailAndPassword(page, email, PASSWORD));
  const sheet = gate(page);
  await expect(sheet.getByText(`${email} isn’t set up yet.`)).toBeVisible();
  await sheet.getByRole('button', { name: 'Use a different account' }).click();
  await expect(sheet.getByRole('heading', { name: 'Sign in', exact: true })).toBeVisible();
  await sheet.getByRole('button', { name: 'Close' }).click();
  await expectSignedOut(page);
});

test('someone creating an account isn’t told it is new', async ({ page }) => {
  const email = uniqueEmail('fresh');
  ops('invite:add', email);
  await page.goto('/wallet');
  await page.locator('.signed-out-panel').getByRole('button', { name: 'Create account' }).click();
  await enterCode(page, email, await submitEmailAndPassword(page, email, PASSWORD));
  await expect(gate(page).getByRole('heading', { name: 'Before you rip' })).toBeVisible();
  await expect(gate(page).getByText('isn’t set up yet')).toHaveCount(0);
});

test('a browser that has been signed in before opens on Sign in', async ({ page, context }) => {
  await signIn(context, createUser({ tag: 'been-here' }));
  await page.goto('/packs/daily-wear');
  await expect(page.getByRole('button', { name: /^Balance / })).toBeVisible();
  await context.clearCookies();
  await page.reload();
  await page.getByRole('button', { name: 'Rip pack', exact: true }).click();
  await expect(gate(page).getByRole('heading', { name: 'Sign in to rip' })).toBeVisible();
});
