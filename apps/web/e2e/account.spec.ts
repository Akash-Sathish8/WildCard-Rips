/**
 * Journeys 5-7, the account's edges: forgetting the password, deleting the account (fresh
 * session, and an old one that has to sign in again first), and a session revoked mid-use.
 */
import { expect, test } from '@playwright/test';
import { OLD_PASSWORD, ageSession, createSession, createUser, deposit, revokeSession, signIn, sql, tokenHash } from './support/backend';
import { enterCode, expectPacks, expectSignedIn, expectSignedOut, gate, openEmailSignIn, openTab, submitEmailAndPassword } from './support/ui';

const NEW_PASSWORD = 'e2e-brand-new-password';

test('forgot password: reset with the emailed code, signed in; the old password is refused', async ({ page, context }) => {
  const user = createUser({ tag: 'forgot', password: true });
  // Signed in on another device too: the reset ends that session.
  const otherDevice = createSession(user.id);
  await signIn(context, user);
  await page.goto('/');
  await expectPacks(page);

  // Sign out (Profile), then the email step.
  await openTab(page, 'Profile');
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expectSignedOut(page);
  await openEmailSignIn(page);
  await gate(page).getByRole('textbox', { name: 'Email' }).fill(user.email);

  // Forgot → the address carries over → Send code.
  await page.getByRole('button', { name: 'Forgot password?' }).click();
  await expect(page.getByRole('heading', { name: 'Reset your password' })).toBeVisible();
  await expect(page.getByText("We'll email you a code to set a new password.")).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Email' })).toHaveValue(user.email);
  const started = page.waitForResponse((r) => r.url().endsWith('/auth/password/reset/start'));
  await page.getByRole('button', { name: 'Send code' }).click();
  const { devCode } = (await (await started).json()) as { devCode?: string };
  expect(devCode).toMatch(/^\d{8}$/);

  // The code (filled in from the dev response, or typed) and a new password.
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
  await expect(page.getByText(`If ${user.email} has an account, we sent it a code. Enter it and choose a new password.`)).toBeVisible();
  const code = page.getByRole('textbox', { name: '8-digit code' });
  if ((await code.inputValue()) === '') await code.fill(devCode!);
  await expect(code).toHaveValue(devCode!);
  const setPassword = page.getByRole('button', { name: 'Set password' });
  await page.getByLabel('New password').fill('short');
  await expect(setPassword).toBeDisabled();
  await expect(page.getByText('At least 8 characters.')).toBeVisible();
  await page.getByLabel('New password').fill(NEW_PASSWORD);
  await setPassword.click();
  // Signed in where they left off (Profile, the URL they signed out from).
  await expectSignedIn(page);
  await expect(page.getByRole('heading', { level: 1, name: 'Profile' })).toBeVisible();
  expect(sql(`select revoked_at is not null from sessions where token_hash = '${tokenHash(otherDevice)}'`)).toBe('true');

  // The old password no longer works: the API says so only after the code proves the inbox…
  await openTab(page, 'Profile');
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expectSignedOut(page);
  await openEmailSignIn(page);
  const started1 = await submitEmailAndPassword(page, user.email, OLD_PASSWORD);
  expect(started1.status()).toBe(200);
  expect(await started1.json()).toEqual({ ok: true, devCode: expect.stringMatching(/^\d{6}$/) });
  const refused = page.waitForResponse((r) => r.url().endsWith('/auth/email/verify'));
  await enterCode(page, user.email, started1);
  expect((await refused).status()).toBe(401);
  // …then it's back to the password, with the email kept.
  await expect(page.getByRole('heading', { name: 'Sign in', exact: true })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveText('Wrong password. Try again.');
  await expect(page.getByRole('textbox', { name: 'Email' })).toHaveValue(user.email);
  await expect(page.getByLabel('Password', { exact: true })).toHaveValue('');

  // …and the new one does.
  const started2 = await submitEmailAndPassword(page, user.email, NEW_PASSWORD);
  expect(started2.status()).toBe(200);
  await enterCode(page, user.email, started2);
  await expectSignedIn(page);
});

test('delete account with added funds that still buy a pack: contact support without another purchase', async ({ page, context }) => {
  const user = createUser({ tag: 'delete-unspent' });
  await deposit(user, 25);
  await signIn(context, user);
  await page.goto('/');
  await expectPacks(page);

  await openTab(page, 'Profile');
  await page.getByRole('button', { name: 'Delete account' }).click();
  const confirm = page.getByRole('alertdialog', { name: 'Delete your account?' });
  await expect(confirm).toContainText('Your $25.00 in added funds is unused. Email support@ripwildcard.com to close without buying a pack.');
  await expect(confirm.getByRole('button', { name: 'Delete account' })).toHaveCount(0);
  await expect(confirm.getByRole('button', { name: 'Email support' })).toBeVisible();
  await expect(confirm.getByRole('button', { name: 'See packs' })).toHaveCount(0);
  expect(sql(`select (deleted_at is null)::text from users where id = '${user.id}'`)).toBe('true');
});

test("delete account when the balance can't be read: Try again reads it again", async ({ page, context }) => {
  const user = createUser({ tag: 'delete-retry' });
  await signIn(context, user);
  await page.goto('/');
  await expectPacks(page);
  await page.route('**/me/deletion', (route) => route.abort());

  await openTab(page, 'Profile');
  await page.getByRole('button', { name: 'Delete account' }).click();
  const confirm = page.getByRole('alertdialog', { name: 'Delete your account?' });
  await expect(confirm).toContainText("Couldn't load your balance.");
  await expect(confirm.getByRole('button', { name: 'Delete account' })).toHaveCount(0);

  await page.unroute('**/me/deletion');
  await confirm.getByRole('button', { name: 'Try again' }).click();
  await expect(confirm.getByRole('button', { name: 'Delete account' })).toBeVisible();
  await expect(confirm.getByRole('button', { name: 'Try again' })).toHaveCount(0);
});

test('delete account with a fresh session: confirmed, then signed out', async ({ page, context }) => {
  const user = createUser({ tag: 'delete' });
  // Under the cheapest pack ($15): it can't buy a rip, so deleting gives it up.
  await deposit(user, 14);
  await signIn(context, user);
  await page.goto('/?c=creator');
  await expect.poll(() => page.evaluate(() => localStorage.getItem('rip.creator'))).toBe('creator');
  await expectPacks(page);

  await openTab(page, 'Profile');
  await page.getByRole('button', { name: 'Delete account' }).click();
  const confirm = page.getByRole('alertdialog', { name: 'Delete your account?' });
  await expect(confirm).toBeVisible();
  // It says what is given up.
  await expect(confirm).toContainText("You'll give up your $14.00 balance. Your account will be gone for good. This can't be undone.");
  // Nothing has been played, so there is nothing to withdraw first.
  await expect(confirm.getByRole('button', { name: 'Withdraw first' })).toHaveCount(0);
  // Cancel first: nothing happens.
  await confirm.getByRole('button', { name: 'Cancel' }).click();
  await expect(confirm).toBeHidden();
  await expect(page.getByRole('heading', { level: 1, name: 'Profile' })).toBeVisible();

  await page.getByRole('button', { name: 'Delete account' }).click();
  const deleted = page.waitForResponse((r) => r.url().endsWith('/me') && r.request().method() === 'DELETE');
  await confirm.getByRole('button', { name: 'Delete account' }).click();
  expect((await deleted).status()).toBe(200);
  await expectSignedOut(page);

  expect(await page.evaluate(() => localStorage.getItem('rip.creator'))).toBeNull();
  // Gone for good: the row is blanked and no session is left; a reload stays signed out.
  expect(sql(`select (deleted_at is not null)::text || ',' || (email = '${user.email}')::text from users where id = '${user.id}'`)).toBe('true,false');
  expect(sql(`select count(*) from sessions where user_id = '${user.id}' and revoked_at is null`)).toBe('0');
  await page.reload();
  await expectSignedOut(page);
});

test('delete account with an old session: REAUTH_REQUIRED asks to sign in again', async ({ page, context }) => {
  const user = createUser({ tag: 'reauth' });
  await signIn(context, user);
  await page.goto('/');
  await expectPacks(page);
  // The session was opened 11 minutes ago (deleting needs a sign-in within the last 10).
  ageSession(user.token, 11);

  await openTab(page, 'Profile');
  await page.getByRole('button', { name: 'Delete account' }).click();
  const confirm = page.getByRole('alertdialog', { name: 'Delete your account?' });
  await expect(confirm).toContainText("Your account will be gone for good. This can't be undone.");
  const refused = page.waitForResponse((r) => r.url().endsWith('/me') && r.request().method() === 'DELETE');
  await confirm.getByRole('button', { name: 'Delete account' }).click();
  expect((await refused).status()).toBe(403);

  const alert = page.getByRole('alertdialog', { name: "Couldn't delete your account" });
  await expect(alert).toBeVisible();
  await expect(alert).toContainText('For your security, sign in again, then delete your account.');
  await alert.getByRole('button', { name: 'Sign in again' }).click();
  await expectSignedOut(page);
  // The account is still there; only this session ended.
  expect(sql(`select deleted_at is null from users where id = '${user.id}'`)).toBe('true');
  expect(sql(`select count(*) from sessions where user_id = '${user.id}' and revoked_at is null`)).toBe('0');
});

test('a session revoked mid-use: the next request returns to sign-in', async ({ page, context }) => {
  const user = createUser({ tag: 'revoked' });
  await signIn(context, user);
  await page.goto('/');
  await expectPacks(page);
  // Profile asks the wallet whether withdrawals are on: let that answer land before the revoke.
  const flags = page.waitForResponse((r) => r.url().endsWith('/wallet'));
  await openTab(page, 'Profile');
  await flags;

  revokeSession(user.token);

  // The next screen that asks the API (the wallet) gets a 401 and the app signs out.
  const answered = page.waitForResponse((r) => r.url().endsWith('/wallet'));
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Wallet' }).click();
  expect((await answered).status()).toBe(401);
  await expectSignedOut(page);
  await page.reload();
  await expectSignedOut(page);
});

test('a reload while waiting for the emailed code comes back to the code step', async ({ page }) => {
  // On a phone the player goes to Mail for the code, and Safari may reload the tab meanwhile.
  const user = createUser({ tag: 'codereload', password: true });
  await page.goto('/');
  await expectPacks(page);
  await openEmailSignIn(page);
  const started = await submitEmailAndPassword(page, user.email, OLD_PASSWORD);
  expect(started.status()).toBe(200);
  const { devCode } = (await started.json()) as { devCode: string };
  await expect(gate(page).getByRole('heading', { name: 'Check your email' })).toBeVisible();
  await page.reload();
  const sheet = gate(page);
  await expect(sheet.getByRole('heading', { name: 'Check your email' })).toBeVisible();
  await expect(sheet.getByText(`Check ${user.email} for a 6-digit code.`)).toBeVisible();
  const field = sheet.getByRole('textbox', { name: '6-digit code' });
  // Typing the sixth digit submits.
  await field.pressSequentially(devCode);
  await expectSignedIn(page);
  // Signed in: a later reload doesn't bring the step back.
  await page.reload();
  await expectSignedIn(page);
  await expect(gate(page)).toBeHidden();
});

test("a browser that doesn't keep the session cookie: told on the sheet, and ops hear", async ({ page }) => {
  // Cookies blocked, an in-app browser, or a Safari change like 2026-12-13: the sign-in works
  // and its cookie never comes back, so the next request is signed out.
  const user = createUser({ tag: 'nocookie', password: true });
  const reports: unknown[] = [];
  page.on('request', (r) => {
    if (r.url().endsWith('/client/problems')) reports.push(r.postDataJSON());
  });
  await page.goto('/');
  await expectPacks(page);
  await openEmailSignIn(page);
  const started = await submitEmailAndPassword(page, user.email, OLD_PASSWORD);
  await page.route('**/me', (route) =>
    route.fulfill({
      status: 401,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': new URL(page.url()).origin, 'access-control-allow-credentials': 'true' },
      body: JSON.stringify({ error: { code: 'UNAUTHENTICATED', message: 'Sign in first.', details: {} } }),
    }),
  );
  await enterCode(page, user.email, started);
  // Not bounced back to Sign in without a word: the sheet says why, and stays.
  await expect(gate(page).getByText("Couldn't keep you signed in. Allow cookies, or open this in Safari or Chrome.")).toBeVisible();
  await expect.poll(() => reports).toContainEqual(expect.objectContaining({ kind: 'signin', step: 'not_kept' }));
  await expect(page.getByRole('button', { name: 'Sign in', exact: true }).first()).toBeAttached();
});

test('a code that never arrived: Send a new code, without typing everything again', async ({ page }) => {
  const user = createUser({ tag: 'resend', password: true });
  await page.goto('/');
  await expectPacks(page);
  await openEmailSignIn(page);
  const first = await submitEmailAndPassword(page, user.email, OLD_PASSWORD);
  expect(first.status()).toBe(200);
  const sheet = gate(page);
  await expect(sheet.getByRole('heading', { name: 'Check your email' })).toBeVisible();
  const field = sheet.getByRole('textbox', { name: '6-digit code' });
  await field.fill('');
  const again = page.waitForResponse((r) => r.url().endsWith('/auth/email/start') && r.request().method() === 'POST');
  await sheet.getByRole('button', { name: 'Send a new code' }).click();
  const second = await again;
  expect(second.status()).toBe(200);
  await expect(sheet.getByRole('button', { name: 'New code sent. Check spam too.' })).toBeDisabled();
  // The newest code is the one that works.
  const { devCode } = (await second.json()) as { devCode: string };
  if ((await field.inputValue()) === '') await field.fill(devCode);
  else await sheet.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expectSignedIn(page);
});

test('sign out that never reaches the server says so and stays signed in (a shared phone must not be handed over signed in)', async ({ page, context }) => {
  const user = createUser({ tag: 'signout-offline', password: true });
  await signIn(context, user);
  await page.goto('/');
  await expectPacks(page);
  await openTab(page, 'Profile');

  // Every try is dropped: the cookie still works, so the screen must not say signed out.
  let tries = 0;
  await page.route('**/auth/logout', (route) => {
    tries++;
    return route.abort('internetdisconnected');
  });
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('alert')).toHaveText("Couldn't sign out. Check your connection and try again.");
  expect(tries).toBe(3);
  await expect(page.getByRole('heading', { level: 1, name: 'Profile' })).toBeVisible();
  await page.reload();
  await expectSignedIn(page);

  // Back online: it signs out.
  await page.unroute('**/auth/logout');
  await openTab(page, 'Profile');
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expectSignedOut(page);
  await page.reload();
  await expectSignedOut(page);
});

test('blocked storage still keeps Sound and Haptics off for this visit', async ({ page, context }) => {
  const user = createUser({ tag: 'blocked-storage' });
  await signIn(context, user);
  await page.addInitScript(() => {
    const fail = () => {
      throw new DOMException('Blocked', 'SecurityError');
    };
    Object.defineProperty(window, 'localStorage', { get: fail, configurable: true });
    Object.defineProperty(window, 'sessionStorage', { get: fail, configurable: true });
  });

  await page.goto('/profile');
  const sound = page.getByRole('switch', { name: 'Sound' });
  const haptics = page.getByRole('switch', { name: 'Haptics' });
  await expect(sound).toHaveAttribute('aria-checked', 'true');
  const hasHaptics = await haptics.isVisible();
  await sound.click();
  if (hasHaptics) await haptics.click();
  await expect(sound).toHaveAttribute('aria-checked', 'false');
  if (hasHaptics) await expect(haptics).toHaveAttribute('aria-checked', 'false');

  // Navigating away and back in the same visit keeps both switches off.
  await openTab(page, 'Packs');
  await expectPacks(page);
  await openTab(page, 'Profile');
  await expect(page.getByRole('switch', { name: 'Sound' })).toHaveAttribute('aria-checked', 'false');
  if (hasHaptics) await expect(page.getByRole('switch', { name: 'Haptics' })).toHaveAttribute('aria-checked', 'false');
});

test('Sound off holds for this visit when storage still says on and is full', async ({ page, context }) => {
  await signIn(context, createUser({ tag: 'full-storage' }));
  await page.addInitScript(() => {
    localStorage.setItem('rip.sound', '1');
    const save = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key: string, value: string) {
      if (key === 'rip.sound') throw new DOMException('Full', 'QuotaExceededError');
      save.call(this, key, value);
    };
  });
  await page.goto('/profile');
  await page.getByRole('switch', { name: 'Sound' }).click();
  await openTab(page, 'Packs');
  await expectPacks(page);
  await openTab(page, 'Profile');
  await expect(page.getByRole('switch', { name: 'Sound' })).toHaveAttribute('aria-checked', 'false');
});
