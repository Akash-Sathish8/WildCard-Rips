/**
 * Made-up history in exactly the shape of the real input, for working on the dashboard and testing
 * it. The dashboard says "Sample data" on every page built from it. Same seed, same history.
 */
import { easternDay, recycled } from './model';
import type { Statement } from './serving';
import type { Raw } from './source';

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DAY = 86_400_000;
const MIN = 60_000;
/** Category, shelves, prices, and how often it is picked. */
const SHOP: [category: string, shelves: string[], prices: number[], weight: number][] = [
  ['fragrances', ['him', 'her'], [500, 1500, 2500, 10000, 25000], 48],
  ['gaming', [''], [1500, 2500], 18],
  ['makeup', ['her'], [1500, 2500, 5000, 10000], 14],
  ['wallets', ['him'], [7500, 15000], 8],
  ['tech', ['vault'], [5000, 20000], 7],
  ['golf', ['vault'], [5000, 15000], 5],
];
const NAMES: Record<number, string> = { 500: 'Joker' };
const STEPS = ['Deuce', 'Jack', 'King', 'Ace'];
const STATES: [string, number][] = [['NC', 30], ['TX', 14], ['FL', 12], ['CA', 11], ['NY', 9], ['GA', 8], ['VA', 6], ['OH', 5], ['TN', 5]];
const CREATORS: [string | null, number][] = [[null, 50], ['sample_scents', 22], ['sample_unboxes', 16], ['sample_daily', 12]];
const HOURS = [3, 2, 1, 1, 1, 1, 1, 2, 3, 3, 4, 5, 7, 6, 5, 5, 6, 7, 9, 11, 14, 15, 13, 7];

export function sample(opts: { now: number; seed?: number; days?: number }): Raw {
  const rand = rng(opts.seed ?? 7);
  const span = opts.days ?? 75;
  const pick = <V>(list: readonly (readonly [V, number])[]): V => {
    let r = rand() * list.reduce((s, [, w]) => s + w, 0);
    for (const [v, w] of list) if ((r -= w) <= 0) return v;
    return list[0]![0];
  };
  const between = (a: number, b: number) => a + rand() * (b - a);
  let seq = 0;
  const id = (prefix: string) => `${prefix}${String(++seq).padStart(6, '0')}`;
  const raw: Raw = { players: [], pulls: [], packs: [], items: [], deposits: [], reversals: [], withdrawals: [], shipments: [], moves: [], jobs: [] };

  const pool: { pack: Raw['packs'][number]; items: { id: string; value: number }[] }[] = [];
  for (const [category, shelves, prices] of SHOP) for (const shelf of shelves) {
    let step = 0;
    for (const price of prices) {
      const pack = { id: id('k'), slug: `${category}-${shelf}-${price}`, name: NAMES[price] ?? STEPS[step++]!, category, tier: 'core', shelf, price_cents: price, status: 'active', target_bps: price === 500 ? 7200 : 8800, paused_by: null, paused_at: null };
      raw.packs.push(pack);
      const items = [0.35, 0.45, 0.6, 0.75, 0.95, 1.3, 2.4, 6].map((m, i) => {
        const item = { id: id('i'), title: `Sample ${category.replace(/s$/, '')} ${pack.name[0]}${i + 1}`, product_key: null, brand: ['Maison Sample', 'Atelier Test', 'House of Demo'][i % 3]! };
        raw.items.push(item);
        return { id: item.id, value: Math.round((price * m) / 50) * 50 };
      });
      pool.push({ pack, items });
    }
  }
  const LUCK = [22, 24, 17, 13, 10, 8, 4.5, 1.5].map((w, i) => [i, w] as const);

  const visit = (p: Raw['players'][number], start: number, sells: number): void => {
    let t = start;
    const move = (kind: string, cents: number) => {
      p.balance_cents! += cents;
      raw.moves.push({ id: ++seq, player_key: p.player_key, kind, amount_cents: cents, created_at: t });
    };
    const packs = 1 + Math.floor(rand() ** 2 * 6);
    for (let k = 0; k < packs && t < opts.now; k++) {
      const category = pick(SHOP.map((s) => [s[0], s[3]] as const));
      const here = pool.filter((x) => x.pack.category === category);
      const chosen = here[Math.floor(rand() ** 2.2 * here.length)]!;
      const price = chosen.pack.price_cents!;
      if (p.balance_cents! < price) {
        const amount = [1500, 2500, 5000, 10000, 25000].find((a) => a >= price - p.balance_cents!) ?? price;
        const failed = rand() < 0.08;
        const deposit = { id: id('d'), player_key: p.player_key, provider: 'whop', amount_cents: amount, status: failed ? 'failed' : 'succeeded', declines: failed ? 1 : 0, charging: 0, after_fees_cents: failed ? null : Math.round(amount * 0.962) - 30, created_at: t, updated_at: t + 8000, credited_at: failed ? null : t + 8000 };
        raw.deposits.push(deposit);
        t += 8000;
        if (failed) return;
        move('deposit', amount);
        p.unplayed_cents! += amount;
        if (rand() < 0.012 && t + 5 * DAY < opts.now) {
          // Refunded a few days later: the ledger takes what is left and the rest is owed.
          raw.reversals.push({ id: id('v'), deposit_id: deposit.id, kind: 'deposit_reversed', amount_cents: 0, created_at: t + 5 * DAY });
        }
      }
      t += between(20_000, 90_000);
      if (t >= opts.now) return;
      move('pack_purchase', -price);
      p.unplayed_cents = Math.max(p.unplayed_cents! - price, 0);
      const got = chosen.items[pick(LUCK)]!;
      const pull: Raw['pulls'][number] = { id: id('r'), player_key: p.player_key, pack_id: chosen.pack.id, item_id: got.id, price_cents: price, value_cents: got.value, volatility: 'classic', status: 'revealed', decided_at: null, sold_for_cents: null, sold_at: null, created_at: t };
      raw.pulls.push(pull);
      t += between(5000, 40_000);
      if (rand() < 0.04 || t >= opts.now) continue;
      pull.decided_at = t;
      if (rand() < sells) {
        Object.assign(pull, { status: 'sold', sold_for_cents: got.value, sold_at: t });
        move('buyback', got.value);
      } else if (rand() < 0.35 && got.value >= 2500) {
        const age = opts.now - t;
        const sent = age > 3 * DAY;
        pull.status = sent ? 'shipped' : 'ship_requested';
        raw.shipments.push({ id: id('s'), player_key: p.player_key, pull_id: pull.id, status: age > 9 * DAY ? 'delivered' : sent ? 'shipped' : 'requested', fee_cents: 0, state: p.state, credited_cents: 0, credited_at: null, shipped_at: sent ? t + 2 * DAY : null, delivered_at: age > 9 * DAY ? t + 8 * DAY : null, created_at: t });
      } else pull.status = 'vaulted';
    }
    if (p.balance_cents! >= 4000 && p.unplayed_cents === 0 && rand() < 0.3) {
      t += between(30_000, 10 * MIN);
      if (t >= opts.now) return;
      const amount = Math.floor((p.balance_cents! * between(0.6, 1)) / 100) * 100;
      move('withdrawal_requested', -amount);
      const age = opts.now - t;
      const sent = age > 20 * MIN;
      raw.withdrawals.push({ id: id('w'), player_key: p.player_key, amount_cents: amount, status: sent ? 'paid' : 'requested', method: 'whop_bank', speed: rand() < 0.4 ? 'instant' : 'standard', waiting_for: null, delayed: 0, receive_cents: amount - 100, sent_at: sent ? t + 5 * MIN : null, arrived_at: age > 4 * DAY ? t + 3 * DAY : null, decided_at: sent ? t + 5 * MIN : null, created_at: t });
    }
  };

  const everyone: { p: Raw['players'][number]; back: number; sells: number; seen: number }[] = [];
  const midnight = Math.floor((opts.now - 5 * 60 * MIN) / DAY) * DAY + 5 * 60 * MIN;
  for (let back = span - 1; back >= 0; back--) {
    const start = midnight - back * DAY;
    const at = () => start + pick(HOURS.map((w, h) => [h, w] as const)) * 60 * MIN + between(0, 59 * MIN);
    for (const e of everyone) if (rand() < e.back * Math.exp(-(start - e.seen) / (25 * DAY))) {
      const when = at();
      if (when < opts.now) {
        visit(e.p, when, e.sells);
        e.seen = start;
      }
    }
    const joining = Math.round((1.5 + ((span - back) / span) * 5) * between(0.5, 1.5));
    for (let i = 0; i < joining; i++) {
      const joined = at();
      if (joined >= opts.now) continue;
      const p: Raw['players'][number] = {
        player_key: `p_${Array.from({ length: 24 }, () => Math.floor(rand() * 16).toString(16)).join('')}`, created_at: joined, age_band: pick([['18-20', 14], ['21-24', 30], ['25-34', 34], ['35-44', 15], ['45-54', 7]]),
        state: pick(STATES), kyc_status: 'none', signup_method: pick([['apple', 45], ['google', 30], ['email', 25]]), creator: pick(CREATORS), deleted: 0, demo: 0, staff: 0, held: 0, blocked: 0, unplayed_cents: 0, balance_cents: 0, owes_cents: 0,
      };
      raw.players.push(p);
      everyone.push({ p, back: rand() < 0.45 ? 0.01 : between(0.05, 0.3), sells: between(0.45, 0.95), seen: start });
      if (rand() < 0.62) visit(p, joined + between(MIN, 20 * MIN), 0.7);
    }
  }
  // Refunds take what the player still has; the rest is owed. (Recorded at their own time, against today's balance.)
  for (const r of raw.reversals) {
    const d = raw.deposits.find((x) => x.id === r.deposit_id)!;
    const p = raw.players.find((x) => x.player_key === d.player_key)!;
    const cash = Math.min(p.balance_cents!, d.amount_cents!);
    r.amount_cents = d.amount_cents;
    p.owes_cents! += d.amount_cents! - cash;
    if (cash) {
      p.balance_cents! -= cash;
      raw.moves.push({ id: ++seq, player_key: p.player_key, kind: 'deposit_reversed', amount_cents: -cash, created_at: r.created_at });
    }
  }
  // Checkouts opened and left.
  for (let k = 0; k < 9; k++) {
    const p = raw.players[Math.floor(rand() * raw.players.length)]!;
    const t = between(p.created_at!, opts.now - 2 * 60 * MIN);
    if (t > p.created_at!) raw.deposits.push({ id: id('d'), player_key: p.player_key, provider: 'whop', amount_cents: 2500, status: 'pending', declines: 0, charging: 0, after_fees_cents: null, created_at: t, updated_at: t, credited_at: null });
  }
  const { unplayed } = recycled(raw);
  for (const p of raw.players) p.unplayed_cents = unplayed.get(p.player_key!) ?? 0;
  raw.jobs = ['lane:tick', 'lane:payouts', 'reprice', 'db_verify', 'maintenance'].map((job) => ({ id: job, status: 'succeeded', finished_at: opts.now - 2 * MIN }));
  return raw;
}

/** Made-up visits for the sample database: our own count over the last 20 days, an estimate before that. */
export function sampleVisits(now: number): Statement[] {
  const sources = [['direct', 14], ['instagram.com', 9], ['creator:sample_scents', 8], ['creator:sample_unboxes', 5], ['tiktok.com', 4], ['google.com', 3], ['creator:sample_new', 2]] as const;
  const pages = [['/', 40], ['/packs', 28], ['/packs/sample-fragrance', 17], ['/packs/sample-gaming', 12], ['/how-it-works', 5]] as const;
  const out: Statement[] = [];
  for (let back = 0; back < 60; back++) {
    const day = easternDay(now - back * 86_400_000);
    const busy = 1 + ((back * 7) % 5) / 5 - back / 100;
    for (const [source, n] of sources) {
      for (const [device, country, share] of [['mobile', 'US', 0.7], ['desktop', 'US', 0.22], ['mobile', 'other', 0.08]] as const) {
        out.push({ sql: `INSERT INTO visits (day, origin, source, device, country, people) VALUES (?, ?, ?, ?, ?, ?)`, params: [day, back < 20 ? 'site' : 'cloudflare', source, device, country, Math.ceil(n * busy * share)] });
      }
    }
    for (const [path, n] of pages) out.push({ sql: `INSERT INTO visit_pages (day, path, views) VALUES (?, ?, ?)`, params: [day, path, Math.ceil(n * busy)] });
  }
  return out;
}
