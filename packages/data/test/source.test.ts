import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrations } from '@rip/db';
import { model } from '../src/model';
import { EXPORTS, GRANTS, RAW, exportAll, playerKeys, postgresGrants, type Raw, type RawTable, type SourceDb } from '../src/source';

/**
 * The main database's real tables (the app's own migrations), filled with rows that carry names,
 * emails, addresses, a birthday, IPs and payment references. None of it may come out.
 */
const SECRET = 'test-secret-test-secret-test-secret-0123456789';
const id = (n: number) => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`;
const U = { avery: id(11), demoByEmail: id(33), demoByFlag: id(44), admin: id(55), gone: id(66) };
const PLANTED = [
  '@example', 'Avery', 'Tester', 'avery_handle', '1990-04-12', '100 E Franklin St', 'Apt 2', 'Chapel Hill', '27514', '198.51.100.7', 'planted',
];
const T0 = Date.parse('2026-12-02T15:00:00Z');
const at = (ms: number) => new Date(ms).toISOString();

let pg: PGlite;
let source: SourceDb;
let raw: Raw;

beforeAll(async () => {
  pg = new PGlite();
  for (const m of migrations()) for (const statement of m.statements) await pg.exec(statement);
  const insert = async (table: string, row: Record<string, unknown>) => {
    const cols = Object.keys(row);
    await pg.query(`INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')})`, Object.values(row));
  };
  // Planted rows stand alone (a pull with no seed): the app's own guards are off while they go in.
  await pg.exec(`SET session_replication_role = replica`);
  const user = (uid: string, email: string, over: Record<string, unknown> = {}) =>
    insert('users', { id: uid, email, display_name: 'Avery', legal_first_name: 'Avery', legal_last_name: 'Tester', password_hash: 'argon2-planted', home_region: 'NC', created_at: at(T0), ...over });
  await user(U.avery, 'avery@example.com', { username: 'avery_handle', date_of_birth: '1990-04-12', kyc_status: 'verified', kyc_reference: 'kyc_planted', whop_account_id: 'biz_planted', signup_creator: 'somecreator', payments_hold_at: at(T0), unplayed_deposit_cents: 3500 });
  await user(U.demoByEmail, 'robby@demo.ripwildcard.com');
  await user(U.demoByFlag, 'demo2@example.org');
  await user(U.admin, 'ops@example.org', { role: 'admin' });
  await user(U.gone, 'deleted@example.invalid', { deleted_at: at(T0 + 5000) });
  await insert('feature_flag_users', { flag: 'demo_account', user_id: U.demoByFlag, enabled: true });
  await insert('feature_flag_users', { flag: 'internal_account', user_id: U.avery, enabled: false });
  await insert('auth_identities', { id: id(1), user_id: U.avery, provider: 'apple', subject: 'sub-planted', email: 'avery@example.com' });
  await insert('packs', { id: id(101), slug: 'minis', name: 'Deuce', category_id: 'fragrances', tier: 'minis', shelf: 'him', price_cents: 1500, target_ev_bps: 8840, ev_band_low_bps: 8000, ev_band_high_bps: 9000, status: 'active' });
  await insert('items', { id: id(201), category_id: 'fragrances', title: 'Mini A', product_key: 'mini-a', attributes: '{"brand":"House of Test"}', status: 'owned', owner_user_id: U.avery, cost_basis_cents: 500, oracle_fmv_cents: 900 });
  await insert('items', { id: id(202), category_id: 'fragrances', title: 'Never pulled', attributes: '{}', status: 'available', cost_basis_cents: 500, oracle_fmv_cents: 900 });
  const cash = id(401), owed = id(402);
  await insert('ledger_accounts', { id: cash, code: 'a', kind: 'user_cash', type: 'liability', user_id: U.avery, balance: -2400 });
  await insert('ledger_accounts', { id: owed, code: 'b', kind: 'user_receivable', type: 'asset', user_id: U.avery, balance: 700 });
  let n = 0;
  const post = async (kind: string, cents: number, when: number, metadata: Record<string, unknown> = {}) => {
    const tx = id(300 + ++n);
    await insert('ledger_transactions', { id: tx, kind, idempotency_key: tx, description: 'for avery@example.com', metadata: JSON.stringify(metadata), created_at: at(when) });
    if (cents) await insert('ledger_entries', { id: n * 2, transaction_id: tx, account_id: cash, amount: -cents, created_at: at(when) });
    return tx;
  };
  const dep = await post('deposit', 5000, T0 + 100);
  const buy = await post('pack_purchase', -1500, T0 + 200);
  await post('deposit_reversed', -500, T0 + 900, { depositId: id(501), fromCashCents: '500', owedCents: '700', reason: 'planted note' });
  await post('deposit_restored', 200, T0 + 950, { depositId: id(501), amountCents: '200' });
  const paid = await post('withdrawal_paid', 0, T0 + 600);
  const credit = await post('parcel_credit', 900, T0 + 990, { shipmentId: id(801) });
  await insert('ledger_entries', { id: 999, transaction_id: credit, account_id: id(403), amount: 900, created_at: at(T0 + 990) });
  await insert('deposits', { id: id(501), user_id: U.avery, provider: 'whop', provider_ref: 'pay_planted', amount_cents: 5000, status: 'succeeded', idempotency_key: 'k1', ledger_transaction_id: dep, created_at: at(T0 + 50), updated_at: at(T0 + 100) });
  await insert('deposits', { id: id(502), user_id: U.avery, provider: 'whop', amount_cents: 2500, status: 'failed', idempotency_key: 'k2', failure_reason: 'planted reason', created_at: at(T0 + 60), updated_at: at(T0 + 70) });
  await insert('payment_declines', { id: id(601), user_id: U.avery, deposit_id: id(502), provider: 'whop', reason: 'planted' });
  await insert('pulls', {
    id: id(701), user_id: U.avery, pack_id: id(101), item_id: id(201), price_cents: 1500, fmv_at_reveal_cents: 900, fmv_source: 'oracle', buyback_policy: '{}', seed_id: id(3), server_seed_hash: 'h', client_seed: 'planted-seed',
    nonce: 1, hmac_hex: 'ab', roll: '1', total_weight: 10, pool_snapshot: '[]', selected_index: 0, purchase_transaction_id: buy, status: 'shipped', decided_at: at(T0 + 300), created_at: at(T0 + 200),
  });
  await insert('shipments', { id: id(801), user_id: U.avery, pull_id: id(701), item_id: id(201), status: 'shipped', fee_cents: 999, recipient_name: 'Avery Tester', line1: '100 E Franklin St', line2: 'Apt 2', city: 'Chapel Hill', region: 'NC', postal_code: '27514', tracking_number: '1Zplanted', shipped_at: at(T0 + 400), created_at: at(T0 + 350) });
  await insert('withdrawals', { id: id(901), user_id: U.avery, amount_cents: 1000, status: 'paid', idempotency_key: 'k3', reference: 'planted-ref', payout_method: 'whop_bank', payout_address: 'planted-address', payout_label: 'Chase planted', settle_transaction_id: paid, payout_receive_cents: 900, decided_at: at(T0 + 600), created_at: at(T0 + 500) });
  await insert('job_runs', { id: id(1001), job: 'reprice', run_date: '2026-12-01', status: 'succeeded', finished_at: at(T0), report: '{"note":"planted"}' });
  await insert('job_runs', { id: id(1002), job: 'reprice', run_date: '2026-12-02', status: 'failed', finished_at: at(T0 + 1), error: 'planted' });
  await insert('job_runs', { id: id(1003), job: 'store_check:x', run_date: '2026-12-02', status: 'succeeded' });
  await pg.exec(`SET session_replication_role = origin`);
  source = { all: async (sql, params = []) => (await pg.query<Record<string, unknown>>(sql, params)).rows };
  raw = await exportAll(source, SECRET);
});
afterAll(() => pg.close());

describe('what leaves the main database', () => {
  it('has a row of every table, with exactly the listed columns', () => {
    expect(EXPORTS.map((e) => e.name).sort()).toEqual(Object.keys(RAW).sort());
    for (const name of Object.keys(RAW) as RawTable[]) {
      expect(raw[name].length, name).toBeGreaterThan(0);
      for (const row of raw[name]) expect(Object.keys(row).sort(), name).toEqual(Object.keys(RAW[name]).sort());
    }
  });

  it('carries nothing that names, locates or pays a person, before or after the tables are built', () => {
    for (const text of [JSON.stringify(raw), JSON.stringify(model(raw, T0 + 86_400_000))]) {
      for (const planted of [...PLANTED, ...Object.values(U)]) expect(text, planted).not.toContain(planted);
    }
  });

  it('knows a player only by a key made from their id', async () => {
    const keyFor = await playerKeys(SECRET);
    const key = await keyFor(U.avery);
    expect(key).toMatch(/^p_[0-9a-f]{24}$/);
    // This exact value: a change here would split every player's history in two.
    expect(key).toBe('p_1622bb72b05eda892b59cf3f');
    expect(raw.pulls[0]!.player_key).toBe(key);
    await expect(playerKeys('too-short')).rejects.toThrow(/32 characters/);
  });

  it('works out ages, demo and staff accounts inside the database', async () => {
    const keyFor = await playerKeys(SECRET);
    const of = async (uid: string) => { const key = await keyFor(uid); return raw.players.find((p) => p.player_key === key)!; };
    expect(await of(U.avery)).toMatchObject({ age_band: '35-44', demo: 0, staff: 0, held: 1, blocked: 0, creator: 'somecreator', signup_method: 'apple', balance_cents: 2400, owes_cents: 700, unplayed_cents: 3500 });
    expect(await of(U.demoByEmail)).toMatchObject({ demo: 1, signup_method: 'email', age_band: null, balance_cents: 0 });
    expect((await of(U.demoByFlag)).demo).toBe(1);
    expect((await of(U.admin)).staff).toBe(1);
    expect((await of(U.gone)).deleted).toBe(1);
  });

  it('reads money the way the ledger recorded it', () => {
    expect(raw.moves.map((m) => [m.kind, m.amount_cents])).toEqual([['deposit', 5000], ['pack_purchase', -1500], ['deposit_reversed', -500], ['deposit_restored', 200], ['parcel_credit', 900]]);
    expect(raw.deposits.map((d) => [d.status, d.credited_at, d.declines])).toEqual([['succeeded', T0 + 100, 0], ['failed', null, 1]]);
    expect(raw.reversals.map((r) => [r.kind, r.amount_cents])).toEqual([['deposit_reversed', 1200], ['deposit_restored', 200]]);
    expect(raw.withdrawals[0]).toMatchObject({ sent_at: T0 + 600, arrived_at: null, receive_cents: 900 });
    expect(raw.shipments[0]).toMatchObject({ state: 'NC', credited_cents: 900, credited_at: T0 + 990 });
    expect(raw.items.map((i) => i.title)).toEqual(['Mini A']);
    expect(raw.jobs).toEqual([{ id: 'reprice', status: 'failed', finished_at: T0 + 1 }]);
  });

  it('reads the same a row at a time', async () => {
    expect(await exportAll(source, SECRET, 1)).toEqual(raw);
  });

  it('stops when the database hands back something the numbers would misread', async () => {
    const texty: SourceDb = { all: async (sql, params) => (await source.all(sql, params)).map((r) => ('price_cents' in r ? { ...r, price_cents: String(r.price_cents) } : r)) };
    await expect(exportAll(texty, SECRET)).rejects.toThrow(/price_cents: expected a whole number/);
  });
});

describe('the read-only role', () => {
  it('reads what the export needs, no other column, and writes nothing', async () => {
    await pg.exec(`CREATE ROLE wildcard_data`);
    // As it was before: whole tables.
    await pg.exec(`GRANT SELECT ON users, deposit_refunds TO wildcard_data`);
    for (const grant of postgresGrants('wildcard_data')) await pg.exec(grant);
    await pg.exec(`SET ROLE wildcard_data`);
    try {
      expect(await exportAll(source, SECRET)).toEqual(raw);
      for (const sql of [`SELECT password_hash FROM users`, `SELECT legal_last_name FROM users`, `SELECT recipient_name FROM shipments`, `SELECT payout_address FROM withdrawals`, `SELECT * FROM sessions`, `SELECT * FROM deposit_refunds`, `UPDATE packs SET name = 'x'`, `DELETE FROM pulls`]) {
        await expect(pg.query(sql), sql).rejects.toThrow(/permission denied/);
      }
    } finally {
      await pg.exec(`RESET ROLE`);
    }
    expect(() => postgresGrants('x; DROP TABLE users')).toThrow(/plain lower-case name/);
  });

  it('is granted only tables the export reads', () => {
    for (const table of Object.keys(GRANTS)) expect(EXPORTS.some((e) => new RegExp(`\\b(FROM|JOIN) ${table}\\b`).test(e.sql)), table).toBe(true);
  });
});
