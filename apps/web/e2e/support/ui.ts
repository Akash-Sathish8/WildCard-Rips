/** Steps several journeys share, in the words the screens use. */
import { expect, type Page, type Response } from '@playwright/test';

/** The signed-out account screen (AccountStep, first mode). */
export async function expectSignedOut(page: Page): Promise<void> {
  await expect(page.getByRole('heading', { name: /^Pull your next\s*signature scent\.$/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Continue with email' })).toBeVisible();
}

/** A tab in the main navigation (the floating tab bar on phones, the top bar on desktop). */
export async function openTab(page: Page, name: 'Packs' | 'Collection' | 'Wallet' | 'Profile'): Promise<void> {
  const tabs = page.getByRole('navigation', { name: 'Main' });
  // A pushed screen (a pack, Provable Odds, Shipments) hides the tab bar on phones, as iOS does:
  // go back to the tab's root first, the way a person would.
  if (!(await tabs.isVisible())) {
    await page.getByRole('button', { name: /^Back/ }).first().click();
    await expect(tabs).toBeVisible();
  }
  await tabs.getByRole('link', { name }).click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
}

/** The email step: email and password, then Continue. Resolves with the API's answer. */
export async function submitEmailAndPassword(page: Page, email: string, password: string): Promise<Response> {
  await page.getByRole('textbox', { name: 'Email' }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  const started = page.waitForResponse((r) => r.url().endsWith('/auth/email/start') && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  return started;
}

/**
 * The code step after Continue: "Check your email", the 6-digit code (in development the app
 * fills in the code the API returns; otherwise type that code), then Sign in.
 */
export async function enterCode(page: Page, email: string, started: Response): Promise<void> {
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
  await expect(page.getByText(`Check ${email} for a 6-digit code.`)).toBeVisible();
  const field = page.getByRole('textbox', { name: '6-digit code' });
  const { devCode } = (await started.json()) as { devCode?: string };
  expect(devCode, 'EMAIL_PROVIDER=console returns the code').toMatch(/^\d{6}$/);
  if ((await field.inputValue()) === '') {
    // Typing the sixth digit submits, as on iOS.
    await field.fill(devCode!);
  } else {
    await expect(field).toHaveValue(devCode!);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  }
}

/** Signed in and past onboarding: the main tabs, on whatever page the URL names. */
export async function expectSignedIn(page: Page): Promise<void> {
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Continue with email' })).toBeHidden();
}

/** The Packs tab, the first thing a signed-in user sees. */
export async function expectPacks(page: Page): Promise<void> {
  await expect(page.getByRole('heading', { level: 1, name: 'Packs' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
}
