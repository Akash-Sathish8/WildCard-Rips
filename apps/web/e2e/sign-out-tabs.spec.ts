/**
 * Signed out in one tab: every other open tab forgets the account at once, before it asks /me
 * again (a shared computer's next person saw the last one's email and username until then).
 */
import { expect, test, type Route } from '@playwright/test';
import { API_PORT } from './env';
import { createUser, signIn } from './support/backend';
import { expectSignedOut, openTab } from './support/ui';

test('signing out in one tab signs every open tab out at once', async ({ context }) => {
  const user = createUser({ tag: 'tabs-sign-out' });
  await signIn(context, user);
  const [here, there] = [await context.newPage(), await context.newPage()];
  for (const page of [here, there]) {
    await page.goto('/profile');
    await expect(page.getByText(user.email)).toBeVisible();
  }

  // The other tab's /me never answers from here on: only the sign-out itself can clear it.
  const held: Route[] = [];
  await there.route((url) => url.port === String(API_PORT) && url.pathname === '/me', (r) => void held.push(r));

  await openTab(here, 'Profile');
  await here.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expectSignedOut(here);

  await expectSignedOut(there);
  await expect(there.getByText(user.email)).toHaveCount(0);
  await expect(there.getByRole('button', { name: /^Balance/ })).toHaveCount(0);
  for (const r of held) await r.abort().catch(() => {});
});
