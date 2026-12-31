/**
 * What may leave the main database for Wildcard Data, table by table. This file is the whole
 * list: a column that isn't named here is never read, and the database role the data Worker signs
 * in as can't read it either (`postgresGrants`).
 *
 * - A player is their key (`p_…`), never a user id. The id is read only to be turned into the key.
 * - Nothing that names, locates or pays a person is selected: no email, name, birthday, street
 *   address, IP, payment or bank reference, or free text. Where a fact is needed from one of those
 *   (an age range, "is this a demo account"), the database works it out and only the answer is read.
 * - Times come out as milliseconds since 1970, yes/no as 1 or 0, enums as text.
 */

/** The main database, read-only. 64-bit integers must come back as numbers (pg.ts sets that up). */
export interface SourceDb {
  all(sql: string, params?: (string | number)[]): Promise<Record<string, unknown>[]>;
}

type T = 'text' | 'number';
const N = 'number' as const;
const S = 'text' as const;

/** The columns of each table once identity is stripped. Any column can be null. */
export const RAW = {
  players: {
    player_key: S, created_at: N, age_band: S, state: S, kyc_status: S, signup_method: S, creator: S, deleted: N, demo: N, staff: N,
    held: N, blocked: N, unplayed_cents: N, balance_cents: N, owes_cents: N,
  },
  pulls: {
    id: S, player_key: S, pack_id: S, item_id: S, price_cents: N, value_cents: N, volatility: S, status: S, decided_at: N, sold_for_cents: N, sold_at: N, created_at: N,
  },
  packs: { id: S, slug: S, name: S, category: S, tier: S, shelf: S, price_cents: N, status: S, target_bps: N, paused_by: S, paused_at: N },
  items: { id: S, title: S, product_key: S, brand: S },
  deposits: { id: S, player_key: S, provider: S, amount_cents: N, status: S, declines: N, charging: N, after_fees_cents: N, created_at: N, updated_at: N, credited_at: N },
  reversals: { id: S, deposit_id: S, kind: S, amount_cents: N, created_at: N },
  withdrawals: {
    id: S, player_key: S, amount_cents: N, status: S, method: S, speed: S, waiting_for: S, delayed: N, receive_cents: N, sent_at: N, arrived_at: N, decided_at: N, created_at: N,
  },
  shipments: { id: S, player_key: S, pull_id: S, status: S, fee_cents: N, state: S, credited_cents: N, credited_at: N, shipped_at: N, delivered_at: N, created_at: N },
  moves: { id: N, player_key: S, kind: S, amount_cents: N, created_at: N },
  jobs: { id: S, status: S, finished_at: N },
} as const satisfies Record<string, Record<string, T>>;

export type RawTable = keyof typeof RAW;
export type RawRow<K extends RawTable> = { -readonly [C in keyof (typeof RAW)[K]]: (typeof RAW)[K][C] extends 'number' ? number | null : string | null };
export type Raw = { [K in RawTable]: RawRow<K>[] };

export interface ExportSpec {
  name: RawTable;
  sql: string;
  /** The rows are a player's: `user_id` is replaced by `player_key`. */
  player?: boolean;
}

const DEMO_DOMAIN = 'demo.ripwildcard.com';
const ms = (column: string) => `(floor(extract(epoch FROM ${column}) * 1000))::bigint`;
const flag = (expression: string) => `(${expression})::int`;

/** Age range from a birthday, worked out inside the database: the birthday itself is never read. */
const ageBand = `(SELECT CASE
      WHEN age IS NULL OR age < 18 OR age > 120 THEN NULL
      WHEN age <= 20 THEN '18-20' WHEN age <= 24 THEN '21-24' WHEN age <= 34 THEN '25-34'
      WHEN age <= 44 THEN '35-44' WHEN age <= 54 THEN '45-54' ELSE '55+' END
    FROM (SELECT date_part('year', age((now() AT TIME ZONE 'UTC')::date, COALESCE(u.date_of_birth, u.claimed_date_of_birth)))::int AS age) AS a)`;
const flagOn = (name: string) => `EXISTS (SELECT 1 FROM feature_flag_users f WHERE f.user_id = u.id AND f.flag = '${name}' AND f.enabled)`;
const account = (kind: string) => `(SELECT a.balance FROM ledger_accounts a WHERE a.user_id = u.id AND a.kind = '${kind}')`;

/** The scheduled jobs the dashboard watches. */
export const JOBS = ['lane:tick', 'lane:payouts', 'reprice', 'db_verify', 'maintenance'] as const;

/** Every query selects a unique `id` to page by (a player's rows also `user_id`). */
export const EXPORTS: ExportSpec[] = [
  {
    name: 'players',
    player: true,
    sql: `SELECT u.id, u.id AS user_id, ${ms('u.created_at')} AS created_at, ${ageBand} AS age_band, u.home_region AS state, u.kyc_status::text AS kyc_status,
        COALESCE((SELECT i.provider::text FROM auth_identities i WHERE i.user_id = u.id ORDER BY i.created_at LIMIT 1), 'email') AS signup_method,
        u.signup_creator AS creator, ${flag('u.deleted_at IS NOT NULL')} AS deleted,
        ${flag(`u.email LIKE '%@${DEMO_DOMAIN}' OR ${flagOn('demo_account')}`)} AS demo,
        ${flag(`u.role = 'admin' OR ${flagOn('internal_account')}`)} AS staff,
        ${flag('u.payments_hold_at IS NOT NULL')} AS held, ${flag('u.blocked_at IS NOT NULL')} AS blocked,
        u.unplayed_deposit_cents AS unplayed_cents, COALESCE(-${account('user_cash')}, 0) AS balance_cents, COALESCE(${account('user_receivable')}, 0) AS owes_cents
      FROM users u`,
  },
  {
    name: 'pulls',
    player: true,
    sql: `SELECT id, user_id, pack_id, item_id, price_cents, fmv_at_reveal_cents AS value_cents, volatility, status::text AS status,
        ${ms('decided_at')} AS decided_at, sold_for_cents, ${ms('sold_at')} AS sold_at, ${ms('created_at')} AS created_at
      FROM pulls`,
  },
  {
    name: 'packs',
    sql: `SELECT id, slug, name, category_id AS category, tier, shelf, price_cents, status::text AS status, target_ev_bps AS target_bps, paused_by, ${ms('paused_at')} AS paused_at FROM packs`,
  },
  {
    name: 'items',
    // Only what somebody pulled: the whole stock list is not needed here.
    sql: `SELECT i.id, i.title, i.product_key, i.attributes ->> 'brand' AS brand FROM items i WHERE EXISTS (SELECT 1 FROM pulls p WHERE p.item_id = i.id)`,
  },
  {
    name: 'deposits',
    player: true,
    sql: `SELECT d.id, d.user_id, d.provider, d.amount_cents, d.status::text AS status,
        (SELECT count(*) FROM payment_declines x WHERE x.deposit_id = d.id) AS declines,
        ${flag(`EXISTS (SELECT 1 FROM deposit_charges c WHERE c.deposit_id = d.id AND c.status <> 'declined')`)} AS charging,
        (SELECT f.after_fees_cents FROM deposit_costs f WHERE f.deposit_id = d.id) AS after_fees_cents,
        ${ms('d.created_at')} AS created_at, ${ms('d.updated_at')} AS updated_at,
        (SELECT ${ms('t.created_at')} FROM ledger_transactions t WHERE t.id = d.ledger_transaction_id) AS credited_at
      FROM deposits d`,
  },
  {
    name: 'reversals',
    // Refunds and disputes as the ledger applied them, and the ones given back later.
    sql: `SELECT t.id, t.metadata ->> 'depositId' AS deposit_id, t.kind,
        CASE t.kind WHEN 'deposit_reversed' THEN (t.metadata ->> 'fromCashCents')::bigint + (t.metadata ->> 'owedCents')::bigint ELSE (t.metadata ->> 'amountCents')::bigint END AS amount_cents,
        ${ms('t.created_at')} AS created_at
      FROM ledger_transactions t WHERE t.kind IN ('deposit_reversed', 'deposit_restored')`,
  },
  {
    name: 'withdrawals',
    player: true,
    sql: `SELECT w.id, w.user_id, w.amount_cents, w.status::text AS status, w.payout_method AS method, w.payout_speed AS speed, w.payout_waiting_for AS waiting_for,
        COALESCE(w.payout_delayed, false)::int AS delayed, w.payout_receive_cents AS receive_cents,
        (SELECT ${ms('t.created_at')} FROM ledger_transactions t WHERE t.id = w.settle_transaction_id AND t.kind = 'withdrawal_paid') AS sent_at,
        ${ms('w.payout_arrived_at')} AS arrived_at, ${ms('w.decided_at')} AS decided_at, ${ms('w.created_at')} AS created_at
      FROM withdrawals w`,
  },
  {
    name: 'shipments',
    player: true,
    // The state only: never the name, street, city, ZIP or tracking number.
    sql: `SELECT s.id, s.user_id, s.pull_id, s.status::text AS status, s.fee_cents, s.region AS state, COALESCE(c.cents, 0) AS credited_cents, c.at AS credited_at,
        ${ms('s.shipped_at')} AS shipped_at, ${ms('s.delivered_at')} AS delivered_at, ${ms('s.created_at')} AS created_at
      FROM shipments s
      LEFT JOIN (
        SELECT t.metadata ->> 'shipmentId' AS shipment, sum(e.amount)::bigint AS cents, max(${ms('t.created_at')}) AS at
        FROM ledger_transactions t JOIN ledger_entries e ON e.transaction_id = t.id AND e.amount > 0
        WHERE t.kind = 'parcel_credit' GROUP BY 1
      ) c ON c.shipment = s.id::text`,
  },
  {
    name: 'moves',
    player: true,
    // Every move of a player's balance. It is a liability, so the ledger holds money in as a
    // negative entry: flipped here, in = positive.
    sql: `SELECT e.id, a.user_id, t.kind, -e.amount AS amount_cents, ${ms('e.created_at')} AS created_at
      FROM ledger_entries e
      JOIN ledger_accounts a ON a.id = e.account_id AND a.kind = 'user_cash' AND a.user_id IS NOT NULL
      JOIN ledger_transactions t ON t.id = e.transaction_id`,
  },
  {
    name: 'jobs',
    sql: `SELECT DISTINCT ON (job) job AS id, status, ${ms('finished_at')} AS finished_at FROM job_runs WHERE job IN (${JOBS.map((j) => `'${j}'`).join(', ')}) ORDER BY job, run_date DESC`,
  },
];

/**
 * What the role may read. `users` holds names, emails and password hashes, so it is by column:
 * the four that identify someone are there only for the questions above (demo account? staff?
 * age range?), which the database answers itself.
 */
export const GRANTS: Record<string, readonly string[]> = {
  users: [
    'id', 'created_at', 'home_region', 'kyc_status', 'signup_creator', 'deleted_at', 'payments_hold_at', 'blocked_at', 'unplayed_deposit_cents',
    'email', 'role', 'date_of_birth', 'claimed_date_of_birth',
  ],
  auth_identities: ['user_id', 'provider', 'created_at'],
  feature_flag_users: ['user_id', 'flag', 'enabled'],
  pulls: ['id', 'user_id', 'pack_id', 'item_id', 'price_cents', 'fmv_at_reveal_cents', 'volatility', 'status', 'decided_at', 'sold_for_cents', 'sold_at', 'created_at'],
  packs: ['id', 'slug', 'name', 'category_id', 'tier', 'shelf', 'price_cents', 'status', 'target_ev_bps', 'paused_by', 'paused_at'],
  items: ['id', 'title', 'product_key', 'attributes'],
  deposits: ['id', 'user_id', 'provider', 'amount_cents', 'status', 'created_at', 'updated_at', 'ledger_transaction_id'],
  payment_declines: ['deposit_id'],
  deposit_charges: ['deposit_id', 'status'],
  deposit_costs: ['deposit_id', 'after_fees_cents'],
  withdrawals: [
    'id', 'user_id', 'amount_cents', 'status', 'payout_method', 'payout_speed', 'payout_waiting_for', 'payout_delayed', 'payout_receive_cents', 'payout_arrived_at', 'settle_transaction_id',
    'decided_at', 'created_at',
  ],
  shipments: ['id', 'user_id', 'pull_id', 'status', 'fee_cents', 'region', 'shipped_at', 'delivered_at', 'created_at'],
  ledger_accounts: ['id', 'user_id', 'kind', 'balance'],
  ledger_transactions: ['id', 'kind', 'metadata', 'created_at'],
  ledger_entries: ['id', 'transaction_id', 'account_id', 'amount', 'created_at'],
  job_runs: ['job', 'run_date', 'status', 'finished_at'],
};

/** The statements that leave a Postgres role with read access to exactly the columns above. */
export function postgresGrants(role: string): string[] {
  if (!/^[a-z_][a-z0-9_]*$/.test(role)) throw new Error('role must be a plain lower-case name');
  return [
    `REVOKE ALL ON ALL TABLES IN SCHEMA public FROM ${role}`,
    `GRANT USAGE ON SCHEMA public TO ${role}`,
    ...Object.entries(GRANTS).map(([table, columns]) => `GRANT SELECT (${columns.join(', ')}) ON ${table} TO ${role}`),
    `ALTER ROLE ${role} SET default_transaction_read_only = on`,
  ];
}

const enc = new TextEncoder();
const hex = (bytes: ArrayBuffer): string => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');

/** Turns a user id into the player's key. The same secret always gives the same key. */
export async function playerKeys(secret: string): Promise<(userId: string) => Promise<string>> {
  if (secret.length < 32) throw new Error('PLAYER_KEY_SECRET must be at least 32 characters');
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const seen = new Map<string, string>();
  return async (userId) => {
    const known = seen.get(userId);
    if (known) return known;
    const made = `p_${hex(await crypto.subtle.sign('HMAC', key, enc.encode(`player:${userId}`))).slice(0, 24)}`;
    seen.set(userId, made);
    return made;
  };
}

const PAGE_ROWS = 5000;

/** Every row of one table, identity stripped, in id order. */
export async function exportTable<K extends RawTable>(db: SourceDb, spec: ExportSpec & { name: K }, keyFor: (userId: string) => Promise<string>, limit = PAGE_ROWS): Promise<RawRow<K>[]> {
  const out: Record<string, unknown>[] = [];
  let after: string | number | null = null;
  for (;;) {
    const page: Record<string, unknown>[] = await db.all(
      `SELECT * FROM (${spec.sql}) AS t ${after === null ? '' : 'WHERE t.id > $1'} ORDER BY t.id LIMIT ${Math.trunc(limit)}`,
      after === null ? [] : [after],
    );
    for (const row of page) {
      const { id, ...rest } = row;
      if (typeof id !== 'string' && typeof id !== 'number') throw new Error(`${spec.name}: a row has no id`);
      after = id;
      // The page position of a player is their user id: it goes no further.
      const clean: Record<string, unknown> = spec.name === 'players' ? rest : row;
      if (spec.player) {
        const userId = clean.user_id;
        if (typeof userId !== 'string' || !userId) throw new Error(`${spec.name}: a row has no user_id`);
        delete clean.user_id;
        clean.player_key = await keyFor(userId);
      }
      checkShape(spec.name, clean);
      out.push(clean);
    }
    if (page.length < limit) return out as RawRow<K>[];
  }
}

/** Exactly the columns listed in RAW, numbers as whole safe numbers and text as text. */
function checkShape(table: RawTable, row: Record<string, unknown>): void {
  const shape: Record<string, T> = RAW[table];
  const columns = Object.keys(row);
  if (columns.length !== Object.keys(shape).length || columns.some((c) => !(c in shape))) throw new Error(`${table}: the columns are not the ones listed`);
  for (const [column, v] of Object.entries(row)) {
    if (v === null) continue;
    const ok = shape[column] === 'text' ? typeof v === 'string' : Number.isSafeInteger(v);
    if (!ok) throw new Error(`${table}.${column}: expected ${shape[column] === 'text' ? 'text' : 'a whole number'}`);
  }
}

/** Every table, identity stripped. */
export async function exportAll(db: SourceDb, secret: string, limit?: number): Promise<Raw> {
  const keyFor = await playerKeys(secret);
  const out: Partial<Record<RawTable, unknown[]>> = {};
  for (const spec of EXPORTS) out[spec.name] = await exportTable(db, spec, keyFor, limit);
  return out as unknown as Raw;
}
