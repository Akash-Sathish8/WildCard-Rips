import { randomUUID } from 'node:crypto';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { migrate, migrations, openDb, pgCode, type DbHandle } from '../src/index';
import { resetTestDatabase, testDatabaseUrl } from '../src/testing';

// A database of its own: these tests start from an empty one, the other suites from a current one.
const url = new URL(testDatabaseUrl());
url.pathname += '_migrations';

const all = migrations();
const names = all.map((m) => m.name);
/** How far back an upgrade starts: a release can carry a few migrations. */
const NEWEST = 3;

const open: DbHandle[] = [];
function connect(): DbHandle {
  const h = openDb({ url: url.href, max: 2 });
  open.push(h);
  return h;
}

beforeAll(() => resetTestDatabase(url.href));
// Each test gets an empty `public`; the used one is set aside until the next run's reset.
let used = 0;
beforeEach(async () => {
  await connect().runtime.sql.unsafe(`ALTER SCHEMA public RENAME TO used_${used++}; CREATE SCHEMA public`);
});
afterEach(async () => {
  await Promise.all(open.splice(0).map((h) => h.close()));
});

const history = async (h: DbHandle) => [...(await h.runtime.sql<Array<{ name: string; applied_at: string }>>`SELECT name, applied_at FROM _migrations ORDER BY name`)];

interface Statement {
  text: string;
  values: string[];
}

/**
 * The inserts behind one player with a pull and a withdrawal, as a release on the current schema
 * sends them: like Drizzle, they name every column the table has, with DEFAULT where nothing is given.
 */
async function playerInserts(h: DbHandle): Promise<Statement[]> {
  const { sql } = h.runtime;
  const [house] = await sql<Array<{ id: string }>>`SELECT id FROM ledger_accounts WHERE code = 'system:processor_clearing'`;
  const id = {
    user: randomUUID(),
    cash: randomUUID(),
    pack: randomUUID(),
    item: randomUUID(),
    seed: randomUUID(),
    pull: randomUUID(),
    withdrawal: randomUUID(),
    deposited: randomUUID(),
    bought: randomUUID(),
    requested: randomUUID(),
  };
  type Row = [table: string, given: Record<string, string>];
  const posting = (txn: string, kind: string, cents: number): Row[] => [
    ['ledger_transactions', { id: txn, kind, idempotency_key: txn }],
    ['ledger_entries', { transaction_id: txn, account_id: house!.id, amount: String(cents) }],
    ['ledger_entries', { transaction_id: txn, account_id: id.cash, amount: String(-cents) }],
  ];
  const rows: Row[] = [
    ['users', { id: id.user, email: `${id.user}@example.test`, display_name: 'Player' }],
    ['ledger_accounts', { id: id.cash, code: `user:${id.user}:cash`, kind: 'user_cash', type: 'liability', user_id: id.user }],
    ...posting(id.deposited, 'deposit', 5000),
    ...posting(id.bought, 'pack_sale', -2500),
    ...posting(id.requested, 'withdrawal_requested', -1000),
    ['packs', { id: id.pack, slug: id.pack, name: 'Pack', category_id: 'golf', tier: 'starter', price_cents: '2500', target_ev_bps: '9000', ev_band_low_bps: '8500', ev_band_high_bps: '9500' }],
    ['items', { id: id.item, category_id: 'golf', title: 'Item', attributes: '{"brand":"Test"}', status: 'owned', owner_user_id: id.user, cost_basis_cents: '2000', oracle_fmv_cents: '2200' }],
    ['fairness_seeds', { id: id.seed, user_id: id.user, server_seed_enc: 'enc', server_seed_hash: 'hash', client_seed: 'client', next_nonce: '1' }],
    ['pool_snapshots', { hash: id.pull, entries: '[]' }],
    [
      'pulls',
      {
        id: id.pull,
        user_id: id.user,
        pack_id: id.pack,
        item_id: id.item,
        price_cents: '2500',
        fmv_at_reveal_cents: '2200',
        fmv_source: 'test',
        buyback_policy: '{"bps":9000}',
        seed_id: id.seed,
        server_seed_hash: 'hash',
        client_seed: 'client',
        nonce: '0',
        hmac_hex: 'ab',
        roll: '7',
        total_weight: '10',
        pool_snapshot: '[]',
        pool_snapshot_hash: id.pull,
        selected_index: '0',
        purchase_transaction_id: id.bought,
      },
    ],
    ['withdrawals', { id: id.withdrawal, user_id: id.user, amount_cents: '1000', idempotency_key: id.withdrawal, payout_method: 'bank', request_transaction_id: id.requested }],
  ];
  const columns = await sql<Array<{ table_name: string; column_name: string }>>`
    SELECT table_name, column_name FROM information_schema.columns
    WHERE table_schema = 'public' AND is_generated = 'NEVER' ORDER BY ordinal_position`;
  return rows.map(([table, given]) => {
    const cols = columns.filter((c) => c.table_name === table).map((c) => c.column_name);
    const values: string[] = [];
    const slots = cols.map((c) => (c in given ? `$${values.push(given[c]!)}` : 'DEFAULT'));
    return { text: `INSERT INTO "${table}" (${cols.map((c) => `"${c}"`).join(', ')}) VALUES (${slots.join(', ')})`, values };
  });
}

/** One transaction: the ledger is checked for balance at commit. */
const run = (h: DbHandle, statements: Statement[]) =>
  h.runtime.sql.begin(async (sql) => {
    for (const s of statements) await sql.unsafe(s.text, s.values);
  });

const TABLES = ['users', 'ledger_accounts', 'ledger_transactions', 'ledger_entries', 'packs', 'items', 'fairness_seeds', 'pulls', 'withdrawals'];
async function contents(h: DbHandle): Promise<Record<string, unknown[]>> {
  const out: Record<string, unknown[]> = {};
  for (const t of TABLES) out[t] = (await h.runtime.sql.unsafe<Array<{ row: unknown }>>(`SELECT to_jsonb(t) AS row FROM "${t}" t ORDER BY id`)).map((r) => r.row);
  return out;
}

describe('Migrations', () => {
  it('upgrade a database with a player in it and leave every row as it was', async () => {
    const h = connect();
    await migrate(h.runtime, all.slice(0, -NEWEST));
    await run(h, await playerInserts(h));
    const before = await contents(h);
    expect(before.pulls).toHaveLength(1);
    expect(before.withdrawals).toHaveLength(1);
    expect(before.ledger_accounts).toContainEqual(expect.objectContaining({ kind: 'user_cash', balance: -1500 }));

    expect(await migrate(h.runtime)).toEqual(names.slice(-NEWEST));
    // New columns are fine; a value or a row that changed is not.
    const after = await contents(h);
    expect(after).toMatchObject(before);

    // An ordinary restart changes nothing.
    const applied = await history(h);
    expect(await migrate(h.runtime)).toEqual([]);
    expect(await history(h)).toEqual(applied);
    expect(await contents(h)).toEqual(after);
  });

  it('run once when two processes start together on an empty database', async () => {
    const a = connect();
    const b = connect();
    // Connected first, so both really start at the same moment.
    await Promise.all([a, b].map((h) => h.runtime.sql`SELECT 1`));
    const ran = await Promise.all([migrate(a.runtime), migrate(b.runtime)]);
    expect(ran.flat()).toEqual(names);
    expect((await history(a)).map((r) => r.name)).toEqual([...names].sort());
  });

  it('leave nothing behind when one fails, and carry on once it is corrected', async () => {
    const h = connect();
    await migrate(h.runtime);
    const applied = await history(h);
    const withNext = (last: string) => [...all, { name: 'next', statements: ['CREATE TABLE half_done (id int)', 'INSERT INTO half_done VALUES (1)', last] }];
    const halfDone = async () => (await h.runtime.sql<Array<{ t: string | null }>>`SELECT to_regclass('public.half_done')::text AS t`)[0]!.t;

    const err = await migrate(h.runtime, withNext('ALTER TABLE no_such_table ADD COLUMN x int')).then(
      () => null,
      (e: unknown) => e,
    );
    expect(pgCode(err)).toBe('42P01'); // undefined_table
    expect(await halfDone()).toBeNull();
    expect(await history(h)).toEqual(applied);

    expect(await migrate(h.runtime, withNext('ALTER TABLE half_done ADD COLUMN x int'))).toEqual(['next']);
    expect(await halfDone()).toBe('half_done');
    expect((await history(h)).map((r) => r.name)).toContain('next');
  });

  it('two servers upgrade one database and the first is cut off halfway: the other does all of it, once', async () => {
    const h = connect();
    await migrate(h.runtime, all.slice(0, -NEWEST));
    await run(h, await playerInserts(h));
    const before = await contents(h);
    // The newest migrations, then one that writes rows and is still at it when its server goes.
    const release = [
      ...all,
      { name: 'writes', statements: ['CREATE TABLE written (id int)', 'INSERT INTO written VALUES (1)', "INSERT INTO stock_readings (product_key, source, in_stock, seq, read_at) SELECT 'k', 'test', true, nextval('stock_seq'), now()", 'SELECT pg_sleep(1)'] },
    ];
    const [first, second] = [connect(), connect()];
    await Promise.all([first, second].map((c) => c.runtime.sql`SELECT 1`));
    const until = async (query: string) => {
      for (const from = Date.now(); ; await new Promise((r) => setTimeout(r, 20))) {
        const [row] = await h.runtime.sql.unsafe<Array<{ pid: number }>>(query);
        if (row) return row.pid;
        if (Date.now() - from > 5_000) throw new Error(`never: ${query}`);
      }
    };
    const here = 'datname = current_database() AND pid <> pg_backend_pid()';
    const cut = migrate(first.runtime, release).then(() => null, (e: unknown) => e);
    const pid = await until(`SELECT pid FROM pg_stat_activity WHERE ${here} AND state = 'active' AND query LIKE 'SELECT pg_sleep%'`);
    const waiting = migrate(second.runtime, release);
    await until(`SELECT pid FROM pg_stat_activity WHERE ${here} AND wait_event_type = 'Lock' AND wait_event = 'advisory'`);
    await h.runtime.sql`SELECT pg_terminate_backend(${pid})`;
    expect(await cut).toBeInstanceOf(Error);

    expect(await waiting).toEqual([...names.slice(-NEWEST), 'writes']);
    expect(await contents(h)).toMatchObject(before);
    expect(await h.runtime.sql`SELECT id FROM written`).toHaveLength(1);
    expect(await h.runtime.sql`SELECT product_key FROM stock_readings`).toHaveLength(1);
    // The one that was cut off starts again, and has nothing to do.
    const applied = await history(h);
    expect(await migrate(first.runtime, release)).toEqual([]);
    expect(await history(h)).toEqual(applied);
    expect(await h.runtime.sql`SELECT id FROM written`).toHaveLength(1);
  }, 20_000);

  it('step back from a table in use so its queue moves, then apply', async () => {
    const h = connect();
    await migrate(h.runtime);
    const busy = connect().runtime.sql;
    let done = () => {};
    const until = new Promise<void>((r) => (done = r));
    let reading = () => {};
    const started = new Promise<void>((r) => (reading = r));
    // A long read holds the table; the ALTER queues behind it, and a buyer behind the ALTER.
    const long = busy.begin(async (tx) => {
      await tx`SELECT count(*) FROM packs`;
      reading();
      await until;
    });
    await started;
    const next = migrate(h.runtime, [...all, { name: 'next', statements: ['ALTER TABLE packs ADD COLUMN later int'] }]);
    await new Promise((r) => setTimeout(r, 300));
    const from = Date.now();
    await busy`SELECT count(*) FROM packs`;
    const waited = Date.now() - from;
    done();
    await long;
    expect(waited).toBeLessThan(3_000);
    expect(await next).toEqual(['next']);
  }, 20_000);

  it('still take the inserts of the releases before them', async () => {
    const h = connect();
    const older: Statement[][] = [];
    for (let back = NEWEST; back > 0; back--) {
      await migrate(h.runtime, all.slice(0, -back));
      older.push(await playerInserts(h));
    }
    await migrate(h.runtime);
    for (const statements of older) await run(h, statements);
    const { users, pulls, withdrawals } = await contents(h);
    expect([users, pulls, withdrawals].map((rows) => rows!.length)).toEqual([NEWEST, NEWEST, NEWEST]);
  });
});

it('test databases are only ever the one named in the path', async () => {
  const long = `rip_test_${'x'.repeat(55)}`;
  for (const bad of ['rip_dev', 'rip_test_x?database=rip_dev', long].map((d) => `postgres://localhost:5432/${d}`)) await expect(resetTestDatabase(bad)).rejects.toThrow('refusing');
});

describe('two processes starting at once', () => {
  const add = [{ name: '9999_add', statements: ['ALTER TABLE busy ADD COLUMN more int'] }];
  const hold = (h: DbHandle, statement: string, ms: number) => h.runtime.sql.begin(async (tx) => {
    await tx.unsafe(statement);
    await new Promise((r) => setTimeout(r, ms));
  });

  it('waits its turn behind another process migrating, longer than for a table', async () => {
    const h = connect();
    await h.runtime.sql.unsafe('CREATE TABLE busy (id int)');
    const held = hold(connect(), 'SELECT pg_advisory_xact_lock(72011955)', 2_600);
    await new Promise((r) => setTimeout(r, 100));
    const waits = h.runtime.sql<Array<{ n: string }>>`SELECT count(*) AS n FROM pg_locks WHERE locktype = 'advisory' AND NOT granted`;
    const done = migrate(connect().runtime, add);
    await new Promise((r) => setTimeout(r, 2_200));
    expect(Number((await waits)[0]!.n)).toBeGreaterThan(0); // still in line, not started over
    expect(await done).toEqual(['9999_add']);
    await held;
  });
});
