/**
 * A small history with answers worked out by hand. Times are Eastern (UTC-5).
 *
 *   A  NC  through a creator: 5 packs over two days (Nov 2, Nov 8), one shipped and later credited
 *   B  TX  2 packs on Nov 3, then a withdrawal that arrived
 *   C  NC  1 pack on Nov 20; the deposit was refunded five days later, more than the balance held
 *   F      deposited, never opened a pack; a second payment has no answer yet, a third checkout was left
 *   D demo, E staff: never counted
 */
import type { Raw } from '../src/source';

export const et = (local: string): number => Date.parse(`${local.replace(' ', 'T')}-05:00`);
export const NOW = et('2026-12-03 12:00:00');
export const KEY = { A: 'p_aa', B: 'p_bb', C: 'p_cc', D: 'p_dd', E: 'p_ee', F: 'p_ff' } as const;

const player = (player_key: string, joined: string, over: Partial<Raw['players'][number]> = {}): Raw['players'][number] => ({
  player_key, created_at: et(joined), age_band: '25-34', state: 'NC', kyc_status: 'none', signup_method: 'email', creator: null, deleted: 0, demo: 0, staff: 0, held: 0, blocked: 0,
  unplayed_cents: 0, balance_cents: 0, owes_cents: 0, ...over,
});
const pack = (id: string, name: string, category: string, shelf: string, price_cents: number, over: Partial<Raw['packs'][number]> = {}): Raw['packs'][number] => ({
  id, slug: id, name, category, tier: 'core', shelf, price_cents, status: 'active', target_bps: 9000, paused_by: null, paused_at: null, ...over,
});
const pull = (id: string, player_key: string, pack_id: string, price_cents: number, value_cents: number, when: string, soldAt?: string, soldFor = value_cents, status = 'vaulted'): Raw['pulls'][number] => ({
  id, player_key, pack_id, item_id: `i-${id}`, price_cents, value_cents, volatility: 'classic', status: soldAt ? 'sold' : status, decided_at: null, sold_for_cents: soldAt ? soldFor : null, sold_at: soldAt ? et(soldAt) : null, created_at: et(when),
});
const deposit = (id: string, player_key: string, amount_cents: number, when: string, status = 'succeeded', charging = 0): Raw['deposits'][number] => ({
  id, player_key, provider: 'whop', amount_cents, status, declines: status === 'failed' ? 1 : 0, charging, after_fees_cents: status === 'succeeded' ? Math.round(amount_cents * 0.95) - 30 : null, created_at: et(when) - 20_000, updated_at: et(when), credited_at: status === 'succeeded' ? et(when) : null,
});
let n = 0;
const move = (player_key: string, kind: string, amount_cents: number, when: string): Raw['moves'][number] => ({ id: ++n, player_key, kind, amount_cents, created_at: et(when) });

export function fixture(): Raw {
  const pulls = [
    pull('a1', KEY.A, 'him15', 1500, 800, '2026-11-02 10:05:00', '2026-11-02 10:06:00'),
    pull('a2', KEY.A, 'him15', 1500, 3000, '2026-11-02 10:10:00'),
    pull('a3', KEY.A, 'her25', 2500, 4000, '2026-11-02 10:20:00', '2026-11-02 10:30:00', 3600),
    // Late the same Eastern day, already Nov 3 in UTC: a new sitting, not decided.
    pull('a4', KEY.A, 'him15', 1500, 1500, '2026-11-02 23:30:00', undefined, 0, 'revealed'),
    pull('a5', KEY.A, 'game15', 1500, 2000, '2026-11-08 12:00:00', undefined, 0, 'shipped'),
    pull('b1', KEY.B, 'him100', 10000, 5000, '2026-11-03 09:10:00', '2026-11-03 09:10:30'),
    pull('b2', KEY.B, 'her25', 2500, 2000, '2026-11-03 09:12:00'),
    pull('c1', KEY.C, 'him15', 1500, 700, '2026-11-20 20:02:00', '2026-11-20 20:02:50'),
    pull('d1', KEY.D, 'him100', 10000, 9000, '2026-11-04 12:00:00'),
    pull('e1', KEY.E, 'him15', 1500, 900, '2026-11-04 13:00:00'),
  ];
  return {
    players: [
      player(KEY.A, '2026-11-02 09:55:00', { creator: 'scentguy', signup_method: 'apple', balance_cents: 2900 }),
      player(KEY.B, '2026-11-03 08:50:00', { state: 'TX', balance_cents: 500 }),
      player(KEY.C, '2026-11-20 19:55:00', { owes_cents: 800 }),
      player(KEY.D, '2026-11-01 12:00:00', { demo: 1 }),
      player(KEY.E, '2026-11-01 12:00:00', { staff: 1 }),
      player(KEY.F, '2026-11-05 15:00:00', { unplayed_cents: 2500, balance_cents: 2500, age_band: null }),
    ],
    packs: [
      pack('him15', 'Deuce', 'fragrances', 'him', 1500), pack('her25', 'Jack', 'fragrances', 'her', 2500), pack('him100', 'King', 'fragrances', 'him', 10000),
      pack('game15', 'Gaming 15', 'gaming', '', 1500, { target_bps: 8800 }), pack('tech50', 'Deuce', 'tech', 'vault', 5000, { status: 'paused', paused_by: 'ev_guard' }), pack('gold', 'Deuce', 'gold', 'vault', 5000, { status: 'archived' }),
    ],
    items: pulls.map((p) => ({ id: p.item_id, title: `Item ${p.id}`, product_key: null, brand: 'House of Test' })),
    pulls,
    deposits: [
      deposit('dA', KEY.A, 5000, '2026-11-02 10:00:00'), deposit('dB', KEY.B, 10000, '2026-11-03 09:00:00'), deposit('dB2', KEY.B, 2500, '2026-11-03 09:30:00', 'failed'), deposit('dC', KEY.C, 1500, '2026-11-20 20:00:00'),
      deposit('dF', KEY.F, 2500, '2026-11-05 15:10:00'), deposit('dF2', KEY.F, 4000, '2026-12-03 10:00:00', 'pending', 1), deposit('dD', KEY.D, 1000000, '2026-11-04 11:00:00', 'pending'), deposit('dE', KEY.E, 5000, '2026-12-03 09:00:00', 'pending', 1), deposit('dF3', KEY.F, 9900, '2026-12-02 10:00:00', 'pending'),
    ],
    reversals: [{ id: 'v1', deposit_id: 'dC', kind: 'deposit_reversed', amount_cents: 1500, created_at: et('2026-11-25 09:00:00') }],
    withdrawals: [
      { id: 'wB', player_key: KEY.B, amount_cents: 2000, status: 'paid', method: 'whop_bank', speed: 'standard', waiting_for: null, delayed: 0, receive_cents: 1900, sent_at: et('2026-11-04 10:00:00'), arrived_at: et('2026-11-06 10:00:00'), decided_at: et('2026-11-04 10:00:00'), created_at: et('2026-11-03 10:00:00') },
    ],
    shipments: [{ id: 's5', player_key: KEY.A, pull_id: 'a5', status: 'shipped', fee_cents: 0, state: 'NC', credited_cents: 2000, credited_at: et('2026-11-15 10:00:00'), shipped_at: et('2026-11-09 10:00:00'), delivered_at: null, created_at: et('2026-11-08 12:01:00') }],
    moves: [
      move(KEY.A, 'deposit', 5000, '2026-11-02 10:00:00'), move(KEY.A, 'pack_purchase', -1500, '2026-11-02 10:05:00'), move(KEY.A, 'buyback', 800, '2026-11-02 10:06:00'), move(KEY.A, 'pack_purchase', -1500, '2026-11-02 10:10:00'),
      move(KEY.A, 'pack_purchase', -2500, '2026-11-02 10:20:00'), move(KEY.A, 'buyback', 3600, '2026-11-02 10:30:00'), move(KEY.A, 'pack_purchase', -1500, '2026-11-02 23:30:00'), move(KEY.A, 'pack_purchase', -1500, '2026-11-08 12:00:00'),
      move(KEY.A, 'parcel_credit', 2000, '2026-11-15 10:00:00'),
      move(KEY.B, 'deposit', 10000, '2026-11-03 09:00:00'), move(KEY.B, 'pack_purchase', -10000, '2026-11-03 09:10:00'), move(KEY.B, 'buyback', 5000, '2026-11-03 09:10:30'), move(KEY.B, 'pack_purchase', -2500, '2026-11-03 09:12:00'),
      move(KEY.B, 'withdrawal_requested', -2000, '2026-11-03 10:00:00'),
      move(KEY.C, 'deposit', 1500, '2026-11-20 20:00:00'), move(KEY.C, 'pack_purchase', -1500, '2026-11-20 20:02:00'), move(KEY.C, 'buyback', 700, '2026-11-20 20:02:50'), move(KEY.C, 'deposit_reversed', -700, '2026-11-25 09:00:00'),
      move(KEY.D, 'demo_funding', 1000000, '2026-11-04 11:00:00'), move(KEY.F, 'deposit', 2500, '2026-11-05 15:10:00'),
    ],
    jobs: ['lane:tick', 'lane:payouts', 'reprice', 'db_verify', 'maintenance'].map((id) => ({ id, status: 'succeeded', finished_at: NOW - 60_000 })),
  };
}
