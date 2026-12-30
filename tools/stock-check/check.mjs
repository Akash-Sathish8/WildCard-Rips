#!/usr/bin/env node
/**
 * The daily store check: reads today's price and stock for every product of the store-bought
 * categories (tech, golf, LEGO, makeup, wallets) from the store itself, writes the feed, and hands
 * it to `ops reprice`. Sold-out items stay in their packs (a win is bought elsewhere); prices follow the store.
 *
 *   node tools/stock-check/check.mjs [--upload dry|apply] [--only target,lego] [--limit 5]
 *
 * Target and PGA TOUR Superstore are read over plain HTTPS. Ulta, Sephora, Nordstrom and LEGO only
 * give their data to a real browser, so this opens Chrome (a window you'll see) and reads them one
 * page at a time, slowly. It never gets past a human check: a store that asks is left for the day
 * and keeps its last reading (lib.mjs CARRY_DAYS). Apple's exact parts ("MD4A4LL/A") are read over
 * HTTPS too; its products listed by page name ("imac") aren't. FragranceNet isn't here: it asks every visitor after the first page.
 *
 * Files (in ~/.config/wildcard/stock-check): state.json (the last good reading of each product),
 * feeds/<day>.csv, runs/<day>.json (what each store said), chrome/ (the browser's profile).
 * Runbook: docs/stock-check.md.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildFeed, failed, feedCsv, notFound, readApple, readEkster, readLd, readNordstrom, readPga, readSephora, readTarget, readUlta } from './lib.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const HOME = join(homedir(), '.config', 'wildcard', 'stock-check');
const CATALOGS = [
  'packages/categories/retail/data/tech.json',
  'packages/categories/retail/data/golf.json',
  'packages/categories/retail/data/lego.json',
  'packages/categories/makeup/data/catalog.json',
  'packages/categories/bags/data/wallets.json',
];
const CATEGORIES = ['tech', 'golf', 'lego', 'makeup', 'wallets'];
/** Golf and LEGO are worth what their store sells them for today; the rest, its regular price (decided 2026-12-30). */
const SALE_PRICED = ['golf.json', 'lego.json'];
/** Apple products listed by a page ("imac"), not by a part we can look up: kept as they are. */
const isFixed = (p) => p.retailer === 'apple' && !p.sku.endsWith('/A');
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const upload = flag('--upload') ?? 'none';
const only = flag('--only')?.split(',');
const limit = Number(flag('--limit') ?? Infinity);
if (!['none', 'dry', 'apply'].includes(upload)) throw new Error('--upload is dry or apply');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toTimeString().slice(0, 8), ...a);

// ---- The products ----------------------------------------------------------------------------
const products = CATALOGS.flatMap((file) => {
  const json = JSON.parse(readFileSync(join(ROOT, file), 'utf8'));
  return Object.entries(json.products).map(([key, p]) => ({ key, retailer: p.retailer, sku: String(p.retailerSku ?? ''), valueCents: p.valueCents, salePriced: SALE_PRICED.some((f) => file.endsWith(`/${f}`)) })).map((p) => ({ ...p, fixed: isFixed(p) }));
});
const byStore = {};
for (const p of products) (byStore[p.retailer] ??= []).push(p);
const toRead = (store) => (only && !only.includes(store) ? [] : (byStore[store] ?? []).filter((p) => !p.fixed).slice(0, limit));

// ---- Stores read over HTTPS ------------------------------------------------------------------
async function get(url, accept = 'application/json') {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'user-agent': UA, accept }, redirect: 'follow', signal: AbortSignal.timeout(20_000) });
      if (res.status === 404) return { status: 404, url: res.url, text: '' };
      // 429, and Target's 435, mean "slow down": wait a minute or two, then try again.
      if (res.status === 429 || res.status === 435) throw Object.assign(new Error(`HTTP ${res.status} (slow down)`), { slowDown: true });
      if (res.status >= 500) throw new Error(`HTTP ${res.status}`);
      return { status: res.status, url: res.url, text: await res.text() };
    } catch (err) {
      if (attempt >= 3) return { status: 0, url, text: '', error: err.message };
      await sleep((err.slowDown ? 60_000 : 5_000) * attempt);
    }
  }
}

async function readTargetStore(list, reads) {
  let refused = 0;
  for (const [i, p] of list.entries()) {
    // Still told to slow down after three tries on three items in a row: leave Target for today.
    if (refused >= 3) {
      log('target: keeps saying "slow down", leaving it for today');
      for (const rest of list.slice(i)) reads[rest.key] = failed('not read: Target asked us to slow down');
      return;
    }
    const r = await get(`https://redsky.target.com/redsky_aggregations/v1/web/pdp_client_v1?key=9f36aeafbe60771e321a7cc95a78140772ab3e96&tcin=${p.sku}&pricing_store_id=3991`);
    refused = r.status === 0 && /slow down/.test(r.error ?? '') ? refused + 1 : 0;
    if (r.status === 404) reads[p.key] = notFound('Target has no such item');
    else if (r.status !== 200) reads[p.key] = failed(r.error ?? `HTTP ${r.status}`);
    else {
      try {
        reads[p.key] = readTarget(JSON.parse(r.text), p.sku, p.valueCents);
      } catch (err) {
        reads[p.key] = failed(`unreadable answer: ${err.message}`);
      }
    }
    await sleep(4_000);
  }
}

const ldBlocks = (html) => [...html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]);

async function readPgaStore(list, reads) {
  for (const p of list) {
    const r = await get(`https://www.pgatoursuperstore.com/on/demandware.store/Sites-pgatss-sfra-Site/default/Product-Show?pid=${p.sku}`, 'text/html');
    if (r.status === 404 || (r.status === 200 && !ldBlocks(r.text).length && /search|not.?found/i.test(r.url))) reads[p.key] = notFound(`no product page (${r.url})`);
    else if (r.status !== 200) reads[p.key] = failed(r.error ?? `HTTP ${r.status}`);
    else reads[p.key] = readPga(ldBlocks(r.text), r.text);
    await sleep(1_500);
  }
}

async function readAppleStore(list, reads) {
  for (const p of list) {
    const r = await get(`https://www.apple.com/shop/product/${p.sku}`, 'text/html');
    if (r.status === 404) reads[p.key] = notFound('Apple has no such part');
    else if (r.status !== 200) reads[p.key] = failed(r.error ?? `HTTP ${r.status}`);
    else reads[p.key] = readApple(ldBlocks(r.text), p.sku);
    await sleep(1_500);
  }
}

// ---- Stores read in Chrome -------------------------------------------------------------------
const BROWSER = {
  ekster: {
    url: (p) => `https://www.ekster.com/products/${encodeURIComponent(p.sku.split(':')[0])}`,
    landed: (url, p) => new URL(url).pathname === `/products/${p.sku.split(':')[0]}`,
    ready: () => document.querySelector('script[type="application/ld+json"]'),
    read: (page, p) => readEkster(page.ld, p.sku),
  },
  ulta: {
    url: (p) => `https://www.ulta.com/search?search=${p.sku}`,
    landed: (url) => url.includes('/p/'),
    ready: () => document.querySelector('script[type="application/ld+json"]'),
    read: (page, p) => readUlta(page.ld, page.html, p.sku),
  },
  sephora: {
    url: (p) => `https://www.sephora.com/search?keyword=${p.sku}`,
    landed: (url) => url.includes('/product/'),
    ready: () => document.getElementById('linkStore'),
    read: (page, p) => {
      try {
        return readSephora(JSON.parse(page.linkStore ?? 'null'), p.sku);
      } catch {
        return failed('product data unreadable');
      }
    },
  },
  nordstrom: {
    url: (p) => `https://www.nordstrom.com/s/${p.sku}`,
    landed: (url) => url.includes('/s/'),
    ready: () => document.querySelector('script[type="application/ld+json"]') || document.documentElement.innerHTML.includes('"salability"'),
    read: (page) => readNordstrom(page.ld, page.html),
  },
  lego: {
    url: (p) => `https://www.lego.com/en-us/search?q=${p.sku}`,
    landed: (url, p) => new RegExp(`/product/[^?#]*-${p.sku}(?:[?#/]|$)`).test(url),
    ready: () => document.querySelector('script[type="application/ld+json"]'),
    read: (page) => readLd(page.ld),
  },
};
const CHALLENGE = /just a moment|access denied|are you a (human|robot)|verify you are|attention required|pardon our interruption/i;
// A store's "you look like a bot" page by address (Nordstrom sends us to siteclosed.nordstrom.com).
const BLOCKED_URL = /siteclosed|captcha|challenge|blocked|access-denied|perimeterx|px-captcha/i;
const isChallenge = async (tab) => BLOCKED_URL.test(tab.url()) || CHALLENGE.test(await tab.title());

async function readInBrowser(context, store, list, reads) {
  const s = BROWSER[store];
  const tab = await context.newPage();
  let challenges = 0;
  for (const [i, p] of list.entries()) {
    try {
      await tab.goto(s.url(p), { waitUntil: 'domcontentloaded', timeout: 45_000 });
      // A search sends the browser on to the product from its own script: give it time to.
      for (let waited = 0; waited < 15_000 && !s.landed(tab.url(), p) && !(await isChallenge(tab)); waited += 500) await tab.waitForTimeout(500);
      await tab.waitForFunction(s.ready, null, { timeout: 20_000 }).catch(() => undefined);
      await tab.waitForTimeout(1_500);
      if (await isChallenge(tab)) {
        reads[p.key] = failed('the store asked for a human check');
        // Never push past one: leave the store for today.
        if (++challenges >= 2) {
          log(`${store}: asked for a human check twice, leaving it for today`);
          for (const rest of list.slice(i + 1)) reads[rest.key] = failed('not read: the store asked for a human check');
          break;
        }
        await tab.waitForTimeout(30_000);
        continue;
      }
      const url = tab.url();
      if (!s.landed(url, p)) {
        reads[p.key] = notFound(`the store has no page for it (${url.slice(0, 100)})`);
      } else {
        const page = await tab.evaluate(() => ({
          ld: [...document.querySelectorAll('script[type="application/ld+json"]')].map((x) => x.textContent ?? ''),
          linkStore: document.getElementById('linkStore')?.textContent ?? null,
          html: document.documentElement.outerHTML,
        }));
        reads[p.key] = s.read(page, p);
      }
    } catch (err) {
      reads[p.key] = failed(`page didn't load: ${String(err.message).split('\n')[0].slice(0, 80)}`);
    }
    if ((i + 1) % 25 === 0) log(`${store}: ${i + 1}/${list.length}`);
    await tab.waitForTimeout(2_500 + Math.random() * 2_000);
  }
  await tab.close();
}

// ---- Run --------------------------------------------------------------------------------------
mkdirSync(join(HOME, 'feeds'), { recursive: true });
mkdirSync(join(HOME, 'runs'), { recursive: true });
const statePath = join(HOME, 'state.json');
const state = existsSync(statePath) ? JSON.parse(readFileSync(statePath, 'utf8')) : {};
const reads = {};
const started = Date.now();

const browserStores = Object.keys(BROWSER).filter((s) => toRead(s).length);
let context = null;
if (browserStores.length) {
  const require = createRequire(join(ROOT, 'apps/web/package.json'));
  const { chromium } = require('@playwright/test');
  context = await chromium.launchPersistentContext(join(HOME, 'chrome'), { headless: false, channel: 'chrome', viewport: { width: 1280, height: 900 } });
}
log(`reading ${products.filter((p) => !p.fixed).length} products from ${Object.keys(byStore).filter((s) => byStore[s].some((p) => !p.fixed)).join(', ')}`);
await Promise.all([
  readTargetStore(toRead('target'), reads),
  readPgaStore(toRead('pgatss'), reads),
  readAppleStore(toRead('apple'), reads),
  ...browserStores.map((s) => readInBrowser(context, s, toRead(s), reads)),
]);
await context?.close();

// A partial run (--only, --limit) still writes a full feed: products it didn't read carry forward.
const day = new Date().toISOString().slice(0, 10);
const { rows, state: next, stores, changes } = buildFeed({ products, reads, state, today: new Date() });
const feedPath = join(HOME, 'feeds', `${day}.csv`);
writeFileSync(feedPath, feedCsv(rows));
writeFileSync(join(HOME, 'runs', `${day}.json`), JSON.stringify({ at: new Date().toISOString(), minutes: Math.round((Date.now() - started) / 60_000), stores, changes, reads }, null, 2));

const money = (c) => `$${(c / 100).toFixed(2)}`;
console.log(`\nRead in ${Math.round((Date.now() - started) / 60_000)} min.`);
for (const [store, s] of Object.entries(stores)) {
  if (s.fixed) console.log(`  ${store.padEnd(10)} not read (kept as is), ${s.fixed} products`);
  if (s.fixed === s.products) continue;
  const flags = [!s.trusted && 'TOO FEW READ: kept yesterday', s.trusted && !s.stockTrusted && 'TOO MANY SOLD OUT: stock not believed'].filter(Boolean);
  console.log(`  ${store.padEnd(10)} read ${s.read}/${s.products - s.fixed}, sold out ${s.soldOut}, gone ${s.notFound}, failed ${s.failed}${flags.length ? '  <- ' + flags.join('; ') : ''}`);
  for (const f of s.failures) console.log(`             ${f}`);
}
console.log(`  sold out today: ${changes.soldOut.length ? changes.soldOut.join(', ') : 'none'}`);
console.log(`  back in stock: ${changes.back.length ? changes.back.join(', ') : 'none'}`);
for (const c of changes.prices.slice(0, 20)) console.log(`  price ${c.key}: ${money(c.from)} -> ${money(c.to)}`);
if (changes.prices.length > 20) console.log(`  ...and ${changes.prices.length - 20} more price changes (runs/${day}.json)`);
if (changes.dropped.length) console.log(`  not read for over 3 days, left out (they leave their packs): ${changes.dropped.join(', ')}`);
console.log(`Feed: ${feedPath}`);

const problems = Object.entries(stores).filter(([, s]) => s.fixed < s.products && (!s.trusted || !s.stockTrusted)).map(([store]) => store);

// ---- Upload -----------------------------------------------------------------------------------
if (upload !== 'none') {
  if (only || Number.isFinite(limit)) throw new Error('A partial run (--only, --limit) is not uploaded: run every store.');
  const env = readFileSync(join(homedir(), '.config', 'wildcard', 'prod.env'), 'utf8');
  const secret = /^OPS_SECRET=(.*)$/m.exec(env)?.[1]?.trim().replace(/^"|"$/g, '');
  if (!secret) throw new Error('OPS_SECRET is not in ~/.config/wildcard/prod.env');
  console.log(`\nops reprice (${upload === 'dry' ? 'dry run, nothing saved' : 'saving'})...`);
  execFileSync('pnpm', ['--silent', '--filter', '@rip/api', 'ops', 'reprice', '--feed', feedPath, '--category', CATEGORIES.join(','), ...(upload === 'dry' ? ['--dry-run'] : [])], {
    cwd: ROOT,
    stdio: 'inherit',
    env: { ...process.env, OPS_SECRET: secret, OPS_URL: process.env.OPS_URL ?? 'https://api.ripwildcard.com' },
  });
  // The state moves on only once the feed is in: a failed upload is retried with the same readings.
  if (upload === 'apply') writeFileSync(statePath, JSON.stringify(next, null, 2));
}

const note = problems.length ? `Check ${problems.join(', ')}: too few read or too many sold out` : `${rows.length} products checked${upload === 'apply' ? ' and uploaded' : ''}`;
try {
  execFileSync('osascript', ['-e', `display notification ${JSON.stringify(note)} with title "Wildcard store check"`]);
} catch {
  // Not a Mac, or notifications are off: the summary above says the same.
}
process.exitCode = problems.length ? 2 : 0;
