import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BANDS, buildPack, cents, sellingPrice, dropMostDrawn, evenSpread, margins, MODELED_DELIVERY, solve, spread, consoleItem, heldReason, LEVELS, leftOut, PACKS, published, readConsoles, readRows, staleKeys, TABLETOP_MAX, TOP_MAX, asItem, type Console, type Pack, type ShipModel } from '../../../../tools/catalog/gaming-packs';

const HEAD = 'key,store,name,brand,type,platform,upc_or_model,url,condition,regular_price_usd,current_price_usd,stock_text_seen,shipping_usd,sold_by,checked_utc,video';
const line = (key: string, price: number, o: Partial<Record<'store' | 'type' | 'condition' | 'stock' | 'soldBy' | 'video' | 'name', string>> = {}) =>
  [key, o.store ?? 'powera', o.name ?? `Made-up item ${key}`, 'Brand', o.type ?? 'Accessory', '', `M-${key}`, `https://example.com/${key}`, o.condition ?? 'New',
    price.toFixed(2), price.toFixed(2), o.stock ?? 'In stock', price < 59 ? '5.99' : '0', o.soldBy ?? 'PowerA', '2026-12-30T05:00:00Z', o.video ?? 'yes'].join(',');

// A made-up pool shaped like the targets: cheap items for $15, a middle for $25, dearer items, plenty of tabletop.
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
const made = (key: string, price: number, group: 'new' | 'retro'): Console => ({ key, name: `Made-up console ${key}`, store: 'estarland', sku: key, platform: 'Retro', price, group, confirmed: false });
const consoles = [made('g-c-1', 499.99, 'new'), made('g-c-2', 649.99, 'new'), made('g-c-3', 499.99, 'new'), ...[54.95, 67.95, 69.95, 71.95, 74.95, 94.95, 121.95, 159.95].map((p, i) => made(`g-r-${i}`, p, 'retro'))].map(consoleItem);
const packs = PACKS.map((p) => published(p, consoles));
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
      'g-test-console': 'console (consoles come from the console list)',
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

  it('keeps hand-checked stores out (only a console may come from one), and tells why a CSV row is out', () => {
    const held = { ...rows.find((r) => r.key === 'g-test-hand')!, store: 'gamestop', held: 'store checked by hand only' };
    expect(leftOut(held)).toBe('store checked by hand only');
    expect(leftOut({ ...rows.find((r) => r.key === 'g-test-1')!, store: '8bitdo' })).toBe('store checked by hand only');
    expect(consoleItem(made('g-mc-1', 499.99, 'new'))).toMatchObject({ key: 'g-mc-1', chase: 'new', value: 50000, cost: 49999 });
    const manual = 'needs_manual_or_feed_check: the store answered with a 429 (last read 2026-12-30T05:00:00Z)';
    expect(heldReason(manual)).toBe('store checked by hand only');
    expect(heldReason(`sold in several editions; ${manual}`)).toBe('left out in the CSV (see its exclusion column)');
    expect(heldReason(`on sale: regular price not verified on the page; ${manual}`)).toBe('left out in the CSV (see its exclusion column)');
  });

  it('counts limited availability as not in stock: a prize is bought after it is won', () => {
    const at = (stock: string) => leftOut(readRows([HEAD, line('g-x', 9.99, { stock })].join('\n'))[0]!);
    expect(at('LimitedAvailability')).toBe('not in stock');
    expect(at('In stock - limited availability')).toBe('not in stock');
    expect(at('InStock')).toBeNull();
  });

  it('finds everyday rows checked more than 7 days before now, consoles aside', () => {
    const now = new Date('2027-01-10T00:00:00Z');
    const items = readRows([HEAD, line('g-old', 9.99), line('g-new', 9.99)].join('\n')).map((r) => (r.key === 'g-new' ? { ...r, checked: '2027-01-05T00:00:00Z' } : r)).map(asItem);
    expect(staleKeys([...items, { ...items[0]!, key: 'g-none', row: { ...items[0]!.row!, checked: '' } }, ...consoles], now)).toEqual(['g-old', 'g-none']);
    expect(staleKeys(items, new Date('2027-01-06T00:00:00Z'))).toEqual([]);
  });

  it('reads the console list and refuses a bad row', () => {
    const one = { key: 'g-estarland-1', name: 'RetroN', store: 'estarland', sku: '1', platform: 'Retro', price: 54.95, group: 'retro', confirmed: false };
    expect(readConsoles(JSON.stringify([one]))).toEqual([one]);
    expect(() => readConsoles(JSON.stringify([{ ...one, group: 'old' }]))).toThrow('group must be new or retro');
    expect(() => readConsoles(JSON.stringify([{ ...one, store: 'some shop' }]))).toThrow('Unknown store');
    expect(() => readConsoles(JSON.stringify([one, one]))).toThrow('listed twice');
    expect(() => readConsoles(JSON.stringify([{ ...one, confirmed: 'no' }]))).toThrow('confirmed must be');
    const real = readConsoles(readFileSync(new URL('../../../../docs/designs/gaming-consoles.json', import.meta.url), 'utf8'));
    expect(real.map((c) => c.group).sort()).toEqual([...Array(3).fill('new'), ...Array(8).fill('retro')]);
    expect(real.every((c) => c.confirmed === false)).toBe(true);
  });

  it("publishes a group's odds only when the list has a console in it", () => {
    expect(Object.keys(published(PACKS[0]!, consoles.filter((c) => c.chase === 'new')).chaseOneIn)).toEqual(['new']);
    expect(Object.keys(published(PACKS[0]!, consoles).chaseOneIn)).toEqual(['new', 'retro']);
  });

  it('keeps sale items out and values them at the selling price, never the regular one', () => {
    const sale = readRows('key,in_catalog,retailer_id,name,type,condition,regular_price_usd,current_price_usd,stock,on_sale\ng-test-sale,no,stoneagegamer,Made-up pad,Accessory,New,69.99,48.99,InStock,yes')[0]!;
    expect(sale.onSale).toBe(true);
    expect(leftOut(sale)).toBe('on sale (the owner has not agreed to sale items)');
    expect(asItem(sale).value).toBe(4900);
  });

  it('takes store names as product lists write them, counts "Usually ships" as in stock, and refuses an unknown store', () => {
    const named = (store: string, stock = 'In stock') => readRows([HEAD, line('g-x', 9.99, { store, stock })].join('\n'))[0]!;
    expect(named('HORI USA').store).toBe('hori');
    expect(named('Miniature Market').store).toBe('miniaturemarket');
    expect(named('Ultra PRO').store).toBe('ultrapro');
    expect(named('eStarland').store).toBe('estarland');
    expect(named('Stone Age Gamer', 'Usually ships in 1-2 business days')).toMatchObject({ store: 'stoneagegamer' });
    expect(leftOut(named('PowerA', 'Usually ships in 1-2 business days'))).toBeNull();
    // Stone Age Gamer counts only its own stock flag (reader.test.ts).
    expect(leftOut(named('Stone Age Gamer', 'InStock'))).toBeNull();
    expect(() => named('Some Other Shop')).toThrow('Unknown store "Some Other Shop" on g-x');
  });

  it('solves every pack with each console group at exactly its own odds, every level held to the tabletop cap, and Wild off on $15', () => {
    for (const pack of packs) {
      const built = buildPack(pack, eligible, consoles, ship);
      for (const level of LEVELS) {
        const s = built.levels[level];
        if (level === 'wild' && pack.offerWild === false) {
          expect(s).toEqual({ ok: false, reason: 'not offered' });
          continue;
        }
        expect(s.ok, `${pack.slug} ${level}`).toBe(true);
        if (!s.ok) continue;
        for (const g of ['new', 'retro'] as const) expect(s.consoleOneIn[g]!, `${pack.slug} ${level} ${g}`).toBeCloseTo(pack.chaseOneIn[g]![level], 6);
        expect(s.tabletop, `${pack.slug} ${level}`).toBeLessThanOrEqual(TABLETOP_MAX);
      }
    }
  });

  it('keeps the better tabletop method: the top item no more common than under the old method or the 3% target, and past the target no fewer products', () => {
    for (const pack of packs) {
      const built = buildPack(pack, eligible, consoles, ship);
      const c = built.levels.classic;
      expect(c.ok, pack.slug).toBe(true);
      if (!c.ok) continue;
      expect(c.tabletop).toBeLessThanOrEqual(TABLETOP_MAX);
      const [lo, hi] = BANDS[pack.pool]!;
      const band = eligible.filter((x) => x.value >= lo * 100 && x.value <= hi * 100);
      const old = solve(pack, dropMostDrawn(pack, band, consoles, ship), 'classic', ship);
      if (old.ok && old.tabletop <= TABLETOP_MAX) {
        expect(c.top.s).toBeLessThanOrEqual(Math.max(old.top.s, TOP_MAX));
        if (old.top.s <= TOP_MAX) expect(built.items.length).toBeGreaterThanOrEqual(dropMostDrawn(pack, band, consoles, ship).length);
      }
    }
  });

  it('prices shipping both ways: cheap prizes cost more shipped singly than from stock', () => {
    const s = buildPack(packs[1]!, eligible, consoles, ship).levels.classic;
    expect(s.ok).toBe(true);
    if (!s.ok) return;
    expect(s.margin.shippedBulk).toBeGreaterThan(s.margin.shippedSingle);
    const dearer = buildPack(packs[1]!, eligible, consoles, { ...ship, postage: 900 }).levels.classic;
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

describe('modeled delivery and the tabletop trim score', () => {
  const at = (shipping: string) => {
    const cells = line('g-ship', 9.99).split(',');
    cells[12] = shipping;
    return asItem(readRows([HEAD, cells.join(',')].join('\n'))[0]!);
  };

  it("models delivery where the store's rate is blank, never as free, and keeps a stated rate, free included", () => {
    expect(at('').shipping).toBe(MODELED_DELIVERY.item);
    expect(MODELED_DELIVERY.item).toBeGreaterThan(0);
    expect(at('0').shipping).toBe(0);
    expect(at('4.50').shipping).toBe(450);
    expect(consoleItem(made('g-c-ship', 499.99, 'new')).shipping).toBe(MODELED_DELIVERY.console);
    const shipped = (x: ReturnType<typeof at>) => margins(1500, [x], [1], ship).shippedSingle;
    expect(shipped(at(''))).toBeLessThan(shipped(at('0')));
    expect(margins(1500, [at('')], [1], ship).soldBack).toBeCloseTo(margins(1500, [at('0')], [1], ship).soldBack, 12);
  });

  it('once the top item is under 3%, keeps more products rather than the rarest top item', () => {
    // A made-up $25 pack without consoles where the rarest top item (30 tabletop products) and the
    // most products with the top item under 3% (31) differ.
    const pack: Pack = { slug: 't', name: 'T', tier: 'core', price: 25, pool: 'g25', ev: 84, classicShape: 'standard', chaseOneIn: {} };
    const made = (k: string, v: number, video: boolean) =>
      [k, 'powera', `Made-up ${k}`, 'B', 'Accessory', '', k, `https://example.com/${k}`, 'New', v.toFixed(2), v.toFixed(2), 'In stock', '5.99', 'PowerA', '2026-12-30T05:00:00Z', video ? 'yes' : 'no'].join(',');
    const items = readRows([HEAD, ...Array.from({ length: 50 }, (_, i) => made(`g-v-${i}`, 16 + ((i * 7) % 12) + 0.99, true)), ...Array.from({ length: 60 }, (_, i) => made(`g-t-${i}`, 14 + ((i * 11) % 16) + 0.99, false))].join('\n')).map(asItem);
    const video = items.filter((x) => x.video);
    const table = items.filter((x) => !x.video).sort((a, b) => a.value - b.value || a.key.localeCompare(b.key));
    const capped = Array.from({ length: table.length }, (_, n) => ({ n, s: solve(pack, [...video, ...spread(table, n)], 'classic', ship) })).filter(({ s }) => s.ok && s.tabletop <= TABLETOP_MAX);
    const top = (c: (typeof capped)[number]) => (c.s.ok ? c.s.top.s : Infinity);
    const under = capped.filter((c) => top(c) <= TOP_MAX);
    const rarest = [...capped].sort((a, b) => top(a) - top(b))[0]!;
    const most = under.at(-1)!;
    expect(under.length).toBeGreaterThan(1);
    expect(rarest.n).toBeLessThan(most.n);
    const chosen = evenSpread(pack, items, [], ship);
    expect(chosen.filter((x) => !x.video)).toHaveLength(most.n);
    const s = solve(pack, chosen, 'classic', ship);
    expect(s.ok && s.top.s <= TOP_MAX && s.tabletop <= TABLETOP_MAX).toBe(true);
  });

  it('reads a blank price as none and refuses one that is not a number', () => {
    expect([cents(''), cents(undefined), cents('$1,299.99'), cents('0')]).toEqual([null, null, 129999, 0]);
    expect(() => cents('see store')).toThrow('not a price');
  });
});

