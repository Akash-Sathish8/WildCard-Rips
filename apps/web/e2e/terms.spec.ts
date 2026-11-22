/**
 * Journey: the Terms changed after the player accepted them. The app asks again before anything
 * else, and Accept lands back on Packs; the server records the new version.
 */
import { expect, test } from '@playwright/test';
import { createUser, signIn, sql, TERMS_VERSION } from './support/backend';
import { expectPacks } from './support/ui';

test('an older Terms acceptance is asked again, then the app opens', async ({ context, page }) => {
  const user = createUser({ tag: 'terms' });
  sql(`update users set terms_version = '2026-01-01' where id = '${user.id}'`);
  await signIn(context, user);
  await page.goto('/packs');

  await expect(page.getByRole('heading', { name: 'We updated our Terms' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Terms of Service' })).toHaveAttribute('href', 'https://ripwildcard.com/terms');
  await page.getByRole('button', { name: "I'm 18 or older and accept" }).click();

  await expectPacks(page);
  expect(sql(`select terms_version from users where id = '${user.id}'`)).toBe(TERMS_VERSION);
});
