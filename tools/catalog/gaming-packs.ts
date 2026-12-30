// Builds the Gaming default pools from a price CSV and the console list, solves the $15 and $25 packs at the fixed
// "new" and "retro" console odds, and prices each pack's margin with tax and delivery, prizes bought and shipped singly.
//   pnpm exec tsx tools/catalog/gaming-packs.ts [--consoles docs/designs/gaming-consoles.json] [--csv FILE] \
//     [--postage 5.00] [--bulk-discount 0] [--tax 0.075] [--ship-fee 9.99] [--manual gamestop,...] [--now ISO] [--write]
// Stock model is buy_on_win: nothing is held, and each prize is bought from its store after it is won. So only what is
// easy to buy now counts: in stock (never "limited availability"), and --write refuses any everyday row checked more
// than 7 days before --now (default: the clock).
// The CSV is docs/designs/gaming-products-full.csv (every product has a 3D model) or a list in the helper format (key, store, name, brand, type, platform,
// upc_or_model, url, condition, regular_price_usd, current_price_usd, stock_text_seen, shipping_usd, sold_by, checked_utc, video, and
// optionally second_source_url and second_source_stock for items over $100).
// The consoles are named inputs (docs/designs/gaming-consoles.json; their keys name the 3D models), each hand-checked and
// unconfirmed until the owner confirms it. Switched-off packs build with unconfirmed consoles; --write lists them, and the
// category stays unopenable until every one is confirmed (packages/categories/gaming/src/index.ts, gamingSellable). They may come from a
// store we check by hand; nothing else may. A pack publishes a group's odds only when the list has a console in it.
// Default pools leave out character items, sale items, Nintendo Store items, stores checked by hand only, and consoles from the CSV.
// Every level a pack offers is held to at most 40% non-video (tabletop) items; an everyday item over 3% or a type over 40% is reported, not hidden.
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { CHASE_GROUPS, solveLevel, type ChaseGroup } from '../../packages/core/src/packs/chase';
import type { Volatility } from '../../packages/core/src/packs/volatility';
import { GAMING_SOURCES, parseGamingCatalog } from '../../packages/categories/gaming/src/index';

/** Never in any pool: the Nintendo Store, Antonline (retail orders "not for resale") and Razer (held for the owner's lawyer and Razer's business team). */
export const NEVER = ['nintendo', 'antonline', 'razer'];
/** Stores we may only check by hand: out of the everyday pools (a console may still come from one). */
export const MANUAL_ONLY = ['gamestop', 'logitech', 'microcenter', 'hori', 'estarland', '8bitdo'];
/** Stores whose search can't find an item by SKU: the item number is the product page's path (apps/api/src/buy-from.ts). */
export const PATH_STORES = new Set(['powera', 'glorious', 'keychron', 'steelseries', 'retrofighters', 'centralcomputer', 'colamco', 'hori', 'estarland', 'videogamesnewyork']);

/** The item number saved for the buy link: the product page's path for path stores, the store's own item number for search stores. */
/** The product page's path, keeping a query that picks the variant (SteelSeries puts colour and size there). */
const pagePath = (url: string) => { const u = new URL(url); return (u.pathname + u.search).replace(/^\/+/, ''); };

export function retailerSku(r: Pick<Row, 'key' | 'store' | 'id' | 'url'>): string {
  const sku = PATH_STORES.has(r.store) ? pagePath(r.url) : r.id.trim();
  if (!sku) throw new Error(`No ${PATH_STORES.has(r.store) ? 'product page path' : 'item number'} for the buy link on ${r.key}`);
  return sku;
}
/** Whole-dollar value range per pool. */
export const BANDS: Record<string, [number, number]> = { g15: [6, 60], g25: [12, 100] };
const NEW = { steady: 1000, classic: 500, wild: 250 };
/** The packs, as the owner set them. A group's odds are published only when the console list has one of its consoles. */
export const PACKS: Pack[] = [
  // Wild is off on $15: it put one everyday item at 29% of Wild pulls.
  { slug: 'gaming-15', name: 'Gaming 15', tier: 'starter', price: 15, pool: 'g15', ev: 88.0, classicShape: 'centered', offerWild: false, chaseOneIn: { new: NEW, retro: { steady: 400, classic: 200, wild: 100 } } },
  { slug: 'gaming-25', name: 'Gaming 25', tier: 'core', price: 25, pool: 'g25', ev: 86.7, classicShape: 'centered', chaseOneIn: { new: NEW, retro: { steady: 200, classic: 100, wild: 50 } } },
];
/** Days an everyday row's check stays good for --write: prizes are bought after a win, at the price checked. */
export const MAX_CHECK_AGE_DAYS = 7;
export const LEVELS: Volatility[] = ['steady', 'classic', 'wild'];
export const TABLETOP_MAX = 0.4, TOP_MAX = 0.03, TYPE_MAX = 0.4;
const CATALOG = 'packages/categories/gaming/data/catalog.json';
const CONSOLES = 'docs/designs/gaming-consoles.json';

export interface Row {
  key: string; store: string; name: string; brand: string; type: string; platform: string; id: string; url: string;
  condition: string; regular: number | null; current: number | null; stock: string; shipping: number | null; soldBy: string;
  video: boolean; character: boolean; held: string | null; secondSource: boolean;
  /** When the page was read (ISO), '' when not recorded. */
  checked: string;
  /** The price text recorded from the page ('' when none). */
  priceText: string;
  /** Marked down below the store's own regular price or MSRP: valued at the selling price, and out until the owner agrees to sale items. */
  onSale?: boolean;
}
export interface Item { key: string; name: string; type: string; video: boolean; value: number; cost: number; shipping: number; chase: ChaseGroup | null; row?: Row }
/** A console from the console list: price in dollars, as reported; `key` names its 3D model. */
export interface Console { key: string; name: string; store: string; sku: string | null; platform: string; price: number; group: ChaseGroup; confirmed: boolean }
/** Delivery and tax. `postage` is the owner's cost per parcel from its own stock; single purchases use each row's store shipping. */
export interface ShipModel { postage: number; bulkDiscount: number; tax: number; shipFee: number }
export interface Pack {
  slug: string; name: string; tier: string; price: number; pool: string; ev: number; classicShape?: 'standard' | 'centered';
  /** False: Wild isn't offered. */
  offerWild?: boolean;
  chaseOneIn: Partial<Record<ChaseGroup, Record<Volatility, number>>>;
}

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

/** Some stores end a page title with the maker ("Cadet Controller - Hyperkin"); we print the maker in front, so it goes. */
export const tidyName = (name: string, brand: string): string => {
  const cut = name.replace(/ [-–] Officially Licensed(?= [-–] |$)/i, ''), end = [` - ${brand}`, ` – ${brand}`].find((e) => brand && cut.toLowerCase().endsWith(e.toLowerCase()));
  return (end ? cut.slice(0, -end.length) : cut).trim();
};

/** A row already left out in our CSV may name a store we no longer use (mattel); it stays out, so it needn't be known. */
const heldStore = (name: string) => { try { return storeId(name); } catch { return name.toLowerCase(); } };

/** Dollars as cents, null when blank. Anything else that isn't a number stops the build: it would slip through every price check as NaN. */
export const cents = (usd: string | undefined) => {
  if (!usd?.trim()) return null;
  const n = Number(usd.replace(/[$,]/g, ''));
  if (!Number.isFinite(n)) throw new Error(`"${usd}" is not a price`);
  return Math.round(n * 100);
};
const dollarsUp = (c: number) => Math.ceil(c / 100) * 100;

/** Rows from docs/designs/gaming-prices.csv or the helper format, in one shape. */
export function readRows(text: string): Row[] {
  return parseCsv(text).map((r) => {
    const ours = 'retailer_id' in r;
    return {
      key: r.key!, store: ours && r.in_catalog !== 'yes' ? heldStore(r.retailer_id!) : storeId((ours ? r.retailer_id : r.store)!, r.key), name: tidyName(r.name!, r.brand ?? ''), brand: r.brand ?? '', type: r.type ?? '', platform: r.platform ?? '',
      id: (ours ? r.identifier : r.upc_or_model) ?? '', url: r.url ?? '', condition: r.condition ?? '',
      regular: cents(r.regular_price_usd), current: cents(r.current_price_usd), stock: (ours ? r.stock : r.stock_text_seen) ?? '',
      shipping: cents(ours ? r.shipping_to_winner_usd : r.shipping_usd), soldBy: r.sold_by ?? '',
      video: r.video ? r.video === 'yes' : r.type !== 'Tabletop',
      character: r.character === 'yes',
      onSale: r.on_sale === 'yes',
      held: ours && r.in_catalog !== 'yes' ? heldReason(r.exclusion ?? '') : null,
      checked: r.checked_utc ?? '',
      priceText: (ours ? r.price_evidence : r.price_text_seen) ?? '',
      secondSource: Boolean(r.second_source_url && /^(InStock|In stock)/.test(r.second_source_stock ?? '')),
    };
  });
}

const MANUAL_CLAUSE = /needs_manual_or_feed_check:.*?\(last read [^)]*\)/g;

/** Why a row left out in the CSV is out: only because its store is checked by hand, or for another reason (its exclusion column). */
export function heldReason(exclusion: string): string {
  const other = exclusion.replace(MANUAL_CLAUSE, '').replace(/^[\s;]+|[\s;]+$/g, '');
  return /needs_manual_or_feed_check/.test(exclusion) && !other ? 'store checked by hand only' : 'left out in the CSV (see its exclusion column)';
}

const IN_STOCK = /^(InStock|In stock)|in stock|add to cart|usually ships/i;
/** Limited availability is not easy to buy after a win, so it is not in stock; nor is "backordered. Expected in stock <date>". */
const NOT_IN_STOCK = /out of stock|sold out|unavailable|pre-?order|backorder|expected in stock|limited ?availability/i;
/** BigCommerce stores: stock text on the page can belong to the related-products strip, so only the product's own "instock" flag counts (written as InStock). */
export const OWN_FLAG_STORES = new Set(['stoneagegamer', 'videogamesnewyork']);
/** "$5.99 $4.49 (You save $1.50)" by the title: a markdown, whatever the regular and current columns say. */
export const YOU_SAVE = /\(You save/i;

/** The product's own stock, as the research reader records it (tools/catalog/gaming-research/page_rules.py). */
export function inStock(r: Pick<Row, 'store' | 'stock'>): boolean {
  if (OWN_FLAG_STORES.has(r.store)) return r.stock === 'InStock';
  return IN_STOCK.test(r.stock) && !NOT_IN_STOCK.test(r.stock);
}

/** Why a row is not in the default packs, or null when it is. */
export function leftOut(r: Row, opts: { manual?: readonly string[] } = {}): string | null {
  if (r.character) return 'character item';
  if (r.onSale || YOU_SAVE.test(r.priceText)) return 'on sale (the owner has not agreed to sale items)';
  if (r.store === 'nintendo') return 'Nintendo Store item';
  if (NEVER.includes(r.store)) return 'store barred in every mode';
  if ((opts.manual ?? MANUAL_ONLY).includes(r.store)) return 'store checked by hand only';
  if (r.held) return r.held;
  if (r.type === 'Console') return 'console (consoles come from the console list)';
  if (!/^new$/i.test(r.condition)) return 'not New';
  if (!inStock(r)) return OWN_FLAG_STORES.has(r.store) && IN_STOCK.test(r.stock) && !NOT_IN_STOCK.test(r.stock) ? "not in stock: the page's own stock flag isn't recorded" : 'not in stock';
  if (r.soldBy && /marketplace|third.?party|other seller/i.test(r.soldBy)) return 'not sold by the store itself';
  if (!r.regular) return 'no regular price';
  if (r.current && r.current > r.regular) return 'current price above regular price';
  if (r.regular > 10000 && !r.secondSource) return 'over $100 without an in-stock second source';
  return null;
}

/** What the store charges: never more than its selling price, whatever the regular price says. */
export const sellingPrice = (r: Row): number => Math.min(...[r.regular, r.current].filter((c): c is number => c !== null));
/** Modeled delivery where the store's own rate wasn't read: a small parcel, and a console (as docs/designs/gaming-research.md models GameStop's). Never free. */
export const MODELED_DELIVERY = { item: 699, console: 1500 };
export const asItem = (r: Row): Item => ({ key: r.key, name: r.name, type: r.type, video: r.video, value: dollarsUp(sellingPrice(r)), cost: r.current ?? r.regular!, shipping: r.shipping ?? MODELED_DELIVERY.item, chase: null, row: r });
/** The console's brand: the retro group is Hyperkin's consoles; a new console is named after its maker's brand. */
export const consoleBrand = (c: Pick<Console, 'name' | 'group'>) => (c.group === 'retro' ? 'Hyperkin' : c.name.split(' ')[0]!);
export const consoleItem = (c: Console): Item => ({ key: c.key, name: c.name, type: 'Console', video: true, value: dollarsUp(Math.round(c.price * 100)), cost: Math.round(c.price * 100), shipping: MODELED_DELIVERY.console, chase: c.group });

/** The console list (docs/designs/gaming-consoles.json), checked. */
export function readConsoles(text: string): Console[] {
  const list = JSON.parse(text) as Console[];
  if (!Array.isArray(list)) throw new Error('the console list must be a JSON array');
  const keys = new Set<string>();
  for (const c of list) {
    const where = `console "${c.name}"`;
    if (!c.name?.trim()) throw new Error('a console has no name');
    if (!/^g-[a-z0-9-]+$/.test(c.key ?? '')) throw new Error(`${where}: key must look like g-store-id`);
    storeId(c.store, where);
    consolePlatform(c.platform);
    if (!(CHASE_GROUPS as readonly string[]).includes(c.group)) throw new Error(`${where}: group must be ${CHASE_GROUPS.join(' or ')}`);
    if (!(c.price > 0)) throw new Error(`${where}: no price`);
    if (typeof c.confirmed !== 'boolean') throw new Error(`${where}: confirmed must be true or false`);
    if (c.sku !== null && typeof c.sku !== 'string') throw new Error(`${where}: sku must be text or null`);
    if (keys.has(c.key)) throw new Error(`${where}: key ${c.key} is listed twice`);
    keys.add(c.key);
  }
  return list;
}

/** The pack as published: only the chase groups that have a console. */
export const published = (pack: Pack, consoles: readonly Item[]): Pack => ({
  ...pack,
  chaseOneIn: Object.fromEntries(CHASE_GROUPS.filter((g) => pack.chaseOneIn[g] && consoles.some((c) => c.chase === g)).map((g) => [g, pack.chaseOneIn[g]!])),
});

/** Keys of everyday items checked more than MAX_CHECK_AGE_DAYS before `now` (or never). */
export function staleKeys(items: readonly Item[], now: Date): string[] {
  const oldest = now.getTime() - MAX_CHECK_AGE_DAYS * 86_400_000;
  return items.filter((x) => !x.chase && x.row && !(Date.parse(x.row.checked) >= oldest)).map((x) => x.key);
}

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
  if (level === 'wild' && pack.offerWild === false) return { ok: false as const, reason: 'not offered' };
  const target = Math.round(pack.ev * 100), price = pack.price * 100;
  const band = { priceCents: BigInt(price), targetEvBps: target, evBandLowBps: target - 500, evBandHighBps: target + 500 };
  const r = solveLevel(items.map((x) => BigInt(x.value)), items.map((x) => x.chase), band, level, level === 'wild' ? 'standard' : pack.classicShape ?? 'standard', Object.fromEntries(CHASE_GROUPS.filter((g) => pack.chaseOneIn[g]).map((g) => [g, pack.chaseOneIn[g]![level]])));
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
    /** 1 in N for each published group, from the solved weights. */
    consoleOneIn: Object.fromEntries(CHASE_GROUPS.filter((g) => pack.chaseOneIn[g]).map((g) => [g, 1 / share((x) => x.chase === g)])) as Partial<Record<ChaseGroup, number>>,
    top: everyday[0]!,
    tabletop: share((x) => !x.chase && !x.video),
    topType: types[0]!,
    /** Headsets, mice, cases, dice and so on together: what a player who came for games and controllers may not expect. */
    gear: share((x) => !x.chase && x.type !== 'Game' && x.type !== 'Controller'),
    margin: margins(price, items, r.weights, ship),
  };
}

/** n items spaced evenly through a list sorted by value, so the cheap end keeps some items. */
export function spread(sorted: Item[], n: number): Item[] {
  return sorted.filter((_, i) => Math.floor(((i + 1) * n) / sorted.length) > Math.floor((i * n) / sorted.length));
}

type Solved = ReturnType<typeof solve>;
/** How good a set of items is in Classic: a rarer top item, down to the target; below that, more products, then more pulls worth the price. */
const score = (pack: Pack, items: Item[], ship: ShipModel): [top: number, count: number, atPrice: number] => {
  const c = solve(pack, items, 'classic', ship);
  return c.ok && c.tabletop <= TABLETOP_MAX ? [-Math.max(c.top.s, TOP_MAX), items.length, c.atLeastPrice] : [-Infinity, 0, 0];
};
type Score = ReturnType<typeof score>;
const better = (a: Score, b: Score) => { const i = a.findIndex((v, k) => v !== b[k]); return i >= 0 && a[i]! > b[i]!; };

/** Old method: take out the most-drawn non-video item until Classic is under the tabletop cap. */
export function dropMostDrawn(pack: Pack, band: Item[], consoles: Item[], ship: ShipModel): Item[] {
  let items = [...band, ...consoles];
  for (let classic = solve(pack, items, 'classic', ship); classic.ok && classic.tabletop > TABLETOP_MAX; classic = solve(pack, items, 'classic', ship)) {
    const heaviest = items.map((x, i) => ({ x, w: classic.weights[i]! })).filter((e) => !e.x.chase && !e.x.video).sort((a, b) => b.w - a.w)[0]!;
    const next = items.filter((x) => x !== heaviest.x);
    if (!solve(pack, next, 'classic', ship).ok) break;
    items = next;
  }
  return items;
}

/** Evenly priced method: keep every video item and an evenly spaced set of n tabletop items, with the best n (see `score`). */
export function evenSpread(pack: Pack, band: Item[], consoles: Item[], ship: ShipModel): Item[] {
  const all = [...band, ...consoles];
  const classic = solve(pack, all, 'classic', ship);
  if (!classic.ok || classic.tabletop <= TABLETOP_MAX) return all;
  const video = band.filter((x) => x.video);
  const table = band.filter((x) => !x.video).sort((a, b) => a.value - b.value || a.key.localeCompare(b.key));
  let best: Item[] | null = null, bestScore: Score = [-Infinity, 0, 0];
  for (let n = 0; n < table.length; n++) {
    const items = [...video, ...spread(table, n), ...consoles];
    const s = score(pack, items, ship);
    if (better(s, bestScore)) { best = items; bestScore = s; }
  }
  return best ?? all;
}

/** The pool is picked on Classic; Steady and Wild draw differently, so trim their most-drawn non-video item until every level is under the cap. */
export function capEveryLevel(pack: Pack, pool: Item[], ship: ShipModel): Item[] {
  let items = pool;
  for (;;) {
    const solved = LEVELS.map((l) => solve(pack, items, l, ship));
    const over = solved.find((s) => s.ok && s.tabletop > TABLETOP_MAX);
    if (!over?.ok) return items;
    const heaviest = items.map((x, i) => ({ x, w: over.weights[i]! })).filter((e) => !e.x.chase && !e.x.video).sort((a, b) => b.w - a.w)[0]!;
    const next = items.filter((x) => x !== heaviest.x);
    if (LEVELS.some((l, i) => solved[i]!.ok && !solve(pack, next, l, ship).ok)) throw new Error(`$${pack.price}: the tabletop cap can't be met at every level`);
    items = next;
  }
}

/** Both methods, keeping whichever is better in Classic (see `score`), then every level held under the tabletop cap. */
export function buildPack(pack: Pack, eligible: Item[], consoles: Item[], ship: ShipModel) {
  const [lo, hi] = BANDS[pack.pool]!;
  const band = eligible.filter((x) => x.value >= lo * 100 && x.value <= hi * 100);
  const old = dropMostDrawn(pack, band, consoles, ship), even = evenSpread(pack, band, consoles, ship);
  const useEven = better(score(pack, even, ship), score(pack, old, ship));
  const items = capEveryLevel(pack, useEven ? even : old, ship);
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
  const usd = (name: string, fallback: string) => cents(opt(name) ?? fallback)!;
  const ship: ShipModel = { postage: usd('postage', '5.00'), bulkDiscount: Number(opt('bulk-discount') ?? 0), tax: Number(opt('tax') ?? 0.075), shipFee: usd('ship-fee', '9.99') };
  const manual = opt('manual')?.split(',') ?? MANUAL_ONLY;
  const now = new Date(opt('now') ?? Date.now());
  if (Number.isNaN(now.getTime())) throw new Error(`--now ${opt('now')} is not a date`);
  const list = readConsoles(readFileSync(opt('consoles') ?? CONSOLES, 'utf8'));
  const consoles = list.map(consoleItem);

  const rows = readRows(readFileSync(opt('csv') ?? 'docs/designs/gaming-products-full.csv', 'utf8'));
  const why = new Map<string, number>();
  const eligible: Item[] = [];
  for (const r of rows) {
    const reason = leftOut(r, { manual });
    if (reason) why.set(reason, (why.get(reason) ?? 0) + 1);
    else eligible.push(asItem(r));
  }
  console.log(`${rows.length} rows, ${eligible.length} in the default pools. Left out: ${[...why].map(([k, n]) => `${n} ${k}`).join('; ')}`);
  console.log(`Consoles (named inputs): ${list.map((c) => `${c.name} $${c.price.toFixed(2)} (${c.group}${c.confirmed ? '' : ', unconfirmed'})`).join('; ')}. Shipping model: tax ${pct(ship.tax)}, winner pays $${(ship.shipFee / 100).toFixed(2)} to ship.\n`);

  const pools: Record<string, string[]> = {};
  const packs = PACKS.map((p) => published(p, consoles));
  for (const pack of packs) {
    for (const g of CHASE_GROUPS) if (PACKS.find((p) => p.slug === pack.slug)!.chaseOneIn[g] && !pack.chaseOneIn[g]) console.log(`${pack.slug}: no ${g} console in the list, so its ${g} odds are not published.`);
    const built = buildPack(pack, eligible, consoles, ship);
    pools[pack.pool] = built.items.map((x) => x.key);
    const [lo, hi] = BANDS[pack.pool]!;
    const groups = CHASE_GROUPS.filter((g) => pack.chaseOneIn[g]);
    console.log(`## $${pack.price} (${pack.pool}): ${built.items.filter((x) => !x.chase).length} everyday items, $${lo}-$${hi}${built.dropped.length ? `; ${built.dropped.length} non-video items left out for the 40% cap (${built.method})` : ''}`);
    console.log(`| Level | Result | Payout | Pulls worth the price or more | ${groups.map((g) => `Any ${g} console`).join(' | ')} | Top everyday item | Non-video | Largest type | Not a game or controller | Margin, all sold back | Margin, all shipped | Worst mix |`);
    console.log(`|---|---|---|---|${groups.map(() => '---|').join('')}---|---|---|---|---|---|---|`);
    for (const level of LEVELS) {
      const s = built.levels[level];
      if (!s.ok) { console.log(`| ${level} | ${s.reason} |${' |'.repeat(9 + groups.length)}`); continue; }
      const flag = (v: number, max: number) => `${pct(v)}${level === 'classic' && v > max ? ' (over target)' : ''}`;
      const m = s.margin;
      console.log(`| ${level} | ok | ${pct(s.payout)} | ${pct(s.atLeastPrice)} | ${groups.map((g) => `1 in ${Math.round(s.consoleOneIn[g]!)}`).join(' | ')} | ${flag(s.top.s, TOP_MAX)} ${s.top.x.name} | ${flag(s.tabletop, TABLETOP_MAX)} | ${flag(s.topType.s, TYPE_MAX)} ${s.topType.type} | ${pct(s.gear)} | ${pct(m.soldBack)} | ${pct(m.shippedSingle)} | ${pct(m.worstSingle)} |`);
    }
    console.log('');
  }

  if (!args.includes('--write')) return;
  const inPools = eligible.filter((x) => Object.values(pools).some((p) => p.includes(x.key)));
  const stale = staleKeys(inPools, now);
  if (stale.length) throw new Error(`Not written: ${stale.length} everyday rows were checked more than ${MAX_CHECK_AGE_DAYS} days before ${now.toISOString()}; re-check them first: ${stale.join(', ')}`);
  const products: Record<string, unknown> = {};
  for (const x of inPools) {
    const r = x.row!;
    products[x.key] = {
      brand: r.brand, product: r.name, type: r.type, platform: r.platform || null, retailer: r.store,
      retailerSku: retailerSku(r),
      valueCents: x.value, costCents: x.cost, units: 1,
    };
  }
  for (const c of list) {
    if (products[c.key]) throw new Error(`console key ${c.key} is also an everyday product`);
    products[c.key] = {
      brand: consoleBrand(c), product: c.name, type: 'Console', platform: c.platform,
      retailer: storeId(c.store), retailerSku: c.sku ?? c.name, valueCents: consoleItem(c).value, costCents: consoleItem(c).cost, units: 1, chase: c.group,
    };
  }
  for (const keys of Object.values(pools)) keys.sort((a, b) => (products[b] as { valueCents: number }).valueCents - (products[a] as { valueCents: number }).valueCents || a.localeCompare(b));
  const out = {
    version: 1,
    packs: packs.map(({ slug, name, tier, price, pool, ev, classicShape, offerWild, chaseOneIn }) => ({ slug, name, tier, price, pool, ev, classicShape, ...(offerWild === false ? { offerWild } : {}), chaseOneIn })),
    stockModel: 'buy_on_win',
    consoles: list.map((c) => ({ key: c.key, name: c.name, store: storeId(c.store), sku: c.sku, platform: c.platform, priceCents: Math.round(c.price * 100), group: c.group, confirmed: c.confirmed })),
    products: Object.fromEntries(Object.entries(products).sort(([a], [b]) => a.localeCompare(b))),
    pools,
  };
  parseGamingCatalog(out);
  writeFileSync(CATALOG, JSON.stringify(out, null, 1) + '\n');
  console.log(`Wrote ${CATALOG}: ${Object.keys(products).length} products.`);
  const unconfirmed = list.filter((c) => !c.confirmed);
  if (unconfirmed.length) console.log(`Unconfirmed consoles (packs can't launch until each is confirmed): ${unconfirmed.map((c) => `${c.key} ${c.name} $${c.price.toFixed(2)}`).join('; ')}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
