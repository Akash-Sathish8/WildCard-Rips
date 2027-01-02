#!/usr/bin/env node
/**
 * A real person can sign in, and stays signed in, in iPhone Safari, Mac Safari and Chrome, against
 * the live API. tools/deploy/web.sh runs it twice: before the deploy on this checkout's build (served
 * through the real worker by `wrangler dev`, at ripwildcard.com's own address: `--via`), and after
 * it on the live site, rolling the site back when that fails.
 *
 * 2026-12-13: nobody could stay signed in on Safari. The page asked for /me before the app ran
 * (a Link preload from deploy/worker.ts), Safari sent that without the session cookie and then gave
 * the app the "signed out" answer even after sign-in. Every local test passed: they run without the
 * worker, on one origin. Only the real worker, cookie and API, in WebKit, show a bug like that.
 *
 * Signs in with demo accounts, one per browser so the API's 10-tries-in-15-minutes limit is never
 * reached (play money, nothing can leave the platform; logins and password in
 * ~/.config/wildcard/livecheck.txt, made with `ops demo:add <login> <password>`).
 * For each browser: Sign in, Continue with email, login + password, Continue; then the balance is in
 * the header and stays there for a few seconds and after a reload, Collection and Wallet open signed in,
 * a pack's Rip pack is ready (nothing is bought); then
 * Sign out, and a reload is still signed out. Any /me answer of 401 while signed in, any API 5xx,
 * any blocked request (CSP) and any uncaught page error fails it.
 *
 *   node paycheck/live-signin.mjs [--shots <dir>]
 *   node paycheck/live-signin.mjs --via https://localhost:8787   # this build, before deploying
 */
import { chromium, devices, expect, webkit } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { watchLeaving } from './leaving.mjs';

const argv = process.argv.slice(2);
const arg = (name) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : undefined);
const SITE = 'https://ripwildcard.com';
/** Where ripwildcard.com's pages come from instead of the live site (a local `wrangler dev` of this build). */
const via = arg('--via')?.replace(/\/$/, '');
const shots = arg('--shots');
const hosted = process.env.GITHUB_ACTIONS === 'true';
const creds = hosted ? { logins: process.env.SIGNIN_LOGINS, password: process.env.SIGNIN_PASSWORD } : Object.fromEntries(
  readFileSync(path.join(homedir(), '.config/wildcard/livecheck.txt'), 'utf8')
    .split('\n')
    .filter((l) => l.includes('='))
    .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]),
);
const logins = (creds.logins ?? '').split(',').filter(Boolean);
if (logins.length < 4 || !creds.password) throw new Error('Sign-in needs four logins and a password.');
if (hosted && (logins.length !== 4 || new Set(logins).size !== 4 || logins.some((l) => !/^[a-z0-9_.-]{3,40}$/.test(l)))) {
  throw new Error('SIGNIN_LOGINS must contain four different demo names.');
}

export const browsers = [
  { name: 'iPhone Safari', type: webkit, context: devices['iPhone 15'], login: logins[0] },
  { name: 'Mac Safari', type: webkit, context: { ...devices['Desktop Safari'], viewport: { width: 1280, height: 800 } }, login: logins[1] },
  { name: 'Android Chrome', type: chromium, context: devices['Pixel 7'], login: logins[2] },
  { name: 'Desktop Chrome', type: chromium, context: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } }, login: logins[3] },
];

expect.configure({ timeout: 20_000 });

export async function check({ name, type, context, login }, via) {
  const problems = [];
  /** The site's own requests that failed: why a page came up without its buttons, if it does. */
  const notes = [];
  let page = null;
  const browser = await type.launch();
  try {
    const ctx = await browser.newContext({ ...context, ignoreHTTPSErrors: !!via });
    if (via) {
      // The browser asks ripwildcard.com; the answer is the local worker's. Same origin, cookies,
      // CORS and API as the live site, only the pages and scripts are this build's.
      await ctx.route(`${SITE}/**`, async (route) => {
        const u = new URL(route.request().url());
        try {
          // (A redirect, like /index.html to /, is followed here: a route can't answer with one.)
          const response = await route.fetch({ url: `${via}${u.pathname}${u.search}` });
          await route.fulfill({ response });
        } catch (e) {
          problems.push(`local worker: ${u.pathname}: ${e.message}`);
          await route.abort().catch(() => undefined);
        }
      });
    }
    page = await ctx.newPage();
    const leaving = watchLeaving(page);
    const site = new URL(SITE).hostname;
    page.on('requestfailed', (r) => {
      const u = new URL(r.url());
      if (u.hostname === site) notes.push(`${u.pathname} failed: ${r.failure()?.errorText ?? '?'}`);
    });
    page.on('response', (r) => {
      const u = new URL(r.url());
      if (u.hostname === site && r.status() >= 400) notes.push(`${u.pathname} answered ${r.status()}`);
    });
    let signedIn = false;
    // Where it threw, too: a message alone ("The provided value is non-finite", iPhone, once in
    // ~40 runs on 2026-12-15) can't be traced afterwards.
    page.on('pageerror', (e) => {
      // Not an error: the browser saying a resize notification waits for the next frame (the
      // spec fires it as one; Sentry ignores it). It failed a good deploy on Mac Safari, 2026-12-15.
      if (/^ResizeObserver loop (completed with undelivered notifications|limit exceeded)/.test(e.message)) return;
      if (leaving.isDropped(e.message)) return;
      const at = (e.stack ?? '').split('\n').filter((l) => l.includes('/')).slice(0, 4).map((l) => l.trim().slice(0, 160));
      problems.push(`page error on ${new URL(page.url()).pathname}: ${e.message}${at.length ? `\n      ${at.join('\n      ')}` : ''}`);
    });
    page.on('console', (m) => {
      if (m.type() === 'error' && /Content Security Policy|Refused to/i.test(m.text())) problems.push(`blocked: ${m.text().slice(0, 200)}`);
    });
    page.on('response', (r) => {
      const u = new URL(r.url());
      if (!u.hostname.startsWith('api.')) return;
      if (r.status() >= 500) problems.push(`API ${r.status()} on ${r.request().method()} ${u.pathname}`);
      if (signedIn && u.pathname === '/me' && r.status() === 401) problems.push('/me said "signed out" while signed in');
    });

    const balance = page.getByLabel(/^Balance \$/).first();
    const signInButton = page.getByRole('button', { name: 'Sign in', exact: true }).first();
    const stillSignedIn = async (where) => {
      await expect(balance, `${where}: the balance should show`).toBeVisible();
      await expect(signInButton, `${where}: Sign in should be gone`).toBeHidden();
    };

    await leaving.leave(() => page.goto(`${SITE}/`, { waitUntil: 'load' }));
    await signInButton.click();
    const sheet = page.getByRole('dialog', { name: /^(Sign in|Before you rip)$/ });
    await sheet.getByRole('button', { name: /^(Continue|Sign in) with email$/ }).click();
    await sheet.getByRole('textbox', { name: 'Email' }).fill(login);
    await sheet.getByLabel('Password', { exact: true }).fill(creds.password);
    const started = page.waitForResponse((r) => r.url().endsWith('/auth/email/start') && r.request().method() === 'POST');
    await sheet.getByRole('button', { name: 'Continue', exact: true }).click();
    const res = await started;
    if (res.status() !== 200) throw new Error(`sign-in answered ${res.status()}: ${(await res.text()).slice(0, 200)}`);
    signedIn = true;
    await stillSignedIn('after signing in');
    // The app checks /me again just after sign-in: that answer used to sign people out.
    await page.waitForTimeout(4000);
    await stillSignedIn('4 s after signing in');
    await leaving.leave(() => page.reload({ waitUntil: 'load' }));
    await stillSignedIn('after a reload');
    for (const tab of ['Collection', 'Wallet']) {
      await leaving.leave(() => page.goto(`${SITE}/${tab.toLowerCase()}`, { waitUntil: 'load' }));
      await expect(page.getByRole('heading', { level: 1, name: tab })).toBeVisible();
      // These pages show their own content in place of the header pill; signed out, they show Sign in.
      await page.waitForTimeout(1500);
      await expect(signInButton, `on ${tab}: Sign in should be gone`).toBeHidden();
    }
    await leaving.leave(() => page.goto(`${SITE}/`, { waitUntil: 'load' }));
    await stillSignedIn('back on Packs');
    // A pack can be ripped (the button is there and live; nothing is bought).
    await leaving.leave(() => page.goto(`${SITE}/packs/minis`, { waitUntil: 'load' }));
    await expect(page.getByRole('button', { name: 'Rip pack' }), 'a pack: Rip pack should be ready').toBeEnabled();
    await stillSignedIn('on a pack');
    if (shots) await page.screenshot({ path: path.join(shots, `live-signin-${name.replace(/\s/g, '-')}.png`) });

    // Sign out: the session ends on the server, so a reload stays signed out.
    await leaving.leave(() => page.goto(`${SITE}/profile`, { waitUntil: 'load' }));
    signedIn = false;
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(signInButton).toBeVisible();
    await leaving.leave(() => page.reload({ waitUntil: 'load' }));
    await expect(signInButton, 'after signing out and reloading: still signed out').toBeVisible();
    await expect(balance).toBeHidden();
  } catch (e) {
    problems.push(String(e.message ?? e).split('\n').slice(0, 4).join(' '));
    // What the browser had, so a failure can be explained afterwards (2026-12-16: twice the first
    // browser on a fresh deploy found no Sign in button, with no page error).
    for (const n of notes.slice(0, 6)) problems.push(`site request: ${n}`);
    const shown = page ? await page.locator('body').innerText({ timeout: 2000 }).catch(() => '') : '';
    problems.push(`on screen (${page ? new URL(page.url()).pathname : '-'}): ${shown.replace(/\s+/g, ' ').trim().slice(0, 160) || '(nothing)'}`);
  } finally {
    await browser.close();
  }
  // Public run logs must never contain account or page contents.
  return hosted && problems.length ? ['Sign-in check failed'] : problems;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  let failed = false;
  for (const b of browsers) {
    const problems = await check(b, via);
    if (problems.length) {
      failed = true;
      console.error(`✗ ${b.name}:\n  - ${[...new Set(problems)].join('\n  - ')}`);
    } else {
      console.log(`✓ ${b.name}: signs in, stays signed in, signs out`);
    }
  }
  if (failed) {
    console.error(`\nSign-in check FAILED on ${via ? `this build (via ${via})` : SITE}.`);
    process.exit(1);
  }
}
