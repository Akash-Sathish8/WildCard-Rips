// The daily store check's readers and feed (tools/stock-check/lib.mjs). The pages here are cut down
// from real ones saved on 2026-12-19; the feed it writes must be one `ops reprice` takes.
import { describe, expect, it } from 'vitest';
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
  type Reading,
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

describe('the feed', () => {
  const products: Product[] = [
    { key: 'a', retailer: 'lego', valueCents: 1000 },
    { key: 'b', retailer: 'lego', valueCents: 2000 },
    { key: 'c', retailer: 'lego', valueCents: 3000 },
    { key: 'mac', retailer: 'apple', valueCents: 99900 },
  ];
  const ok = (regularCents: number, inStock: boolean | null = true, currentCents = regularCents): Read => ({ status: 'ok', regularCents, currentCents, inStock });
  const today = new Date('2026-12-20T23:00:00Z');

  it("writes today's readings, keeps fixed stores as they are, and is a feed ops reprice takes", () => {
    const { rows, stores, changes } = buildFeed({ products, reads: { a: ok(1100, true, 900), b: ok(2000, false), c: ok(3000) }, state: {}, today, fixed: ['apple'] });
    expect(rows).toEqual([
      { key: 'a', retailCents: 1100, costCents: 900, inStock: true, source: 'store-check:lego', asOf: '2026-12-20' },
      { key: 'b', retailCents: 2000, costCents: 2000, inStock: false, source: 'store-check:lego', asOf: '2026-12-20' },
      { key: 'c', retailCents: 3000, costCents: 3000, inStock: true, source: 'store-check:lego', asOf: '2026-12-20' },
      { key: 'mac', retailCents: 99900, costCents: 99900, inStock: true, source: 'store-check:apple', asOf: '2026-12-20' },
    ]);
    expect(stores.lego).toMatchObject({ products: 3, read: 3, soldOut: 1, trusted: true, stockTrusted: true });
    expect(changes).toMatchObject({ soldOut: ['b'], prices: [{ key: 'a', from: 1000, to: 1100 }] });

    const parsed = parseFeedCsv(feedCsv(rows));
    expect(parsed.map((r) => [r.productKey, r.retailCents, r.costCents, r.inStock])).toEqual([
      ['a', 1100n, 900n, true],
      ['b', 2000n, 2000n, false],
      ['c', 3000n, 3000n, true],
      ['mac', 99900n, 99900n, true],
    ]);
  });

  it('values a sale-priced product at what it sells for, and marks a sale starting or ending', () => {
    const golf: Product[] = ['driver', 'watch', 'bag', 'new'].map((key) => ({ key, retailer: 'pgatss', valueCents: 60000, salePriced: true }));
    const was = (regularCents: number, currentCents: number): Reading => ({ regularCents, currentCents, inStock: true, readAt: '2026-12-19T23:00:00Z' });
    const state = { driver: was(62000, 62000), watch: was(30000, 9999), bag: was(18000, 18000) };
    const { rows, changes } = buildFeed({ products: golf, reads: { driver: ok(62000, true, 29998), watch: ok(30000), bag: ok(180000, true, 179999), new: ok(60000, true, 40000) }, state, today });
    expect(rows.map((r) => [r.key, r.retailCents, r.costCents, r.saleMove])).toEqual([
      ['driver', 29998, 29998, true],
      ['watch', 30000, 30000, true],
      // The regular price itself jumped tenfold: a misread, left for the reprice to hold.
      ['bag', 179999, 179999, undefined],
      ['new', 40000, 40000, undefined],
    ]);
    expect(changes.prices.map((c) => [c.key, c.from, c.to])).toEqual([['driver', 62000, 29998], ['watch', 9999, 30000], ['bag', 18000, 179999], ['new', 60000, 40000]]);
    expect(parseFeedCsv(feedCsv(rows)).map((r) => r.saleMove)).toEqual([true, true, undefined, undefined]);
    // A price under a quarter of the regular one isn't believed as a sale.
    expect(buildFeed({ products: golf.slice(0, 1), reads: { driver: ok(62000, true, 999) }, state, today }).rows[0]!.saleMove).toBeUndefined();
  });

  it('reads an iPhone unlocked, not at a carrier price', () => {
    const page = (skus: Array<[string, number]>) => [ld(skus.map(([sku, price]) => ({ '@type': 'Offer', priceCurrency: 'USD', price, sku })))];
    expect(readApple(page([['MG494LL/A+tmobile', 899], ['MG494LL/A+unlocked', 929], ['MG494LL/A+att', 899]]), 'MG494LL/A')).toEqual({ status: 'ok', regularCents: 92900, currentCents: 92900, inStock: true });
    expect(readApple(page([['MG494LL/A+tmobile', 899]]), 'MG494LL/A').status).toBe('error');
  });

  it('reads the Apple products it can and keeps the others, judging the store by those it asked for', () => {
    const apple: Product[] = [{ key: 'imac', retailer: 'apple', valueCents: 149900, fixed: true }, { key: 'ipad', retailer: 'apple', valueCents: 44900 }];
    const read = buildFeed({ products: apple, reads: { ipad: ok(49900, true) }, state: {}, today });
    expect(read.rows.map((r) => [r.key, r.retailCents, r.inStock])).toEqual([['imac', 149900, true], ['ipad', 49900, true]]);
    expect(read.stores.apple).toMatchObject({ products: 2, fixed: 1, read: 1, trusted: true });
    // The unread one is dated today every day: under its own source, it can't hide a store that stopped answering.
    expect(read.rows.map((r) => r.source)).toEqual(['store-check:apple-fixed', 'store-check:apple']);
    expect(read.changes.prices).toEqual([{ key: 'ipad', from: 44900, to: 49900 }]);
    // Apple unreadable: the store is said to be, and both keep their value.
    const blocked = buildFeed({ products: apple, reads: { ipad: { status: 'error', why: 'HTTP 503' } }, state: {}, today });
    expect(blocked.stores.apple).toMatchObject({ failed: 1, trusted: false });
    expect(blocked.rows.map((r) => r.retailCents)).toEqual([149900, 44900]);
  });

  it('carries a product its store left out for 3 days, then leaves it out', () => {
    const many = Array.from({ length: 10 }, (_, i): Product => ({ key: `p${i}`, retailer: 'lego', valueCents: 1000 }));
    const state: Record<string, Reading> = {
      p0: { regularCents: 1200, currentCents: 1200, inStock: false, readAt: '2026-12-18T23:00:00Z' },
      p1: { regularCents: 2000, currentCents: 2000, inStock: true, readAt: '2026-12-16T22:00:00Z' },
    };
    const reads = Object.fromEntries(many.slice(2).map((p) => [p.key, ok(1000)]));
    const { rows, changes } = buildFeed({ products: many, reads: { ...reads, p0: { status: 'error', why: 'timeout' } }, state, today });
    // Read 8 of 10: the store is trusted, so p0 (2 days old) stays with its old date, p1 (4 days) goes.
    expect(rows.find((r) => r.key === 'p0')).toMatchObject({ retailCents: 1200, inStock: false, asOf: '2026-12-18' });
    expect(rows.find((r) => r.key === 'p1')).toBeUndefined();
    expect(rows.find((r) => r.key === 'p2')).toMatchObject({ asOf: '2026-12-20' });
    expect(changes.dropped).toEqual(['p1']);
  });

  it("keeps every reading of a store it couldn't read, however old, dated when it was read", () => {
    const state: Record<string, Reading> = {
      a: { regularCents: 1200, currentCents: 1200, inStock: false, readAt: '2026-12-18T23:00:00Z' },
      b: { regularCents: 2000, currentCents: 2000, inStock: true, readAt: '2026-12-10T22:00:00Z' },
    };
    const { rows, changes } = buildFeed({ products: products.slice(0, 3), reads: { c: ok(3000), a: { status: 'error', why: 'blocked' } }, state, today });
    // Only 1 of 3 read: below the 70% bar, so the store keeps its readings (c from its catalog value).
    expect(rows.map((r) => [r.key, r.retailCents, r.inStock, r.asOf])).toEqual([
      ['a', 1200, false, '2026-12-18'],
      ['b', 2000, true, '2026-12-10'],
      ['c', 3000, null, '2026-12-20'],
    ]);
    expect(changes.dropped).toEqual([]);
  });

  it('a store read too little keeps yesterday; one with too many sold out keeps yesterday’s stock', () => {
    const many = Array.from({ length: 10 }, (_, i): Product => ({ key: `p${i}`, retailer: 'ulta', valueCents: 1000 }));
    const state = Object.fromEntries(many.map((p) => [p.key, { regularCents: 1000, currentCents: 1000, inStock: true, readAt: '2026-12-19T23:00:00Z' }]));
    // 6 of 10 read: below 70%.
    const few = buildFeed({ products: many, reads: Object.fromEntries(many.slice(0, 6).map((p) => [p.key, ok(1500, false)])), state, today });
    expect(few.stores.ulta!.trusted).toBe(false);
    expect(few.rows.every((r) => r.retailCents === 1000 && r.inStock === true)).toBe(true);
    // All read, half sold out: prices taken, stock not believed.
    const sold = buildFeed({ products: many, reads: Object.fromEntries(many.map((p, i) => [p.key, ok(1100, i % 2 === 0)])), state, today });
    expect(sold.stores.ulta).toMatchObject({ trusted: true, stockTrusted: false });
    expect(sold.rows.every((r) => r.retailCents === 1100 && r.inStock === true)).toBe(true);
    expect(sold.changes.soldOut).toEqual([]);
    // Another day of usable prices alone still doesn't confirm stock.
    const again = buildFeed({ products: many, reads: Object.fromEntries(many.map((p) => [p.key, ok(1200, false)])), state: sold.state, today: '2026-12-21T23:00:00Z' });
    expect(again.rows[0]).toMatchObject({ retailCents: 1200, inStock: true, asOf: '2026-12-19' });
    expect(again.state.p0!.readAt).toBe('2026-12-21T23:00:00.000Z');
  });

  it('notices an item coming back', () => {
    const state: Record<string, Reading> = { a: { regularCents: 1000, currentCents: 1000, inStock: false, readAt: '2026-12-19T23:00:00Z' } };
    const { changes } = buildFeed({ products: products.slice(0, 1), reads: { a: ok(1000) }, state, today });
    expect(changes.back).toEqual(['a']);
  });
});
