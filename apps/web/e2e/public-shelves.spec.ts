/** Shelves someone chose to share: seen by anyone with the link, reported by another player, taken down by ops. */
import { expect, test } from '@playwright/test';
import { API_PORT } from './env';
import { apiCall, createUser, deposit, ops, ripPack, signIn, sql } from './support/backend';

const newName = () => `shelf${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;

test('Share your shelves: the name saved but going public failed, and Save finishes it', async ({ page, context }) => {
  const user = createUser({ tag: 'half-shared' });
  await deposit(user, 30);
  await ripPack(user, 'minis');
  await signIn(context, user);
  let down = true;
  await page.route(
    (url) => url.port === String(API_PORT) && url.pathname === '/me/collection/visibility',
    (route) => (down ? route.fulfill({ status: 503, json: { error: { code: 'INTERNAL', message: 'Something went wrong. Try again.', details: {} } } }) : route.fallback()),
  );
  await page.goto('/collection');
  await page.getByRole('button', { name: 'Share your shelves' }).click();
  const sheet = page.getByRole('dialog', { name: 'Username' });
  await sheet.getByRole('textbox', { name: 'Username' }).fill(newName());
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(sheet.getByText(/Something went wrong/)).toBeVisible({ timeout: 40_000 });
  down = false;
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(sheet).toBeHidden();
  expect(sql(`select collection_public::text from users where id = '${user.id}'`)).toBe('true');
});

test('a reported name: another player reports it, ops clear it, and its link leads to the search', async ({ page, context }) => {
  const owner = createUser({ tag: 'reported' });
  const name = newName();
  await apiCall(owner, 'PUT', '/me/username', { username: name });

  // Private until its owner says otherwise.
  await page.goto(`/u/${name}`);
  await expect(page.getByText('No public collection with that username.')).toBeVisible();
  await apiCall(owner, 'PUT', '/me/collection/visibility', { public: true });
  await page.reload();
  const shelves = page.getByRole('dialog', { name: `@${name}` });
  await expect(shelves.getByText('0 items')).toBeVisible();

  // Private again: the link stops at once, for someone who had it open too.
  await apiCall(owner, 'PUT', '/me/collection/visibility', { public: false });
  await page.reload();
  await expect(shelves.getByText('No public collection with that username.')).toBeVisible();
  await apiCall(owner, 'PUT', '/me/collection/visibility', { public: true });

  await signIn(context, createUser({ tag: 'reporter' }));
  await page.reload();
  await shelves.getByRole('button', { name: 'More' }).click();
  await shelves.getByRole('menuitem', { name: 'Report' }).click();
  await page.getByRole('button', { name: 'Offensive username' }).click();
  await expect(shelves.getByText('Thanks. We’ll take a look.')).toBeVisible();
  expect(ops('reports')).toContain(`@${name}  offensive_username`);

  ops('user:clear-username', name);
  await page.goto(`/u/${name}`);
  await expect(shelves.getByText('No public collection with that username.')).toBeVisible();
  await shelves.getByRole('button', { name: 'Find someone else' }).click();
  await expect(page.getByRole('dialog', { name: 'Find a collector' }).getByRole('textbox', { name: 'Username' })).toBeVisible();

  // From there on it is an ordinary search: Back from someone's shelves returns to it.
  const search = page.getByRole('dialog', { name: 'Find a collector' });
  await search.getByRole('textbox', { name: 'Username' }).fill('nobody_here');
  await search.getByRole('button', { name: 'View' }).click();
  await page.getByRole('dialog', { name: '@nobody_here' }).getByRole('button', { name: 'Back' }).click();
  await expect(search.getByRole('textbox', { name: 'Username' })).toBeVisible();
});
