/** Steps several journeys share, in the words the screens use. */
import { expect, type Locator, type Page, type Response } from '@playwright/test';
import { API_PORT } from '../env';

/**
 * Signed out: the app is still there to browse, with Sign in where the balance
 * goes (the header pill, or a personal tab's panel).
 */
export async function expectSignedOut(page: Page): Promise<void> {
  // (A pushed screen, like a pack, hides the tab bar on phones.)
  await expect(page.getByRole('button', { name: 'Sign in', exact: true }).first()).toBeVisible();
}

/** The account gate's sheet (AccountGate.tsx): sign in or sign up, then the state + 18+ step. */
export function gate(page: Page) {
  return page.getByRole('dialog', { name: /^(Sign in|Create account|Before you rip)$/ });
}

/** Signed out: Sign in (the pill or a panel), then the email step in the sheet. */
export async function openEmailSignIn(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Sign in', exact: true }).first().click();
  // No Apple or Google here: the sheet opens on the email step.
  await expect(gate(page).getByRole('heading', { name: 'Sign in', exact: true })).toBeVisible();
}

/** A tab in the main navigation (the floating tab bar on phones, the top bar on desktop). */
export async function openTab(page: Page, name: 'Packs' | 'Collection' | 'Wallet' | 'Profile'): Promise<void> {
  const tabs = page.getByRole('navigation', { name: 'Main' });
  // A pushed screen (a pack, Provable Odds, Shipments) hides the tab bar on phones, as iOS does:
  // go back to the tab's root first, the way a person would.
  // Once the screen is up, that is: asked while the page is still loading, neither is there yet.
  const back = page.getByRole('button', { name: /^Back/ }).first();
  await expect(tabs.or(back).first()).toBeVisible();
  if (!(await tabs.isVisible())) {
    await back.click();
    await expect(tabs).toBeVisible();
  }
  await tabs.getByRole('link', { name }).click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
}

/** The email step: email and password, then Continue. Resolves with the API's answer. */
export async function submitEmailAndPassword(page: Page, email: string, password: string): Promise<Response> {
  const sheet = gate(page);
  await sheet.getByRole('textbox', { name: 'Email' }).fill(email);
  await sheet.getByLabel(/^(Password|Create a password)$/).fill(password);
  const started = page.waitForResponse((r) => r.url().endsWith('/auth/email/start') && r.request().method() === 'POST');
  await sheet.getByRole('button', { name: 'Continue', exact: true }).click();
  return started;
}

/**
 * The code step after Continue: "Check your email", the 6-digit code (in development the app
 * fills in the code the API returns; otherwise type that code), then Sign in.
 */
export async function enterCode(page: Page, email: string, started: Response): Promise<void> {
  const sheet = gate(page);
  await expect(sheet.getByRole('heading', { name: 'Check your email' })).toBeVisible();
  await expect(sheet.getByText(`Check ${email} for a 6-digit code.`)).toBeVisible();
  const field = sheet.getByRole('textbox', { name: '6-digit code' });
  const { devCode } = (await started.json()) as { devCode?: string };
  expect(devCode, 'EMAIL_PROVIDER=console returns the code').toMatch(/^\d{6}$/);
  if ((await field.inputValue()) === '') {
    // Typing the sixth digit submits, as on iOS.
    await field.fill(devCode!);
  } else {
    await expect(field).toHaveValue(devCode!);
    await sheet.getByRole('button', { name: /^(Sign in|Create account)$/ }).click();
  }
}

/** Signed in and past onboarding: the main tabs, on whatever page the URL names. */
export async function expectSignedIn(page: Page): Promise<void> {
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
  await expect(gate(page)).toBeHidden();
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toHaveCount(0);
}

/** The Packs tab, the first thing a signed-in user sees. */
export async function expectPacks(page: Page): Promise<void> {
  await expect(page.getByRole('heading', { level: 1, name: 'Packs' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
}

/** The opening, skipped: Skip is there once the pull is in, and goes straight to the lit pull. */
export async function skipOpening(stage: Locator): Promise<void> {
  await stage.getByRole('button', { name: 'Skip', exact: true }).click();
  await expect(stage.getByRole('img', { name: /^Vault open\./ })).toBeVisible();
}

/** The page hears who is signed in now, as it does on coming back to the tab. */
export async function hear(page: Page): Promise<void> {
  const me = page.waitForResponse((r) => new URL(r.url()).port === String(API_PORT) && new URL(r.url()).pathname === '/me');
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange', { bubbles: true })));
  await me;
}

/** Someone else has the page now, and it says so. */
export async function taken(page: Page, says = 'Another account is signed in now. Sign back in to carry on.'): Promise<void> {
  const said = page.getByRole('alertdialog', { name: 'Account changed' });
  await expect(said).toContainText(says);
  await said.getByRole('button', { name: 'OK' }).click();
  await expect(said).toHaveCount(0);
}
