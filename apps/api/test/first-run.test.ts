// The first runs on data an earlier version left: every catalog pack, Joker included, with product_prices rows that
// have no price date and no regular price.
import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { eq, inArray, sql } from 'drizzle-orm';
import { schema } from '@rip/db';
import { createTestDb, truncateAll } from '@rip/db/testing';
import { ceilToDollar, ensureSystemAccounts, repriceAndRebalance, type Alert, type CoreContext } from '@rip/core';
import type { Env } from '../src/env';
import { loadCatalogs } from '../src/catalog';
import { makeOps } from '../src/ops/commands';
import { buildRegistry } from '../src/registry';
import { stockCatalogPacks } from '../src/stock';
import definition from '../src/store-check.json' with { type: 'json' };

// Gold follows its spot price here as in production, at a fixed one.
vi.stubGlobal('fetch', async (url: string) => new Response(JSON.stringify({ price: url.endsWith('XAU') ? 4000 : 60, updatedAt: '2026-12-30T00:00:00Z' })));
const handle = createTestDb();
const T0 = new Date('2026-12-30T23:05:00Z');
const clock = { now: T0 };
const alerts: Alert[] = [];
const ctx: CoreContext = { db: handle.db, registry: buildRegistry({}), seedKey: randomBytes(32), alerts: { send: (a) => void alerts.push(a) }, now: () => clock.now };
const actor = { type: 'system', name: 'test' } as const;
const out: string[] = [];
let csv = '';
const ops = makeOps({ NODE_ENV: 'production' } as Env, ctx, { out: (...p) => void out.push(p.join(' ')), err: () => {} }, 'admin@rip.local', undefined, { readTextFile: async () => csv });
const run = async (command: string, ...args: string[]) => {
  out.length = 0;
  await ops[command]!(args);
  return out.join('\n');
};

interface Product { key: string; category: string; store?: string; sku?: string; cents: bigint }
let products: Product[] = [];
const pools = () => handle.db.execute<Record<string, unknown>>(sql`
  SELECT e.id, p.slug, p.status AS pack, i.product_key, e.status, e.removed_reason, e.weight, e.weight_steady, e.weight_wild, i.fmv_cents::text, i.oracle_fmv_cents::text, i.fmv_override_cents::text
  FROM pool_entries e JOIN items i ON i.id = e.item_id JOIN packs p ON p.id = e.pack_id ORDER BY e.id`);

beforeAll(async () => {
  await truncateAll();
  await ensureSystemAccounts(handle.db);
  await handle.db.insert(schema.users).values({ email: 'admin@rip.local', role: 'admin', displayName: 'Admin' });
  await stockCatalogPacks(ctx, actor, { joker: 'local-preview', hidePlaceholderCredit: false, log: () => {} });
  const all = new Map<string, Product>();
  for (const c of await loadCatalogs(ctx.registry)) for (const p of Object.values(c.pools).flat()) {
    const a = p.unitAttributes(0) as { retailer?: string; retailerSku?: string };
    all.set(p.key, { key: p.key, category: c.categoryId, store: a.retailer, sku: a.retailerSku, cents: p.valueCents });
  }
  products = [...all.values()];
}, 120_000);
afterAll(async () => {
  vi.unstubAllGlobals();
  await handle.close();
});

describe('the first runs on what an earlier version left', () => {
  it('with no new prices, changes no entry, price or odds in any of the 39 packs', async () => {
    // Without a stored price a re-solve only follows gold: what it does then is the measure.
    await repriceAndRebalance(ctx, actor, { feed: null });
    const before = await pools();
    expect(new Set(before.map((e) => e.slug)).size).toBe(39);
    expect(before.filter((e) => e.fmv_override_cents).length).toBeGreaterThan(30);
    await handle.db.insert(schema.productPrices).values(products.map((p) => ({ productKey: p.key, retailCents: p.cents, inStock: true, source: p.store ? `store-check:${p.store}` : 'fragrancenet', asOf: new Date('2026-12-29') })));
    alerts.length = 0;
    const report = await repriceAndRebalance(ctx, actor, { feed: null });
    expect([report.held, alerts]).toEqual([[], []]);
    expect((await pools()).filter((e, i) => JSON.stringify(e) !== JSON.stringify(before[i]))).toEqual([]);
    // Nor does gold leave its spot price for one a feed once gave.
    await handle.db.update(schema.productPrices).set({ priceAsOf: T0, priceSource: 'feed' }).where(inArray(schema.productPrices.productKey, products.filter((p) => p.category === 'gold').map((p) => p.key)));
    await repriceAndRebalance(ctx, actor, { feed: null });
    expect((await pools()).filter((e, i) => JSON.stringify(e) !== JSON.stringify(before[i]))).toEqual([]);
  });

  it('the first evening, with sales on, sales just ended and one pack locked, ends at one price a product with nothing out', async () => {
    const categories = new Map(definition.categories.map((c) => [c.id, c.salePriced]));
    const read = products.filter((p) => categories.has(p.category) && (p.store !== 'apple' || /\/A$/.test(p.sku!)));
    const salePriced = read.filter((p) => categories.get(p.category) && p.cents >= 1000n);
    const every = (n: number, from: number) => new Set(salePriced.filter((_, i) => i % n === from).map((p) => p.key));
    const [ended, onSale] = [every(12, 0), every(12, 6)];
    expect(Math.min(ended.size, onSale.size)).toBeGreaterThan(5);
    const saleOf = (c: bigint) => ceilToDollar((c * 40n) / 100n);
    // The earlier version took these at their sale price, in every pack.
    for (const p of salePriced.filter((x) => ended.has(x.key))) {
      await handle.db.update(schema.productPrices).set({ retailCents: saleOf(p.cents) }).where(eq(schema.productPrices.productKey, p.key));
      await handle.db.update(schema.items).set({ oracleFmvCents: saleOf(p.cents) }).where(eq(schema.items.productKey, p.key));
    }
    await repriceAndRebalance(ctx, actor, { feed: null });
    const packs = await handle.db.select().from(schema.packs);
    const [locked] = packs.filter((p) => p.categoryId === 'lego');
    const slugs = new Set(packs.filter((p) => p.status !== 'active').map((p) => p.slug));

    for (const store of new Set(read.map((p) => p.store!))) {
      const id = (JSON.parse(await run('stock:claim', store)) as { claim: string }).claim;
      // Everything a dollar up, or on sale, or back at its regular price.
      const rows = read.filter((p) => p.store === store).map((p) => {
        const regular = ended.has(p.key) || onSale.has(p.key) ? p.cents : p.cents + 100n;
        return [p.key, onSale.has(p.key) ? saleOf(p.cents) : regular, regular, true, `store-check:${store}`, `${id}+60`, regular].join(',');
      });
      csv = ['product_key,retail_cents,cost_cents,in_stock,source,as_of,regular_cents', ...rows].join('\n');
      clock.now = new Date(clock.now.getTime() + 60_000);
      const send = () => run('stock:upload', store, id, '--feed', 'day.csv');
      if (store === 'lego') {
        // One pack is locked by a purchase, once the preview is through.
        await handle.db.execute(sql.raw(`create function busy() returns trigger language plpgsql as $$ begin if new.pack_id = '${locked!.id}' and exists (select 1 from product_prices where price_as_of is not null and source = 'store-check:lego') then raise exception 'locked' using errcode = '55P03'; end if; return new; end $$`));
        await handle.db.execute(sql.raw('create trigger busy before insert on pack_odds_revisions for each row execute function busy()'));
        try {
          await expect(send()).rejects.toThrow(locked!.slug);
        } finally {
          await handle.db.execute(sql.raw('drop trigger busy on pack_odds_revisions; drop function busy()'));
        }
      }
      expect(JSON.parse((await send()).split('\n').at(-1)!), store).toMatchObject({ done: true });
    }

    const after = await pools();
    expect(after.filter((e) => e.status === 'removed').map((e) => `${String(e.slug)} ${String(e.product_key)} ${String(e.removed_reason)}`)).toEqual([]);
    expect((await handle.db.select().from(schema.packs)).filter((p) => p.status !== 'active' && !slugs.has(p.slug)).map((p) => p.slug)).toEqual([]);
    const stored = new Map((await handle.db.select().from(schema.productPrices)).map((p) => [p.productKey, p]));
    const readKeys = new Set(read.map((p) => p.key));
    const wrong = after.filter((e) => readKeys.has(String(e.product_key)) && e.fmv_override_cents === null && BigInt(String(e.fmv_cents)) !== ceilToDollar(stored.get(String(e.product_key))!.retailCents));
    expect(wrong).toEqual([]);
    for (const p of read) {
      const row = stored.get(p.key)!;
      if (ended.has(p.key)) expect(row).toMatchObject({ retailCents: saleOf(p.cents), heldCents: p.cents });
      else expect(row, p.key).toMatchObject({ retailCents: onSale.has(p.key) ? saleOf(p.cents) : p.cents + 100n, heldCents: null });
    }
    expect(alerts.some((a) => a.code === 'reprice_held' && a.message.includes('stay in their packs at the old price'))).toBe(true);
  });

  it('a gaming product is not one the check reads, prices or takes from an upload', async () => {
    const catalogs = await loadCatalogs(ctx.registry);
    const keys = (gaming: boolean) => catalogs.filter((c) => (c.categoryId === 'gaming') === gaming).flatMap((c) => Object.values(c.pools).flat().map((p) => p.key));
    const gaming = keys(true);
    expect(gaming.length).toBeGreaterThan(0);
    const others = new Set(keys(false));
    expect(gaming.filter((k) => others.has(k))).toEqual([]);
    // The check on a Mac takes its products from this list and nowhere else.
    expect(definition.categories.map((c) => c.id)).toEqual(['tech', 'golf', 'lego', 'makeup', 'wallets', 'gaming']);
    expect((await handle.db.select().from(schema.packs).where(eq(schema.packs.categoryId, 'gaming'))).length).toBe(0);

    clock.now = new Date(clock.now.getTime() + 24 * 3_600_000);
    const id = (JSON.parse(await run('stock:claim', 'lego')) as { claim: string }).claim;
    csv = ['product_key,retail_cents,cost_cents,in_stock,source,as_of,regular_cents', `${gaming[0]!},5000,5000,true,store-check:lego,${id}+0,5000`].join('\n');
    const priced = () => handle.db.select().from(schema.productPrices).where(inArray(schema.productPrices.productKey, gaming)).orderBy(schema.productPrices.productKey);
    const before = [await pools(), await priced()];
    expect(await run('stock:upload', 'lego', id, '--feed', 'day.csv')).toContain(`Ignored, not a product we read there: ${gaming[0]!}`);
    expect([await pools(), await priced()]).toEqual(before);
  });
});
