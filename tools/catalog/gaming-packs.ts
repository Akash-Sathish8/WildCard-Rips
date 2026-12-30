// Builds the Gaming default pools from a price CSV and solves the $10, $25 and $75 packs at the fixed console odds.
//   pnpm exec tsx tools/catalog/gaming-packs.ts --console-name "Nintendo Switch" --console-price 339.99 --console-source gamestop \
//     [--console-sku SKU] [--console-platform "Nintendo Switch"] [--csv docs/designs/gaming-prices.csv] [--write]
// The console is a named input because no supplier is confirmed: the written catalog records it as unconfirmed, and
// the category stays unopenable until one is (packages/categories/gaming/src/index.ts, gamingSellable).
// Default pools leave out character items, Nintendo Store items, stores we may only check by hand, and consoles from the CSV.
// Classic is held to at most 40% tabletop; an everyday item above 3% or a type above 40% is reported, not hidden.
import { readFileSync, writeFileSync } from 'node:fs';
import { solveLevel } from '../../packages/core/src/packs/chase';
import type { Volatility } from '../../packages/core/src/packs/volatility';
import { parseGamingCatalog } from '../../packages/categories/gaming/src/index';

const args = process.argv.slice(2);
const opt = (name: string) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };
const need = (name: string) => opt(name) ?? (() => { throw new Error(`--${name} is required`); })();

const MANUAL_ONLY = new Set(['nintendo', 'gamestop', 'logitech', 'microcenter', 'antonline', 'hori', 'razer']);
/** Stores whose search can't find an item by SKU: the item number is the product page's path (apps/api/src/buy-from.ts). */
const PATH_STORES = new Set(['powera', 'glorious', 'keychron', 'steelseries', 'hori']);
/** Whole-dollar value range per pool. */
const BANDS: Record<string, [number, number]> = { g10: [4, 40], g25: [12, 100], g75: [35, 250] };
const LEVELS: Volatility[] = ['steady', 'classic', 'wild'];
const TABLETOP_MAX = 0.4, TOP_MAX = 0.03, TYPE_MAX = 0.4;
const CATALOG = 'packages/categories/gaming/data/catalog.json';

function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [], cur = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) { if (ch === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') quoted = false; else cur += ch; }
    else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(cur); cur = ''; }
    else if (ch === '\n') { row.push(cur.replace(/\r$/, '')); rows.push(row); row = []; cur = ''; }
    else cur += ch;
  }
  if (cur || row.length) rows.push([...row, cur]);
  const [head, ...body] = rows;
  return body.filter((r) => r.length > 1).map((r) => Object.fromEntries(head!.map((k, i) => [k, r[i] ?? ''])));
}

const cents = (usd: string) => Math.round(Number(usd) * 100);
const dollarsUp = (usd: string) => Math.ceil(cents(usd) / 100) * 100;

/** Why a row is not in the default packs, or null when it is. */
function leftOut(r: Record<string, string>): string | null {
  if (r.character === 'yes') return 'character item';
  if (/needs_manual_or_feed_check/.test(r.exclusion ?? '')) return 'store checked by hand only';
  if (r.in_catalog !== 'yes') return 'left out in the CSV (see its exclusion column)';
  if (r.retailer_id === 'nintendo') return 'Nintendo Store item';
  if (MANUAL_ONLY.has(r.retailer_id!)) return 'store checked by hand only';
  if (r.type === 'Console') return 'console (the console is a named input)';
  if (r.condition !== 'New') return 'not New';
  if (!/^(InStock|In stock|LimitedAvailability)/.test(r.stock!)) return 'not in stock';
  if (!r.regular_price_usd) return 'no regular price';
  if (cents(r.regular_price_usd) > 10000 && !(r.second_source_url && /^(InStock|In stock)/.test(r.second_source_stock!))) return 'over $100 without an in-stock second source';
  return null;
}

interface Item { key: string; name: string; type: string; value: number; chase: boolean; row?: Record<string, string> }

const catalogFile = JSON.parse(readFileSync(CATALOG, 'utf8')) as { packs: { slug: string; price: number; pool: string; ev: number; classicShape?: 'standard' | 'centered'; chaseOneIn: Record<Volatility, number> }[] };

function solve(pack: (typeof catalogFile.packs)[number], items: Item[], level: Volatility) {
  const target = Math.round(pack.ev * 100);
  const band = { priceCents: BigInt(pack.price * 100), targetEvBps: target, evBandLowBps: target - 500, evBandHighBps: target + 500 };
  const r = solveLevel(items.map((x) => BigInt(x.value)), items.map((x) => x.chase), band, level, level === 'wild' ? 'standard' : pack.classicShape ?? 'standard', pack.chaseOneIn[level]);
  if (!r.ok) return { ok: false as const, reason: r.reason };
  const total = r.weights.reduce((s, w) => s + w, 0);
  const share = (pick: (x: Item) => boolean) => items.reduce((s, x, i) => s + (pick(x) ? r.weights[i]! : 0), 0) / total;
  const everyday = items.map((x, i) => ({ x, s: r.weights[i]! / total })).filter((e) => !e.x.chase).sort((a, b) => b.s - a.s);
  const types = [...new Set(items.filter((x) => !x.chase).map((x) => x.type))].map((t) => ({ type: t, s: share((x) => !x.chase && x.type === t) })).sort((a, b) => b.s - a.s);
  return {
    ok: true as const,
    weights: r.weights,
    payout: items.reduce((s, x, i) => s + x.value * r.weights[i]!, 0) / total / (pack.price * 100),
    atLeastPrice: share((x) => x.value >= pack.price * 100),
    consoleOneIn: Math.round(1 / share((x) => x.chase)),
    top: everyday[0]!,
    tabletop: share((x) => !x.chase && x.type === 'Tabletop'),
    topType: types[0]!,
  };
}

function main() {
  const consoleName = need('console-name'), consoleSource = need('console-source'), consolePrice = need('console-price');
  const rows = parseCsv(readFileSync(opt('csv') ?? 'docs/designs/gaming-prices.csv', 'utf8'));
  const why = new Map<string, number>();
  const eligible: Item[] = [];
  for (const r of rows) {
    const reason = leftOut(r);
    if (reason) why.set(reason, (why.get(reason) ?? 0) + 1);
    else eligible.push({ key: r.key!, name: r.name!, type: r.type!, value: dollarsUp(r.regular_price_usd!), chase: false, row: r });
  }
  const consoleItem: Item = { key: `g-console-${consoleSource}`, name: consoleName, type: 'Console', value: dollarsUp(consolePrice), chase: true };
  console.log(`${rows.length} rows, ${eligible.length} in the default pools. Left out: ${[...why].map(([k, n]) => `${n} ${k}`).join('; ')}`);
  console.log(`Console (named input, unconfirmed): ${consoleName}, $${consolePrice} from ${consoleSource}\n`);

  const pools: Record<string, string[]> = {};
  for (const pack of catalogFile.packs) {
    const [lo, hi] = BANDS[pack.pool]!;
    let items = [...eligible.filter((x) => x.value >= lo * 100 && x.value <= hi * 100), consoleItem];
    const dropped: string[] = [];
    // Hold Classic to the tabletop cap by taking out the tabletop item Classic draws most, one at a time.
    for (let classic = solve(pack, items, 'classic'); classic.ok && classic.tabletop > TABLETOP_MAX; classic = solve(pack, items, 'classic')) {
      const heaviest = items.map((x, i) => ({ x, w: classic.weights[i]! })).filter((e) => e.x.type === 'Tabletop').sort((a, b) => b.w - a.w)[0]!;
      const next = items.filter((x) => x !== heaviest.x);
      if (!solve(pack, next, 'classic').ok) break;
      dropped.push(heaviest.x.key);
      items = next;
    }
    pools[pack.pool] = items.map((x) => x.key);
    console.log(`## $${pack.price} (${pack.pool}): ${items.length - 1} everyday items, $${lo}-$${hi}${dropped.length ? `; ${dropped.length} tabletop items left out for the 40% cap` : ''}`);
    console.log('| Level | Result | Payout | Pulls worth the price or more | Console | Top everyday item | Tabletop | Largest type |');
    console.log('|---|---|---|---|---|---|---|---|');
    for (const level of LEVELS) {
      const s = solve(pack, items, level);
      if (!s.ok) { console.log(`| ${level} | ${s.reason} | | | | | | |`); continue; }
      const flag = (v: number, max: number) => `${(v * 100).toFixed(1)}%${level === 'classic' && v > max ? ' (over target)' : ''}`;
      console.log(`| ${level} | ok | ${(s.payout * 100).toFixed(1)}% | ${(s.atLeastPrice * 100).toFixed(1)}% | 1 in ${s.consoleOneIn} | ${flag(s.top.s, TOP_MAX)} ${s.top.x.name} | ${flag(s.tabletop, TABLETOP_MAX)} | ${flag(s.topType.s, TYPE_MAX)} ${s.topType.type} |`);
    }
    console.log('');
  }

  if (!args.includes('--write')) return;
  const products: Record<string, unknown> = {};
  for (const x of eligible) {
    if (!Object.values(pools).some((p) => p.includes(x.key))) continue;
    const r = x.row!;
    products[x.key] = {
      brand: r.brand, product: r.name, type: r.type, platform: r.platform || null, retailer: r.retailer_id,
      retailerSku: PATH_STORES.has(r.retailer_id!) ? new URL(r.url!).pathname.replace(/^\/+/, '') : r.identifier,
      valueCents: x.value, costCents: cents(r.modeled_cost_usd || r.regular_price_usd!), units: 1, chase: false,
    };
  }
  products[consoleItem.key] = {
    brand: opt('console-brand') ?? consoleName.split(' ')[0], product: consoleName, type: 'Console', platform: opt('console-platform') ?? consoleName,
    retailer: consoleSource, retailerSku: opt('console-sku') ?? consoleName, valueCents: consoleItem.value, costCents: cents(consolePrice), units: 1, chase: true,
  };
  for (const keys of Object.values(pools)) keys.sort((a, b) => (products[b] as { valueCents: number }).valueCents - (products[a] as { valueCents: number }).valueCents || a.localeCompare(b));
  const out = {
    ...catalogFile,
    console: { product: consoleName, store: consoleSource, priceCents: cents(consolePrice), confirmed: false },
    products: Object.fromEntries(Object.entries(products).sort(([a], [b]) => a.localeCompare(b))),
    pools,
  };
  parseGamingCatalog(out);
  writeFileSync(CATALOG, JSON.stringify(out, null, 1) + '\n');
  console.log(`Wrote ${CATALOG}: ${Object.keys(products).length} products.`);
}

main();
