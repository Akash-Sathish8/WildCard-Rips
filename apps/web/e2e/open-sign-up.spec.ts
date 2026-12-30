/**
 * Registration open, as in production (every other journey runs invite-only): someone nobody invited
 * signs up at Rip and is back on the pack. A second API on the run's database, with INVITE_ONLY off.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createServer, type AddressInfo } from 'node:net';
import { expect, test } from '@playwright/test';
import { API_ENV, API_URL } from './env';
import { sql, uniqueEmail } from './support/backend';
import { enterCode, expectPacks, expectSignedOut, gate, submitEmailAndPassword } from './support/ui';

let api: ChildProcess;
let openUrl: string;

/** A port nobody is listening on: other runs of the suite sit on ports next to this one's. */
const freePort = () =>
  new Promise<number>((done, failed) => {
    const probe = createServer().once('error', failed).listen(0, () => {
      const { port } = probe.address() as AddressInfo;
      probe.close(() => done(port));
    });
  });

test.beforeAll(async () => {
  const port = await freePort();
  openUrl = `http://localhost:${port}`;
  // The API says which build it is; this name is this test's own, so no other server can answer for it.
  const name = randomUUID();
  // Its own process group, so stopping it stops the server under pnpm too.
  api = spawn('pnpm', ['--silent', '--filter', '@rip/api', 'start'], { env: { ...process.env, ...API_ENV, API_PORT: String(port), INVITE_ONLY: 'false', RELEASE_SHA: name }, stdio: 'ignore', detached: true });
  await expect.poll(() => fetch(`${openUrl}/health/ready`).then(async (r) => ((await r.json()) as { releaseSha?: string }).releaseSha, () => null), { timeout: 60_000 }).toBe(name);
});
test.afterAll(() => {
  if (api?.pid) process.kill(-api.pid, 'SIGTERM');
});

test('no invite: sign up at Rip, then the pack', async ({ page }) => {
  await page.route(`${API_URL}/**`, (route) => route.continue({ url: route.request().url().replace(API_URL, openUrl) }));
  const email = uniqueEmail('open');
  await page.goto('/');
  await expectPacks(page);
  await page.goto('/packs/her-niche-reserve');
  await expectSignedOut(page);
  await page.getByRole('button', { name: 'Rip pack' }).click();

  await enterCode(page, email, await submitEmailAndPassword(page, email, 'e2e-new-account-1'));
  const sheet = gate(page);
  await expect(sheet.getByRole('heading', { name: 'Before you rip' })).toBeVisible();
  await sheet.getByRole('checkbox', { name: "I'm 18 or older and agree to the Terms and Privacy Policy" }).check();
  await sheet.getByRole('button', { name: 'Continue', exact: true }).click();

  await expect(sheet).toBeHidden();
  await expect(page).toHaveURL(/\/packs\/her-niche-reserve/);
  await expect(page.getByRole('dialog', { name: 'Ace' })).toBeVisible();
  // Signed in for good, and nobody had invited them.
  await page.reload();
  await expect(page.getByRole('button', { name: /^Balance / })).toBeVisible();
  expect(sql(`select count(*) from users u where u.email = '${email}' and u.terms_accepted_at is not null and not exists (select 1 from invites i where i.email = u.email)`)).toBe('1');
});
