import { describe, expect, it } from 'vitest';
import { FeedError } from '../src/pricing/feed';
import { parseSkuFeed } from '../src/pricing/skuFeed';

const keysBySku = new Map<string, string[]>([
  ['115521', ['creed-aventus-edp-100']],
  ['115634', ['dior-sauvage-edp-60']],
  ['200001', ['cheap-mini-5']],
]);
const opts = { keysBySku, source: 'fn', asOf: new Date('2026-12-12T00:00:00Z') };

describe('SKU-keyed supplier feed', () => {
  it('applies the retail rule: higher of retail and price, capped at 3x the price; cost from the dealer column', () => {
    const rows = parseSkuFeed(
      [
        'SKU,Retail Price,Our Price,Dealer Price,Qty',
        '115521,"$495.00",$389.99,$300,4',
        '115634,,$74,,0',
        '200001,99.00,12.5,,yes',
        '999999,10,5,,3', // not ours: ignored
      ].join('\n'),
      opts,
    );
    expect(rows).toEqual([
      { productKey: 'creed-aventus-edp-100', retailCents: 49500n, costCents: 30000n, inStock: true, source: 'fn', asOf: opts.asOf },
      { productKey: 'dior-sauvage-edp-60', retailCents: 7400n, costCents: 7400n, inStock: false, source: 'fn', asOf: opts.asOf },
      { productKey: 'cheap-mini-5', retailCents: 3750n, costCents: 1250n, inStock: true, source: 'fn', asOf: opts.asOf },
    ]);
  });

  it('reads tab-separated files and cents columns; skips a row with no price', () => {
    const rows = parseSkuFeed('item_number\tprice_cents\tmsrp_cents\n115521\t38999\t49500\n115634\t\t9000', opts);
    expect(rows).toEqual([{ productKey: 'creed-aventus-edp-100', retailCents: 49500n, costCents: 38999n, inStock: null, source: 'fn', asOf: opts.asOf }]);
  });

  it('refuses a file without a SKU or price column, or with a bad amount', () => {
    expect(() => parseSkuFeed('name,price\nx,1', opts)).toThrow(FeedError);
    expect(() => parseSkuFeed('sku,name\n115521,x', opts)).toThrow(/price column/);
    expect(() => parseSkuFeed('sku,price\n115521,abc', opts)).toThrow(/115521/);
  });
});
