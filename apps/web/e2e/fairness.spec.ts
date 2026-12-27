/**
 * Journey 4: Profile > Provable Odds. Pulls made under the active seed show "Seed active";
 * rotating reveals the server seed (its sha256 matches the hash shown before), and the browser
 * then re-runs each draw: the recent pulls read "Verified".
 *
 * Proof values are read as screen readers get them: the whole value once (FAIR-12), not the
 * 32-character lines drawn for the eye.
 */
import { expect, test } from '@playwright/test';
import { createUser, deposit, ripPack, signIn } from './support/backend';
import { expectPacks, openTab } from './support/ui';

test('rotate and reveal the server seed: recent pulls verify', async ({ page, context }) => {
  const user = createUser({ tag: 'fair' });
  await deposit(user, 300);
  // Two pulls (the $100 King pack) to check, made through the API.
  const pulls = [await ripPack(user, 'designer-edit'), await ripPack(user, 'designer-edit')];
  await signIn(context, user);
  await page.goto('/');
  await expectPacks(page);

  await openTab(page, 'Profile');
  await page.getByRole('link', { name: 'Provable Odds' }).click();
  await expect(page.getByRole('heading', { name: 'Provable Odds' })).toBeVisible();
  // The page's list sections, by their headers.
  const section = (name: string) => page.locator('section').filter({ has: page.getByRole('heading', { name, exact: true }) });
  const seeds = section('Your seeds');
  const hash = seeds.getByText(/^[0-9a-f]{64}$/);
  await expect(seeds.getByText('Active server seed hash')).toBeVisible();
  const hashBefore = (await hash.textContent())!;
  expect(hashBefore).toMatch(/^[0-9a-f]{64}$/);
  await expect(seeds.getByText('Next pull number')).toBeVisible();
  await expect(seeds.getByText('2', { exact: true })).toBeVisible();

  // Before the reveal, the pulls can't be checked yet.
  const recent = section('Recent pulls').getByRole('button');
  await expect(recent).toHaveCount(2);
  for (const p of pulls) await expect(recent.filter({ hasText: p.title }).first()).toBeVisible();
  await expect(recent.filter({ hasText: 'Seed active' })).toHaveCount(2);

  const rotated = page.waitForResponse((r) => r.url().endsWith('/fairness/rotate'));
  await seeds.getByRole('button', { name: 'Reveal seed and start a new one' }).click();
  const revealed = ((await (await rotated).json()) as { revealed: { serverSeed: string; serverSeedHash: string } }).revealed;
  expect(revealed.serverSeedHash).toBe(hashBefore);

  const justRevealed = section('Just revealed');
  await expect(justRevealed.getByText('Server seed', { exact: true })).toBeVisible();
  await expect(justRevealed.getByText(revealed.serverSeed, { exact: true })).toBeVisible();
  await expect(justRevealed.getByText('sha256 matches the hash you were shown (2 pulls)')).toBeVisible();
  // Each draw re-run in the browser against the revealed seed.
  await expect(recent.filter({ hasText: 'Verified' })).toHaveCount(2);
  await expect(recent.filter({ hasText: /Mismatch|Seed active/ })).toHaveCount(0);
  // A new commitment is active, nothing drawn from it yet.
  await expect(hash).not.toHaveText(hashBefore);
  await expect(seeds.getByText('0', { exact: true })).toBeVisible();
});

/**
 * The client seed comes from this device, after the server seed's hash is on the device: on first
 * use and again after a reset. Before, the server picked both seeds and the app never sent one.
 */
test('the device sends its own client seed for the committed hash, on first use and after a reset', async ({ page, context }) => {
  const user = createUser({ tag: 'fair-device' });
  await deposit(user, 200);
  await signIn(context, user);

  type Sent = { clientSeed: string; serverSeedHash: string; onlyIfServerPicked: boolean };
  type State = { serverSeedHash: string; clientSeed: string; clientSeedSource: string };
  const seedCall = () => page.waitForResponse((r) => r.url().endsWith('/fairness/client-seed'));
  const me = page.waitForResponse((r) => new URL(r.url()).pathname === '/me' && r.status() === 200);
  const first = seedCall();
  await page.goto('/');
  await expectPacks(page);

  // The commitment arrives first, with the server's stand-in seed and nothing of the server seed.
  const committed = ((await (await me).json()) as { fairness: State & Record<string, unknown> }).fairness;
  expect(committed.clientSeedSource).toBe('server');
  expect(committed).not.toHaveProperty('serverSeed');
  // Then the device answers that hash with a seed of its own.
  const firstRes = await first;
  const sent = firstRes.request().postDataJSON() as Sent;
  expect(sent.serverSeedHash).toBe(committed.serverSeedHash);
  expect(sent.onlyIfServerPicked).toBe(true);
  expect(sent.clientSeed).toMatch(/^[A-Za-z0-9_-]{22}$/);
  expect(sent.clientSeed).not.toBe(committed.clientSeed);
  expect((await firstRes.json()) as State).toMatchObject({ serverSeedHash: committed.serverSeedHash, clientSeed: sent.clientSeed, clientSeedSource: 'device' });

  // A pull made now is drawn with the device's seed.
  await ripPack(user, 'designer-edit');

  await openTab(page, 'Profile');
  await page.getByRole('link', { name: 'Provable Odds' }).click();
  const seeds = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Your seeds', exact: true }) });
  await expect(seeds.getByRole('textbox')).toHaveValue(sent.clientSeed);
  await expect(seeds.getByText('Your client seed was set from your device.', { exact: false })).toBeVisible();
  await expect(seeds.getByText(committed.serverSeedHash, { exact: true })).toBeVisible();

  // Reset: the old seed is revealed, and the device answers the new hash with a new seed.
  const rotated = page.waitForResponse((r) => r.url().endsWith('/fairness/rotate'));
  const second = seedCall();
  await seeds.getByRole('button', { name: 'Reveal seed and start a new one' }).click();
  const rotate = (await (await rotated).json()) as { revealed: { serverSeedHash: string; clientSeed: string }; next: State };
  expect(rotate.revealed.serverSeedHash).toBe(committed.serverSeedHash);
  expect(rotate.revealed.clientSeed).toBe(sent.clientSeed);
  expect(rotate.next.clientSeedSource).toBe('server');
  const secondRes = await second;
  const resent = secondRes.request().postDataJSON() as Sent;
  expect(resent.serverSeedHash).toBe(rotate.next.serverSeedHash);
  expect(resent.clientSeed).not.toBe(sent.clientSeed);
  expect(((await secondRes.json()) as State).clientSeedSource).toBe('device');
  await expect(seeds.getByRole('textbox')).toHaveValue(resent.clientSeed);
  await expect(seeds.getByText(rotate.next.serverSeedHash, { exact: true })).toBeVisible();
  // The pull drawn with the first device seed re-runs clean.
  const recent = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Recent pulls', exact: true }) }).getByRole('button');
  await expect(recent.filter({ hasText: 'Verified' })).toHaveCount(1);
});

/**
 * FAIR-1 / WEB-COLL-1: the Collection loads pulls without their pool, and its proof sheet used to
 * re-run the draw without it: an honest pull showed red "Failed" rows once the seed was revealed.
 * The sheet now fetches the single pull (GET /pulls/:id), says "Checking…", then shows all green.
 */
test('after a rotate, the proof opened from the Collection is all green', async ({ page, context }) => {
  const user = createUser({ tag: 'fair-coll' });
  await deposit(user, 200);
  const pulled = await ripPack(user, 'designer-edit');
  await signIn(context, user);
  await page.goto('/');
  await expectPacks(page);

  // The Collection has the bottle (loaded while the seed was still active).
  await openTab(page, 'Collection');
  const bottle = page.getByRole('button', { name: new RegExp(`^${escape(pulled.title)}, `) });
  await expect(bottle).toBeVisible();

  // Rotate in Profile > Provable Odds.
  await openTab(page, 'Profile');
  await page.getByRole('link', { name: 'Provable Odds' }).click();
  await expect(page.getByRole('heading', { name: 'Provable Odds' })).toBeVisible();
  const rotated = page.waitForResponse((r) => r.url().endsWith('/fairness/rotate'));
  await page.getByRole('button', { name: 'Reveal seed and start a new one' }).click();
  const revealed = ((await (await rotated).json()) as { revealed: { serverSeed: string } }).revealed;

  // Back to the Collection: the list it shows has no pool on its pulls.
  const vault = page.waitForResponse((r) => new URL(r.url()).pathname === '/vault');
  await openTab(page, 'Collection');
  const listed = (await (await vault).json()) as { items: { fairness: { serverSeed: string | null; poolSnapshot?: unknown } }[] };
  expect(listed.items[0]?.fairness.poolSnapshot).toBeUndefined();

  await bottle.click();
  const item = page.getByRole('dialog', { name: pulled.title });
  await expect(item).toBeVisible();
  const single = page.waitForResponse((r) => /^\/pulls\/[0-9a-f-]{36}$/.test(new URL(r.url()).pathname) && r.request().method() === 'GET');
  await item.getByRole('button', { name: 'View fairness proof' }).click();
  expect((await single).status()).toBe(200);

  const proof = page.getByRole('dialog', { name: 'Pull proof' });
  await expect(proof).toBeVisible();
  // Every check passed, none failed or left unchecked.
  await expect(proof.getByText(/^Passed: \S/)).toHaveCount(5);
  await expect(proof.getByText(/^Passed: Seed matches the hash shown before purchase$/)).toBeVisible();
  await expect(proof.getByText(/^Passed: Draw recomputed: \d+ of \d+$/)).toBeVisible();
  await expect(proof.getByText(/^Passed: This draw picks this item from \d+ in the pool$/)).toBeVisible();
  // This pull recorded its award and the odds shown: both are checked, and it is not labelled an older pull.
  await expect(proof.getByText(/^Passed: The item you got is the product drawn$/)).toBeVisible();
  await expect(proof.getByText(/^Passed: Drawn from the odds shown for this pull \(revision \d+\)$/)).toBeVisible();
  await expect(proof.getByText(/^Older pull:/)).toHaveCount(0);
  await expect(proof.getByText(/^(Failed|Not checked):/)).toHaveCount(0);
  await expect(proof.getByText('Checking…')).toHaveCount(0);
  // The seed it was checked against is the one just revealed.
  await expect(proof.getByText(revealed.serverSeed, { exact: true })).toBeVisible();
});

/**
 * Finding 10: the proof sheet says what each proof covers. The API's single-pull response is
 * rewritten on the way to the browser (the server's own record is untouched) to show a pull as an
 * older one, with a different unit awarded, and with a different odds version.
 */
test('the proof sheet checks the award and the odds shown, each on its own, and labels older pulls', async ({ page, context }) => {
  const user = createUser({ tag: 'fair-prov' });
  await deposit(user, 200);
  const pulled = await ripPack(user, 'designer-edit');
  await signIn(context, user);

  type Proof = { awardedItemId?: string; scope?: string; provenance?: { display: { revisionOddsVersion: string | null } } | null };
  let rewrite: (f: Proof) => void = () => {};
  // The Provable Odds list (GET /pulls) and the single pull (GET /pulls/:id) both carry the proof.
  await page.route(
    (url) => /^\/pulls(\/[0-9a-f-]{36})?$/.test(url.pathname),
    async (route) => {
      if (route.request().method() !== 'GET') return route.continue();
      const res = await route.fetch();
      const body = (await res.json()) as { pulls?: { fairness: Proof }[]; fairness?: Proof };
      for (const f of body.pulls ? body.pulls.map((p) => p.fairness) : [body.fairness!]) {
        expect(f.scope).toBe('award-and-odds');
        expect(f.provenance).toBeTruthy();
        rewrite(f);
      }
      await route.fulfill({ response: res, json: body });
    },
  );

  await page.goto('/');
  await expectPacks(page);
  await openTab(page, 'Profile');
  await page.getByRole('link', { name: 'Provable Odds' }).click();
  await page.getByRole('button', { name: 'Reveal seed and start a new one' }).click();
  const recent = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Recent pulls', exact: true }) }).getByRole('button');
  const proof = page.getByRole('dialog', { name: 'Pull proof' });
  const draw = [/^Passed: Seed matches the hash shown before purchase$/, /^Passed: Draw recomputed: \d+ of \d+$/, /^Passed: This draw picks this item from \d+ in the pool$/];
  const openWith = async (fn: (f: Proof) => void) => {
    rewrite = fn;
    await page.reload();
    await expect(recent.filter({ hasText: pulled.title }).first()).toBeVisible();
    await recent.filter({ hasText: pulled.title }).first().click();
    await expect(proof).toBeVisible();
    await expect(proof.getByText('Checking…')).toHaveCount(0);
    for (const row of draw) await expect(proof.getByText(row)).toBeVisible();
  };

  // A different unit awarded: only the award check fails.
  await openWith((f) => (f.awardedItemId = '00000000-0000-4000-8000-000000000000'));
  await expect(proof.getByText(/^Failed: The item you got is the product drawn$/)).toBeVisible();
  await expect(proof.getByText(/^Passed: Drawn from the odds shown for this pull/)).toBeVisible();
  await expect(proof.getByText(/^Failed:/)).toHaveCount(1);

  // A different odds revision: only the odds check fails.
  await openWith((f) => (f.provenance!.display.revisionOddsVersion = '0'.repeat(64)));
  await expect(proof.getByText(/^Passed: The item you got is the product drawn$/)).toBeVisible();
  await expect(proof.getByText(/^Failed: Drawn from the odds shown for this pull/)).toBeVisible();
  await expect(proof.getByText(/^Failed:/)).toHaveCount(1);

  // An older pull (no provenance): the three draw checks pass and the sheet says that is all it covers.
  await openWith((f) => {
    delete f.awardedItemId;
    delete f.scope;
    delete f.provenance;
  });
  await expect(proof.getByText(/^Passed: \S/)).toHaveCount(3);
  await expect(proof.getByText(/^(Failed|Not checked):/)).toHaveCount(0);
  await expect(proof.getByText('Older pull: this proof covers the draw only. It did not record the item handed over or the odds shown.')).toBeVisible();
});

function escape(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
