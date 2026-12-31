/**
 * Raw rows in, the dashboard's tables out. Pure: no database, no clock. Demo and staff accounts are
 * left out of everything except `queue`. Every day is an Eastern day.
 */
import type { DatasetName, RowOf, Tables } from './dictionary';
import type { Raw, RawRow } from './source';

export interface Check {
  name: string;
  /** What it compares, in words. */
  about: string;
  /** A failed `must` check keeps the last good numbers on the dashboard. */
  must: boolean;
  ok: boolean;
  detail: string;
}
export interface Job {
  job: string;
  status: string;
  finishedAt: string | null;
}
export interface Built {
  tables: Tables;
  checks: Check[];
  jobs: Job[];
}

const DAY = 86_400_000;
const HOUR = 3_600_000;

const clock = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric' });
const offsets = new Map<number, number>();
/** Eastern time minus UTC at a moment, in ms. The zone only changes on the hour. */
function offset(ms: number): number {
  const hour = Math.floor(ms / HOUR) * HOUR;
  let known = offsets.get(hour);
  if (known === undefined) {
    const p = Object.fromEntries(clock.formatToParts(hour).map((x) => [x.type, Number(x.value)]));
    known = Date.UTC(p.year!, p.month! - 1, p.day, p.hour) - hour;
    if (offsets.size > 50_000) offsets.clear();
    offsets.set(hour, known);
  }
  return known;
}
/** A moment as Eastern wall-clock time, readable with the UTC getters. */
const eastern = (ms: number): Date => new Date(ms + offset(ms));
export const easternDay = (ms: number): string => eastern(ms).toISOString().slice(0, 10);
export const addDays = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const daysApart = (from: string, to: string): number => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY);

const iso = (ms: number | null): string | null => (ms === null ? null : new Date(ms).toISOString());
const sum = <R>(rows: readonly R[], of: (row: R) => number | null): number => rows.reduce((s, r) => s + (of(r) ?? 0), 0);
const usd = (cents: number): string => `${cents < 0 ? '-' : ''}$${(Math.abs(cents) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
function groups<R, K>(rows: readonly R[], by: (row: R) => K): Map<K, R[]> {
  const out = new Map<K, R[]>();
  for (const r of rows) {
    const at = out.get(by(r));
    if (at) at.push(r);
    else out.set(by(r), [r]);
  }
  return out;
}
const inOrder = <R extends { id: string | number | null; created_at: number | null }>(rows: R[]): R[] =>
  rows.sort((a, b) => a.created_at! - b.created_at! || (a.id! < b.id! ? -1 : 1));

const SITTING_GAP = 30 * 60_000;

/**
 * Checkout was opened and left: no payment was ever started. The app keeps such a deposit open for
 * good, in case. A charge that may have gone through is not this (the app's own hasLiveCharge).
 */
const UNFINISHED_AFTER = 60 * 60_000;
const unfinished = (d: RawRow<'deposits'>, now: number): boolean => d.status === 'pending' && d.provider === 'whop' && !d.charging && now - d.created_at! > UNFINISHED_AFTER;

/**
 * How much of each pack was paid with money won back. New deposit money is played first (the app's
 * own rule, users.unplayed_deposit_cents): it goes up with each credited or restored deposit, down
 * with each reversal and each pack, never below zero. Also returns where each player's stands now.
 */
export function recycled(raw: Raw): { byPull: Map<string, number>; unplayed: Map<string, number> } {
  const owner = new Map(raw.deposits.map((d) => [d.id, d.player_key!]));
  type Step = { at: number; order: number; id: string; player: string; cents: number; pull: boolean };
  const steps: Step[] = [];
  for (const d of raw.deposits) if (d.status === 'succeeded') steps.push({ at: d.credited_at ?? d.updated_at!, order: 0, id: d.id!, player: d.player_key!, cents: d.amount_cents!, pull: false });
  for (const r of raw.reversals) {
    const player = owner.get(r.deposit_id);
    if (player) steps.push({ at: r.created_at!, order: 1, id: r.id!, player, cents: r.kind === 'deposit_restored' ? r.amount_cents! : -r.amount_cents!, pull: false });
  }
  for (const p of raw.pulls) steps.push({ at: p.created_at!, order: 2, id: p.id!, player: p.player_key!, cents: -p.price_cents!, pull: true });
  steps.sort((a, b) => a.at - b.at || a.order - b.order || (a.id < b.id ? -1 : 1));
  const unplayed = new Map<string, number>();
  const byPull = new Map<string, number>();
  for (const s of steps) {
    const before = unplayed.get(s.player) ?? 0;
    const after = Math.max(before + s.cents, 0);
    unplayed.set(s.player, after);
    if (s.pull) byPull.set(s.id, -s.cents - (before - after));
  }
  return { byPull, unplayed };
}

export function model(raw: Raw, now: number): Built {
  const today = easternDay(now);
  const counted = new Map(raw.players.filter((p) => !p.demo && !p.staff).map((p) => [p.player_key!, p]));
  const isReal = (r: { player_key: string | null }) => counted.has(r.player_key!);
  const packOf = new Map(raw.packs.map((p) => [p.id, p]));
  const itemOf = new Map(raw.items.map((i) => [i.id, i]));
  const pullOf = new Map(raw.pulls.map((p) => [p.id, p]));
  const creditOf = new Map<string | null, number>();
  for (const s of raw.shipments) creditOf.set(s.pull_id, (creditOf.get(s.pull_id) ?? 0) + (s.credited_cents ?? 0));
  const { byPull, unplayed } = recycled(raw);
  // A shelf means something only where a category has two or more on sale (fragrance: him, her).
  const shelves = groups(raw.packs.filter((p) => p.status !== 'archived' && p.status !== 'draft'), (p) => p.category);
  const shelfOf = (p: RawRow<'packs'>): string | null => (new Set((shelves.get(p.category) ?? []).map((x) => x.shelf)).size > 1 ? p.shelf || null : null);

  // --- rips ------------------------------------------------------------------------------------
  const rips: RowOf<'rips'>[] = [];
  for (const [key, pulls] of groups(inOrder(raw.pulls.filter(isReal)), (p) => p.player_key!)) {
    const player = counted.get(key)!;
    let sitting = 0;
    pulls.forEach((p, i) => {
      if (i === 0 || p.created_at! - pulls[i - 1]!.created_at! > SITTING_GAP) sitting++;
      const pack = packOf.get(p.pack_id);
      const item = itemOf.get(p.item_id);
      const local = eastern(p.created_at!);
      const isSold = p.status === 'sold';
      const credited = creditOf.get(p.id) ?? 0;
      rips.push({
        rip_id: p.id, player_key: key, at: iso(p.created_at), day: local.toISOString().slice(0, 10), hour: local.getUTCHours(), dow: local.getUTCDay(),
        pack_id: p.pack_id, pack: pack?.name ?? null, category: pack?.category ?? null, shelf: pack ? shelfOf(pack) : null, price_cents: p.price_cents,
        item: item?.title ?? null, brand: item?.brand ?? null, value_cents: p.value_cents, multiple: Math.round((p.value_cents! / p.price_cents!) * 1000) / 1000,
        outcome: isSold ? 'sold' : p.status === 'vaulted' ? 'kept' : p.status === 'ship_requested' || p.status === 'shipped' ? 'shipped' : 'undecided',
        sold_for_cents: isSold ? p.sold_for_cents : null, sold_at: isSold ? iso(p.sold_at) : null, credited_cents: credited,
        house_cents: p.price_cents! - (isSold ? p.sold_for_cents! : p.value_cents!) - credited,
        recycled_cents: byPull.get(p.id!) ?? 0, rip_no: i + 1, first_rip_day: easternDay(pulls[0]!.created_at!), sitting: `${key}.${sitting}`, state: player.state, creator: player.creator,
      });
    });
  }

  // --- deposits --------------------------------------------------------------------------------
  const reversedOf = new Map<string | null, number>();
  for (const r of raw.reversals) reversedOf.set(r.deposit_id, (reversedOf.get(r.deposit_id) ?? 0) + (r.kind === 'deposit_restored' ? -r.amount_cents! : r.amount_cents!));
  const landed = (d: RawRow<'deposits'>): number => (d.status === 'succeeded' ? (d.credited_at ?? d.updated_at!) : d.created_at!);
  const depositNo = new Map<string, number>();
  const deposits: RowOf<'deposits'>[] = raw.deposits
    .filter(isReal)
    .sort((a, b) => landed(a) - landed(b) || (a.id! < b.id! ? -1 : 1))
    .map((d) => {
      const player = counted.get(d.player_key!)!;
      const good = d.status === 'succeeded';
      if (good) depositNo.set(d.player_key!, (depositNo.get(d.player_key!) ?? 0) + 1);
      return {
        deposit_id: d.id, player_key: d.player_key, at: iso(landed(d)), day: easternDay(landed(d)), amount_cents: d.amount_cents, status: unfinished(d, now) ? 'unfinished' : d.status, provider: d.provider, declines: d.declines,
        cost_cents: good && d.after_fees_cents !== null && !reversedOf.has(d.id) ? d.amount_cents! - d.after_fees_cents : null, reversed_cents: reversedOf.get(d.id) ?? 0, deposit_no: good ? depositNo.get(d.player_key!)! : null, state: player.state, creator: player.creator,
      };
    });

  // --- withdrawals and shipments ---------------------------------------------------------------
  const stageOf = (w: RawRow<'withdrawals'>): string => (w.status === 'requested' ? 'waiting' : w.status === 'paid' ? (w.arrived_at !== null ? 'arrived' : 'sent') : w.status!);
  const withdrawals: RowOf<'withdrawals'>[] = inOrder(raw.withdrawals.filter(isReal)).map((w) => ({
    withdrawal_id: w.id, player_key: w.player_key, at: iso(w.created_at), day: easternDay(w.created_at!), amount_cents: w.amount_cents, stage: stageOf(w), method: w.method, speed: w.speed,
    receive_cents: w.receive_cents, sent_at: iso(w.sent_at), sent_day: w.sent_at === null ? null : easternDay(w.sent_at), arrived_at: iso(w.arrived_at),
  }));
  const itemOfPull = (pull: string | null): string | null => itemOf.get(pullOf.get(pull)?.item_id ?? null)?.title ?? null;
  const shipments: RowOf<'shipments'>[] = inOrder(raw.shipments.filter(isReal)).map((s) => ({
    shipment_id: s.id, player_key: s.player_key, item: itemOfPull(s.pull_id), value_cents: pullOf.get(s.pull_id)?.value_cents ?? null, at: iso(s.created_at), day: easternDay(s.created_at!),
    status: s.status, fee_cents: s.fee_cents, state: s.state, shipped_at: iso(s.shipped_at), delivered_at: iso(s.delivered_at), credited_cents: s.credited_cents,
  }));

  // --- players ---------------------------------------------------------------------------------
  const moves = raw.moves.filter(isReal);
  const ripsBy = groups(rips, (r) => r.player_key);
  const depositsBy = groups(deposits.filter((d) => d.status === 'succeeded'), (d) => d.player_key);
  const withdrawnBy = groups(raw.withdrawals.filter((w) => w.status === 'paid'), (w) => w.player_key);
  const players: RowOf<'players'>[] = inOrder([...counted.values()].map((p) => ({ ...p, id: p.player_key }))).map((p) => {
    const mine = ripsBy.get(p.player_key) ?? [];
    const paid = depositsBy.get(p.player_key) ?? [];
    const last = mine.at(-1)?.day ?? null;
    const quiet = last ? daysApart(last, today) : 0;
    const by = [...groups(mine, (r) => r.category)].sort((a, b) => b[1].length - a[1].length);
    return {
      player_key: p.player_key, joined_at: iso(p.created_at), joined_day: easternDay(p.created_at!), state: p.state, age_band: p.age_band, signup_method: p.signup_method, creator: p.creator,
      kyc_status: p.kyc_status, stage: last ? (quiet <= 14 ? 'active' : quiet <= 30 ? 'cooling' : 'gone') : paid.length ? 'funded' : 'signed_up',
      rips: mine.length, rip_days: new Set(mine.map((r) => r.day)).size, sales_cents: sum(mine, (r) => r.price_cents), house_cents: sum(mine, (r) => r.house_cents),
      sold: mine.filter((r) => r.outcome === 'sold').length, kept: mine.filter((r) => r.outcome === 'kept' || r.outcome === 'undecided').length, shipped: mine.filter((r) => r.outcome === 'shipped').length,
      deposits: paid.length, deposited_cents: sum(paid, (d) => d.amount_cents), reversed_cents: sum(paid, (d) => d.reversed_cents), withdrawn_cents: sum(withdrawnBy.get(p.player_key) ?? [], (w) => w.amount_cents),
      balance_cents: p.balance_cents, owes_cents: p.owes_cents, first_deposit_at: paid[0]?.at ?? null, second_deposit_at: paid[1]?.at ?? null, first_rip_at: mine[0]?.at ?? null,
      first_rip_day: mine[0]?.day ?? null, last_rip_day: last, favorite: by[0]?.[0] ?? null, on_hold: p.held || p.blocked ? 1 : 0, deleted: p.deleted,
    };
  });

  // --- days ------------------------------------------------------------------------------------
  const depositOf = new Map(raw.deposits.map((d) => [d.id, d]));
  const reversals = raw.reversals.flatMap((r) => {
    const d = depositOf.get(r.deposit_id);
    return d && isReal(d) ? [{ day: easternDay(r.created_at!), cents: r.kind === 'deposit_restored' ? -r.amount_cents! : r.amount_cents! }] : [];
  });
  const firstDay = [...players.map((p) => p.joined_day!), ...rips.map((r) => r.day!), ...deposits.map((d) => d.day!)].reduce((a, b) => (a < b ? a : b), today);
  const on = {
    joined: groups(players, (p) => p.joined_day), rips: groups(rips, (r) => r.day), deposits: groups(deposits.filter((d) => d.status === 'succeeded'), (d) => d.day),
    sent: groups(withdrawals.filter((w) => w.sent_day), (w) => w.sent_day), reversals: groups(reversals, (r) => r.day), moves: groups(moves, (m) => easternDay(m.created_at!)),
  };
  const days: RowOf<'days'>[] = [];
  // Balance moves from before the first counted day (none expected) still belong to the opening balance.
  let balance = sum(moves.filter((m) => easternDay(m.created_at!) < firstDay), (m) => m.amount_cents);
  for (let day = firstDay; day <= today; day = addDays(day, 1)) {
    const opened = on.rips.get(day) ?? [];
    const credited = on.deposits.get(day) ?? [];
    const sent = on.sent.get(day) ?? [];
    const moved = on.moves.get(day) ?? [];
    balance += sum(moved, (m) => m.amount_cents);
    days.push({
      day, signups: (on.joined.get(day) ?? []).length, deposits: credited.length, deposited_cents: sum(credited, (d) => d.amount_cents), first_deposits: credited.filter((d) => d.deposit_no === 1).length,
      reversed_cents: sum(on.reversals.get(day) ?? [], (r) => r.cents), withdrawals: sent.length, withdrawn_cents: sum(sent, (w) => w.amount_cents),
      returned_cents: sum(moved.filter((m) => m.kind === 'withdrawal_returned'), (m) => m.amount_cents), rips: opened.length, players: new Set(opened.map((r) => r.player_key)).size,
      sales_cents: sum(opened, (r) => r.price_cents), house_cents: sum(opened, (r) => r.house_cents), balance_cents: balance,
    });
  }

  // --- packs and the queue ---------------------------------------------------------------------
  const packs: RowOf<'packs'>[] = raw.packs.map((p) => ({
    pack_id: p.id, pack: p.name, category: p.category, shelf: shelfOf(p), price_cents: p.price_cents, status: p.status, target: p.target_bps! / 10_000, paused_by: p.paused_by, paused_at: iso(p.paused_at),
  }));
  const everyone = new Map(raw.players.map((p) => [p.player_key, p]));
  const queue: RowOf<'queue'>[] = [];
  const wait = (kind: string, row: { id: string | null; player_key: string | null }, at: number, cents: number | null, reason: string | null, item: string | null = null) => {
    const p = everyone.get(row.player_key);
    if (!p || p.demo) return;
    queue.push({ kind, id: row.id, player_key: row.player_key, staff: p.staff, at: iso(at), amount_cents: cents, item, reason: reason ?? (kind === 'withdrawal' && (p.held || p.blocked) ? 'hold' : null) });
  };
  for (const d of raw.deposits) if (d.status === 'pending' && !unfinished(d, now)) wait('deposit', d, d.created_at!, d.amount_cents, null);
  for (const w of raw.withdrawals) {
    if (w.status === 'requested') wait('withdrawal', w, w.created_at!, w.amount_cents, w.waiting_for);
    // Paid by hand or in USDC, there is no provider to say it arrived.
    else if (w.status === 'paid' && w.arrived_at === null && (w.method ?? '').startsWith('whop')) wait('payout', w, w.sent_at ?? w.decided_at ?? w.created_at!, w.amount_cents, w.delayed ? 'delayed' : null);
  }
  for (const s of raw.shipments) if (s.status === 'requested') wait('shipment', s, s.created_at!, pullOf.get(s.pull_id)?.value_cents ?? null, null, itemOfPull(s.pull_id));
  queue.sort((a, b) => (a.at! < b.at! ? -1 : 1));

  // --- checks ----------------------------------------------------------------------------------
  // The ledger is the money's own record, written apart from the tables above: each total is
  // counted both ways. A difference is shown on every page, and the numbers stay up.
  const ledger = (...kinds: string[]) => sum(moves.filter((m) => kinds.includes(m.kind!)), (m) => m.amount_cents);
  const checks: Check[] = [];
  const same = (name: string, about: string, a: number, b: number) => checks.push({ name, about, must: false, ok: a === b, detail: a === b ? usd(a) : `${usd(a)} here, ${usd(b)} in the ledger` });
  const none = (name: string, about: string, must: boolean, n: number) => checks.push({ name, about, must, ok: n === 0, detail: n === 0 ? 'None' : String(n) });
  same('sales', 'Pack sales = what the ledger charged for packs', sum(rips, (r) => r.price_cents), -ledger('pack_purchase'));
  same('sold_back', 'Sold back = what the ledger paid for items', sum(rips, (r) => r.sold_for_cents), ledger('buyback'));
  same('deposits', 'Deposits = what the ledger credited', sum(deposits.filter((d) => d.status === 'succeeded'), (d) => d.amount_cents), ledger('deposit'));
  same('withdrawals', 'Withdrawals waiting or paid = what left balances', sum(raw.withdrawals.filter((w) => isReal(w) && (w.status === 'requested' || w.status === 'paid')), (w) => w.amount_cents),
    -ledger('withdrawal_requested', 'withdrawal_reversed', 'withdrawal_returned'));
  same('balances', 'Player balances = every ledger move added up', sum(players, (p) => p.balance_cents), balance);
  none('unplayed', 'Players whose unplayed deposit money differs from the app’s own counter', false, [...counted.values()].filter((p) => !p.deleted && (unplayed.get(p.player_key!) ?? 0) !== p.unplayed_cents).length);
  none('orphans', 'Packs opened with no pack, item or player on file', true, raw.pulls.filter((p) => !packOf.has(p.pack_id) || !itemOf.has(p.item_id) || !everyone.has(p.player_key)).length);
  none('repeats', 'Rows that appear twice', true, (['pulls', 'deposits', 'withdrawals', 'moves'] as const).reduce((n, t) => n + raw[t].length - new Set((raw[t] as { id: unknown }[]).map((r) => r.id)).size, 0));

  return {
    tables: { rips: rips.sort((a, b) => (a.at! < b.at! ? -1 : 1)), deposits, withdrawals, shipments, players, days, packs, queue } satisfies Record<DatasetName, unknown[]>,
    checks,
    jobs: raw.jobs.map((j) => ({ job: j.id!, status: j.status!, finishedAt: iso(j.finished_at) })),
  };
}
