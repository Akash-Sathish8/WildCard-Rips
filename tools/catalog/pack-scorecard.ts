// pnpm exec tsx tools/catalog/pack-scorecard.ts > docs/designs/pack-scorecard.csv
// Frozen public Classic weights, projected available stock and full seed. No DB or network.
import { existsSync, readFileSync } from 'node:fs';
import { INSTALLED_CATEGORIES } from '../../apps/api/src/registry';
import { loadCosts } from '../../apps/api/src/stock';
import { solveVolatility, VOLATILITIES } from '../../packages/core/src/packs/volatility';

type Snapshot = { packs: Record<string, { price: number; version: string; items: Record<string, [number, number]> }> };
type Row = { key: string; value: number; ship: number };
const snapshot: Snapshot = JSON.parse(readFileSync('docs/designs/pack-snapshot.json', 'utf8'));
/** What restocking adds to a pack: its list for catalog:restock --keys. */
const additionsTo = (slug: string) => {
  const file = `docs/designs/pool-additions/${slug}.txt`;
  return existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean) : [];
};
const costs = loadCosts();
const output: Record<string, string | number>[] = [];

function supplierDelivery(store: string, cost: number) {
  switch (store) {
    case 'lego': return cost <= 3500 ? 695 : 0;
    case 'pgatss': return cost < 9900 ? 895 : 0;
    case 'fragrances': return cost < 5900 ? 895 : 0;
    case 'ekster': return 895;
    case 'apple':
    case 'nordstrom': return 0;
    default: return cost < 3500 ? 895 : 0;
  }
}

function report(slug: string, price: number, scenario: string, level: string, rows: Row[], weights: number[]) {
  const total = weights.reduce((a, b) => a + b, 0);
  const probs = weights.map((w) => w / total);
  const mean = (f: (r: Row) => number) => rows.reduce((sum, r, i) => sum + probs[i]! * f(r), 0);
  const chance = (f: (v: number) => boolean) => 100 * mean((r) => Number(f(r.value)));
  const values = rows.map((r) => r.value).sort((a, b) => a - b);
  const ev = mean((r) => r.value);
  const margin = (cost: number) => 100 * (1 - (cost + 37 + price * 1.07 * 0.047) / price);
  output.push({
    slug, scenario, level, price: price / 100, items: rows.length, ev_pct: 100 * ev / price, floor: values[0]! / 100,
    median: values.find((v) => chance((x) => x <= v) >= 50)! / 100,
    near_pct: chance((v) => 5 * v >= 4 * price && 5 * v <= 6 * price),
    at_price_or_more_pct: chance((v) => v >= price), double_pct: chance((v) => v >= 2 * price),
    sigma_pct: 100 * Math.sqrt(mean((r) => (r.value - ev) ** 2)) / price,
    largest_pct: 100 * Math.max(...probs), repeat_pct: 100 * probs.reduce((a, p) => a + p * p, 0),
    sell_margin: margin(ev), ship_margin: scenario === 'live' ? '' : margin(mean((r) => r.ship)),
    adverse_margin: scenario === 'live' ? '' : margin(mean((r) => Math.max(r.ship, r.value))),
  });
}

async function run() {
  for (const category of INSTALLED_CATEGORIES) {
    if (!category.catalog || ['bags', 'gold'].includes(category.id)) continue;
    const catalog = await category.catalog();
    const products = new Map(Object.values(catalog.pools).flat().map((p) => [p.key, p]));
    for (const pack of catalog.packs) {
      const { slug, priceCents } = pack;
      const live = snapshot.packs[slug]!;
      if (live.price !== Number(priceCents)) throw new Error(slug + ' changed price');
      const old = Object.entries(live.items);
      report(slug, live.price, 'live', 'classic', old.map(([key, [value]]) => ({ key, value, ship: 0 })), old.map(([, [, weight]]) => weight));
      for (const scenario of ['projected', 'seed']) {
        const rows: Row[] = [];
        // Projected: what the pack holds today (the catalog may have moved on) and its additions.
        const keys = scenario === 'projected' ? [...Object.keys(live.items), ...additionsTo(slug)] : catalog.pools[pack.pool]!.map((p) => p.key);
        for (const key of keys) {
          const product = products.get(key);
          const value = (scenario === 'projected' ? live.items[key]?.[0] : undefined) ?? Number(product!.valueCents);
          const attrs = (product?.unitAttributes(0) ?? {}) as { retailer?: string };
          const cost = Number(costs.get(key) ?? value);
          if ((product && product.units !== 1) || rows.some((r) => r.key === key)) throw new Error('Group repeated units before computing repeat odds for ' + key);
          rows.push({ key, value, ship: cost * 1.075 + supplierDelivery(attrs.retailer ?? category.id, cost) - 999 });
        }
        const targetEvBps = pack.targetEvBps ?? 9000;
        const band = { priceCents, targetEvBps, evBandLowBps: targetEvBps - 500, evBandHighBps: targetEvBps + 500 };
        for (const level of VOLATILITIES) {
          const result = solveVolatility(rows.map((r) => BigInt(r.value)), band, level, pack.classicShape);
          if (!result.ok) throw new Error([scenario, slug, level, result.reason].join(' '));
          report(slug, live.price, scenario, level, rows, result.weights);
        }
      }
    }
  }
  console.log(Object.keys(output[0]!).join(','));
  for (const row of output) console.log(Object.values(row).map((v) => typeof v === 'number' ? +v.toFixed(4) : v).join(','));
}

void run();
