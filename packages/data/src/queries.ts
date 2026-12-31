/**
 * Every number the dashboard shows, as queries over its own tables (SQLite: D1 in production, a
 * file in development and tests). What the numbers mean is in dictionary.ts.
 */
import { DATASETS, type DatasetName, type RowOf } from './dictionary';
import { addDays, type Check, type Job } from './model';
import type { ServingDb } from './serving';

/** Eastern days, both included. */
export interface Range {
  from: string;
  to: string;
}
export type Grain = 'day' | 'week' | 'month';
/** A number and the same number over the same length of time just before. `prev` is null when the business is younger than that. */
export interface Compared {
  value: number | null;
  prev: number | null;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const real = (day: string): boolean => DAY.test(day) && !Number.isNaN(Date.parse(`${day}T00:00:00Z`)) && addDays(day, 0) === day;
export class BadRange extends Error {}
export function checkRange(r: Range): Range {
  if (!real(r.from) || !real(r.to) || r.from > r.to) throw new BadRange('from and to must be YYYY-MM-DD, from on or before to');
  return { from: r.from, to: r.to };
}
export const daysIn = (r: Range): number => Math.round((Date.parse(r.to) - Date.parse(r.from)) / 86_400_000) + 1;
export const previous = (r: Range): Range => ({ from: addDays(r.from, -daysIn(r)), to: addDays(r.from, -1) });
export const grainFor = (r: Range): Grain => (daysIn(r) <= 45 ? 'day' : daysIn(r) <= 400 ? 'week' : 'month');
/** The Monday, or the 1st, that a day's bar stands for. */
const BUCKET: Record<Grain, string> = { day: 'day', week: `date(day, 'weekday 0', '-6 days')`, month: `substr(day, 1, 7) || '-01'` };
const div = (a: number, b: number): number | null => (b > 0 ? a / b : null);

// --- The state of the numbers ----------------------------------------------------------------

export interface Status {
  /** The Eastern day of the last good refresh. */
  asOf: string;
  /** When the numbers were last confirmed against the main database. */
  checkedAt: string;
  /** When they last changed. */
  changedAt: string;
  source: 'live' | 'sample';
  firstDay: string;
  /** Set when the latest refresh failed. */
  error: { at: string; message: string } | null;
  checks: Check[];
  jobs: Job[];
}

/** Null before the first refresh. */
export async function status(db: ServingDb): Promise<Status | null> {
  const tables = await db.all<{ name: string }>(`SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('facts', 'days')`);
  if (tables.length < 2) return null;
  const facts = Object.fromEntries((await db.all<{ key: string; value: string }>(`SELECT key, value FROM facts`)).map((f) => [f.key, f.value]));
  const [first] = await db.all<{ day: string }>(`SELECT min(day) AS day FROM days`);
  if (!facts.as_of || !facts.checked_at || !first?.day) return null;
  return {
    asOf: facts.as_of,
    checkedAt: facts.checked_at,
    changedAt: facts.changed_at ?? facts.checked_at,
    source: facts.source === 'sample' ? 'sample' : 'live',
    firstDay: first.day,
    error: facts.error ? (JSON.parse(facts.error) as Status['error']) : null,
    checks: JSON.parse(facts.checks ?? '[]') as Check[],
    jobs: JSON.parse(facts.jobs ?? '[]') as Job[],
  };
}

// --- Totals over a range -----------------------------------------------------------------------

export interface Totals {
  signups: number;
  deposits: number;
  deposited_cents: number;
  first_deposits: number;
  reversed_cents: number;
  withdrawals: number;
  withdrawn_cents: number;
  returned_cents: number;
  net_cash_cents: number;
  rips: number;
  sales_cents: number;
  house_cents: number;
  sold_back_cents: number;
  held_cents: number;
  credited_cents: number;
  recycled_cents: number;
  players: number;
  depositors: number;
}

async function totals(db: ServingDb, r: Range): Promise<Totals> {
  const p = [r.from, r.to];
  const [[d], [k], [m]] = await Promise.all([
    db.all<Omit<Totals, 'net_cash_cents' | 'players' | 'depositors'>>(
      `SELECT ${['signups', 'deposits', 'deposited_cents', 'first_deposits', 'reversed_cents', 'withdrawals', 'withdrawn_cents', 'returned_cents', 'rips', 'sales_cents', 'house_cents']
        .map((c) => `coalesce(sum(${c}), 0) AS ${c}`).join(', ')} FROM days WHERE day BETWEEN ? AND ?`, p),
    db.all<{ players: number; sold_back_cents: number; held_cents: number; credited_cents: number; recycled_cents: number }>(
      `SELECT count(DISTINCT player_key) AS players, coalesce(sum(sold_for_cents), 0) AS sold_back_cents, coalesce(sum(CASE WHEN outcome <> 'sold' THEN value_cents END), 0) AS held_cents,
         coalesce(sum(credited_cents), 0) AS credited_cents, coalesce(sum(recycled_cents), 0) AS recycled_cents FROM rips WHERE day BETWEEN ? AND ?`, p),
    db.all<{ depositors: number }>(`SELECT count(DISTINCT player_key) AS depositors FROM deposits WHERE status = 'succeeded' AND day BETWEEN ? AND ?`, p),
  ]);
  return { ...d!, ...k!, ...m!, net_cash_cents: d!.deposited_cents - d!.reversed_cents - d!.withdrawn_cents + d!.returned_cents };
}

async function compare(db: ServingDb, r: Range, s: Status): Promise<{ now: Totals; before: Totals | null }> {
  const back = previous(r);
  const [now, before] = await Promise.all([totals(db, r), back.from >= s.firstDay ? totals(db, back) : null]);
  return { now, before };
}

export interface Series {
  /** The day, the Monday of the week, or the first of the month. */
  bucket: string;
  signups: number;
  deposits: number;
  deposited_cents: number;
  first_deposits: number;
  reversed_cents: number;
  withdrawn_cents: number;
  net_cash_cents: number;
  rips: number;
  players: number;
  sales_cents: number;
  house_cents: number;
  /** At the end of it. */
  balance_cents: number;
}

async function series(db: ServingDb, r: Range, grain: Grain): Promise<Series[]> {
  const rows = await db.all<Omit<Series, 'players' | 'balance_cents'> & { last: string }>(
    `SELECT ${BUCKET[grain]} AS bucket, sum(signups) AS signups, sum(deposits) AS deposits, sum(deposited_cents) AS deposited_cents, sum(reversed_cents) AS reversed_cents, sum(withdrawn_cents) AS withdrawn_cents,
       sum(deposited_cents - reversed_cents - withdrawn_cents + returned_cents) AS net_cash_cents, sum(first_deposits) AS first_deposits,
       sum(rips) AS rips, sum(sales_cents) AS sales_cents, sum(house_cents) AS house_cents, max(day) AS last
     FROM days WHERE day BETWEEN ? AND ? GROUP BY 1 ORDER BY 1`, [r.from, r.to]);
  const [players, balances] = await Promise.all([
    db.all<{ bucket: string; n: number }>(`SELECT ${BUCKET[grain]} AS bucket, count(DISTINCT player_key) AS n FROM rips WHERE day BETWEEN ? AND ? GROUP BY 1`, [r.from, r.to]),
    db.all<{ day: string; cents: number }>(`SELECT day, balance_cents AS cents FROM days WHERE day BETWEEN ? AND ?`, [r.from, r.to]),
  ]);
  const n = new Map(players.map((x) => [x.bucket, x.n]));
  const b = new Map(balances.map((x) => [x.day, x.cents]));
  return rows.map(({ last, ...x }) => ({ ...x, players: n.get(x.bucket) ?? 0, balance_cents: b.get(last) ?? 0 }));
}

// --- What needs a person -----------------------------------------------------------------------

export interface Attention {
  level: 'critical' | 'warning';
  title: string;
  detail: string;
  /** The dashboard page with the rows behind it. */
  to: string;
}

const MIN = 60_000;
const usd = (cents: number): string => `$${(cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const n = (count: number, one: string, more = `${one}s`): string => `${count} ${count === 1 ? one : more}`;
const ago = (ms: number): string => (ms < 90 * MIN ? `${Math.max(Math.round(ms / MIN), 1)} min` : ms < 48 * 60 * MIN ? `${Math.round(ms / 60 / MIN)} hours` : `${Math.round(ms / 1440 / MIN)} days`);

/** How long each scheduled job may go without finishing. */
const JOB_LIMIT: Record<string, [ms: number, name: string]> = {
  'lane:tick': [30 * MIN, 'The five-minute jobs'],
  'lane:payouts': [30 * MIN, 'The payouts job'],
  reprice: [26 * 60 * MIN, 'The daily price update'],
  db_verify: [26 * 60 * MIN, 'The daily ledger check'],
  maintenance: [26 * 60 * MIN, 'The daily clean-up'],
};

/** Measured from the last refresh, so old numbers don't raise false alarms (the page says when they are old). */
export async function attention(db: ServingDb, s: Status): Promise<Attention[]> {
  const at = Date.parse(s.checkedAt);
  const [queue, paused, held] = await Promise.all([
    db.all<RowOf<'queue'>>(`SELECT * FROM queue ORDER BY at`),
    db.all<{ category: string; pack: string }>(`SELECT category, pack FROM packs WHERE status = 'paused' ORDER BY category, price_cents`),
    db.all<{ owes: number; cents: number }>(`SELECT count(*) AS owes, coalesce(sum(owes_cents), 0) AS cents FROM players WHERE owes_cents > 0`),
  ]);
  const out: Attention[] = [];
  const waiting = (kind: string, longerThan: number) => queue.filter((q) => q.kind === kind && at - Date.parse(q.at!) > longerThan);
  const add = (level: Attention['level'], rows: RowOf<'queue'>[], title: string, more = '') => {
    if (!rows.length) return;
    out.push({ level, title, detail: `${usd(rows.reduce((t, q) => t + (q.amount_cents ?? 0), 0))}, oldest ${ago(at - Date.parse(rows[0]!.at!))}${more}`, to: '/operations' });
  };
  for (const c of s.checks.filter((x) => !x.ok)) out.push({ level: 'critical', title: 'A total doesn’t match the ledger', detail: `${c.about}: ${c.detail}`, to: '/data' });
  const late = waiting('withdrawal', 30 * MIN);
  const funds = late.filter((q) => q.reason === 'funds').length;
  const hold = late.filter((q) => q.reason === 'hold').length;
  add('critical', late, `${n(late.length, 'withdrawal')} not sent`, `${funds ? `, ${funds} short of funds` : ''}${hold ? `, ${hold} on hold` : ''}`);
  for (const j of Object.keys(JOB_LIMIT)) {
    const [limit, name] = JOB_LIMIT[j]!;
    const run = s.jobs.find((x) => x.job === j);
    if (run?.status === 'failed') out.push({ level: 'critical', title: `${name} failed`, detail: 'See runbook section 2', to: '/operations' });
    else if (s.source === 'live' && (!run?.finishedAt || at - Date.parse(run.finishedAt) > limit) && !(run?.status === 'running')) {
      out.push({ level: 'critical', title: `${name} stopped`, detail: run?.finishedAt ? `Last finished ${ago(at - Date.parse(run.finishedAt))} before the last refresh` : 'Never finished', to: '/operations' });
    }
  }
  const pending = waiting('deposit', 60 * MIN);
  add('warning', pending, `${n(pending.length, 'payment')} without an answer for over an hour`);
  const slow = queue.filter((q) => q.kind === 'payout' && (q.reason === 'delayed' || at - Date.parse(q.at!) > 7 * 1440 * MIN));
  add('warning', slow, `${n(slow.length, 'payout')} sent but not arrived`);
  const ship = waiting('shipment', 2 * 1440 * MIN);
  add('warning', ship, `${n(ship.length, 'item')} to ship for over 2 days`);
  if (paused.length) out.push({ level: 'warning', title: `${n(paused.length, 'pack')} paused`, detail: paused.slice(0, 3).map((x) => `${x.category} ${x.pack}`).join(', ') + (paused.length > 3 ? '…' : ''), to: '/packs' });
  if (held[0]?.owes) out.push({ level: 'warning', title: `${n(held[0].owes, 'player owes', 'players owe')} us money`, detail: `${usd(held[0].cents)} after reversed deposits`, to: '/players' });
  return out;
}

// --- Overview ------------------------------------------------------------------------------------

export interface Activity {
  at: string;
  kind: 'signup' | 'deposit' | 'deposit_failed' | 'rip' | 'withdrawal' | 'shipment';
  player_key: string;
  amount_cents: number | null;
  /** For a pack: its value. */
  value_cents: number | null;
  text: string | null;
  outcome: string | null;
}

/** Everything players did, newest first. */
export function activity(db: ServingDb, opts: { player?: string; limit: number }): Promise<Activity[]> {
  const who = opts.player ? `WHERE player_key = ?` : '';
  const part = (sql: string) => `SELECT * FROM (${sql} ${who} ORDER BY at DESC LIMIT ${opts.limit})`;
  return db.all<Activity>(
    `${part(`SELECT at, 'rip' AS kind, player_key, price_cents AS amount_cents, value_cents, category || '|' || pack || '|' || coalesce(shelf, '') || '|' || coalesce(item, '') AS text, outcome FROM rips`)}
     UNION ALL ${part(`SELECT at, CASE status WHEN 'failed' THEN 'deposit_failed' ELSE 'deposit' END, player_key, amount_cents, NULL, provider, status FROM deposits`)}
     UNION ALL ${part(`SELECT at, 'withdrawal', player_key, amount_cents, NULL, speed, stage FROM withdrawals`)}
     UNION ALL ${part(`SELECT at, 'shipment', player_key, value_cents, NULL, item, status FROM shipments`)}
     UNION ALL ${part(`SELECT joined_at AS at, 'signup', player_key, NULL, NULL, creator, NULL FROM players`)}
     ORDER BY at DESC LIMIT ${opts.limit}`,
    opts.player ? Array.from({ length: 5 }, () => opts.player!) : [],
  );
}

export interface CategoryRow {
  category: string;
  rips: number;
  players: number;
  sales_cents: number;
  house_cents: number;
}
const categories = (db: ServingDb, r: Range): Promise<CategoryRow[]> =>
  db.all(`SELECT category, count(*) AS rips, count(DISTINCT player_key) AS players, sum(price_cents) AS sales_cents, sum(house_cents) AS house_cents FROM rips WHERE day BETWEEN ? AND ? GROUP BY category ORDER BY sales_cents DESC`, [r.from, r.to]);

export interface Overview {
  grain: Grain;
  tiles: Record<'deposited' | 'sales' | 'house' | 'netCash' | 'players' | 'firstDeposits', Compared>;
  totals: Totals;
  today: Totals;
  series: Series[];
  owed_cents: number;
  attention: Attention[];
  categories: CategoryRow[];
  activity: Activity[];
}

export async function overview(db: ServingDb, r: Range, s: Status): Promise<Overview> {
  const grain = grainFor(r);
  const [{ now, before }, today, line, need, cats, recent, [owed]] = await Promise.all([
    compare(db, r, s), totals(db, { from: s.asOf, to: s.asOf }), series(db, r, grain), attention(db, s), categories(db, r), activity(db, { limit: 12 }),
    db.all<{ cents: number }>(`SELECT coalesce(sum(balance_cents), 0) AS cents FROM players`),
  ]);
  const c = (of: (t: Totals) => number): Compared => ({ value: of(now), prev: before ? of(before) : null });
  return {
    grain,
    tiles: {
      deposited: c((t) => t.deposited_cents), sales: c((t) => t.sales_cents), house: c((t) => t.house_cents), netCash: c((t) => t.net_cash_cents), players: c((t) => t.players), firstDeposits: c((t) => t.first_deposits),
    },
    totals: now, today, series: line, owed_cents: owed!.cents, attention: need, categories: cats, activity: recent,
  };
}

// --- Money ---------------------------------------------------------------------------------------

export interface Money {
  grain: Grain;
  totals: Totals;
  before: Totals | null;
  series: Series[];
  /** Right now, whatever the range. */
  owed_cents: number;
  owed_players: number;
  waiting_cents: number;
  waiting: number;
  /** Attempts in the range. Pending ones are not counted either way. */
  attempts: { succeeded: number; failed: number; unfinished: number };
  repeat_deposits: number;
  avg_deposit_cents: number | null;
  sizes: { amount_cents: number; deposits: number }[];
  deposits: RowOf<'deposits'>[];
  withdrawals: RowOf<'withdrawals'>[];
}

export async function money(db: ServingDb, r: Range, s: Status): Promise<Money> {
  const p = [r.from, r.to];
  const grain = grainFor(r);
  const [{ now, before }, line, [owed], [wait], [tries], sizes, deposits, withdrawals] = await Promise.all([
    compare(db, r, s), series(db, r, grain),
    db.all<{ cents: number; players: number }>(`SELECT coalesce(sum(balance_cents), 0) AS cents, count(*) AS players FROM players WHERE balance_cents > 0`),
    db.all<{ cents: number; n: number }>(`SELECT coalesce(sum(amount_cents), 0) AS cents, count(*) AS n FROM withdrawals WHERE stage = 'waiting'`),
    db.all<{ succeeded: number; failed: number; unfinished: number }>(`SELECT coalesce(sum(status = 'succeeded'), 0) AS succeeded, coalesce(sum(status = 'failed'), 0) AS failed, coalesce(sum(status = 'unfinished'), 0) AS unfinished FROM deposits WHERE day BETWEEN ? AND ?`, p),
    db.all<{ amount_cents: number; deposits: number }>(`SELECT amount_cents, count(*) AS deposits FROM deposits WHERE status = 'succeeded' AND day BETWEEN ? AND ? GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 6`, p),
    db.all<RowOf<'deposits'>>(`SELECT * FROM deposits WHERE day BETWEEN ? AND ? ORDER BY at DESC LIMIT 100`, p),
    db.all<RowOf<'withdrawals'>>(`SELECT * FROM withdrawals WHERE day BETWEEN ? AND ? ORDER BY at DESC LIMIT 100`, p),
  ]);
  return {
    grain, totals: now, before, series: line, owed_cents: owed!.cents, owed_players: owed!.players, waiting_cents: wait!.cents, waiting: wait!.n, attempts: tries!,
    repeat_deposits: now.deposits - now.first_deposits, avg_deposit_cents: div(now.deposited_cents, now.deposits), sizes, deposits, withdrawals,
  };
}

// --- Profit --------------------------------------------------------------------------------------

export interface CostRow {
  id: string;
  day: string;
  kind: string;
  cents: number;
  shipment_id: string | null;
  note: string | null;
  who: string;
  /** The prize, when it is for a parcel. */
  item: string | null;
}
export interface ProfitTotals {
  sales_cents: number;
  house_cents: number;
  shipping_fees_cents: number;
  payment_cents: number;
  /** The listed value of the prizes whose price has been entered: house kept already took it off. */
  prize_value_cents: number;
  prize_cents: number;
  shipping_cents: number;
  creator_cents: number;
  other_cents: number;
  profit_cents: number;
}
export interface Profit {
  now: ProfitTotals;
  before: ProfitTotals | null;
  /** Costs that are known to exist and are not in the numbers yet. */
  missing: { payments: number; parcels: { shipment_id: string; day: string; item: string | null; value_cents: number | null; status: string; prize: number; shipping: number }[] };
  costs: CostRow[];
}

async function profitTotals(db: ServingDb, r: Range): Promise<ProfitTotals> {
  const p = [r.from, r.to];
  const [[d], [s], [f], costs] = await Promise.all([
    db.all<{ sales: number; house: number }>(`SELECT coalesce(sum(sales_cents), 0) AS sales, coalesce(sum(house_cents), 0) AS house FROM days WHERE day BETWEEN ? AND ?`, p),
    db.all<{ fees: number }>(`SELECT coalesce(sum(fee_cents), 0) AS fees FROM shipments WHERE status <> 'canceled' AND day BETWEEN ? AND ?`, p),
    db.all<{ cost: number }>(`SELECT coalesce(sum(cost_cents), 0) AS cost FROM deposits WHERE day BETWEEN ? AND ?`, p),
    db.all<{ kind: string; cents: number; value: number }>(`SELECT c.kind, sum(c.cents) AS cents, coalesce(sum(CASE WHEN c.kind = 'prize' THEN s.value_cents END), 0) AS value FROM costs c LEFT JOIN shipments s ON s.shipment_id = c.shipment_id WHERE c.removed_at IS NULL AND c.day BETWEEN ? AND ? GROUP BY c.kind`, p),
  ]);
  const of = (kind: string): number => costs.find((c) => c.kind === kind)?.cents ?? 0;
  const t = {
    sales_cents: d!.sales, house_cents: d!.house, shipping_fees_cents: s!.fees, payment_cents: f!.cost, prize_value_cents: costs.find((c) => c.kind === 'prize')?.value ?? 0,
    prize_cents: of('prize'), shipping_cents: of('shipping'), creator_cents: of('creator'), other_cents: of('other'),
  };
  return { ...t, profit_cents: t.house_cents + t.shipping_fees_cents - t.payment_cents + t.prize_value_cents - t.prize_cents - t.shipping_cents - t.creator_cents - t.other_cents };
}

export async function profit(db: ServingDb, r: Range, s: Status): Promise<Profit> {
  const p = [r.from, r.to];
  const back = previous(r);
  const has = (kind: string) => `EXISTS (SELECT 1 FROM costs c WHERE c.shipment_id = s.shipment_id AND c.kind = '${kind}' AND c.removed_at IS NULL)`;
  const [now, before, [pay], parcels, costs] = await Promise.all([
    profitTotals(db, r), back.from >= s.firstDay ? profitTotals(db, back) : null,
    db.all<{ n: number }>(`SELECT count(*) AS n FROM deposits WHERE status = 'succeeded' AND provider = 'whop' AND cost_cents IS NULL AND reversed_cents = 0 AND day BETWEEN ? AND ?`, p),
    db.all<Profit['missing']['parcels'][number]>(`SELECT * FROM (SELECT s.shipment_id, s.day, s.item, s.value_cents, s.status, ${has('prize')} AS prize, ${has('shipping')} AS shipping FROM shipments s WHERE s.status IN ('shipped', 'delivered') AND s.day BETWEEN ? AND ?) WHERE NOT (prize AND shipping) ORDER BY day DESC`, p),
    db.all<CostRow>(`SELECT c.id, c.day, c.kind, c.cents, c.shipment_id, c.note, c.who, s.item FROM costs c LEFT JOIN shipments s ON s.shipment_id = c.shipment_id WHERE c.removed_at IS NULL AND c.day BETWEEN ? AND ? ORDER BY c.day DESC, c.at DESC`, p),
  ]);
  return { now, before, missing: { payments: pay!.n, parcels }, costs };
}

// --- Packs ---------------------------------------------------------------------------------------

export interface PackRow {
  pack_id: string;
  pack: string;
  category: string;
  shelf: string | null;
  price_cents: number;
  status: string;
  target: number;
  rips: number;
  players: number;
  sales_cents: number;
  house_cents: number;
  /** What players got back ÷ sales. */
  payback: number | null;
  sold: number;
  kept: number;
  shipped: number;
}
export interface PullRow {
  at: string;
  player_key: string;
  category: string;
  pack: string;
  shelf: string | null;
  item: string;
  price_cents: number;
  value_cents: number;
  multiple: number;
  outcome: string;
}
export interface Packs {
  /** Every pack on sale, and any other that was opened in the range. */
  packs: PackRow[];
  /** Sales-weighted: what the packs opened were built to give back. */
  target: number | null;
  payback: number | null;
  totals: { rips: number; sales_cents: number; house_cents: number; avg_price_cents: number | null };
  outcomes: { outcome: string; rips: number; value_cents: number }[];
  /** By value ÷ price. */
  spread: { band: string; rips: number }[];
  items: { item: string; brand: string | null; category: string; pulls: number; value_cents: number; sold: number }[];
  best: PullRow[];
}
export const BANDS = ['Under half', 'Half to even', '1 to 2×', '2 to 5×', '5× or more'];

export async function packs(db: ServingDb, r: Range, category: string | null): Promise<Packs> {
  const p = [r.from, r.to, ...(category ? [category] : [])];
  const w = `day BETWEEN ? AND ?${category ? ' AND category = ?' : ''}`;
  const [rows, [tot], outcomes, spread, items, best] = await Promise.all([
    db.all<PackRow>(
      `SELECT k.pack_id, k.pack, k.category, k.shelf, k.price_cents, k.status, k.target, coalesce(x.rips, 0) AS rips, coalesce(x.players, 0) AS players, coalesce(x.sales, 0) AS sales_cents, coalesce(x.house, 0) AS house_cents,
         CASE WHEN x.sales > 0 THEN 1.0 - x.house * 1.0 / x.sales END AS payback, coalesce(x.sold, 0) AS sold, coalesce(x.kept, 0) AS kept, coalesce(x.shipped, 0) AS shipped
       FROM packs k LEFT JOIN (
         SELECT pack_id, count(*) AS rips, count(DISTINCT player_key) AS players, sum(price_cents) AS sales, sum(house_cents) AS house, sum(outcome = 'sold') AS sold, sum(outcome IN ('kept', 'undecided')) AS kept, sum(outcome = 'shipped') AS shipped
         FROM rips WHERE ${w} GROUP BY pack_id
       ) x ON x.pack_id = k.pack_id
       WHERE (k.status IN ('active', 'paused') OR x.rips > 0)${category ? ' AND k.category = ?' : ''}
       ORDER BY sales_cents DESC, k.category, k.shelf, k.price_cents`, [...p, ...(category ? [category] : [])]),
    db.all<{ rips: number; sales: number; house: number; target: number | null }>(
      `SELECT count(*) AS rips, coalesce(sum(r.price_cents), 0) AS sales, coalesce(sum(r.house_cents), 0) AS house, sum(r.price_cents * k.target) / sum(r.price_cents) AS target
       FROM rips r JOIN packs k ON k.pack_id = r.pack_id WHERE ${w.replace('category', 'r.category')}`, p),
    db.all<Packs['outcomes'][number]>(`SELECT outcome, count(*) AS rips, sum(value_cents) AS value_cents FROM rips WHERE ${w} GROUP BY outcome`, p),
    db.all<{ band: number; rips: number }>(`SELECT CASE WHEN multiple < 0.5 THEN 0 WHEN multiple < 1 THEN 1 WHEN multiple < 2 THEN 2 WHEN multiple < 5 THEN 3 ELSE 4 END AS band, count(*) AS rips FROM rips WHERE ${w} GROUP BY 1`, p),
    db.all<Packs['items'][number]>(`SELECT item, max(brand) AS brand, category, count(*) AS pulls, sum(value_cents) AS value_cents, sum(outcome = 'sold') AS sold FROM rips WHERE ${w} GROUP BY item, category ORDER BY pulls DESC, value_cents DESC LIMIT 12`, p),
    db.all<PullRow>(`SELECT at, player_key, category, pack, shelf, item, price_cents, value_cents, multiple, outcome FROM rips WHERE ${w} ORDER BY value_cents DESC, at DESC LIMIT 8`, p),
  ]);
  const order = ['sold', 'kept', 'undecided', 'shipped'];
  return {
    packs: rows,
    target: tot!.target,
    payback: tot!.sales ? 1 - tot!.house / tot!.sales : null,
    totals: { rips: tot!.rips, sales_cents: tot!.sales, house_cents: tot!.house, avg_price_cents: div(tot!.sales, tot!.rips) },
    outcomes: outcomes.sort((a, b) => order.indexOf(a.outcome) - order.indexOf(b.outcome)),
    spread: BANDS.map((band, i) => ({ band, rips: spread.find((x) => x.band === i)?.rips ?? 0 })),
    items,
    best,
  };
}

// --- Players -------------------------------------------------------------------------------------

export const PLAYER_SORTS = ['deposited_cents', 'sales_cents', 'house_cents', 'balance_cents', 'rips', 'last_rip_day', 'joined_at'] as const;
export type PlayerSort = (typeof PLAYER_SORTS)[number];

export interface Players {
  /** Accounts made in the range, and how far each has got since. */
  funnel: { step: string; players: number }[];
  /** Median seconds between steps for those accounts. */
  times: { step: string; seconds: number | null; players: number }[];
  stages: { stage: string; players: number }[];
  /** By the week of a player's first pack: who opened one again in each later week. A week not over yet is left out. */
  cohorts: { week: string; players: number; back: number[] }[];
  /** Eastern weekday (0 = Sunday) and hour. */
  heat: { dow: number; hour: number; rips: number }[];
  packs_per_sitting: number | null;
  total: number;
  rows: RowOf<'players'>[];
}

const median = (values: number[]): number | null => {
  if (!values.length) return null;
  const v = [...values].sort((a, b) => a - b);
  return (v[(v.length - 1) >> 1]! + v[v.length >> 1]!) / 2;
};

export async function players(db: ServingDb, r: Range, s: Status, opts: { sort?: string | null; stage?: string | null; limit?: number } = {}): Promise<Players> {
  const p = [r.from, r.to];
  const sort = PLAYER_SORTS.find((x) => x === opts.sort) ?? 'deposited_cents';
  const limit = Math.min(Math.max(Math.trunc(opts.limit || 50), 1), 1000);
  const stage = opts.stage ? 'WHERE stage = ?' : '';
  const [joined, stages, firsts, heat, [sit], [count], rows] = await Promise.all([
    db.all<RowOf<'players'>>(`SELECT * FROM players WHERE joined_day BETWEEN ? AND ?`, p),
    db.all<Players['stages'][number]>(`SELECT stage, count(*) AS players FROM players GROUP BY stage`),
    db.all<{ player_key: string; first: string; week: string }>(
      `SELECT DISTINCT player_key, date(first_rip_day, 'weekday 0', '-6 days') AS first, date(day, 'weekday 0', '-6 days') AS week FROM rips WHERE first_rip_day >= ?`, [addDays(s.asOf, -7 * 12)]),
    db.all<Players['heat'][number]>(`SELECT dow, hour, count(*) AS rips FROM rips WHERE day BETWEEN ? AND ? GROUP BY 1, 2`, p),
    db.all<{ rips: number; sittings: number }>(`SELECT count(*) AS rips, count(DISTINCT sitting) AS sittings FROM rips WHERE day BETWEEN ? AND ?`, p),
    db.all<{ n: number }>(`SELECT count(*) AS n FROM players ${stage}`, opts.stage ? [opts.stage] : []),
    db.all<RowOf<'players'>>(`SELECT * FROM players ${stage} ORDER BY ${sort} DESC NULLS LAST, joined_at DESC LIMIT ${limit}`, opts.stage ? [opts.stage] : []),
  ]);
  const gap = (step: string, from: keyof RowOf<'players'>, to: keyof RowOf<'players'>) => {
    const v = joined.flatMap((x) => (x[from] && x[to] && x[to]! >= x[from]! ? [(Date.parse(String(x[to])) - Date.parse(String(x[from]))) / 1000] : []));
    return { step, seconds: median(v), players: v.length };
  };
  const cohorts = new Map<string, Map<string, number>>();
  for (const x of firsts) {
    const weeks = cohorts.get(x.first) ?? new Map<string, number>();
    weeks.set(x.week, (weeks.get(x.week) ?? 0) + 1);
    cohorts.set(x.first, weeks);
  }
  const order = ['active', 'cooling', 'gone', 'funded', 'signed_up'];
  return {
    funnel: [
      { step: 'Signed up', players: joined.length },
      { step: 'Deposited', players: joined.filter((x) => x.deposits).length },
      { step: 'Opened a pack', players: joined.filter((x) => x.rips).length },
      { step: 'Deposited again', players: joined.filter((x) => x.deposits! > 1).length },
      { step: 'Came back another day', players: joined.filter((x) => x.rip_days! > 1).length },
    ],
    times: [gap('Sign-up to first deposit', 'joined_at', 'first_deposit_at'), gap('First deposit to first pack', 'first_deposit_at', 'first_rip_at'), gap('First to second deposit', 'first_deposit_at', 'second_deposit_at')],
    stages: stages.sort((a, b) => order.indexOf(a.stage) - order.indexOf(b.stage)),
    cohorts: [...cohorts].sort(([a], [b]) => (a < b ? 1 : -1)).map(([week, weeks]) => {
      const back: number[] = [];
      for (let w = addDays(week, 7); addDays(w, 6) < s.asOf; w = addDays(w, 7)) back.push(weeks.get(w) ?? 0);
      return { week, players: weeks.get(week) ?? 0, back };
    }),
    heat,
    packs_per_sitting: div(sit!.rips, sit!.sittings),
    total: count!.n,
    rows,
  };
}

export interface PlayerPage {
  player: RowOf<'players'>;
  activity: Activity[];
}
export async function player(db: ServingDb, key: string): Promise<PlayerPage | null> {
  const [row] = await db.all<RowOf<'players'>>(`SELECT * FROM players WHERE player_key = ?`, [key]);
  return row ? { player: row, activity: await activity(db, { player: key, limit: 500 }) } : null;
}

// --- Growth --------------------------------------------------------------------------------------

export interface GroupRow {
  name: string | null;
  signups: number;
  depositors: number;
  deposited_cents: number;
  sales_cents: number;
  house_cents: number;
}
export interface Growth {
  grain: Grain;
  tiles: Record<'visits' | 'signups' | 'firstDeposits' | 'conversion', Compared>;
  series: Series[];
  visits: {
    /** The first day we counted ourselves. Earlier days are an estimate. Null: not started. */
    since: string | null;
    series: { bucket: string; people: number }[];
    sources: { source: string; people: number }[];
    devices: { device: string; people: number }[];
    pages: { path: string; views: number }[];
    /** From outside the US, where nobody can play. */
    abroad: number;
    /** From the first day with visits on record, so the two can be compared. */
    signups: number;
  };
  /** Accounts made in the range and everything they have done since. `null` = no creator link. */
  creators: (GroupRow & { visits: number })[];
  states: GroupRow[];
  ages: GroupRow[];
  methods: GroupRow[];
}

/** Each creator's visits beside their sign-ups, and the creators whose link was opened but nobody joined. */
function withVisits(rows: GroupRow[], sources: { source: string; people: number }[]): Growth['creators'] {
  const from = new Map(sources.filter((x) => x.source.startsWith('creator:')).map((x) => [x.source.slice(8), x.people]));
  const rest = sources.filter((x) => !x.source.startsWith('creator:')).reduce((t, x) => t + x.people, 0);
  const known = new Set(rows.map((x) => x.name));
  return [
    ...rows.map((x) => ({ ...x, visits: x.name === null ? rest : (from.get(x.name.toLowerCase()) ?? 0) })),
    ...[...from].filter(([name]) => !known.has(name)).map(([name, visits]) => ({ name, signups: 0, depositors: 0, deposited_cents: 0, sales_cents: 0, house_cents: 0, visits })),
  ];
}

export async function growth(db: ServingDb, r: Range, s: Status): Promise<Growth> {
  const grain = grainFor(r);
  const by = (column: string) => db.all<GroupRow>(
    `SELECT ${column} AS name, count(*) AS signups, sum(deposits > 0) AS depositors, sum(deposited_cents) AS deposited_cents, sum(sales_cents) AS sales_cents, sum(house_cents) AS house_cents
     FROM players WHERE joined_day BETWEEN ? AND ? GROUP BY 1 ORDER BY signups DESC, deposited_cents DESC, 1`, [r.from, r.to]);
  const converted = async (x: Range) => {
    const [c] = await db.all<{ n: number; d: number }>(`SELECT count(*) AS n, coalesce(sum(deposits > 0), 0) AS d FROM players WHERE joined_day BETWEEN ? AND ?`, [x.from, x.to]);
    return div(c!.d, c!.n);
  };
  const p = [r.from, r.to];
  const people = async (x: Range) => (await db.all<{ n: number }>(`SELECT coalesce(sum(people), 0) AS n FROM visits WHERE day BETWEEN ? AND ?`, [x.from, x.to]))[0]!.n;
  const [seen, seenBefore, [first], perBucket, sources, devices, pages, [away], [joined]] = await Promise.all([
    people(r), people(previous(r)),
    db.all<{ any: string | null; own: string | null }>(`SELECT min(day) AS any, min(CASE WHEN origin = 'site' THEN day END) AS own FROM visits`),
    db.all<{ bucket: string; people: number }>(`SELECT ${BUCKET[grain]} AS bucket, sum(people) AS people FROM visits WHERE day BETWEEN ? AND ? GROUP BY 1 ORDER BY 1`, p),
    db.all<{ source: string; people: number }>(`SELECT source, sum(people) AS people FROM visits WHERE day BETWEEN ? AND ? GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 50`, p),
    db.all<{ device: string; people: number }>(`SELECT device, sum(people) AS people FROM visits WHERE day BETWEEN ? AND ? GROUP BY 1 ORDER BY 2 DESC`, p),
    db.all<{ path: string; views: number }>(`SELECT path, sum(views) AS views FROM visit_pages WHERE day BETWEEN ? AND ? GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 12`, p),
    db.all<{ n: number }>(`SELECT coalesce(sum(people), 0) AS n FROM visits WHERE country = 'other' AND day BETWEEN ? AND ?`, p),
    db.all<{ n: number }>(`SELECT coalesce(sum(signups), 0) AS n FROM days WHERE day BETWEEN ? AND ? AND day >= (SELECT min(day) FROM visits)`, p),
  ]);
  const [{ now, before }, line, creators, states, ages, methods, rate, rateBefore] = await Promise.all([
    compare(db, r, s), series(db, r, grain), by('creator'), by('state'), by('age_band'), by('signup_method'), converted(r), converted(previous(r)),
  ]);
  return {
    grain,
    tiles: {
      visits: { value: first!.any ? seen : null, prev: first!.any && previous(r).from >= first!.any ? seenBefore : null },
      signups: { value: now.signups, prev: before?.signups ?? null },
      firstDeposits: { value: now.first_deposits, prev: before?.first_deposits ?? null },
      conversion: { value: rate, prev: before ? rateBefore : null },
    },
    series: line, states, ages, methods,
    creators: withVisits(creators, sources),
    visits: { since: first!.own, series: perBucket, sources, devices, pages, abroad: away!.n, signups: joined!.n },
  };
}

// --- Operations and Data --------------------------------------------------------------------------

export interface Operations {
  attention: Attention[];
  queue: RowOf<'queue'>[];
  jobs: { job: string; name: string; status: string; finishedAt: string | null; ok: boolean }[];
}
export async function operations(db: ServingDb, s: Status): Promise<Operations> {
  const at = Date.parse(s.checkedAt);
  return {
    attention: await attention(db, s),
    queue: await db.all<RowOf<'queue'>>(`SELECT * FROM queue ORDER BY at`),
    jobs: Object.entries(JOB_LIMIT).map(([job, [limit, name]]) => {
      const run = s.jobs.find((j) => j.job === job);
      const fresh = run?.finishedAt ? at - Date.parse(run.finishedAt) <= limit : false;
      return { job, name, status: run?.status ?? 'never', finishedAt: run?.finishedAt ?? null, ok: run?.status !== 'failed' && (fresh || run?.status === 'running') };
    }),
  };
}

export interface DataPage {
  counts: Record<string, number>;
  downloads: { at: string; who: string; dataset: string; rows: number }[];
}
export async function dataPage(db: ServingDb): Promise<DataPage> {
  const names = Object.keys(DATASETS) as DatasetName[];
  const [counts] = await db.all<Record<string, number>>(`SELECT ${names.map((x) => `(SELECT count(*) FROM ${x}) AS ${x}`).join(', ')}`);
  return { counts: counts!, downloads: await db.all(`SELECT at, who, dataset, rows FROM downloads ORDER BY id DESC LIMIT 20`) };
}

const cell = (v: unknown): string => {
  if (v === null || v === undefined) return '';
  // A spreadsheet runs a cell that starts like a formula.
  const text = typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? `'${v}` : String(v);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};
export const toCsv = (columns: string[], rows: Record<string, unknown>[]): string => [columns.join(','), ...rows.map((r) => columns.map((c) => cell(r[c])).join(','))].join('\r\n') + '\r\n';

/** A whole table, or the part of it inside a range, as CSV. */
export async function csvOf(db: ServingDb, name: DatasetName, r: Range | null): Promise<{ csv: string; rows: number }> {
  const { day, columns } = DATASETS[name];
  const rows = day && r ? await db.all(`SELECT * FROM ${name} WHERE ${day} BETWEEN ? AND ? ORDER BY rowid`, [r.from, r.to]) : await db.all(`SELECT * FROM ${name} ORDER BY rowid`);
  return { csv: toCsv(Object.keys(columns), rows), rows: rows.length };
}
