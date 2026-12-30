// Builds the Gaming default pools from a price CSV, solves the $10, $25 and $75 packs at the fixed console odds,
// and prices each pack's margin with tax and delivery, prizes bought and shipped singly or from the owner's stock.
//   pnpm exec tsx tools/catalog/gaming-packs.ts --console-name "Nintendo Switch" --console-price 339.99 --console-store gamestop \
//     --console-platform "Nintendo Switch" [--console-sku SKU] [--console-shipping 0] [--csv FILE] \
//     [--postage 5.00] [--bulk-discount 0] [--tax 0.075] [--ship-fee 9.99] [--manual gamestop,...] [--own-stock] [--write]
// --own-stock lets stores we check by hand into the pools (the owner buys ahead and holds the goods); the catalog records
// stockModel "owned", and a pack sells only when every unit is in hand (gamingPackSellable). Default is strict.
// The CSV is docs/designs/gaming-prices.csv or a list in the helper format (key, store, name, brand, type, platform,
// upc_or_model, url, condition, regular_price_usd, current_price_usd, stock_text_seen, shipping_usd, sold_by, checked_utc, video, and
// optionally second_source_url and second_source_stock for items over $100).
// The console is a named input because no supplier is confirmed: the written catalog records it as unconfirmed, and
// the category stays unopenable until one is (packages/categories/gaming/src/index.ts, gamingSellable).
// Default pools leave out character items, Nintendo Store items, stores checked by hand only, and consoles from the CSV.
// Classic is held to at most 40% non-video (tabletop) items; an everyday item over 3% or a type over 40% is reported, not hidden.
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { solveLevel } from '../../packages/core/src/packs/chase';
import type { Volatility } from '../../packages/core/src/packs/volatility';
import { GAMING_SOURCES, parseGamingCatalog } from '../../packages/categories/gaming/src/index';

/** Never in any pool: the Nintendo Store, Antonline (retail orders "not for resale") and Razer (held for the owner's lawyer and Razer's business team). */
export const NEVER = ['nintendo', 'antonline', 'razer'];
/** Stores we may only check by hand. Strict mode leaves them out; own-stock mode lets them in, since a person buys in bulk ahead of time and checks the price then. */
export const MANUAL_ONLY = ['gamestop', 'logitech', 'microcenter', 'hori', 'estarland', '8bitdo'];
/** Stores whose search can't find an item by SKU: the item number is the product page's path (apps/api/src/buy-from.ts). */
export const PATH_STORES = new Set(['powera', 'glorious', 'keychron', 'steelseries', 'retrofighters', 'hori', 'estarland']);

/** The item number saved for the buy link: the product page's path for path stores, the store's own item number for search stores. */
/** The product page's path, keeping a query that picks the variant (SteelSeries puts colour and size there). */
const pagePath = (url: string) => { const u = new URL(url); return (u.pathname + u.search).replace(/^\/+/, ''); };

export function retailerSku(r: Pick<Row, 'key' | 'store' | 'id' | 'url'>): string {
  const sku = PATH_STORES.has(r.store) ? pagePath(r.url) : r.id.trim();
  if (!sku) throw new Error(`No ${PATH_STORES.has(r.store) ? 'product page path' : 'item number'} for the buy link on ${r.key}`);
  return sku;
}
/** Whole-dollar value range per pool. */
export const BANDS: Record<string, [number, number]> = { g10: [4, 40], g25: [12, 100], g75: [35, 250] };
export const LEVELS: Volatility[] = ['steady', 'classic', 'wild'];
export const TABLETOP_MAX = 0.4, TOP_MAX = 0.03, TYPE_MAX = 0.4;
const CATALOG = 'packages/categories/gaming/data/catalog.json';

export interface Row {
  key: string; store: string; name: string; brand: string; type: string; platform: string; id: string; url: string;
  condition: string; regular: number | null; current: number | null; stock: string; shipping: number | null; soldBy: string;
  video: boolean; character: boolean; held: string | null; secondSource: boolean;
  /** Marked down below the store's own regular price or MSRP: valued at the selling price, and out until the owner agrees to sale items. */
  onSale?: boolean;
}
export interface Item { key: string; name: string; type: string; video: boolean; value: number; cost: number; shipping: number; chase: boolean; row?: Row }
export interface Console { name: string; store: string; priceCents: number; shippingCents: number; sku?: string; platform?: string }
/** Delivery and tax. `postage` is the owner's cost per parcel from its own stock; single purchases use each row's store shipping. */
export interface ShipModel { postage: number; bulkDiscount: number; tax: number; shipFee: number }
export interface Pack { slug: string; price: number; pool: string; ev: number; classicShape?: 'standard' | 'centered'; chaseOneIn: Record<Volatility, number> }

export function parseCsv(text: string): Record<string, string>[] {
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

/** Store names as product lists write them, folded to letters and digits, where they differ from our source ids. */
const STORE_ALIASES: Record<string, string> = { horiusa: 'hori', nintendostore: 'nintendo', mynintendostore: 'nintendo', logitechg: 'logitech' };

/** Our source id for a store name as written ("HORI USA", "Miniature Market", "Ultra PRO"); an unknown store is an error, never a guess. */
export function storeId(name: string, key = ''): string {
  const folded = name.toLowerCase().replace(/[^a-z0-9]/g, '');
  const id = STORE_ALIASES[folded] ?? folded;
  if (!(GAMING_SOURCES as readonly string[]).includes(id)) throw new Error(`Unknown store "${name}"${key ? ` on ${key}` : ''}: add it to GAMING_SOURCES (or STORE_ALIASES) first`);
  return id;
}

/** A row already left out in our CSV may name a store we no longer use (mattel); it stays out, so it needn't be known. */
const heldStore = (name: string) => { try { return storeId(name); } catch { return name.toLowerCase(); } };

const cents = (usd: string | undefined) => (usd ? Math.round(Number(usd.replace(/[$,]/g, '')) * 100) : null);
const dollarsUp = (c: number) => Math.ceil(c / 100) * 100;

/** Rows from docs/designs/gaming-prices.csv or the helper format, in one shape. */
export function readRows(text: string): Row[] {
  return parseCsv(text).map((r) => {
    const ours = 'retailer_id' in r;
    return {
      key: r.key!, store: ours && r.in_catalog !== 'yes' ? heldStore(r.retailer_id!) : storeId((ours ? r.retailer_id : r.store)!, r.key), name: r.name!, brand: r.brand ?? '', type: r.type ?? '', platform: r.platform ?? '',
      id: (ours ? r.identifier : r.upc_or_model) ?? '', url: r.url ?? '', condition: r.condition ?? '',
      regular: cents(r.regular_price_usd), current: cents(r.current_price_usd), stock: (ours ? r.stock : r.stock_text_seen) ?? '',
      shipping: cents(ours ? r.shipping_to_winner_usd : r.shipping_usd), soldBy: r.sold_by ?? '',
      video: r.video ? r.video === 'yes' : r.type !== 'Tabletop',
      character: r.character === 'yes',
      onSale: r.on_sale === 'yes',
      held: ours && r.in_catalog !== 'yes' ? heldReason(r.exclusion ?? '') : null,
      secondSource: Boolean(r.second_source_url && /^(InStock|In stock)/.test(r.second_source_stock ?? '')),
    };
  });
}

const MANUAL_CLAUSE = /needs_manual_or_feed_check:.*?\(last read [^)]*\)/g;

/** A row held only because its store is checked by hand can come back in own-stock mode; a row with any other reason stays out. */
export function heldReason(exclusion: string): string {
  const other = exclusion.replace(MANUAL_CLAUSE, '').replace(/^[\s;]+|[\s;]+$/g, '');
  return /needs_manual_or_feed_check/.test(exclusion) && !other ? 'store checked by hand only' : 'left out in the CSV (see its exclusion column)';
}

const IN_STOCK = /^(InStock|In stock|LimitedAvailability)|in stock|add to cart|usually ships/i;
const NOT_IN_STOCK = /out of stock|sold out|unavailable|pre-?order|backorder/i;

/** Why a row is not in the default packs, or null when it is. */
export function leftOut(r: Row, opts: { ownStock?: boolean; manual?: readonly string[] } = {}): string | null {
  if (r.character) return 'character item';
  if (r.onSale) return 'on sale (the owner has not agreed to sale items)';
  if (r.store === 'nintendo') return 'Nintendo Store item';
  if (NEVER.includes(r.store)) return 'store barred in every mode';
  if (!opts.ownStock && (opts.manual ?? MANUAL_ONLY).includes(r.store)) return 'store checked by hand only';
  if (r.held && !(opts.ownStock && r.held === 'store checked by hand only')) return r.held;
  if (r.type === 'Console') return 'console (the console is a named input)';
  if (!/^new$/i.test(r.condition)) return 'not New';
  if (!IN_STOCK.test(r.stock) || NOT_IN_STOCK.test(r.stock)) return 'not in stock';
  if (r.soldBy && /marketplace|third.?party|other seller/i.test(r.soldBy)) return 'not sold by the store itself';
  if (!r.regular) return 'no regular price';
  if (r.current && r.current > r.regular) return 'current price above regular price';
  if (r.regular > 10000 && !r.secondSource) return 'over $100 without an in-stock second source';
  return null;
}

/** What the store charges: never more than its selling price, whatever the regular price says. */
export const sellingPrice = (r: Row): number => Math.min(...[r.regular, r.current].filter((c): c is number => c !== null));
export const asItem = (r: Row): Item => ({ key: r.key, name: r.name, type: r.type, video: r.video, value: dollarsUp(sellingPrice(r)), cost: r.current ?? r.regular!, shipping: r.shipping ?? 0, chase: false, row: r });
export const consoleItem = (c: Console): Item => ({ key: `g-console-${c.store}`, name: c.name, type: 'Console', video: true, value: dollarsUp(c.priceCents), cost: c.priceCents, shipping: c.shippingCents, chase: true });

/** Whop: $0.37 + 4.7% of 107% of the deposit, as in tools/catalog/gaming-sim.ts. */
const depositFee = (c: number) => 37 + 0.047 * 1.07 * c;

/** Margin per pack as a share of its price: everything sold back at 100%, everything shipped, and the worse of the two per prize. */
export function margins(price: number, items: Item[], weights: number[], ship: ShipModel) {
  const total = weights.reduce((s, w) => s + w, 0);
  // A winner who ships pays the shipping fee, topped up with a $10 deposit (as in gaming-sim.ts); with no fee there is no top-up.
  const topUp = ship.shipFee > 0 ? depositFee(1000) : 0;
  const shipped = (x: Item, bulk: boolean) => (bulk ? x.cost * (1 - ship.bulkDiscount) : x.cost) * (1 + ship.tax) + (bulk ? ship.postage : x.shipping) - ship.shipFee + topUp;
  const margin = (outcome: (x: Item) => number) => (price - depositFee(price) - items.reduce((s, x, i) => s + outcome(x) * weights[i]!, 0) / total) / price;
  return {
    soldBack: margin((x) => x.value),
    shippedSingle: margin((x) => shipped(x, false)),
    shippedBulk: margin((x) => shipped(x, true)),
    worstSingle: margin((x) => Math.max(x.value, shipped(x, false))),
    worstBulk: margin((x) => Math.max(x.value, shipped(x, true))),
  };
}

export function solve(pack: Pack, items: Item[], level: Volatility, ship: ShipModel) {
  const target = Math.round(pack.ev * 100), price = pack.price * 100;
  const band = { priceCents: BigInt(price), targetEvBps: target, evBandLowBps: target - 500, evBandHighBps: target + 500 };
  const r = solveLevel(items.map((x) => BigInt(x.value)), items.map((x) => x.chase), band, level, level === 'wild' ? 'standard' : pack.classicShape ?? 'standard', pack.chaseOneIn[level]);
  if (!r.ok) return { ok: false as const, reason: r.reason };
  const total = r.weights.reduce((s, w) => s + w, 0);
  const share = (pick: (x: Item) => boolean) => items.reduce((s, x, i) => s + (pick(x) ? r.weights[i]! : 0), 0) / total;
  const everyday = items.map((x, i) => ({ x, s: r.weights[i]! / total })).filter((e) => !e.x.chase).sort((a, b) => b.s - a.s);
  const types = [...new Set(items.filter((x) => !x.chase).map((x) => x.type))].map((t) => ({ type: t, s: share((x) => !x.chase && x.type === t) })).sort((a, b) => b.s - a.s);
  return {
    ok: true as const,
    weights: r.weights,
    payout: items.reduce((s, x, i) => s + x.value * r.weights[i]!, 0) / total / price,
    atLeastPrice: share((x) => x.value >= price),
    consoleOneIn: 1 / share((x) => x.chase),
    top: everyday[0]!,
    tabletop: share((x) => !x.chase && !x.video),
    topType: types[0]!,
    margin: margins(price, items, r.weights, ship),
  };
}

/** One pack's pool: the band's items plus the console, with non-video items taken out (most drawn first) until Classic is under the cap. */
/** n items spaced evenly through a list sorted by value, so the cheap end keeps some items. */
export function spread(sorted: Item[], n: number): Item[] {
  return sorted.filter((_, i) => Math.floor(((i + 1) * n) / sorted.length) > Math.floor((i * n) / sorted.length));
}

type Solved = ReturnType<typeof solve>;
const classicTop = (pack: Pack, items: Item[], ship: ShipModel) => {
  const c = solve(pack, items, 'classic', ship);
  return c.ok && c.tabletop <= TABLETOP_MAX ? c.top.s : Infinity;
};

/** Old method: take out the most-drawn non-video item until Classic is under the tabletop cap. */
export function dropMostDrawn(pack: Pack, band: Item[], console_: Item, ship: ShipModel): Item[] {
  let items = [...band, console_];
  for (let classic = solve(pack, items, 'classic', ship); classic.ok && classic.tabletop > TABLETOP_MAX; classic = solve(pack, items, 'classic', ship)) {
    const heaviest = items.map((x, i) => ({ x, w: classic.weights[i]! })).filter((e) => !e.x.chase && !e.x.video).sort((a, b) => b.w - a.w)[0]!;
    const next = items.filter((x) => x !== heaviest.x);
    if (!solve(pack, next, 'classic', ship).ok) break;
    items = next;
  }
  return items;
}

/** Evenly priced method: keep every video item and an evenly spaced set of n tabletop items, with the n that gives the least common top item. */
export function evenSpread(pack: Pack, band: Item[], console_: Item, ship: ShipModel): Item[] {
  const all = [...band, console_];
  const classic = solve(pack, all, 'classic', ship);
  if (!classic.ok || classic.tabletop <= TABLETOP_MAX) return all;
  const video = band.filter((x) => x.video);
  const table = band.filter((x) => !x.video).sort((a, b) => a.value - b.value || a.key.localeCompare(b.key));
  let best: Item[] | null = null, bestTop = Infinity;
  for (let n = 0; n < table.length; n++) {
    const items = [...video, ...spread(table, n), console_];
    const top = classicTop(pack, items, ship);
    if (top < bestTop) { best = items; bestTop = top; }
  }
  return best ?? all;
}

/** Both methods, keeping whichever gives the less common top item in Classic while under the tabletop cap. */
export function buildPack(pack: Pack, eligible: Item[], console_: Item, ship: ShipModel) {
  const [lo, hi] = BANDS[pack.pool]!;
  const band = eligible.filter((x) => x.value >= lo * 100 && x.value <= hi * 100);
  const old = dropMostDrawn(pack, band, console_, ship), even = evenSpread(pack, band, console_, ship);
  const useEven = classicTop(pack, even, ship) < classicTop(pack, old, ship);
  const items = useEven ? even : old;
  const kept = new Set(items.map((x) => x.key));
  return {
    items,
    method: useEven ? ('even spread' as const) : ('drop most drawn' as const),
    dropped: band.filter((x) => !kept.has(x.key)).map((x) => x.key),
    levels: Object.fromEntries(LEVELS.map((l) => [l, solve(pack, items, l, ship)])) as Record<Volatility, Solved>,
  };
}

const pct = (v: number) => `${(v * 100).toFixed(1)}%`;

/** The catalog allows 40 characters for a platform, so a long console name can't stand in for it. */
export function consolePlatform(platform: string): string {
  if (platform.length > 40) throw new Error(`--console-platform "${platform}" is ${platform.length} characters; the catalog allows 40 (for example "Nintendo Switch")`);
  return platform;
}

function main() {
  const args = process.argv.slice(2);
  const opt = (name: string) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };
  const need = (name: string) => opt(name) ?? (() => { throw new Error(`--${name} is required`); })();
  const usd = (name: string, fallback: string) => cents(opt(name) ?? fallback)!;
  const con: Console = { name: need('console-name'), store: need('console-store'), priceCents: usd('console-price', ''), shippingCents: usd('console-shipping', '0'), sku: opt('console-sku'), platform: consolePlatform(need('console-platform')) };
  const ship: ShipModel = { postage: usd('postage', '5.00'), bulkDiscount: Number(opt('bulk-discount') ?? 0), tax: Number(opt('tax') ?? 0.075), shipFee: usd('ship-fee', '9.99') };
  const manual = opt('manual')?.split(',') ?? MANUAL_ONLY;
  const ownStock = args.includes('--own-stock');
  const packs = (JSON.parse(readFileSync(CATALOG, 'utf8')) as { packs: Pack[] }).packs;

  const rows = readRows(readFileSync(opt('csv') ?? 'docs/designs/gaming-prices.csv', 'utf8'));
  const why = new Map<string, number>();
  const eligible: Item[] = [];
  for (const r of rows) {
    const reason = leftOut(r, { ownStock, manual });
    if (reason) why.set(reason, (why.get(reason) ?? 0) + 1);
    else eligible.push(asItem(r));
  }
  const chase = consoleItem(con);
  console.log(`${ownStock ? 'Own-stock mode: hand-checked stores are in, and a pack sells only with every unit in hand.\n' : ''}${rows.length} rows, ${eligible.length} in the default pools. Left out: ${[...why].map(([k, n]) => `${n} ${k}`).join('; ')}`);
  console.log(`Console (named input, unconfirmed): ${con.name}, $${(con.priceCents / 100).toFixed(2)} from ${con.store}. Shipping model: tax ${pct(ship.tax)}, own-stock postage $${(ship.postage / 100).toFixed(2)} a parcel, bulk discount ${pct(ship.bulkDiscount)}, winner pays $${(ship.shipFee / 100).toFixed(2)} to ship.\n`);

  const pools: Record<string, string[]> = {};
  for (const pack of packs) {
    const built = buildPack(pack, eligible, chase, ship);
    pools[pack.pool] = built.items.map((x) => x.key);
    const [lo, hi] = BANDS[pack.pool]!;
    console.log(`## $${pack.price} (${pack.pool}): ${built.items.length - 1} everyday items, $${lo}-$${hi}${built.dropped.length ? `; ${built.dropped.length} non-video items left out for the 40% cap (${built.method})` : ''}`);
    console.log('| Level | Result | Payout | Pulls worth the price or more | Console | Top everyday item | Non-video | Largest type | Margin, all sold back | Margin, all shipped singly | Margin, all shipped from stock | Worst mix, singly | Worst mix, from stock |');
    console.log('|---|---|---|---|---|---|---|---|---|---|---|---|---|');
    for (const level of LEVELS) {
      const s = built.levels[level];
      if (!s.ok) { console.log(`| ${level} | ${s.reason} |${' |'.repeat(11)}`); continue; }
      const flag = (v: number, max: number) => `${pct(v)}${level === 'classic' && v > max ? ' (over target)' : ''}`;
      const m = s.margin;
      console.log(`| ${level} | ok | ${pct(s.payout)} | ${pct(s.atLeastPrice)} | 1 in ${Math.round(s.consoleOneIn)} | ${flag(s.top.s, TOP_MAX)} ${s.top.x.name} | ${flag(s.tabletop, TABLETOP_MAX)} | ${flag(s.topType.s, TYPE_MAX)} ${s.topType.type} | ${pct(m.soldBack)} | ${pct(m.shippedSingle)} | ${pct(m.shippedBulk)} | ${pct(m.worstSingle)} | ${pct(m.worstBulk)} |`);
    }
    console.log('');
  }

  if (!args.includes('--write')) return;
  const products: Record<string, unknown> = {};
  for (const x of eligible) {
    if (!Object.values(pools).some((p) => p.includes(x.key))) continue;
    const r = x.row!;
    products[x.key] = {
      brand: r.brand, product: r.name, type: r.type, platform: r.platform || null, retailer: r.store,
      retailerSku: retailerSku(r),
      valueCents: x.value, costCents: x.cost, units: 1, chase: false,
    };
  }
  products[chase.key] = {
    brand: con.name.split(' ')[0], product: con.name, type: 'Console', platform: con.platform!,
    retailer: con.store, retailerSku: con.sku ?? con.name, valueCents: chase.value, costCents: con.priceCents, units: 1, chase: true,
  };
  for (const keys of Object.values(pools)) keys.sort((a, b) => (products[b] as { valueCents: number }).valueCents - (products[a] as { valueCents: number }).valueCents || a.localeCompare(b));
  const file = JSON.parse(readFileSync(CATALOG, 'utf8')) as object;
  const out = { ...file, stockModel: ownStock ? 'owned' : 'buy_on_win', console: { product: con.name, store: con.store, priceCents: con.priceCents, confirmed: false }, products: Object.fromEntries(Object.entries(products).sort(([a], [b]) => a.localeCompare(b))), pools };
  parseGamingCatalog(out);
  writeFileSync(CATALOG, JSON.stringify(out, null, 1) + '\n');
  console.log(`Wrote ${CATALOG}: ${Object.keys(products).length} products.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
