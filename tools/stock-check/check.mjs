#!/usr/bin/env node
/**
 * The daily store check: reads today's price and stock for every product of the store-bought
 * categories (tech, golf, LEGO, makeup, wallets, gaming) from the store itself, and hands each store's to
 * `ops stock:upload`. Sold-out items stay in their packs (a win is bought elsewhere), except Gaming's; prices follow the store.
 *
 *   node tools/stock-check/check.mjs [--upload dry|apply] [--only target,lego] [--limit 5]
 *
 * Target, PGA TOUR Superstore and Gaming's stores (gaming-pages.json) are read over plain HTTPS. Ulta, Sephora, Nordstrom and LEGO only
 * give their data to a real browser, so this opens Chrome (a window you'll see) and reads them one
 * page at a time, slowly. It never gets past a human check: a store that asks is left for the day,
 * by every Mac, and the API keeps its last readings. Apple's exact parts ("MD4A4LL/A") are read over
 * HTTPS too; its products listed by page name ("imac") aren't. FragranceNet isn't here: it asks every visitor after the first page.
 *
 * Before reading a store it claims it from the API (`ops stock:claim`), diagnostics too, and each store is
 * uploaded under its claim as soon as it is read. The API owns everything else, so any Mac can run it.
 *
 * Ends with 0 (all well), 2 (at least one store finished, another needs a look) or 1 (none finished: try again later).
 *
 * Files (in ~/.config/wildcard/stock-check): feeds/<day>-<store>.csv, runs/<day>.json (what each store said), chrome/ (the browser's profile).
 * Runbook: docs/stock-check.md.
 */
import { execFile, execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { buildFeed, failed, feedCsv, ldBlocks, notFound, readApple, readEkster, readLd, readNordstrom, readPga, readSephora, readTarget, readUlta } from './lib.mjs';
import { asksForHuman, GAMING_READERS, readGaming, saysGone } from './gaming.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const HOME = join(homedir(), '.config', 'wildcard', 'stock-check');
/** What to read: shared with the API, which counts on it. */
const { categories, readableSku } = JSON.parse(readFileSync(join(ROOT, 'apps/api/src/store-check.json'), 'utf8'));
/** Products with no page we can read (Apple's listed by a page, "imac", not by a part): kept as they are. */
const isFixed = (p) => !!readableSku[p.retailer] && !new RegExp(readableSku[p.retailer]).test(p.sku);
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
if (upload !== 'none' && (only || Number.isFinite(limit))) throw new Error('A partial run (--only, --limit) is not uploaded: run every store.');

/** An ops command in the live API: what it printed. One at a time (the API takes no two), while the stores are being read. */
let last = Promise.resolve();
const ops = (...args) => (last = last.catch(() => undefined).then(() => runOps(args)));
async function runOps(args) {
  const env = readFileSync(join(homedir(), '.config', 'wildcard', 'prod.env'), 'utf8');
  const secret = /^OPS_SECRET=(.*)$/m.exec(env)?.[1]?.trim().replace(/^"|"$/g, '');
  if (!secret) throw new Error('OPS_SECRET is not in ~/.config/wildcard/prod.env');
  const { stdout } = await promisify(execFile)('pnpm', ['--silent', '--filter', '@rip/api', 'ops', ...args], {
    cwd: ROOT,
    env: { ...process.env, OPS_SECRET: secret, OPS_URL: process.env.OPS_URL ?? 'https://api.ripwildcard.com' },
    maxBuffer: 64 * 1024 * 1024,
  });
  return stdout.trim();
}
/** Three times: the API may be restarting, and each of these can be sent again. */
async function opsRetried(...args) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await ops(...args);
    } catch (err) {
      log(`ops ${args.slice(0, 2).join(' ')} failed: ${String(err.stderr || err.message).trim()}`);
      if (attempt >= 3) throw err;
      await sleep(20_000 * attempt);
    }
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toTimeString().slice(0, 8), ...a);

// ---- The products ----------------------------------------------------------------------------
const products = categories.flatMap(({ catalog, salePriced, onlyInStock }) =>
  Object.entries(JSON.parse(readFileSync(join(ROOT, catalog), 'utf8')).products).map(([key, p]) => {
    const product = { key, retailer: p.retailer, sku: String(p.retailerSku ?? ''), valueCents: p.valueCents, salePriced, onlyInStock };
    return { ...product, fixed: isFixed(product) };
  }),
);
const byStore = {};
for (const p of products) (byStore[p.retailer] ??= []).push(p);
const toRead = (store) => (only && !only.includes(store) ? [] : (byStore[store] ?? []).filter((p) => !p.fixed).slice(0, limit));

// ---- Our time at a store -----------------------------------------------------------------------
/** A claim is ours for 3 hours; then another machine may read the store. This Mac may have slept through it. */
const MAX_READING_S = 2.5 * 60 * 60;
const askedAt = {};
const claimedAt = {};
/** Seconds since, on the clock that never jumps and counts sleep. */
const since = (at) => Number((process.hrtime.bigint() - at) / 1_000_000_000n);
/** The API dates each reading by it: from the answer, so none is dated later than it was. */
const dated = (store, read) => ({ ...read, readAfter: since(claimedAt[store]) });
/** Before every request. */
function checkTime(store) {
  // From before we asked: the Mac may have slept before the answer came.
  if (since(askedAt[store]) > MAX_READING_S) throw new OutOfTime('its claim is running out');
}
class OutOfTime extends Error {}

// ---- Stores read over HTTPS ------------------------------------------------------------------
/** `atOnce`: an answer to come back with whatever its status (a human check), before trying again. */
async function get(store, url, accept = 'application/json', agent = UA, atOnce) {
  for (let attempt = 1; ; attempt++) {
    checkTime(store);
    try {
      const res = await fetch(url, { headers: { 'user-agent': agent, accept }, redirect: 'follow', signal: AbortSignal.timeout(20_000) });
      if (atOnce && res.status !== 200) {
        const answer = { status: res.status, url: res.url, text: await res.text().catch(() => '') };
        if (atOnce(answer, url)) return answer;
      }
      if (res.status === 404) return { status: 404, url: res.url, text: '' };
      // 429, and Target's 435, mean "slow down": wait a minute or two, then try again.
      if (res.status === 429 || res.status === 435) throw Object.assign(new Error(`HTTP ${res.status} (slow down)`), { slowDown: true });
      if (res.status >= 500) throw new Error(`HTTP ${res.status}`);
      return { status: res.status, url: res.url, text: atOnce && res.status !== 200 ? '' : await res.text() };
    } catch (err) {
      if (attempt >= 3) return { status: err.slowDown ? 429 : 0, url, text: '', error: err.message };
      await sleep((err.slowDown ? 60_000 : 5_000) * attempt);
    }
  }
}

/** Gaming's stores have no address by SKU: each product's page, and which of its colours, sizes or SKUs is ours. */
const PAGES = JSON.parse(readFileSync(join(ROOT, 'tools/stock-check/gaming-pages.json'), 'utf8'));
const gamingStore = (store) => ({
  gaming: true,
  url: (p) => PAGES[p.key].url,
  accept: 'text/html',
  agent: 'wildcard-store-check',
  wait: 2_500,
  read: (r, p) => readGaming(store, r, PAGES[p.key]),
});
const HTTPS = {
  ...Object.fromEntries(Object.keys(GAMING_READERS).map((store) => [store, gamingStore(store)])),
  target: {
    url: (p) => `https://redsky.target.com/redsky_aggregations/v1/web/pdp_client_v1?key=9f36aeafbe60771e321a7cc95a78140772ab3e96&tcin=${p.sku}&pricing_store_id=3991`,
    wait: 4_000,
    read: (r, p) => {
      try {
        return readTarget(JSON.parse(r.text), p.sku, p.valueCents);
      } catch (err) {
        return failed(`unreadable answer: ${err.message}`);
      }
    },
  },
  pgatss: {
    url: (p) => `https://www.pgatoursuperstore.com/on/demandware.store/Sites-pgatss-sfra-Site/default/Product-Show?pid=${p.sku}`,
    accept: 'text/html',
    wait: 1_500,
    read: (r) => (!ldBlocks(r.text).length && /search|not.?found/i.test(r.url) ? notFound(`no product page (${r.url})`) : readPga(ldBlocks(r.text), r.text)),
  },
  apple: {
    url: (p) => `https://www.apple.com/shop/product/${p.sku}`,
    accept: 'text/html',
    wait: 1_500,
    read: (r, p) => readApple(ldBlocks(r.text), p.sku),
  },
};

/** Refused (403) or still told to slow down (429) this many products in a row, or at the end of the list: leave the store. */
const MAX_REFUSED = 3;
const isRefusal = (status) => status === 403 || status === 429;

/** Stop reading a store. The answer goes to the API: no machine reads it again today. */
function leave(store, why, rest, reads) {
  log(`${store}: ${why}, leaving it for today`);
  for (const p of rest) reads[p.key] = dated(store, failed(`not read: ${why}`));
  return why;
}

/** Reads a store's products. Answers why it blocked us, or undefined. */
async function readOverHttps(store, list, reads) {
  const s = HTTPS[store];
  let refused = 0;
  let lastUrl, lastAnswer;
  for (const [i, p] of list.entries()) {
    const url = s.url(p);
    // Colours on one page: read it once.
    const again = url === lastUrl;
    const r = again ? lastAnswer : await get(store, url, s.accept, s.agent, s.gaming && asksForHuman);
    [lastUrl, lastAnswer] = [url, r];
    // Never push past one: what we have read counts, and nobody comes back today.
    if (s.gaming && asksForHuman(r, url)) return leave(store, 'the store asked for a human check', list.slice(i), reads);
    // Gone for good (410) is said by Gaming's stores alone: the others' answer is one we can't read.
    if (r.status === 404 || (s.gaming && r.status === 410)) reads[p.key] = dated(store, s.gaming ? saysGone(r, url) : notFound('the store has no such item'));
    else if (r.status !== 200) reads[p.key] = dated(store, failed(r.error ?? `HTTP ${r.status}`));
    else reads[p.key] = dated(store, s.read(r, p));
    // One refusal for a page, however many of its colours are ours.
    refused = isRefusal(r.status) ? refused + (again ? 0 : 1) : 0;
    if (refused >= MAX_REFUSED || (refused && i === list.length - 1)) return leave(store, `the store refused us (${r.error ?? `HTTP ${r.status}`})`, list.slice(i + 1), reads);
    if (!again) await sleep(s.wait);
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
    read: (page, p) => readNordstrom(page.ld, page.html, p.valueCents),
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

/** The same, in Chrome. */
async function readInBrowser(context, store, list, reads) {
  const s = BROWSER[store];
  const tab = await context.newPage();
  let refused = 0;
  let blocked;
  for (const [i, p] of list.entries()) {
    try {
      checkTime(store);
      const answer = await tab.goto(s.url(p), { waitUntil: 'domcontentloaded', timeout: 45_000 });
      // A search sends the browser on to the product from its own script: give it time to.
      for (let waited = 0; waited < 15_000 && !s.landed(tab.url(), p) && !(await isChallenge(tab)); waited += 500) await tab.waitForTimeout(500);
      await tab.waitForFunction(s.ready, null, { timeout: 20_000 }).catch(() => undefined);
      await tab.waitForTimeout(1_500);
      if (await isChallenge(tab)) {
        // Never push past one.
        blocked = leave(store, 'the store asked for a human check', list.slice(i), reads);
        break;
      }
      const url = tab.url();
      if (!s.landed(url, p)) {
        reads[p.key] = dated(store, notFound(`the store has no page for it (${url.slice(0, 100)})`));
      } else {
        const page = await tab.evaluate(() => ({
          ld: [...document.querySelectorAll('script[type="application/ld+json"]')].map((x) => x.textContent ?? ''),
          linkStore: document.getElementById('linkStore')?.textContent ?? null,
          html: document.documentElement.outerHTML,
        }));
        reads[p.key] = dated(store, s.read(page, p));
      }
      // Some stores answer 403 and then show the page all the same: only one we couldn't read is a refusal.
      refused = isRefusal(answer?.status()) && reads[p.key].status !== 'ok' ? refused + 1 : 0;
      if (refused >= MAX_REFUSED || (refused && i === list.length - 1)) {
        blocked = leave(store, `the store refused us (HTTP ${answer.status()})`, list.slice(i + 1), reads);
        break;
      }
    } catch (err) {
      if (err instanceof OutOfTime) throw err;
      reads[p.key] = dated(store, failed(`page didn't load: ${String(err.message).split('\n')[0].slice(0, 80)}`));
    }
    if ((i + 1) % 25 === 0) log(`${store}: ${i + 1}/${list.length}`);
    await tab.waitForTimeout(2_500 + Math.random() * 2_000);
  }
  await tab.close();
  return blocked;
}

// ---- Run --------------------------------------------------------------------------------------
mkdirSync(join(HOME, 'feeds'), { recursive: true });
mkdirSync(join(HOME, 'runs'), { recursive: true });
const reads = {};
const started = Date.now();

/** The API runs one ops command at a time: when it has another, ask again, every 20 seconds for two minutes. */
async function claim(store) {
  for (let attempt = 1; ; attempt++) {
    try {
      askedAt[store] = process.hrtime.bigint();
      return JSON.parse(await ops('stock:claim', store));
    } catch (err) {
      if (attempt >= 7 || !String(err.stderr).includes('another ops command is running')) throw err;
      await sleep(20_000);
    }
  }
}

/** Ask the API for each store: it says no to one already read today, or read within the hour by anyone. No answer is a no. */
const claims = {};
const refused = {};
const done = new Set();
for (const store of Object.keys(byStore).filter((s) => toRead(s).length)) {
  try {
    const answer = await claim(store);
    claimedAt[store] = process.hrtime.bigint();
    if (answer.claimed === true) claims[store] = answer.claim;
    else {
      refused[store] = answer.why ?? 'the API said no';
      if (answer.done === true) done.add(store);
    }
  } catch (err) {
    refused[store] = `the API didn't answer the claim (${String(err.message).split('\n')[0].slice(0, 60)})`;
  }
}
const claimed = Object.keys(claims);
for (const [store, why] of Object.entries(refused)) log(`${store}: not read, ${why}`);
if (!claimed.length) {
  log('nothing to read, nothing uploaded');
  process.exit(Object.keys(refused).every((s) => done.has(s)) ? 0 : 1);
}

let context = null;
if (claimed.some((s) => BROWSER[s])) {
  const require = createRequire(join(ROOT, 'apps/web/package.json'));
  const { chromium } = require('@playwright/test');
  context = await chromium.launchPersistentContext(join(HOME, 'chrome'), { headless: false, channel: 'chrome', viewport: { width: 1280, height: 900 } });
}
const day = new Date().toISOString().slice(0, 10);
const stores = {};
/** Stores to look at, and why. */
const problems = Object.fromEntries(Object.entries(refused).filter(([s]) => !done.has(s)));
const finished = [];

/** Read a store, upload it and end its claim. */
async function check(store) {
  const from = Date.now();
  const blocked = await (HTTPS[store] ? readOverHttps(store, toRead(store), reads) : readInBrowser(context, store, toRead(store), reads)).catch((err) => {
    if (!(err instanceof OutOfTime)) throw err;
    problems[store] = err.message;
  });
  const feed = buildFeed({ products: byStore[store], reads });
  const s = (stores[store] = feed.stores[store]);
  const { rows } = feed;
  const lines = [
    `read ${s.read}/${s.products - s.fixed}, sold out ${s.soldOut}, gone ${s.notFound}, failed ${s.failed}, in ${((Date.now() - from) / 60_000).toFixed(1)} min`,
    ...s.failures,
    `sold out: ${rows.filter((r) => r.inStock === false && !r.gone).map((r) => r.key).join(', ') || 'none'}`,
  ];
  log(`${store}: ${lines.join('\n             ')}`);
  if (blocked) problems[store] = blocked;
  else if (!s.trusted && upload !== 'none') problems[store] ??= rows.length ? 'TOO FEW READ, only what it no longer has was uploaded' : 'TOO FEW READ, nothing uploaded';

  let ended = false;
  if (upload !== 'none' && rows.length) {
    const path = join(HOME, 'feeds', `${day}-${store}.csv`);
    writeFileSync(path, feedCsv(rows, claims[store]));
    try {
      const said = await opsRetried('stock:upload', store, claims[store], '--feed', path, ...(blocked ? ['--blocked', blocked] : []), ...(upload === 'dry' ? ['--dry-run'] : []));
      log(`${store}: uploaded ${path}${upload === 'dry' ? ' (dry run, nothing saved)' : ''}\n${said}`);
      const answer = JSON.parse(said.split('\n').at(-1));
      if (answer.done) finished.push(store);
      else problems[store] ??= answer.why;
      ended = upload === 'apply';
    } catch {
      problems[store] = 'THE UPLOAD FAILED, see the log';
    }
  }
  // An upload that failed keeps its claim, so it can be sent by hand (3 hours).
  if (ended || (upload === 'apply' && rows.length && !blocked)) return;
  await (blocked ? opsRetried('stock:blocked', store, claims[store], blocked) : opsRetried('stock:release', store, claims[store])).catch(() => {
    problems[store] = `${blocked ?? 'read'}, and THE API COULD NOT BE TOLD`;
  });
}

log(`reading ${claimed.reduce((n, s) => n + toRead(s).length, 0)} products from ${claimed.join(', ')}`);
await Promise.all(claimed.map((store) => check(store).catch((err) => {
  problems[store] = `the check failed: ${err.message}`;
})));
await context?.close();
const minutes = Math.round((Date.now() - started) / 60_000);
writeFileSync(join(HOME, 'runs', `${day}.json`), JSON.stringify({ at: new Date().toISOString(), minutes, stores, reads }, null, 2));

const look = Object.entries(problems);
log(`done in ${minutes} min. Finished: ${finished.join(', ') || 'none'}.`);
for (const [store, why] of look) log(`LOOK AT ${store}: ${why}`);
const note = look.length ? `Check ${look.map(([s]) => s).join(', ')}: see the log` : `${Object.keys(reads).length} products checked${upload === 'apply' ? ' and uploaded' : ''}`;
try {
  execFileSync('osascript', ['-e', `display notification ${JSON.stringify(note)} with title "Wildcard store check"`]);
} catch {
  // Not a Mac, or notifications are off: the log says the same.
}
process.exitCode = !look.length ? 0 : finished.length ? 2 : 1;
