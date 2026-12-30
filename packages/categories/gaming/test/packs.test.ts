import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BANDS, buildPack, sellingPrice, dropMostDrawn, solve, consoleItem, heldReason, LEVELS, leftOut, readRows, TABLETOP_MAX, asItem, type Pack, type ShipModel } from '../../../../tools/catalog/gaming-packs';

const HEAD = 'key,store,name,brand,type,platform,upc_or_model,url,condition,regular_price_usd,current_price_usd,stock_text_seen,shipping_usd,sold_by,checked_utc,video';
const line = (key: string, price: number, o: Partial<Record<'store' | 'type' | 'condition' | 'stock' | 'soldBy' | 'video' | 'name', string>> = {}) =>
  [key, o.store ?? 'stoneagegamer', o.name ?? `Made-up item ${key}`, 'Brand', o.type ?? 'Accessory', '', `M-${key}`, `https://example.com/${key}`, o.condition ?? 'New',
    price.toFixed(2), price.toFixed(2), o.stock ?? 'In stock', price < 59 ? '5.99' : '0', o.soldBy ?? 'Stone Age Gamer', '2026-12-30T05:00:00Z', o.video ?? 'yes'].join(',');

// A made-up pool shaped like the targets: cheap items for $10, a middle for $25, step-ups for $75, plenty of tabletop.
const prices = [
  ...Array.from({ length: 34 }, (_, i) => 4 + (i % 4) + 0.99),
  ...Array.from({ length: 45 }, (_, i) => 8 + (i % 8) + 0.99),
  ...Array.from({ length: 40 }, (_, i) => 16 + (i % 25) + 0.99),
  ...Array.from({ length: 45 }, (_, i) => 45 + i * 2 + 0.99),
  ...Array.from({ length: 25 }, (_, i) => 120 + i * 5 + 0.99),
];
const csv = [
  HEAD,
  ...prices.map((p, i) => line(`g-test-${i}`, p, i % 3 === 0 ? { type: 'Tabletop', video: 'no', store: 'miniaturemarket' } : {})),
  line('g-test-character', 9.99, { name: 'Mario mouse pad' }),
  line('g-test-hand', 9.99, { store: 'microcenter' }),
  line('g-test-antonline', 9.99, { store: 'antonline' }),
  line('g-test-nintendo', 9.99, { store: 'nintendo' }),
  line('g-test-console', 449.99, { type: 'Console' }),
  line('g-test-used', 9.99, { condition: 'Pre-Owned' }),
  line('g-test-gone', 9.99, { stock: 'Sold out' }),
  line('g-test-market', 9.99, { soldBy: 'Marketplace seller' }),
].join('\n');

const rows = readRows(csv).map((r) => (r.key === 'g-test-character' ? { ...r, character: true } : r));
const packs = (JSON.parse(readFileSync(new URL('../data/catalog.json', import.meta.url), 'utf8')) as { packs: Pack[] }).packs;
const console_ = consoleItem({ name: 'Made-up Console', store: 'stoneagegamer', priceCents: 33999, shippingCents: 0 });
const ship: ShipModel = { postage: 500, bulkDiscount: 0, tax: 0.075, shipFee: 999 };
const eligible = rows.filter((r) => !leftOut(r)).map(asItem);

describe('gaming pack builder', () => {
  it('reads the helper format and leaves out what the default packs may not carry', () => {
    const reasons = Object.fromEntries(rows.filter((r) => leftOut(r) && !/^g-test-\d+$/.test(r.key)).map((r) => [r.key, leftOut(r)]));
    expect(reasons).toEqual({
      'g-test-character': 'character item',
      'g-test-hand': 'store checked by hand only',
      'g-test-antonline': 'store barred in every mode',
      'g-test-nintendo': 'Nintendo Store item',
      'g-test-console': 'console (the console is a named input)',
      'g-test-used': 'not New',
      'g-test-gone': 'not in stock',
      'g-test-market': 'not sold by the store itself',
    });
    // Nothing in the helper list names a second source, so items over $100 wait for one.
    const over = rows.filter((r) => /^g-test-\d+$/.test(r.key) && leftOut(r));
    expect(over.every((r) => leftOut(r) === 'over $100 without an in-stock second source' && r.regular! > 10000)).toBe(true);
    expect(eligible).toHaveLength(prices.filter((p) => p <= 100).length);
    expect(eligible[1]).toMatchObject({ value: 600, cost: 599, shipping: 599, video: true });
  });

  it('own-stock mode lets hand-checked stores in, but never characters, the Nintendo Store or stores that bar resale', () => {
    const owned = Object.fromEntries(rows.filter((r) => !/^g-test-\d+$/.test(r.key)).map((r) => [r.key, leftOut(r, { ownStock: true })]));
    expect(owned['g-test-hand']).toBeNull();
    expect(owned['g-test-character']).toBe('character item');
    expect(owned['g-test-nintendo']).toBe('Nintendo Store item');
    expect(owned['g-test-antonline']).toBe('store barred in every mode');
    const held = { ...rows.find((r) => r.key === 'g-test-hand')!, store: 'gamestop', held: 'store checked by hand only' };
    expect(leftOut(held)).toBe('store checked by hand only');
    expect(leftOut(held, { ownStock: true })).toBeNull();
    expect(leftOut({ ...held, store: 'razer' }, { ownStock: true })).toBe('store barred in every mode');
    const eightBitDo = { ...rows.find((r) => r.key === 'g-test-1')!, store: '8bitdo' };
    expect(leftOut(eightBitDo)).toBe('store checked by hand only');
    expect(leftOut(eightBitDo, { ownStock: true })).toBeNull();
    const manual = 'needs_manual_or_feed_check: the store answered with a 429 (last read 2026-12-30T05:00:00Z)';
    expect(heldReason(manual)).toBe('store checked by hand only');
    expect(heldReason(`sold in several editions; ${manual}`)).toBe('left out in the CSV (see its exclusion column)');
    expect(heldReason(`on sale: regular price not verified on the page; ${manual}`)).toBe('left out in the CSV (see its exclusion column)');
  });

  it('keeps sale items out in both modes and values them at the selling price, never the regular one', () => {
    const sale = readRows('key,in_catalog,retailer_id,name,type,condition,regular_price_usd,current_price_usd,stock,on_sale\ng-test-sale,no,stoneagegamer,Made-up pad,Accessory,New,69.99,48.99,InStock,yes')[0]!;
    expect(sale.onSale).toBe(true);
    expect(leftOut(sale)).toBe('on sale (the owner has not agreed to sale items)');
    expect(leftOut(sale, { ownStock: true })).toBe('on sale (the owner has not agreed to sale items)');
    expect(asItem(sale).value).toBe(4900);
  });

  it('takes store names as product lists write them, counts "Usually ships" as in stock, and refuses an unknown store', () => {
    const named = (store: string, stock = 'In stock') => readRows([HEAD, line('g-x', 9.99, { store, stock })].join('\n'))[0]!;
    expect(named('HORI USA').store).toBe('hori');
    expect(named('Miniature Market').store).toBe('miniaturemarket');
    expect(named('Ultra PRO').store).toBe('ultrapro');
    expect(named('eStarland').store).toBe('estarland');
    expect(named('Stone Age Gamer', 'Usually ships in 1-2 business days')).toMatchObject({ store: 'stoneagegamer' });
    expect(leftOut(named('Stone Age Gamer', 'Usually ships in 1-2 business days'))).toBeNull();
    expect(() => named('Some Other Shop')).toThrow('Unknown store "Some Other Shop" on g-x');
  });

  it('solves every pack at the fixed console odds, with Classic held to the tabletop cap', () => {
    for (const pack of packs) {
      const built = buildPack(pack, eligible, console_, ship);
      for (const level of LEVELS) {
        const s = built.levels[level];
        expect(s.ok, `${pack.slug} ${level}`).toBe(true);
        if (!s.ok) continue;
        expect(Math.round(s.consoleOneIn)).toBe(pack.chaseOneIn[level]);
        if (level === 'classic') expect(s.tabletop).toBeLessThanOrEqual(TABLETOP_MAX);
      }
    }
  });

  it('keeps the tabletop method whose Classic top item is least common, never above the old method and always under the cap', () => {
    for (const pack of packs) {
      const built = buildPack(pack, eligible, console_, ship);
      const c = built.levels.classic;
      expect(c.ok, pack.slug).toBe(true);
      if (!c.ok) continue;
      expect(c.tabletop).toBeLessThanOrEqual(TABLETOP_MAX);
      const [lo, hi] = BANDS[pack.pool]!;
      const band = eligible.filter((x) => x.value >= lo * 100 && x.value <= hi * 100);
      const old = solve(pack, dropMostDrawn(pack, band, console_, ship), 'classic', ship);
      if (old.ok && old.tabletop <= TABLETOP_MAX) expect(c.top.s).toBeLessThanOrEqual(old.top.s);
    }
  });

  it('prices shipping both ways: cheap prizes cost more shipped singly than from stock', () => {
    const s = buildPack(packs[0]!, eligible, console_, ship).levels.classic;
    expect(s.ok).toBe(true);
    if (!s.ok) return;
    expect(s.margin.shippedBulk).toBeGreaterThan(s.margin.shippedSingle);
    const dearer = buildPack(packs[0]!, eligible, console_, { ...ship, postage: 900 }).levels.classic;
    if (dearer.ok) {
      expect(dearer.margin.shippedBulk).toBeLessThan(s.margin.shippedBulk);
      expect(dearer.margin.soldBack).toBeCloseTo(s.margin.soldBack, 10);
    }
  });
});

describe('prices in the real catalog list', () => {
  const rows = readRows(readFileSync(new URL('../../../../docs/designs/gaming-prices.csv', import.meta.url), 'utf8')).filter((r) => r.held === null);
  const csvCurrent = new Map(rows.map((r) => [r.key, r.current]));

  it('marks every catalog row selling below its regular price as on sale', () => {
    expect(rows.filter((r) => r.current !== null && r.regular !== null && r.current < r.regular && !r.onSale).map((r) => r.key)).toEqual([]);
  });

  it('never values an item more than $1 above what its store charges', () => {
    expect(rows.filter((r) => r.current === null || asItem(r).value > r.current + 100).map((r) => r.key)).toEqual([]);
    const products = (JSON.parse(readFileSync(new URL('../data/catalog.json', import.meta.url), 'utf8')) as { products: Record<string, { valueCents: number }> }).products;
    const over = Object.entries(products).filter(([key, p]) => csvCurrent.get(key) != null && p.valueCents > csvCurrent.get(key)! + 100).map(([key]) => key);
    expect(over).toEqual([]);
  });

  it('values a marked-down row at its selling price, not the struck one', () => {
    const r = { ...rows[0]!, regular: 11299, current: 1299, onSale: false };
    expect(sellingPrice(r)).toBe(1299);
    expect(asItem(r).value).toBe(1300);
  });
});
