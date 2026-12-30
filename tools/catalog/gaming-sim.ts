// Gaming packs: exact expected values, then seeded Monte Carlo on the weights the repo really solves.
//   pnpm exec tsx tools/catalog/gaming-sim.ts [--seed 20261230] [--pulls 10000000] [--runs 10000] [--players 100000]
// Writes docs/designs/gaming-sim/{pulls,business,players,stress,sensitivity}.csv. No DB or network.
// Weights come from solveLevel (packages/core/src/packs/chase.ts) with the same inputs apps/api/src/stock.ts
// gives it, so these are the odds a seeded pack would publish. Everything about cost is modeled:
// see docs/designs/gaming-research.md for where each number comes from.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import catalogJson from '../../packages/categories/gaming/data/catalog.json' with { type: 'json' };
import { parseGamingCatalog } from '../../packages/categories/gaming/src/index';
import { CHASE_GROUPS, levelChaseOdds, solveLevel, type ChaseGroup, type ChaseGroupOdds } from '../../packages/core/src/packs/chase';
import { VOLATILITIES, type Volatility } from '../../packages/core/src/packs/volatility';
import { MODELED_DELIVERY } from './gaming-packs';

const arg = (name: string, fallback: number) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? Number(process.argv[i + 1]) : fallback;
};
const SEED = arg('seed', 20261230);
const PULLS = arg('pulls', 10_000_000);
const RUNS = arg('runs', 10_000);
const PLAYERS = arg('players', 100_000);
const OUT = process.env.SIM_OUT ?? "docs/designs/gaming-sim";

// Modeled costs, cents. Whop: $0.37 + 4.7% of 107% of the deposit; one deposit of the pack price per pack.
const depositFee = (cents: number) => 37 + 0.047 * 1.07 * cents;
const TAX = 0.075;
const PLAYER_SHIP_FEE = 999;
/** A winner who ships tops up the $9.99 fee with a minimum $10 deposit (assumption: every shipment). */
const SHIP_TOPUP_FEE = depositFee(1000);
/** Store delivery to the winner, per product, from docs/designs/gaming-products-full.csv, then gaming-prices.csv (each store's own shipping page, or modeled where marked). */
/** The store's own price in cents, before the price job rounds it up to the dollar (VALUE=exact simulates that). */
let EXACT = new Map<string, number>();
/** Christmas and winter items, which sell out or are cleared after the season. NO_SEASONAL=1 simulates the packs without them. */
let SEASONAL = new Set<string>();
/** Character figures (Funko, amiibo, character ornaments, plush, pins and badges). NO_FIGURES=1 simulates the packs without them. */
let FIGURES = new Set<string>();
const isFigure = (type: string, name: string, retailer: string) =>
  retailer === 'funko' || /amiibo|ornament|plush|\bpins?\b|badge|figure|figurine|statue/i.test(name) || (type === 'Collectible' && retailer !== 'razer');
const DELIVERY = (() => {
  const parse = (line: string) => {
    const out: string[] = [];
    let cur = '', quoted = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i]!;
      if (quoted) { if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') quoted = false; else cur += ch; }
      else if (ch === '"') quoted = true;
      else if (ch === ',') { out.push(cur); cur = ''; }
      else cur += ch;
    }
    return [...out, cur];
  };
  const read = (file: string) => readFileSync(file, 'utf8').trim().split(/\r?\n/).map(parse);
  const [head, ...lines] = read('docs/designs/gaming-prices.csv');
  const k = head!.indexOf('key'), d = head!.indexOf('shipping_to_winner_usd'), v = head!.indexOf('regular_price_usd');
  const z = head!.indexOf('seasonal');
  SEASONAL = new Set(lines.filter((c) => c[z] === 'yes').map((c) => c[k]!));
  const t = head!.indexOf('type'), n = head!.indexOf('name'), r = head!.indexOf('retailer_id');
  FIGURES = new Set(lines.filter((c) => isFigure(c[t]!, c[n]!, c[r]!)).map((c) => c[k]!));
  EXACT = new Map(lines.map((c) => [c[k]!, Math.round(Number(c[v]) * 100)] as const));
  const delivery = new Map(lines.map((c) => [c[k]!, Math.round(Number(c[d]) * 100)] as const));
  // The full product list is what the packs are built from, so its figures win.
  const [top, ...rows] = read('docs/designs/gaming-products-full.csv');
  const at = (name: string) => top!.indexOf(name);
  for (const c of rows) {
    const key = c[at('key')]!, ship = c[at('shipping_usd')]!;
    delivery.set(key, ship === '' ? MODELED_DELIVERY.item : Math.round(Number(ship) * 100));
    EXACT.set(key, Math.round(Number(c[at('current_price_usd')] || c[at('regular_price_usd')]) * 100));
    if (isFigure(c[at('type')]!, c[at('name')]!, c[at('store')]!)) FIGURES.add(key);
  }
  return delivery;
})();
/** Sell-back steps (DEFAULT_BUYBACK_POLICY): 100% for 2 minutes, 90% to 24 hours, 80% after. */
const BLENDS: Record<string, { at100: number; at90: number; at80: number; ship: number }> = {
  // Assumptions, not measurements: no gaming sales have happened.
  blend_quick_sell: { at100: 0.7, at90: 0.1, at80: 0.05, ship: 0.15 },
  blend_ship_heavy: { at100: 0.4, at90: 0.1, at80: 0.1, ship: 0.4 },
};

type Row = { key: string; title: string; type: string; value: number; cost: number; delivery: number; chase: ChaseGroup | null };
type Level = { pack: string; price: number; level: Volatility; oneIn: Partial<Record<ChaseGroup, number | null>> | null; rows: Row[]; weights: number[] };

interface Stress { console?: number; cost?: number; delivery?: number; drop?: (rows: Row[]) => Row[] }

const shipCost = (r: Row, s: Stress = {}) => {
  const cost = r.cost * (s.cost ?? 1) * (r.chase ? s.console ?? 1 : 1);
  return cost * (1 + TAX) + r.delivery + (s.delivery ?? 0) - PLAYER_SHIP_FEE + SHIP_TOPUP_FEE;
};
const outcomes = (r: Row, s: Stress = {}) => {
  const ship = shipCost(r, s);
  const out: Record<string, number> = { sold_back: r.value, shipped: ship, worst_mix: Math.max(r.value, ship) };
  for (const [name, b] of Object.entries(BLENDS)) out[name] = b.at100 * r.value + b.at90 * 0.9 * r.value + b.at80 * 0.8 * r.value + b.ship * ship;
  return out;
};
const SCENARIOS = ['sold_back', 'shipped', 'worst_mix', ...Object.keys(BLENDS)];

const catalog = parseGamingCatalog(catalogJson);
const fail = (key: string): never => { throw new Error(`${key} has no row in gaming-products-full.csv`); };

function rowsFor(pool: string): Row[] {
  return catalog.pools[pool]!.filter((c) => !(process.env.NO_SEASONAL && SEASONAL.has(c.key)) && !(process.env.NO_FIGURES && FIGURES.has(c.key))).flatMap((c) => {
    const type = (c.unitAttributes(0) as { type: string }).type;
    // A console from the console list is priced there, and its delivery is modeled.
    const named = !!c.chase;
    const value = process.env.VALUE === 'exact' ? (named ? Number(c.costCents) : EXACT.get(c.key) ?? fail(c.key)) : Number(c.valueCents);
    return Array.from({ length: c.units }, () => ({ key: c.key, title: c.title, type, value, cost: Number(c.costCents ?? c.valueCents), delivery: named ? MODELED_DELIVERY.console : DELIVERY.get(c.key) ?? fail(c.key), chase: c.chase ?? null }));
  });
}

function solve(pack: (typeof catalog.packs)[number], rows: Row[], level: Volatility, odds: ChaseGroupOdds | null): Level | string {
  if (level === 'wild' && pack.offerWild === false) return 'not offered';
  const target = pack.targetEvBps!;
  const band = { priceCents: pack.priceCents, targetEvBps: target, evBandLowBps: target - 500, evBandHighBps: target + 500 };
  const r = solveLevel(rows.map((x) => BigInt(x.value)), rows.map((x) => x.chase), band, level, level === 'wild' ? 'standard' : pack.classicShape, levelChaseOdds(odds, level));
  if (!r.ok) return r.reason;
  return { pack: pack.slug, price: Number(pack.priceCents), level, oneIn: levelChaseOdds(odds, level), rows, weights: r.weights };
}

// sfc32, seeded through splitmix32: fast, reproducible, and good enough for these sample sizes.
function rng(seed: number) {
  let s = seed >>> 0;
  const sm = () => { s = (s + 0x9e3779b9) >>> 0; let z = s; z = Math.imul(z ^ (z >>> 16), 0x85ebca6b); z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35); return (z ^ (z >>> 16)) >>> 0; };
  let a = sm(), b = sm(), c = sm(), d = sm();
  const u32 = () => { const t = (((a + b) >>> 0) + d) >>> 0; d = (d + 1) >>> 0; a = b ^ (b >>> 9); b = (c + (c << 3)) >>> 0; c = (c << 21) | (c >>> 11); c = (c + t) >>> 0; return t >>> 0; };
  return () => (u32() * 2 ** 21 + (u32() >>> 11)) / 2 ** 53;
}
const seedFor = (...parts: (string | number)[]) => [...parts.join('|')].reduce((h, ch) => Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0, SEED >>> 0);

function sampler(weights: number[]) {
  const cum = new Float64Array(weights.length);
  let t = 0;
  weights.forEach((w, i) => { t += w; cum[i] = t; });
  if (t >= 2 ** 53) throw new Error('total weight too large for exact float sampling');
  return (u: number) => {
    const x = Math.floor(u * t);
    let lo = 0, hi = cum.length - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (cum[m]! > x) hi = m; else lo = m + 1; }
    return lo;
  };
}

const pct = (xs: Float64Array, q: number) => xs[Math.min(xs.length - 1, Math.floor(q * xs.length))]!;
const f = (x: number, d = 4) => (Number.isFinite(x) ? +x.toFixed(d) : '');
const csv = (rows: Record<string, unknown>[]) => { const keys = [...new Set(rows.flatMap((r) => Object.keys(r)))]; return [keys.join(','), ...rows.map((r) => keys.map((k) => r[k] ?? '').map((v) => (typeof v === 'string' && /[",]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)).join(','))].join('\n') + '\n'; };

function exact(l: Level, s: Stress = {}) {
  const W = l.weights.reduce((a, b) => a + b, 0);
  const p = l.weights.map((w) => w / W);
  const fee = depositFee(l.price);
  const m: Record<string, number> = {};
  for (const sc of SCENARIOS) m[sc] = 100 * (1 - (p.reduce((a, pi, i) => a + pi * outcomes(l.rows[i]!, s)[sc]!, 0) + fee) / l.price);
  const byKey = new Map<string, number>();
  l.rows.forEach((r, i) => byKey.set(r.key, (byKey.get(r.key) ?? 0) + p[i]!));
  const top = [...byKey.entries()].sort((a, b) => b[1] - a[1])[0]!;
  return {
    ev_pct: 100 * p.reduce((a, pi, i) => a + pi * l.rows[i]!.value, 0) / l.price,
    at_price_pct: 100 * p.reduce((a, pi, i) => a + (l.rows[i]!.value >= l.price ? pi : 0), 0),
    under_half_pct: 100 * p.reduce((a, pi, i) => a + (l.rows[i]!.value * 2 < l.price ? pi : 0), 0),
    chase_pct: 100 * p.reduce((a, pi, i) => a + (l.rows[i]!.chase ? pi : 0), 0),
    chase_new_pct: 100 * p.reduce((a, pi, i) => a + (l.rows[i]!.chase === 'new' ? pi : 0), 0),
    chase_retro_pct: 100 * p.reduce((a, pi, i) => a + (l.rows[i]!.chase === 'retro' ? pi : 0), 0),
    repeat_pct: 100 * [...byKey.values()].reduce((a, q) => a + q * q, 0),
    top_key: top[0], top_pct: 100 * top[1], margins: m,
    everyday_ev_pct: 100 * p.reduce((a, pi, i) => a + (l.rows[i]!.chase ? 0 : pi * l.rows[i]!.value), 0) / l.price,
    everyday_at_price_pct: 100 * p.reduce((a, pi, i) => a + (!l.rows[i]!.chase && l.rows[i]!.value >= l.price ? pi : 0), 0),
  };
}

function pulls(l: Level) {
  const draw = sampler(l.weights);
  const u = rng(seedFor('pulls', l.pack, l.level));
  const costs = l.rows.map((r) => outcomes(r));
  const fee = depositFee(l.price);
  let sv = 0, sv2 = 0, atp = 0, ch = 0, rep = 0, prev = -1;
  const sc = Object.fromEntries(SCENARIOS.map((k) => [k, [0, 0]])) as Record<string, number[]>;
  const counts = new Float64Array(l.rows.length);
  for (let n = 0; n < PULLS; n++) {
    const i = draw(u());
    const r = l.rows[i]!;
    sv += r.value; sv2 += r.value * r.value;
    if (r.value >= l.price) atp++;
    if (r.chase) ch++;
    counts[i]!++;
    if (i === prev) rep++;
    prev = i;
    for (const k of SCENARIOS) { const c = costs[i]![k]!; sc[k]![0]! += c; sc[k]![1]! += c * c; }
  }
  const N = PULLS;
  const ci = (sum: number, sq: number) => 1.96 * Math.sqrt(Math.max(0, sq / N - (sum / N) ** 2) / N);
  const prop = (k: number) => [100 * k / N, 196 * Math.sqrt((k / N) * (1 - k / N) / N)] as const;
  const top = counts.indexOf(Math.max(...counts));
  const out: Record<string, number | string> = {
    ev_pct_mc: 100 * sv / N / l.price, ev_pct_ci95: 100 * ci(sv, sv2) / l.price,
    at_price_pct_mc: prop(atp)[0], at_price_ci95: prop(atp)[1],
    chase_pct_mc: prop(ch)[0], chase_ci95: prop(ch)[1],
    top_item_mc: l.rows[top]!.key, top_item_pct_mc: 100 * counts[top]! / N,
    repeat_pct_mc: prop(rep)[0], repeat_ci95: prop(rep)[1],
  };
  for (const k of SCENARIOS) { out[`margin_${k}_mc`] = 100 * (1 - (sc[k]![0]! / N + fee) / l.price); out[`margin_${k}_ci95`] = 100 * ci(sc[k]![0]!, sc[k]![1]!) / l.price; }
  return out;
}

const SIZES = [100, 1_000, 10_000];
function business(l: Level, s: Stress = {}, runs = RUNS, sizes = SIZES, scenarios = SCENARIOS) {
  const draw = sampler(l.weights);
  const u = rng(seedFor('business', l.pack, l.level, JSON.stringify(s, (_k, v) => (typeof v === 'function' ? 'fn' : v))));
  const net = l.rows.map((r) => { const o = outcomes(r, s); return scenarios.map((k) => l.price - depositFee(l.price) - o[k]!); });
  const S = scenarios.length, Z = sizes.length;
  const profit = sizes.map(() => scenarios.map(() => new Float64Array(runs)));
  const dd = sizes.map(() => scenarios.map(() => new Float64Array(runs)));
  const early = new Uint8Array(runs);
  const max = sizes[Z - 1]!;
  for (let run = 0; run < runs; run++) {
    const cum = new Float64Array(S), low = new Float64Array(S);
    let z = 0;
    for (let n = 1; n <= max; n++) {
      const i = draw(u());
      if (n <= 100 && l.rows[i]!.chase) early[run] = 1;
      const v = net[i]!;
      for (let k = 0; k < S; k++) { cum[k]! += v[k]!; if (cum[k]! < low[k]!) low[k] = cum[k]!; }
      if (n === sizes[z]) { for (let k = 0; k < S; k++) { profit[z]![k]![run] = cum[k]!; dd[z]![k]![run] = -low[k]!; } z++; }
    }
  }
  const out: Record<string, number | string>[] = [];
  sizes.forEach((size, z) => scenarios.forEach((sc, k) => {
    const pr = profit[z]![k]!, d = dd[z]![k]!;
    let withC = 0, nC = 0, without = 0;
    if (size === 100) for (let r = 0; r < runs; r++) { if (early[r]) { withC += pr[r]!; nC++; } else without += pr[r]!; }
    const mean = pr.reduce((a, b) => a + b, 0) / runs;
    const loss = pr.filter((x) => x < 0).length / runs;
    pr.sort(); d.sort();
    out.push({
      pack: l.pack, level: l.level, packs: size, scenario: sc, runs,
      mean_profit_usd: f(mean / 100, 2), p1_usd: f(pct(pr, 0.01) / 100, 2), p5_usd: f(pct(pr, 0.05) / 100, 2), p50_usd: f(pct(pr, 0.5) / 100, 2), p95_usd: f(pct(pr, 0.95) / 100, 2),
      loss_pct: f(100 * loss, 2), worst_drawdown_usd: f(d[runs - 1]! / 100, 2), reserve_99_usd: f(pct(d, 0.99) / 100, 2),
      console_in_first_100_pct: size === 100 ? f(100 * nC / runs, 2) : '',
      mean_profit_if_console_usd: size === 100 && nC ? f(withC / nC / 100, 2) : '',
      mean_profit_if_none_usd: size === 100 && nC < runs ? f(without / (runs - nC) / 100, 2) : '',
    });
  }));
  return out;
}

const KS = [1, 3, 5, 10, 25];
function players(l: Level) {
  const draw = sampler(l.weights);
  const u = rng(seedFor('players', l.pack, l.level));
  const keys = l.rows.map((r) => r.key);
  const idx = new Map([...new Set(keys)].map((k, i) => [k, i]));
  const kid = keys.map((k) => idx.get(k)!);
  const stamp = new Int32Array(idx.size).fill(-1);
  const ret = KS.map(() => new Float64Array(PLAYERS));
  const none = KS.map(() => 0), dup = KS.map(() => 0), con = KS.map(() => 0);
  for (let p = 0; p < PLAYERS; p++) {
    let v = 0, hit = false, d = false, c = false, j = 0;
    for (let n = 1; n <= KS[KS.length - 1]!; n++) {
      const i = draw(u());
      const r = l.rows[i]!;
      v += r.value; if (r.value >= l.price) hit = true; if (r.chase) c = true;
      if (stamp[kid[i]!] === p) d = true; else stamp[kid[i]!] = p;
      if (n === KS[j]) { ret[j]![p] = v / (n * l.price); if (!hit) none[j]!++; if (d) dup[j]!++; if (c) con[j]!++; j++; }
    }
  }
  return KS.map((k, j) => {
    const r = ret[j]!.sort();
    return { pack: l.pack, level: l.level, packs_opened: k, players: PLAYERS, median_return_pct: f(100 * pct(r, 0.5), 2), p25_return_pct: f(100 * pct(r, 0.25), 2), p75_return_pct: f(100 * pct(r, 0.75), 2), no_prize_at_price_pct: f(100 * none[j]! / PLAYERS, 2), any_duplicate_pct: f(100 * dup[j]! / PLAYERS, 2), any_console_pct: f(100 * con[j]! / PLAYERS, 3) };
  });
}

function main() {
  mkdirSync(OUT, { recursive: true });
  const levels: Level[] = [];
  const pullRows: Record<string, unknown>[] = [];
  for (const pack of catalog.packs) {
    const rows = rowsFor(pack.pool);
    for (const level of VOLATILITIES) {
      const l = solve(pack, rows, level, pack.chaseOneIn ?? null);
      if (typeof l === 'string') { pullRows.push({ pack: pack.slug, level, status: l }); continue; }
      levels.push(l);
      const e = exact(l);
      const mc = pulls(l);
      const row: Record<string, unknown> = {
        pack: l.pack, price_usd: l.price / 100, level, status: 'ok', items: new Set(rows.map((r) => r.key)).size, new_one_in: l.oneIn?.new ?? '', retro_one_in: l.oneIn?.retro ?? '', pulls: PULLS,
        ev_pct: f(e.ev_pct), ev_pct_mc: f(mc.ev_pct_mc as number), ev_pct_ci95: f(mc.ev_pct_ci95 as number),
        under_half_pct: f(e.under_half_pct), at_price_pct: f(e.at_price_pct), at_price_pct_mc: f(mc.at_price_pct_mc as number), at_price_ci95: f(mc.at_price_ci95 as number),
        chase_new_pct: f(e.chase_new_pct), chase_retro_pct: f(e.chase_retro_pct), chase_pct: f(e.chase_pct), chase_pct_mc: f(mc.chase_pct_mc as number), chase_ci95: f(mc.chase_ci95 as number),
        top_item: e.top_key, top_item_pct: f(e.top_pct), top_item_mc: mc.top_item_mc, top_item_pct_mc: f(mc.top_item_pct_mc as number),
        repeat_pct: f(e.repeat_pct), repeat_pct_mc: f(mc.repeat_pct_mc as number), repeat_ci95: f(mc.repeat_ci95 as number),
        everyday_ev_pct: f(e.everyday_ev_pct), everyday_at_price_pct: f(e.everyday_at_price_pct),
      };
      for (const k of SCENARIOS) { row[`margin_${k}`] = f(e.margins[k]!); row[`margin_${k}_mc`] = f(mc[`margin_${k}_mc`] as number); row[`margin_${k}_ci95`] = f(mc[`margin_${k}_ci95`] as number); }
      row.mc_within_ci = Math.abs(e.ev_pct - (mc.ev_pct_mc as number)) <= (mc.ev_pct_ci95 as number) && Math.abs(e.chase_pct - (mc.chase_pct_mc as number)) <= (mc.chase_ci95 as number) ? 'yes' : 'no';
      pullRows.push(row);
      console.error(`pulls ${l.pack} ${level} done`);
    }
  }
  writeFileSync(`${OUT}/pulls.csv`, csv(pullRows));

  // Top 10 items and share by type, per pack and level, at the exact solved odds.
  const top10: Record<string, unknown>[] = [], types: Record<string, unknown>[] = [];
  for (const l of levels) {
    const W = l.weights.reduce((a, b) => a + b, 0), byKey = new Map<string, [Row, number]>(), byType = new Map<string, number>();
    l.rows.forEach((r, i) => { const q = l.weights[i]! / W; byKey.set(r.key, [r, (byKey.get(r.key)?.[1] ?? 0) + q]); byType.set(r.type, (byType.get(r.type) ?? 0) + q); });
    [...byKey.values()].sort((a, b) => b[1] - a[1]).slice(0, 10).forEach(([r, q], n) => top10.push({ pack: l.pack, level: l.level, rank: n + 1, key: r.key, title: r.title, type: r.type, value_usd: r.value / 100, pct: f(100 * q), one_in: f(1 / q, 1) }));
    for (const [t, q] of [...byType.entries()].sort((a, b) => b[1] - a[1])) types.push({ pack: l.pack, level: l.level, type: t, pct: f(100 * q) });
  }
  writeFileSync(`${OUT}/top10.csv`, csv(top10));
  writeFileSync(`${OUT}/types.csv`, csv(types));

  // Owner option, not a recommendation: the highest Classic payout target (0.25-point steps) whose worst-mix margin is at least 4%.
  const options: Record<string, unknown>[] = [];
  for (const pack of catalog.packs) {
    const rows = rowsFor(pack.pool), base = solve(pack, rows, 'classic', pack.chaseOneIn ?? null);
    let found: Record<string, unknown> = { pack: pack.slug, status: 'no target from the current one down to 60% reaches 4%' };
    for (let bps = pack.targetEvBps!; bps >= 6000; bps -= 25) {
      const l = solve({ ...pack, targetEvBps: bps }, rows, 'classic', pack.chaseOneIn ?? null);
      if (typeof l === 'string') continue;
      const e = exact(l), b = typeof base === 'string' ? null : exact(base);
      if (e.margins.worst_mix! < 4) continue;
      found = { pack: pack.slug, status: 'ok', current_target_pct: pack.targetEvBps! / 100, option_target_pct: bps / 100, ev_pct: f(e.ev_pct), margin_worst_mix: f(e.margins.worst_mix!), margin_sold_back: f(e.margins.sold_back!), margin_shipped: f(e.margins.shipped!),
        everyday_ev_pct: f(e.everyday_ev_pct), everyday_ev_pct_now: b ? f(b.everyday_ev_pct) : '', at_price_pct: f(e.at_price_pct), at_price_pct_now: b ? f(b.at_price_pct) : '', under_half_pct: f(e.under_half_pct), under_half_pct_now: b ? f(b.under_half_pct) : '', top_item: e.top_key, top_item_pct: f(e.top_pct) };
      break;
    }
    options.push(found);
  }
  writeFileSync(`${OUT}/options.csv`, csv(options));

  writeFileSync(`${OUT}/players.csv`, csv(levels.flatMap(players)));
  console.error('players done');
  writeFileSync(`${OUT}/business.csv`, csv(levels.flatMap((l) => { const b = business(l); console.error(`business ${l.pack} ${l.level} done`); return b; })));

  // Stress: re-solve where the pool changes, exact margins, and 10,000 runs of 1,000 packs at the worst mix.
  const stresses: [string, Stress][] = [
    ['base', {}], ['console_cost_+10%', { console: 1.1 }], ['console_cost_+25%', { console: 1.25 }], ['all_costs_+10%', { cost: 1.1 }],
    ['delivery_+$5', { delivery: 500 }],
    ['top_3_everyday_out', { drop: (rs) => { const top = new Set([...rs].filter((r) => !r.chase).sort((a, b) => b.value - a.value).slice(0, 3).map((r) => r.key)); return rs.filter((r) => !top.has(r.key)); } }],
    ['10%_items_gone', { drop: (rs) => { const u = rng(seedFor('gone', rs.length)); const keys = [...new Set(rs.filter((r) => !r.chase).map((r) => r.key))]; const gone = new Set(keys.sort(() => u() - 0.5).slice(0, Math.ceil(keys.length / 10))); return rs.filter((r) => !gone.has(r.key)); } }],
    ...CHASE_GROUPS.map((g): [string, Stress] => [`top_${g}_console_out`, { drop: (rs) => { const top = [...rs].filter((r) => r.chase === g).sort((a, b) => b.value - a.value)[0]?.key; return rs.filter((r) => r.key !== top); } }]),
  ];
  const stressRows: Record<string, unknown>[] = [];
  for (const pack of catalog.packs) {
    for (const [name, s] of stresses) {
      const rows = s.drop ? s.drop(rowsFor(pack.pool)) : rowsFor(pack.pool);
      for (const level of VOLATILITIES) {
        const l = solve(pack, rows, level, pack.chaseOneIn ?? null);
        if (typeof l === 'string') { stressRows.push({ pack: pack.slug, stress: name, level, status: l }); continue; }
        const e = exact(l, s);
        const b = business(l, s, RUNS, [1_000], ['worst_mix'])[0]!;
        stressRows.push({ pack: pack.slug, stress: name, level, status: 'ok', ev_pct: f(e.ev_pct), ...Object.fromEntries(SCENARIOS.map((k) => [`margin_${k}`, f(e.margins[k]!)])), worst_mix_1000_packs_p5_usd: b.p5_usd, worst_mix_1000_packs_loss_pct: b.loss_pct, worst_mix_1000_packs_reserve_99_usd: b.reserve_99_usd });
      }
    }
    // Refunds and chargebacks: a share of packs refunded in full after the prize (assumption: prize already paid out), plus a $15 dispute fee.
    for (const rate of [0.01, 0.03]) for (const level of VOLATILITIES) {
      const l = solve(pack, rowsFor(pack.pool), level, pack.chaseOneIn ?? null);
      if (typeof l === 'string') continue;
      const e = exact(l);
      const hit = 100 * rate * (l.price + 1500) / l.price;
      stressRows.push({ pack: pack.slug, stress: `chargebacks_${rate * 100}%`, level, status: 'ok', ev_pct: f(e.ev_pct), ...Object.fromEntries(SCENARIOS.map((k) => [`margin_${k}`, f(e.margins[k]! - hit)])), worst_mix_1000_packs_p5_usd: '', worst_mix_1000_packs_loss_pct: '', worst_mix_1000_packs_reserve_99_usd: '' });
    }
    // Demand tilted toward Wild: the pack's blended margin at a level mix (assumption: base 15/70/15, tilted 10/40/50).
    for (const [name, mix] of [['demand_base_15/70/15', { steady: 0.15, classic: 0.7, wild: 0.15 }], ['demand_wild_10/40/50', { steady: 0.1, classic: 0.4, wild: 0.5 }]] as const) {
      const per = VOLATILITIES.map((level) => solve(pack, rowsFor(pack.pool), level, pack.chaseOneIn ?? null));
      if (per.some((x) => typeof x === 'string')) continue;
      const ms = per.map((x) => exact(x as Level).margins);
      stressRows.push({ pack: pack.slug, stress: name, level: 'mix', status: 'ok', ev_pct: '', ...Object.fromEntries(SCENARIOS.map((k) => [`margin_${k}`, f(VOLATILITIES.reduce((a, lv, i) => a + mix[lv] * ms[i]![k]!, 0))])), worst_mix_1000_packs_p5_usd: '', worst_mix_1000_packs_loss_pct: '', worst_mix_1000_packs_reserve_99_usd: '' });
    }
    console.error(`stress ${pack.slug} done`);
  }
  writeFileSync(`${OUT}/stress.csv`, csv(stressRows));

  // New-console odds sensitivity (retro odds as published): the everyday prizes left over, margins, and the reserve, per alternative.
  const alts: [Volatility, number][] = [['classic', 500], ['classic', 750], ['classic', 1000], ['steady', 750], ['steady', 1000], ['steady', 1500], ['steady', 2000], ['wild', 150], ['wild', 200], ['wild', 250], ['wild', 300], ['wild', 400]];
  const sens: Record<string, unknown>[] = [];
  for (const pack of catalog.packs) for (const [level, oneIn] of alts) {
    const l = solve(pack, rowsFor(pack.pool), level, { ...pack.chaseOneIn, new: { steady: oneIn, classic: oneIn, wild: oneIn } });
    if (typeof l === 'string') { sens.push({ pack: pack.slug, level, new_one_in: oneIn, status: l }); continue; }
    const e = exact(l);
    const b = business(l, {}, RUNS, [1_000], ['worst_mix'])[0]!;
    sens.push({ pack: pack.slug, level, new_one_in: oneIn, status: 'ok', ev_pct: f(e.ev_pct), chase_pct: f(e.chase_pct), everyday_ev_pct: f(e.everyday_ev_pct), everyday_at_price_pct: f(e.everyday_at_price_pct), top_item: e.top_key, top_item_pct: f(e.top_pct), ...Object.fromEntries(SCENARIOS.map((k) => [`margin_${k}`, f(e.margins[k]!)])), worst_mix_1000_packs_loss_pct: b.loss_pct, worst_mix_1000_packs_reserve_99_usd: b.reserve_99_usd });
  }
  writeFileSync(`${OUT}/sensitivity.csv`, csv(sens));
  writeFileSync(`${OUT}/README.md`, `# Gaming simulation output\n\nGenerated by \`pnpm exec tsx tools/catalog/gaming-sim.ts --seed ${SEED} --pulls ${PULLS} --runs ${RUNS} --players ${PLAYERS}\` from \`packages/categories/gaming/data/catalog.json\`.\nEvery cost figure is modeled; see docs/designs/gaming-research.md.\n`);
}

main();
