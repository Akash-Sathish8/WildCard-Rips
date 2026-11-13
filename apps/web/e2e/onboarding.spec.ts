/**
 * Journey 1: invite-only sign-up. An email without an invite meets the gate; once ops invites it,
 * it signs up with a password and the emailed code, says where it lives and that it's 18+, reads
 * How it works, and lands on Packs. Plus: a blocked state is refused at "Before you play".
 */
import { expect, test } from '@playwright/test';
import { createUser, ops, signIn, uniqueEmail } from './support/backend';
import { enterCode, expectPacks, expectSignedOut, submitEmailAndPassword } from './support/ui';

const PASSWORD = 'e2e-new-account-1';

test('invite gate, then sign-up, eligibility and How it works land on Packs', async ({ page }) => {
  const email = uniqueEmail('invite');
  await page.goto('/');
  await expectSignedOut(page);

  // No invite yet: the API refuses before sending a code, and the app shows the gate.
  await page.getByRole('button', { name: 'Continue with email' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in with email' })).toBeVisible();
  const refused = await submitEmailAndPassword(page, email, PASSWORD);
  expect(refused.status()).toBe(403);
  expect(((await refused.json()) as { error: { code: string } }).error.code).toBe('INVITE_REQUIRED');
  await expect(page.getByRole('heading', { name: 'You’re early.' })).toBeVisible();
  await expect(page.getByText("WildCard is invite-only for now. Request an invite at ripwildcard.com and we'll email you when it's your turn.")).toBeVisible();
  await expect(page.getByRole('link', { name: 'Request an invite' })).toHaveAttribute('href', /ripwildcard\.com/);

  // Ops invites the address.
  expect(ops('invite:add', email)).toContain('Invited 1 new');

  // Back to email: the same address now gets a code.
  await page.getByRole('button', { name: 'Other options' }).click();
  await page.getByRole('button', { name: 'Continue with email' }).click();
  const started = await submitEmailAndPassword(page, email, PASSWORD);
  expect(started.status()).toBe(200);
  expect(((await started.json()) as { newAccount: boolean }).newAccount).toBe(true);
  await enterCode(page, email, started);

  // Before you play: the state and the one switch for 18+ and the Terms.
  await expect(page.getByRole('heading', { name: 'Before you play' })).toBeVisible();
  await expect(page.getByRole('progressbar', { name: 'Step 1 of 2' })).toBeVisible();
  const cont = page.getByRole('button', { name: 'Continue', exact: true });
  await expect(cont).toBeDisabled();
  await page.getByRole('combobox', { name: /State/ }).selectOption({ label: 'North Carolina' });
  await page.getByRole('switch', { name: "I'm 18 or older and agree to the Terms and Privacy Policy" }).check();
  await cont.click();

  // How it works: five pages, Next through them, then Start ripping.
  await expect(page.getByRole('progressbar', { name: 'Step 2 of 2' })).toBeVisible();
  const titles = ['Pick a pack', 'Rip it open', 'Keep, sell, or ship', 'Verified real', 'Provable Odds'];
  for (const [i, title] of titles.entries()) {
    await expect(page.getByRole('button', { name: `Page ${i + 1} of 5: ${title}` })).toHaveAttribute('aria-current', 'true');
    await expect(page.getByRole('heading', { name: title })).toBeVisible();
    if (i < titles.length - 1) await page.getByRole('button', { name: 'Next', exact: true }).click();
  }
  await page.getByRole('button', { name: 'Start ripping' }).click();

  await expectPacks(page);
  // The session survives a reload (the httpOnly cookie), still past onboarding.
  await page.reload();
  await expectPacks(page);
});

test('a blocked state is refused at Before you play (REGION_BLOCKED)', async ({ page, context }) => {
  const user = createUser({ tag: 'region', onboarded: false });
  await signIn(context, user);
  await page.goto('/');

  await expect(page.getByRole('heading', { name: 'Before you play' })).toBeVisible();
  await page.getByRole('combobox', { name: /State/ }).selectOption({ label: 'Washington' });
  await page.getByRole('switch', { name: "I'm 18 or older and agree to the Terms and Privacy Policy" }).check();
  const saved = page.waitForResponse((r) => r.url().endsWith('/me/eligibility'));
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  expect((await saved).status()).toBe(451);
  await expect(page.getByRole('alert')).toHaveText('Not available in Washington yet.');
  // Still here; another state goes through.
  await expect(page.getByRole('heading', { name: 'Before you play' })).toBeVisible();
  await page.getByRole('combobox', { name: /State/ }).selectOption({ label: 'North Carolina' });
  await expect(page.getByText('Not available in Washington yet.')).toBeHidden();
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page.getByRole('progressbar', { name: 'Step 2 of 2' })).toBeVisible();
  await page.getByRole('button', { name: 'Skip', exact: true }).click();
  await expectPacks(page);
});
