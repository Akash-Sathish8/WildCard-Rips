#!/usr/bin/env node
/**
 * The pay check: the app's real wallet button (Google Pay in Chrome) with Whop's and Google's real
 * scripts, and Plaid's real Link (linking a bank for withdrawals), in a real Chrome, under the security headers this checkout is about to ship
 * (public/_headers). tools/deploy/web.sh runs it before every deploy and refuses to deploy when it
 * fails; by hand: `pnpm --filter @rip/web paycheck`.
 *
 * It fails when the headers block anything the button needs, the logo doesn't load, a tap doesn't
 * open Google's sheet, or the app itself reports a pay problem. On 2026-12-11 the headers blocked
 * Google Pay's logo and its frame and no test noticed, because every test stubbed Whop: this one
 * doesn't.
 *
 * Nothing can be paid here: Chrome starts with no Google account, the price is made up, the deposit
 * the button would make always fails, and neither the live site nor the live API is ever contacted
 * (the page is served from paycheck/dist, the API calls are answered here).
 *
 *   node paycheck/run.mjs [--headers <file>] [--shots <dir>]
 */
import { chromium } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const arg = (name) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : undefined);
const headersPath = arg('--headers') ?? path.resolve(here, '../public/_headers');
const shots = arg('--shots');
const SITE = 'https://ripwildcard.com';
const API = 'https://api.ripwildcard.com';

if (!existsSync(path.join(here, 'dist/index.html'))) {
  console.error('paycheck/dist is missing: build it first (pnpm --filter @rip/web paycheck does both).');
  process.exit(1);
}

/** The site-wide headers (the `/*` block of public/_headers), as the page will get them. */
function siteHeaders(file) {
  const out = {};
  let inAll = false;
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (/^\S/.test(line)) inAll = line.trim() === '/*';
    else if (inAll && line.includes(':')) out[line.slice(0, line.indexOf(':')).trim().toLowerCase()] = line.slice(line.indexOf(':') + 1).trim();
  }
  return out;
}
const site = siteHeaders(headersPath);
if (!site['content-security-policy']) {
  console.error(`No Content-Security-Policy under /* in ${headersPath}`);
  process.exit(1);
}
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };

let browser;
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true });
} catch (err) {
  console.error(`The pay check needs Google Chrome on this machine (Google Pay only shows in real Chrome): ${String(err).split('\n')[0]}`);
  process.exit(1);
}
const context = await browser.newContext({ viewport: { width: 900, height: 700 } });
const seen = { console: [], reports: [], popups: [] };
context.on('page', (p) => seen.popups.push(p));
await context.route(`${SITE}/**`, (route) => {
  const url = new URL(route.request().url());
  const file = path.join(here, 'dist', url.pathname.replace(/^\/__paycheck\//, ''));
  if (!url.pathname.startsWith('/__paycheck/') || !existsSync(file)) return route.fulfill({ status: 404, body: 'not found', headers: site });
  return route.fulfill({ status: 200, body: readFileSync(file), headers: { ...site, 'content-type': types[path.extname(file)] ?? 'application/octet-stream' } });
});
await context.route(`${API}/**`, (route) => {
  const req = route.request();
  const cors = { 'access-control-allow-origin': SITE, 'access-control-allow-credentials': 'true', 'access-control-allow-headers': req.headers()['access-control-request-headers'] ?? '*', 'access-control-allow-methods': 'GET,POST,OPTIONS' };
  if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
  const json = (status, body) => route.fulfill({ status, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const pathname = new URL(req.url()).pathname;
  // A made-up price: the sheet shows it, nothing can charge it.
  if (pathname === '/wallet/deposit/quote') return json(200, { quoteId: 'paycheck-quote', totalCents: '1590', accountId: 'biz_nBo93Zj6DK3APi', environment: 'production' });
  // What the app would have told ops (src/app/problems.ts): here it fails the check.
  if (pathname === '/client/problems') {
    seen.reports.push(req.postData() ?? '');
    return json(200, { ok: true });
  }
  return json(404, { error: { code: 'NOT_FOUND', message: 'pay check', details: {} } });
});

const page = await context.newPage();
page.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && seen.console.push(m.text().slice(0, 300)));
page.on('pageerror', (e) => seen.console.push(`page error: ${String(e).slice(0, 300)}`));

const problems = [];
const facts = {};
await page.goto(`${SITE}/__paycheck/index.html`);
const button = page.locator('.wallet-pay');
const appeared = await button.waitFor({ timeout: 45_000 }).then(
  () => true,
  () => false,
);
if (!appeared) {
  problems.push('The wallet button never appeared (Whop\'s script blocked or unreachable, or Google Pay not offered in this Chrome).');
} else {
  await page.waitForTimeout(1500);
  facts.button = await button.evaluate((b) => {
    const img = b.querySelector('img');
    return { kind: b.className, text: b.textContent, logo: img ? { loaded: img.complete && img.naturalWidth > 0, height: Math.round(img.getBoundingClientRect().height), from: new URL(img.src).host } : null };
  });
  if (!facts.button.kind.includes('google-pay')) problems.push(`Expected the Google Pay button in Chrome, got "${facts.button.kind}".`);
  else if (!facts.button.logo?.loaded) problems.push("Google Pay's logo did not load: the button shows text instead.");
  else if (facts.button.logo.height < 24) problems.push(`Google Pay's logo is only ${facts.button.logo.height}px tall.`);
  if (shots) await page.screenshot({ path: path.join(shots, 'paycheck-button.png') });

  await button.click();
  // Google's sheet: its frame on the page, or its own window (the sign-in, with no account here).
  const google = (u) => /^https:\/\/([a-z0-9-]+\.)*google\.com\//.test(u);
  const opened = () => page.frames().some((f) => f !== page.mainFrame() && google(f.url())) || seen.popups.some((p) => p !== page && google(p.url()));
  for (let i = 0; i < 40 && !opened(); i++) await page.waitForTimeout(500);
  await page.waitForTimeout(1500);
  facts.afterTap = {
    events: await page.evaluate(() => window.__events),
    frames: page.frames().filter((f) => f !== page.mainFrame()).map((f) => f.url().split(/[?#]/)[0].slice(0, 80)),
    windows: seen.popups.filter((p) => p !== page).map((p) => p.url().split(/[?#]/)[0].slice(0, 80)),
  };
  if (!facts.afterTap.events.includes('start')) problems.push('Tapping the button did not start the wallet sheet.');
  if (!opened()) problems.push("Tapping the button did not open Google's sheet (no Google frame or window).");
  if (shots) await page.screenshot({ path: path.join(shots, 'paycheck-tapped.png') });
}
// Plaid (linking the bank withdrawals go to): its real script loads and its frame opens on our page.
{
  const loaded = await page.evaluate(() => window.__plaid().then(() => true, (e) => String(e)));
  const plaidFrame = () => page.frames().some((f) => f !== page.mainFrame() && /^https:\/\/cdn\.plaid\.com\//.test(f.url()));
  for (let i = 0; i < 30 && !plaidFrame(); i++) await page.waitForTimeout(500);
  facts.plaid = { loaded, frame: plaidFrame(), events: (await page.evaluate(() => window.__events)).filter((e) => e.startsWith('plaid')) };
  if (loaded !== true) problems.push(`Plaid's script did not load (${loaded}): players couldn't link a bank to withdraw to.`);
  else if (!facts.plaid.frame) problems.push("Plaid's frame (cdn.plaid.com) never opened on the page: players couldn't link a bank to withdraw to.");
  if (shots) await page.screenshot({ path: path.join(shots, 'paycheck-plaid.png') });
}
const blocked = await page.evaluate(() => window.__blocked ?? []);
for (const b of [...new Set(blocked)]) problems.push(`The site's security policy blocked: ${b.split(/[?#]/)[0]}`);
// The other header that can stop a sheet: Permissions-Policy (payment=…), which Chrome only logs.
for (const text of seen.console) if (/permissions policy violation/i.test(text)) problems.push(`Chrome: ${text}`);
for (const r of seen.reports) problems.push(`The app reported a pay problem: ${r.slice(0, 300)}`);
await browser.close();

const unique = [...new Set(problems)];
if (unique.length) {
  console.error(`PAY CHECK FAILED under ${headersPath}:`);
  for (const p of unique) console.error(`  - ${p}`);
  console.error(JSON.stringify(facts));
  console.error('Paying would be broken or unverified for players. Fix public/_headers or the wallet button, then run this again.');
  process.exit(1);
}
console.log(`pay check passed: Google Pay button shown with its logo (${facts.button.logo.height}px, from ${facts.button.logo.from}), the tap opened Google's sheet, Plaid's script and frame loaded, nothing blocked.`);
