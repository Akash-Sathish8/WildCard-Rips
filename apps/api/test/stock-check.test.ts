// The daily store check's readers and feed (tools/stock-check/lib.mjs). The pages here are cut down
// from real ones saved on 2026-12-19; the feed it writes must be one `ops reprice` takes.
import gaming from '../../../packages/categories/gaming/data/catalog.json' with { type: 'json' };
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { parseFeedCsv } from '@rip/core';
import {
  buildFeed,
  feedCsv,
  readApple,
  readEkster,
  readLd,
  readNordstrom,
  readPga,
  readSephora,
  readTarget,
  readUlta,
  schemaInStock,
  type Product,
  type Read,
} from '../../../tools/stock-check/lib.mjs';

const ld = (offers: unknown, sku?: string) => JSON.stringify({ '@context': 'https://schema.org', '@type': 'Product', name: 'x', sku, offers });

describe('page readers', () => {
  it('requires the selected Ekster colour and a USD offer', () => {
    const variant = (id: string, priceCurrency = 'USD') => ({
      offers: { url: `https://www.ekster.com/products/wallet?variant=${id}`, priceCurrency, price: '69.00', availability: 'https://schema.org/OutOfStock' },
    });
    const page = [JSON.stringify({ hasVariant: [variant('1', 'CAD'), variant('2')] })];
    expect(readEkster(page, 'wallet:2')).toEqual({ status: 'ok', regularCents: 6900, currentCents: 6900, inStock: false });
    expect(readEkster(page, 'wallet:1').status).toBe('error');
    expect(readEkster(page, 'wallet:3').status).toBe('error');
  });

  it('reads a JSON-LD offer (Ulta, LEGO) and its stock', () => {
    const ulta = ld({ '@type': 'Offer', availability: 'https://schema.org/InStock', price: '22.00', priceCurrency: 'USD' }, '2551413');
    expect(readLd([ulta], '2551413')).toEqual({ status: 'ok', regularCents: 2200, currentCents: 2200, inStock: true });
    const lego = ld({ '@type': 'Offer', price: 229.99, availability: 'https://schema.org/OutOfStock' }, '6588594');
    expect(readLd(['not json', lego])).toEqual({ status: 'ok', regularCents: 22999, currentCents: 22999, inStock: false });
  });

  it("LEGO: the regular price it names on a sale", () => {
    const tower = ld({
      '@type': 'Offer',
      price: 227.49,
      availability: 'https://schema.org/OutOfStock',
      additionalProperty: [{ '@type': 'PropertyValue', name: 'Regular Price', value: 349.99, unitText: 'USD' }],
    });
    expect(readLd([tower])).toEqual({ status: 'ok', regularCents: 34999, currentCents: 22749, inStock: false });
  });

  it("Ulta: our sku's list price from the page data on a sale", () => {
    const blocks = [ld({ '@type': 'Offer', availability: 'https://schema.org/InStock', price: '9.80' }, '2561411')];
    const html = '{"skuId":"9999999","listPrice":"$50.00","salePrice":"$25.00"},{"id":"2561411","productName":"Nude Mood","productListPrice":"$14.00","productSalePrice":"$9.80","listPrice":"$14.00","salePrice":"$9.80"}';
    expect(readUlta(blocks, html, '2561411')).toEqual({ status: 'ok', regularCents: 1400, currentCents: 980, inStock: true });
    expect(readUlta(blocks, '', '2561411')).toEqual({ status: 'ok', regularCents: 980, currentCents: 980, inStock: true });
  });

  it("won't take another shade's offer for ours", () => {
    const other = ld({ '@type': 'Offer', availability: 'https://schema.org/InStock', price: '22.00' }, '9999999');
    expect(readLd([other], '2551413')).toMatchObject({ status: 'error', why: expect.stringContaining('9999999') });
  });

  it("Apple: only our exact part's price; its page names no stock, so a part it sells is in stock", () => {
    const page = [ld([{ '@type': 'Offer', sku: 'MDYN4LL/A', priceCurrency: 'USD', price: 2099 }])];
    expect(readApple(page, 'MDYN4LL/A')).toEqual({ status: 'ok', regularCents: 209900, currentCents: 209900, inStock: true });
    expect(readApple(page, 'MDYP4LL/A')).toMatchObject({ status: 'error', why: expect.stringContaining('MDYN4LL/A') });
    // A whole family's page (a retired part sent there): its "from" price is not ours.
    expect(readApple([ld({ '@type': 'AggregateOffer', lowPrice: 599 })], 'MH5V4LL/A')).toMatchObject({ status: 'error', why: expect.stringContaining('MH5V4LL/A') });
    expect(readApple([ld({ '@type': 'AggregateOffer', lowPrice: 599 }), ...page], 'MDYN4LL/A')).toMatchObject({ status: 'ok', regularCents: 209900 });
  });

  it('says a page with no product data is unreadable, not sold out', () => {
    expect(readLd([])).toMatchObject({ status: 'error' });
    expect(readLd([ld({ '@type': 'Offer', price: 'call us' })])).toMatchObject({ status: 'error' });
  });

  it('reads schema.org stock words', () => {
    expect(schemaInStock('http://schema.org/InStock')).toBe(true);
    expect(schemaInStock('https://schema.org/LimitedAvailability')).toBe(true);
    // LEGO takes back-orders: we can still order it.
    expect(schemaInStock('https://schema.org/BackOrder')).toBe(true);
    expect(schemaInStock('https://schema.org/PreOrder')).toBe(false);
    expect(schemaInStock('https://schema.org/InStoreOnly')).toBe(false);
    expect(schemaInStock(undefined)).toBe(null);
  });

  it("PGA: takes the struck-through regular price on a sale, today's price as the cost", () => {
    const blocks = [ld({ '@type': 'Offer', price: '449.99', availability: 'https://schema.org/OutOfStock' }, '2000000061980')];
    const html = `<div class="price"><span class="sales"><span class="value" content="449.99"><span class="formatted-value">$449.99</span></span></span>
      <span class="strike-through list">
        <span class="value" content="599.99"><span class="sr-only">Price reduced from</span></span></span></div>
      <div class="recs"><span class="value" content="12.99"></span><span class="strike-through list"><span class="value" content="19.99"></span></span></div>`;
    expect(readPga(blocks, html)).toEqual({ status: 'ok', regularCents: 59999, currentCents: 44999, inStock: false });
    // No sale: just the price.
    expect(readPga(blocks, '<span class="value" content="449.99"></span>')).toEqual({ status: 'ok', regularCents: 44999, currentCents: 44999, inStock: false });
    // The price shows twice (a sticky bar first); only the second has the struck price.
    const twice = `<span class="sales"><span class="value" content="449.99"></span></span></div>${' '.repeat(2000)}<span class="sales"><span class="value" content="449.99"></span></span><span class="strike-through list"> <span class="value" content="599.99">`;
    expect(readPga(blocks, twice)).toMatchObject({ regularCents: 59999, currentCents: 44999 });
  });

  it('PGA: a price range (a driver by shaft) is its lowest price', () => {
    const driver = ld({ '@type': 'AggregateOffer', lowprice: '649.99', highprice: '944.99', availability: 'http://schema.org/InStock' });
    expect(readPga([driver], '')).toEqual({ status: 'ok', regularCents: 64999, currentCents: 64999, inStock: true });
  });

  const nordOffer = (status: string, ships: boolean, selling: string, regular: string) =>
    `"salability":{"status":"${status}","sellableAudiences":[],"previewableAudiences":[]},"availability":{"isAvailable":${ships},"isShipAvailable":${ships},"fulfillmentChannels":[{"type":"FC","nodes":[{"id":"1"}]}]},"pricings":[{"audienceSegments":[],"audienceContext":"DEFAULT","sellingRetail":{"priceType":"X","price":"${selling}","percentageOffOwnershipRetail":0},"ownershipRetail":{"priceType":"X","price":"${regular}","percentageOffBaseRetail":0},"baseRetail":{"price":"${regular}"}}]`;

  it("Nordstrom: the colour on show's price; a sale keeps the regular price", () => {
    const html = [nordOffer('SELLABLE', true, '156.97', '156.97'), nordOffer('SELLABLE', true, '330.00', '550.00')].join(',');
    const blocks = [ld({ '@type': 'Offer', price: '330.00', availability: 'http://schema.org/InStock' })];
    expect(readNordstrom(blocks, html)).toEqual({ status: 'ok', regularCents: 55000, currentCents: 33000, inStock: true });
  });

  it('Nordstrom: a sold-out page has no JSON-LD, only its page data', () => {
    expect(readNordstrom([], nordOffer('SOLD_OUT', false, '70.00', '70.00'))).toEqual({ status: 'ok', regularCents: 7000, currentCents: 7000, inStock: false });
    // In stock when any colour ships.
    expect(readNordstrom([], [nordOffer('SOLD_OUT', false, '70.00', '70.00'), nordOffer('SELLABLE', true, '70.00', '70.00')].join(','))).toMatchObject({ inStock: true });
    expect(readNordstrom([], '<html>nothing</html>')).toMatchObject({ status: 'error' });
  });

  it("Nordstrom: never another colour's price when the page doesn't say which colour is ours", () => {
    // Sold out, so no JSON-LD: two colours at different regular prices, ours is the $70 one.
    const two = [nordOffer('SOLD_OUT', false, '48.00', '48.00'), nordOffer('SOLD_OUT', false, '70.00', '70.00')].join(',');
    expect(readNordstrom([], two)).toMatchObject({ status: 'error' });
    expect(readNordstrom([], [nordOffer('SOLD_OUT', false, '70.00', '70.00'), nordOffer('SELLABLE', true, '48.00', '48.00')].join(','))).toMatchObject({ status: 'error' });
    // The price we hold says which: its own stock, whatever the other colour's is. No colour at it is still no reading.
    expect(readNordstrom([], two, 7000)).toEqual({ status: 'ok', regularCents: 7000, currentCents: 7000, inStock: false });
    expect(readNordstrom([], [nordOffer('SOLD_OUT', false, '70.00', '70.00'), nordOffer('SELLABLE', true, '48.00', '48.00')].join(','), 7000)).toMatchObject({ status: 'ok', regularCents: 7000, inStock: false });
    expect(readNordstrom([], two, 6000)).toMatchObject({ status: 'error' });
    // The same regular price on sale in one colour only: the regular price is not in doubt.
    expect(readNordstrom([], [nordOffer('SOLD_OUT', false, '49.00', '70.00'), nordOffer('SOLD_OUT', false, '70.00', '70.00')].join(','))).toMatchObject({ status: 'ok', regularCents: 7000, inStock: false });
  });

  it('Sephora: our sku, its list and sale price, and stock', () => {
    const store = {
      page: {
        product: {
          currentSku: { skuId: '2934636', listPrice: '$22.00', salePrice: null, isOutOfStock: false },
          regularChildSkus: [{ skuId: '2934644', listPrice: '$22.00', salePrice: '$15.00', isOutOfStock: true }],
        },
      },
    };
    expect(readSephora(store, '2934636')).toEqual({ status: 'ok', regularCents: 2200, currentCents: 2200, inStock: true });
    expect(readSephora(store, '2934644')).toEqual({ status: 'ok', regularCents: 2200, currentCents: 1500, inStock: false });
    expect(readSephora(store, '1111111')).toMatchObject({ status: 'notfound' });
    expect(readSephora(null, '2934636')).toMatchObject({ status: 'error' });
  });

  it('Target: regular and current price; a parent is in stock when any version ships', () => {
    const echo = {
      data: {
        product: {
          tcin: '87740774',
          price: { current_retail: 39.99, reg_retail_max: 79.99, formatted_current_price: '$39.99', formatted_current_price_type: 'sale' },
          variation_hierarchy: [
            { tcin: '1', availability: { is_shipping_available: false } },
            { tcin: '2', availability: { is_shipping_available: true } },
          ],
        },
      },
    };
    expect(readTarget(echo, '87740774', 8000)).toEqual({ status: 'ok', regularCents: 7999, currentCents: 3999, inStock: true });
    const gone = structuredClone(echo);
    gone.data.product.variation_hierarchy[1]!.availability.is_shipping_available = false;
    expect(readTarget(gone, '87740774', 8000)).toMatchObject({ inStock: false });
    expect(readTarget({ data: {} }, '87740774', 8000)).toMatchObject({ status: 'notfound' });
  });

  it('Target: a price range is narrowed to the version priced like ours, else unreadable', () => {
    const airtag = {
      data: {
        product: {
          price: { current_retail_min: 23.99, current_retail_max: 89.99, reg_retail_min: 29.99, reg_retail_max: 99.99, formatted_current_price: '$23.99 - $89.99' },
          variation_hierarchy: [
            { tcin: '11', availability: { is_shipping_available: true } },
            { tcin: '12', availability: { is_shipping_available: false } },
          ],
          children: [
            { tcin: '11', price: { current_retail: 89.99, reg_retail: 99.99 } },
            { tcin: '12', price: { current_retail: 23.99, reg_retail: 29.99 } },
          ],
        },
      },
    };
    expect(readTarget(airtag, '95228359', 3000)).toEqual({ status: 'ok', regularCents: 2999, currentCents: 2399, inStock: false });
    expect(readTarget(airtag, '95228359', 50000)).toMatchObject({ status: 'error' });
  });
});

describe('the iPhone page', () => {
  it('reads an iPhone unlocked, not at a carrier price', () => {
    const page = (skus: Array<[string, number]>) => [ld(skus.map(([sku, price]) => ({ '@type': 'Offer', priceCurrency: 'USD', price, sku })))];
    expect(readApple(page([['MG494LL/A+tmobile', 899], ['MG494LL/A+unlocked', 929], ['MG494LL/A+att', 899]]), 'MG494LL/A')).toEqual({ status: 'ok', regularCents: 92900, currentCents: 92900, inStock: true });
    expect(readApple(page([['MG494LL/A+tmobile', 899]]), 'MG494LL/A').status).toBe('error');
  });
});

describe('the feed', () => {
  /** Seconds after the claim. */
  const readAfter = 90;
  const claimed = { id: 'id1', at: new Date('2026-12-20T23:07:00Z'), stockOnly: () => true };
  const ok = (regularCents: number, inStock: boolean | null = true, currentCents = regularCents) => ({ status: 'ok' as const, regularCents, currentCents, inStock, readAfter });
  const lego = (n: number): Product[] => Array.from({ length: n }, (_, i) => ({ key: `p${i}`, retailer: 'lego', valueCents: 1000 }));
  const all = (list: Product[], read: Read) => Object.fromEntries(list.map((p) => [p.key, read]));

  it('holds only what was read, dated when it was read, and is a feed ops reprice takes', () => {
    const products = [...lego(4), { key: 'imac', retailer: 'apple', valueCents: 149900, fixed: true }, { key: 'ipad', retailer: 'apple', valueCents: 44900 }];
    const { rows, stores } = buildFeed({ products, reads: { p0: ok(1100, true, 900), p1: ok(2000, false), p2: ok(3000), p3: { status: 'error', why: 'timeout' }, ipad: ok(49900) } });
    // p3 wasn't read and imac never is: neither is in the feed, at any price or date.
    expect(rows).toEqual([
      { key: 'p0', retailCents: 1100, regularCents: 1100, costCents: 900, inStock: true, source: 'store-check:lego', asOf: '+90' },
      { key: 'p1', retailCents: 2000, regularCents: 2000, costCents: 2000, inStock: false, source: 'store-check:lego', asOf: '+90' },
      { key: 'p2', retailCents: 3000, regularCents: 3000, costCents: 3000, inStock: true, source: 'store-check:lego', asOf: '+90' },
      { key: 'ipad', retailCents: 49900, regularCents: 49900, costCents: 49900, inStock: true, source: 'store-check:apple', asOf: '+90' },
    ]);
    expect(stores.lego).toMatchObject({ products: 4, read: 3, soldOut: 1, failed: 1, trusted: true });
    expect(stores.apple).toMatchObject({ products: 2, fixed: 1, read: 1, trusted: true });
    expect(parseFeedCsv(feedCsv(rows, 'id1'), claimed).map((r) => [r.productKey, r.retailCents, r.inStock, r.asOf.toISOString()])).toEqual([
      ['p0', 1100n, true, '2026-12-20T23:08:30.000Z'], ['p1', 2000n, false, '2026-12-20T23:08:30.000Z'], ['p2', 3000n, true, '2026-12-20T23:08:30.000Z'], ['ipad', 49900n, true, '2026-12-20T23:08:30.000Z'],
    ]);
  });

  it('takes nothing from a store read too little: one product read and 80 missing is not a read store', () => {
    const products = lego(81);
    expect(buildFeed({ products, reads: { p0: ok(1000) } })).toMatchObject({ rows: [], stores: { lego: { read: 1, trusted: false } } });
    expect(buildFeed({ products, reads: {} })).toMatchObject({ rows: [], stores: { lego: { trusted: false } } });
    expect(buildFeed({ products: lego(10), reads: all(lego(6), ok(1500)) }).rows).toEqual([]);
    expect(buildFeed({ products: lego(10), reads: all(lego(7), ok(1500)) }).rows).toHaveLength(7);
  });

  it('always sends that a product in its packs only while in stock is sold out or gone, and no price it can’t trust', () => {
    const products: Product[] = lego(10).map((p) => ({ ...p, onlyInStock: true }));
    const gone: Read = { status: 'notfound', why: '404' };
    const reads = { p0: ok(1500), p1: ok(1500, false), p2: ok(1500, null), p3: { ...gone, readAfter }, p4: { status: 'error' as const, why: 'timeout', readAfter } };
    const { rows } = buildFeed({ products, reads });
    expect(rows).toEqual([
      { key: 'p1', inStock: false, source: 'store-check:lego', asOf: '+90' },
      { key: 'p3', inStock: false, gone: true, source: 'store-check:lego', asOf: '+90' },
    ]);
    expect(parseFeedCsv(feedCsv(rows, 'id1'), claimed).map((r) => [r.productKey, r.retailCents, r.inStock, r.gone])).toEqual([['p1', 0n, false, undefined], ['p3', 0n, false, true]]);
    // Read enough: its price too.
    expect(buildFeed({ products, reads: { ...all(lego(10), ok(1500)), p1: ok(1500, false), p3: { ...gone, readAfter } } }).rows.map((r) => [r.key, r.retailCents, r.inStock]).slice(0, 4)).toEqual([['p0', 1500, true], ['p1', 1500, false], ['p2', 1500, true], ['p3', undefined, false]]);
    // Everyone else's stay as they were.
    expect(buildFeed({ products: lego(10), reads }).rows).toEqual([]);
  });

  it("values a sale-priced product at today's price, and always sends the regular one for the API to judge by", () => {
    const golf: Product[] = ['driver', 'bag'].map((key) => ({ key, retailer: 'pgatss', valueCents: 10000, salePriced: key !== 'bag' }));
    const { rows } = buildFeed({ products: golf, reads: { driver: ok(10500, true, 4000), bag: ok(10000, true, 4000) } });
    expect(rows.map((r) => [r.key, r.retailCents, r.regularCents])).toEqual([['driver', 4000, 10500], ['bag', 10000, 10000]]);
    expect(parseFeedCsv(feedCsv(rows, 'id1'), claimed).map((r) => r.regularCents)).toEqual([10500n, 10000n]);
  });
});

describe('the run (check.mjs), with a stand-in for ops and no network', () => {
  const check = fileURLToPath(new URL('../../../tools/stock-check/check.mjs', import.meta.url));
  let home = '';
  afterEach(() => rmSync(home, { recursive: true, force: true }));
  /** `claims`: a shell `case` body answering `ops stock:claim <store>`; `upload`: the answer to an upload. Apple answers each part's page; every other page is refused. */
  function run(claims: string | { claims: string; upload: string; minutesAPage?: number; page?: string; asleep?: number; answer?: string }, ...args: string[]) {
    const answers: { claims: string; upload: string; minutesAPage?: number; page?: string; asleep?: number; answer?: string } = typeof claims === 'string' ? { claims, upload: `echo '{"done":true,"why":null}'` } : claims;
    home = mkdtempSync(join(tmpdir(), 'stock-check-'));
    mkdirSync(join(home, '.config/wildcard'), { recursive: true });
    mkdirSync(join(home, 'bin'));
    writeFileSync(join(home, '.config/wildcard/prod.env'), 'OPS_SECRET=test\n');
    const bin = (name: string, body: string) => {
      writeFileSync(join(home, 'bin', name), `#!/bin/sh\n${body}\n`);
      chmodSync(join(home, 'bin', name), 0o755);
    };
    bin('osascript', 'exit 0');
    bin('pnpm', `shift 4; echo "$*" >> "$HOME/ops"; case "$1" in stock:claim) case "$2" in ${answers.claims} esac;; stock:upload) ${answers.upload};; esac`);
    writeFileSync(join(home, 'offline.mjs'), `
      import { appendFileSync, existsSync } from 'node:fs';
      import Module from 'node:module';
      let late = 0;
      // The clock that counts sleep. The Mac's own is an hour wrong.
      const clock = process.hrtime.bigint;
      process.hrtime.bigint = () => clock() + BigInt(late + (existsSync(process.env.HOME + '/slept') ? ${(answers.asleep ?? 0) * 60_000} : 0)) * 1_000_000n;
      const now = Date.now;
      Date.now = () => now() - 3_600_000;
      const took = () => void (late += ${(answers.minutesAPage ?? 0) * 60_000});
      // A browser whose every page is Nordstrom's block page, or the page asked for.
      const tab = {
        goto: async (url) => { appendFileSync(process.env.HOME + '/pages', url + '\\n'); took(); return { status: () => 200 }; },
        evaluate: async () => ({ ld: [], linkStore: null, html: '' }),
        url: () => '${answers.page ?? 'https://siteclosed.nordstrom.com/'}', title: async () => '', close: async () => {},
        waitForTimeout: async () => {}, waitForFunction: async () => {},
      };
      const load = Module._load;
      Module._load = (name, ...a) => name === '@playwright/test' ? { chromium: { launchPersistentContext: async () => ({ newPage: async () => tab, close: async () => {} }) } } : load(name, ...a);
      const wait = globalThis.setTimeout;
      globalThis.setTimeout = (f, ms, ...a) => wait(f, 0, ...a);
      // From where it was asked, unless it says another.
      globalThis.fetch = async (url) => {
        const answer = await respond(url);
        return answer.url ? answer : Object.defineProperty(answer, 'url', { value: url });
      };
      const respond = async (url) => {
        appendFileSync(process.env.HOME + '/pages', url + '\\n');
        took();
        const part = /apple.com\\/shop\\/product\\/(.+)$/.exec(url)?.[1];
        ${answers.answer ?? ''}
        // Retro Fighters: every page gone, one way or the other.
        if (/retrofighters\\.com/.test(url)) return new Response('', { status: globalThis.gone = globalThis.gone === 404 ? 410 : 404 });
        if (!part) return new Response('', { status: 403 });
        return new Response('<script type="application/ld+json">' + JSON.stringify({ '@type': 'Product', offers: [{ sku: part, price: 100 }] }) + '</script>');
      };
    `);
    const r = spawnSync(process.execPath, ['--import', join(home, 'offline.mjs'), check, ...args], { encoding: 'utf8', env: { HOME: home, PATH: `${join(home, 'bin')}:/usr/bin:/bin` } });
    const lines = (f: string) => (existsSync(join(home, f)) ? readFileSync(join(home, f), 'utf8').trim().split('\n') : []);
    return { code: r.status, out: r.stdout + r.stderr, ops: lines('ops'), pages: lines('pages') };
  }
  const yes = `echo '{"claimed":true,"why":null,"claim":"id1"}';;`;
  const done = `echo '{"claimed":false,"why":"already read today","done":true}';;`;
  const busy = `echo '{"claimed":false,"why":"being read","done":false}';;`;
  const uploads = (ops: string[]) => ops.filter((l) => l.startsWith('stock:upload'));

  it('reads nothing when the API does not answer or does not know the claim', () => {
    const r = run('*) echo "unknown command stock:claim" >&2; exit 1;;', '--upload', 'apply');
    expect(r).toMatchObject({ code: 1, pages: [] });
    expect(r.ops).toHaveLength(16);
    expect(r.ops.every((l) => l.startsWith('stock:claim '))).toBe(true);
  });

  it('asks again when another ops command is running, a few times', () => {
    const other = 'echo "another ops command is running" >&2; exit 1';
    const r = run(`apple) [ -e "$HOME/asked" ] || { touch "$HOME/asked"; ${other}; }; ${yes} *) ${done}`, '--upload', 'apply');
    expect(r.code).toBe(0);
    expect(uploads(r.ops)).toHaveLength(1);
    rmSync(home, { recursive: true });
    const never = run(`apple) ${other};; *) ${done}`, '--upload', 'apply');
    expect(never).toMatchObject({ code: 1, pages: [] });
    expect(never.ops.filter((l) => l === 'stock:claim apple')).toHaveLength(7);
  });

  it('ends well, reading nothing, when every store was already read today', () => {
    expect(run(`*) ${done}`, '--upload', 'apply')).toMatchObject({ code: 0, pages: [] });
  });

  it('claims for a diagnostic too, and gives the claim back', () => {
    const r = run(`*) ${yes}`, '--only', 'apple', '--limit', '2');
    expect(r).toMatchObject({ code: 0 });
    expect(r.pages).toHaveLength(2);
    expect(r.ops).toEqual(['stock:claim apple', 'stock:release apple id1']);
  });

  it('tells the API of a refusal, even at the end of a short list; nothing read is not a finished day', () => {
    const diagnostic = run(`*) ${yes}`, '--only', 'pgatss', '--limit', '2');
    expect(diagnostic.ops).toEqual(['stock:claim pgatss', 'stock:blocked pgatss id1 the store refused us (HTTP 403)']);
    rmSync(home, { recursive: true });
    const refused = run(`pgatss) ${yes} *) ${done}`, '--upload', 'apply');
    expect(refused).toMatchObject({ code: 1 });
    expect(refused.pages).toHaveLength(3);
    expect(refused.ops.at(-1)).toBe('stock:blocked pgatss id1 the store refused us (HTTP 403)');
    expect(uploads(refused.ops)).toEqual([]);
  });

  it('leaves a store at its first human check, and tells the API', () => {
    const r = run(`nordstrom) ${yes} *) ${done}`, '--upload', 'apply');
    expect(r.code).toBe(1);
    expect(r.pages).toHaveLength(1);
    expect(r.ops.at(-1)).toBe('stock:blocked nordstrom id1 the store asked for a human check');
  });

  it('uploads each store under its own claim, and only what it read there', () => {
    const r = run(`apple|pgatss) ${yes} *) ${done}`, '--upload', 'apply');
    // Apple finished, PGA refused us: a day done, with something to look at.
    expect(r.code).toBe(2);
    const [upload, ...more] = uploads(r.ops);
    expect(more).toEqual([]);
    expect(upload).toMatch(/^stock:upload apple id1 --feed \S+-apple\.csv$/);
    const rows = parseFeedCsv(readFileSync(/--feed (\S+)/.exec(upload!)![1]!, 'utf8'), { id: 'id1', at: new Date(0) });
    expect(rows.length).toBeGreaterThan(30);
    expect(rows.every((x) => x.source === 'store-check:apple' && x.asOf.getTime() < 60_000)).toBe(true);
  });

  it('sends what a Gaming store no longer has, though nothing else of it was read', () => {
    const r = run(`retrofighters) ${yes} *) ${done}`, '--upload', 'apply');
    const [upload, ...more] = uploads(r.ops);
    expect(more).toEqual([]);
    const rows = parseFeedCsv(readFileSync(/--feed (\S+)/.exec(upload!)![1]!, 'utf8'), { id: 'id1', at: new Date(0), stockOnly: () => true });
    expect(rows).toHaveLength(Object.values(gaming.products).filter((p) => p.retailer === 'retrofighters').length);
    expect(rows.every((x) => x.gone && x.inStock === false && x.retailCents === 0n && x.source === 'store-check:retrofighters')).toBe(true);
    expect(r.out).toContain('LOOK AT retrofighters');
  });

  it('leaves a Gaming store at its first human check, on the page itself or elsewhere, and takes nothing for gone', () => {
    for (const answer of ["return new Response('<title>Just a moment...</title>');", "return Object.defineProperty(new Response('<title>One more step</title>'), 'url', { value: 'https://retrofighters.com/captcha' });", "return new Response('<title>Attention Required!</title>', { status: 403 });", ...[404, 429, 503].map((status) => `return new Response('<title>One moment</title><h1>Verify you are human</h1>', { status: ${status} });`)]) {
      const r = run({ claims: `retrofighters) ${yes} *) ${done}`, upload: 'exit 1', answer }, '--upload', 'apply');
      expect(r.pages, answer).toHaveLength(1);
      expect(uploads(r.ops)).toEqual([]);
      expect(r.ops.at(-1)).toBe('stock:blocked retrofighters id1 the store asked for a human check');
      rmSync(home, { recursive: true });
    }
  });

  it('takes no "not found" for gone that another site gives', () => {
    const r = run({ claims: `retrofighters) ${yes} *) ${done}`, upload: 'exit 1', answer: "return Object.defineProperty(new Response('', { status: 404 }), 'url', { value: 'https://example.com/404' });" }, '--upload', 'apply');
    expect(r.out).toMatch(/retrofighters: .*gone 0, failed \d+/);
    expect(uploads(r.ops)).toEqual([]);
  });

  it('counts one refused page once, however many of its colours are ours', () => {
    const pages = JSON.parse(readFileSync(new URL('../../../tools/stock-check/gaming-pages.json', import.meta.url), 'utf8')) as Record<string, { url: string }>;
    const stone = Object.entries(gaming.products).filter(([, p]) => p.retailer === 'stoneagegamer').map(([key]) => pages[key]!.url);
    const shared = stone.find((url, i) => stone[i + 1] === url && stone[i + 2] === url)!;
    expect(shared).toBeTruthy();
    const r = run({ claims: `stoneagegamer) ${yes} *) ${done}`, upload: `echo '{"done":true,"why":null}'`, answer: `if (/stoneage/.test(url)) return new Response('', { status: url === ${JSON.stringify(shared)} ? 403 : 404 });` }, '--upload', 'apply');
    expect(r.ops.filter((l) => l.startsWith('stock:blocked') || l.includes('--blocked'))).toEqual([]);
    expect(new Set(r.pages).size).toBe(new Set(stone).size);
  });

  it('reads "410 gone" as gone at Gaming’s stores alone: elsewhere it says nothing, as ever', () => {
    const r = run({ claims: `pgatss) ${yes} *) ${done}`, upload: 'exit 1', answer: "return new Response('', { status: 410 });" }, '--upload', 'apply');
    expect(r.out).toMatch(/gone 0, failed \d+/);
    expect(uploads(r.ops)).toEqual([]);
  });

  it('stops well before its claim runs out, asleep or not, and uploads what it has', () => {
    // Each page takes the store 5 minutes: 2.5 hours is 30 pages.
    const r = run({ claims: `apple) ${yes} *) ${done}`, upload: `echo '{"done":true,"why":null}'`, minutesAPage: 5 }, '--upload', 'apply');
    expect(r.pages.length).toBeGreaterThan(25);
    expect(r.pages.length).toBeLessThanOrEqual(31);
    expect(r.out).toContain('LOOK AT apple: its claim is running out');
    expect(uploads(r.ops)).toHaveLength(1);
    rmSync(home, { recursive: true });
    // Asleep for 4 hours after the first page: not one more.
    const slept = run({ claims: `apple) ${yes} *) ${done}`, upload: 'exit 1', minutesAPage: 240 }, '--upload', 'apply');
    expect(slept.pages).toHaveLength(1);
    rmSync(home, { recursive: true });
    const browser = run({ claims: `nordstrom) ${yes} *) ${done}`, upload: 'exit 1', minutesAPage: 240, page: 'https://www.nordstrom.com/s/1' }, '--upload', 'apply');
    expect(browser.pages).toHaveLength(1);
    rmSync(home, { recursive: true });
    // Asleep while it waited for the claim: not even the first.
    const asking = run({ claims: `apple) touch "$HOME/slept"; ${yes} *) ${done}`, upload: 'exit 1', asleep: 240 }, '--upload', 'apply');
    expect(asking).toMatchObject({ code: 1, pages: [] });
    expect(asking.ops.at(-1)).toBe('stock:release apple id1');
  });

  it('sends one ops command at a time: the API takes no two', () => {
    const r = run({ claims: `apple|target) ${yes} *) ${done}`, upload: `mkdir "$HOME/one" || touch "$HOME/two"; sleep 0.2; rmdir "$HOME/one"; echo '{"done":true,"why":null}'` }, '--upload', 'apply');
    expect(r.ops.length).toBeGreaterThan(8);
    expect(existsSync(join(home, 'two'))).toBe(false);
  });

  it('sends a failed upload again, and is not done when it never goes through', () => {
    const lost = run({ claims: `apple) ${yes} *) ${done}`, upload: `[ -e "$HOME/tried" ] || { touch "$HOME/tried"; exit 1; }; echo summary; echo '{"done":true,"why":null}'` }, '--upload', 'apply');
    expect(lost.code).toBe(0);
    expect(new Set(uploads(lost.ops)).size).toBe(1);
    expect(uploads(lost.ops)).toHaveLength(2);
    rmSync(home, { recursive: true });
    const never = run({ claims: `apple) ${yes} *) ${done}`, upload: 'exit 1' }, '--upload', 'apply');
    expect(never.code).toBe(1);
    expect(uploads(never.ops)).toHaveLength(3);
  });

  it('is not a finished day when the API says no store was read', () => {
    const r = run({ claims: `apple) ${yes} *) ${busy}`, upload: `echo '{"done":false,"why":"it would take 12 products out"}'` }, '--upload', 'apply');
    expect(r.code).toBe(1);
    expect(r.out).toContain('it would take 12 products out');
  });

  it('gives the claim back after a dry run', () => {
    const r = run(`apple) ${yes} *) ${done}`, '--upload', 'dry');
    expect(r.code).toBe(0);
    expect(r.ops.slice(-2)).toEqual([expect.stringMatching(/^stock:upload apple id1 .*--dry-run$/), 'stock:release apple id1']);
  });
});
