import { randomUUID } from 'node:crypto';
import { inspect } from 'node:util';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { DbBusy, DbError, DbUnavailable, inTransaction, LedgerUnbalanced, openDb, rawAll, rawRun, pgCode, runtimeOf, schema, type Db } from '../src/index';
import { withoutValues } from '../src/db-error';
import { createTestDb, testDatabaseUrl, truncateAll } from '../src/testing';

const h = createTestDb();
const db = h.db;
afterAll(() => h.close());

const SYSTEM = ['system:processor_clearing', 'system:inventory', 'system:pending_withdrawals', 'system:platform_capital', 'system:platform_revenue', 'system:cost_of_pulls'];
beforeEach(async () => {
  await truncateAll();
  await db.insert(schema.ledgerAccounts).values(SYSTEM.map((code) => ({ code, kind: code.slice(7) as never, type: 'asset' as never })));
});

async function accounts(d: Db) {
  // House accounts keep no stored balance: theirs is the sum of their entries (view ledger_balances).
  const rows = (await rawAll<{ id: string; code: string; balance: string }>(d, sql`SELECT id::text, code, balance::text FROM ledger_balances`)).map((r) => ({ ...r, balance: BigInt(r.balance) }));
  const by = (code: string) => rows.find((r) => r.code === code)!;
  return { capital: by('system:platform_capital'), inventory: by('system:inventory') };
}

async function post(d: Db, debit: string, credit: string, cents: bigint) {
  await inTransaction(d, async (tx) => {
    const [t] = await tx.insert(schema.ledgerTransactions).values({ kind: 'test', idempotencyKey: randomUUID() }).returning();
    await tx.insert(schema.ledgerEntries).values([
      { transactionId: t!.id, accountId: debit, amount: cents },
      { transactionId: t!.id, accountId: credit, amount: -cents },
    ]);
  });
}

/** The error, with the messages of its whole cause chain joined (Drizzle wraps the driver's). */
const fails = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: unknown) => {
      const parts: string[] = [];
      for (let x: unknown = e, i = 0; x && i < 6; x = (x as { cause?: unknown }).cause, i++) parts.push(String((x as Error).message));
      return Object.assign(e as Error, { message: parts.join(' <- ') });
    },
  );

describe('Postgres runtime', () => {
  it('round-trips the column types', async () => {
    const [u] = await db.insert(schema.users).values({ email: 'a@t.t', collectionPublic: true, claimedDateOfBirth: '1990-04-12' }).returning();
    expect(u!.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(u!.createdAt).toBeInstanceOf(Date);
    expect(u!.collectionPublic).toBe(true);
    expect(u!.claimedDateOfBirth).toBe('1990-04-12');
    expect(u!.unplayedDepositCents).toBe(0n);
    await db.insert(schema.settings).values({ key: 'k', value: { a: [1, 2], b: 'x' } });
    const [s] = await db.select().from(schema.settings).where(eq(schema.settings.key, 'k'));
    expect(s!.value).toEqual({ a: [1, 2], b: 'x' });
    const raw = await rawAll<{ n: string }>(db, sql`SELECT ${9007199254740993n}::bigint::text AS n`);
    expect(raw[0]!.n).toBe('9007199254740993');
  });

  it('keeps a transaction together, and statements on `db` inside it join it', async () => {
    const { capital, inventory } = await accounts(db);
    await post(db, inventory.id, capital.id, 5n);
    expect((await accounts(db)).inventory.balance).toBe(5n);
    const err = await fails(
      inTransaction(db, async () => {
        await db.insert(schema.users).values({ email: 'b@t.t' });
        const seen = await db.select().from(schema.users).where(eq(schema.users.email, 'b@t.t'));
        expect(seen.length).toBe(1);
        throw new Error('nope');
      }),
    );
    expect(err?.message).toBe('nope');
    expect(await db.select().from(schema.users).where(eq(schema.users.email, 'b@t.t'))).toEqual([]);
  });

  it('refuses nested transactions', async () => {
    const err = await fails(inTransaction(db, () => inTransaction(db, async () => 1)));
    expect(err?.message).toMatch(/do not nest/);
  });

  it('refuses an unbalanced ledger transaction at commit', async () => {
    const { inventory } = await accounts(db);
    const err = await fails(
      inTransaction(db, async (tx) => {
        const [t] = await tx.insert(schema.ledgerTransactions).values({ kind: 'test', idempotencyKey: randomUUID() }).returning();
        await tx.insert(schema.ledgerEntries).values({ transactionId: t!.id, accountId: inventory.id, amount: 5n });
      }),
    );
    expect(err).toBeInstanceOf(LedgerUnbalanced);
    expect((await accounts(db)).inventory.balance).toBe(0n);
  });

  it('never lets a balance be set directly, or the ledger change', async () => {
    const { capital, inventory } = await accounts(db);
    await post(db, inventory.id, capital.id, 5n);
    expect((await fails(db.update(schema.ledgerAccounts).set({ balance: 99n }).where(eq(schema.ledgerAccounts.id, inventory.id))))?.message).toMatch(/derived/);
    expect((await fails(rawRun(db, sql`DELETE FROM ledger_entries`)))?.message).toMatch(/append-only/);
    expect((await fails(rawRun(db, sql`UPDATE ledger_transactions SET kind = 'x'`)))?.message).toMatch(/append-only/);
  });

  it('refuses a value an enum-like column does not allow', async () => {
    expect(await fails(db.insert(schema.users).values({ email: 'r@t.t', role: 'root' as never }))).toBeTruthy();
  });

  it('runs transactions concurrently and keeps every balance exact', async () => {
    const { capital, inventory } = await accounts(db);
    await Promise.all(Array.from({ length: 40 }, (_, i) => post(db, inventory.id, capital.id, BigInt(i + 1))));
    expect((await accounts(db)).inventory.balance).toBe(820n);
    const [drift] = await rawAll<{ n: string }>(db, sql`SELECT count(*)::text AS n FROM ledger_balances a WHERE a.balance <> (SELECT coalesce(sum(amount), 0) FROM ledger_entries e WHERE e.account_id = a.id)`);
    expect(drift!.n).toBe('0');
  });

  it('re-runs a transaction that lost a deadlock', async () => {
    await db.insert(schema.settings).values([{ key: 'a', value: 0 }, { key: 'b', value: 0 }]);
    const lockBoth = (first: string, second: string) =>
      inTransaction(db, async () => {
        await rawRun(db, sql`UPDATE settings SET value = to_jsonb((value::text)::int + 1) WHERE key = ${first}`);
        await new Promise((r) => setTimeout(r, 100));
        await rawRun(db, sql`UPDATE settings SET value = to_jsonb((value::text)::int + 1) WHERE key = ${second}`);
      });
    await Promise.all([lockBoth('a', 'b'), lockBoth('b', 'a')]);
    const rows = await db.select().from(schema.settings);
    expect(rows.map((r) => r.value)).toEqual([2, 2]);
    expect(runtimeOf(db).takeStats().retries).toBeGreaterThanOrEqual(1);
  });

  it('answers DbBusy at once when too many transactions are waiting', async () => {
    const small = createTestDb({ max: 1 });
    (small.runtime as unknown as { maxWaiting: number }).maxWaiting = 2;
    const slow = () => inTransaction(small.db, () => new Promise((r) => setTimeout(r, 200)));
    const results = await Promise.allSettled([slow(), slow(), slow(), slow()]);
    expect(results.filter((r) => r.status === 'rejected' && r.reason instanceof DbBusy).length).toBe(1);
    await small.close();
  });
});

describe('An error from the database says what failed, never the values', () => {
  const EMAIL = 'someone@synthetic.test';
  const thrown = (p: Promise<unknown>) => p.then(() => { throw new Error('it should have failed'); }, (e: unknown) => e as DbError);
  /** Every way an error gets written down: inspected with its hidden fields, as JSON, and each field of its causes. */
  const written = (err: unknown): string => {
    const parts = [inspect(err, { depth: 20, showHidden: true })];
    for (let e = err as Error | undefined; e; e = e.cause as Error | undefined) parts.push(JSON.stringify(e), ...Object.getOwnPropertyNames(e).map((k) => `${k}: ${String((e as unknown as Record<string, unknown>)[k])}`));
    return parts.join('\n');
  };
  const innermost = (err: Error): DbError => (err.cause ? innermost(err.cause as Error) : (err as DbError));
  const user = { email: EMAIL };
  const taken = sql`INSERT INTO users (email) VALUES (${EMAIL})`;
  const notANumber = sql`SELECT ${EMAIL}::text::int`;

  const paths: Record<string, { run: () => Promise<unknown>; code: string; says: RegExp }> = {
    'Drizzle, a unique value': { run: () => db.insert(schema.users).values(user), code: '23505', says: /insert into "users"/ },
    'Drizzle, in a transaction': { run: () => inTransaction(db, (tx) => tx.insert(schema.users).values(user)), code: '23505', says: /insert into "users"/ },
    'Drizzle, a value of the wrong type': { run: () => db.select({ n: sql`${EMAIL}::text::int` }).from(schema.users), code: '22P02', says: /invalid input syntax for type integer/ },
    'rawAll, a unique value': { run: () => rawAll(db, taken), code: '23505', says: /INSERT INTO users \(email\) VALUES \(\$1\)/ },
    'rawAll, a value of the wrong type': { run: () => rawAll(db, notANumber), code: '22P02', says: /invalid input syntax for type integer/ },
    'rawRun': { run: () => rawRun(db, taken), code: '23505', says: /INSERT INTO users/ },
    'rawRun, in a transaction': { run: () => inTransaction(db, async () => { await rawRun(db, notANumber); }), code: '22P02', says: /SELECT \$1::text::int/ },
    'the connection itself, as migrations use it': { run: () => runtimeOf(db).begin('', async (c) => c`INSERT INTO users (email) VALUES (${EMAIL})`), code: '23505', says: /INSERT INTO users/ },
  };
  for (const [name, p] of Object.entries(paths)) {
    it(name, async () => {
      await db.insert(schema.users).values(user);
      const err = await thrown(p.run());
      expect(written(err)).not.toContain(EMAIL);
      expect(pgCode(err)).toBe(p.code);
      expect(innermost(err)).toBeInstanceOf(DbError);
      expect(written(err)).toMatch(p.says);
      expect(innermost(err).stack).toContain('runtime.ts');
      if (/^raw|connection/.test(name)) expect(innermost(err).stack).toContain('db.test.ts');
      if (p.code === '23505') expect(innermost(err)).toMatchObject({ table_name: 'users', constraint_name: expect.stringContaining('email') });
    });
  }

  it('a unique value refused only at COMMIT', async () => {
    await rawRun(db, sql`CREATE TABLE late_unique (email text CONSTRAINT late_email UNIQUE DEFERRABLE INITIALLY DEFERRED)`);
    try {
      const twice = () => rawRun(db, sql`INSERT INTO late_unique VALUES (${EMAIL})`);
      const err = await thrown(inTransaction(db, async () => { await twice(); await twice(); }));
      expect(written(err)).not.toContain(EMAIL);
      expect(err).toMatchObject({ code: '23505', constraint_name: 'late_email', table_name: 'late_unique', message: 'duplicate key value violates unique constraint "late_email"' });
    } finally {
      await rawRun(db, sql`DROP TABLE late_unique`);
    }
  });

  it('a value with quotes and line breaks in it, and one the driver itself refuses to send', async () => {
    const odd = `x"\n    at ${EMAIL}: "y`;
    expect(written(await thrown(rawAll(db, sql`SELECT ${odd}::text::int`)))).not.toContain(EMAIL);
    const refused = Object.assign(new TypeError(`cannot send '${EMAIL}'`, { cause: new Error(`not ${EMAIL}`) }), { code: 'ERR_INVALID_ARG_TYPE', query: 'SELECT $1', parameters: [EMAIL], args: [EMAIL] });
    const clean = withoutValues(refused);
    expect(clean).toMatchObject({ code: 'ERR_INVALID_ARG_TYPE', query: 'SELECT $1' });
    expect(written(clean)).not.toContain(EMAIL);
  });

  it('a connection lost in a transaction, with a statement on it', async () => {
    const err = await thrown(
      inTransaction(db, async () => {
        const [me] = await rawAll<{ pid: number }>(db, sql`SELECT pg_backend_pid() AS pid`);
        const other = createTestDb({ max: 1 });
        const asked = rawAll(db, sql`SELECT ${EMAIL}::text, pg_sleep(5)`);
        await rawAll(other.db, sql`SELECT pg_terminate_backend(${me!.pid})`);
        await other.close();
        await asked;
      }),
    );
    expect(err instanceof DbUnavailable || pgCode(err) === '57P01').toBe(true);
    expect(written(err)).not.toContain(EMAIL);
  });

  it("our own error thrown in a transaction comes out as it was, even one that looks like a connection's", async () => {
    for (const own of [new Error(`no such player ${EMAIL}`), Object.assign(new Error('the mail service is down'), { code: 'ECONNREFUSED', detail: 'kept' })]) {
      expect(await thrown(inTransaction(db, () => Promise.reject(own)))).toBe(own);
    }
    expect(await thrown(inTransaction(db, () => Promise.reject('just words')))).toBe('just words');
  });
});

describe('Behind a transaction-mode pooler', () => {
  it('gives up on a read outside a transaction after the statement timeout, as the server would', async () => {
    const pooled = openDb({ url: testDatabaseUrl(), max: 1, pooled: true, statementTimeoutMs: 300 });
    const started = Date.now();
    await expect(rawAll(pooled.db, sql`select pg_sleep(3)`)).rejects.toMatchObject({ code: '57014' });
    expect(Date.now() - started).toBeLessThan(2000);
    // The connection is usable again for the next read.
    expect(await rawAll<{ one: number }>(pooled.db, sql`select 1 as one`)).toEqual([{ one: 1 }]);
    await pooled.close();
  });

  it('names a connection that failed as unavailable, not as an unknown error', async () => {
    const nowhere = openDb({ url: 'postgres://u:p@127.0.0.1:1/none', max: 1, pooled: true, statementTimeoutMs: 3000 });
    await expect(rawAll(nowhere.db, sql`select 1`)).rejects.toMatchObject({ code: 'DB_UNAVAILABLE' });
    await nowhere.close();
  });

  it('sets the timeouts in each transaction instead of at startup (Neon refuses startup options)', async () => {
    const pooled = openDb({ url: testDatabaseUrl(), max: 1, pooled: true, lockTimeoutMs: 300, statementTimeoutMs: 4000 });
    const inside = await inTransaction(pooled.db, () =>
      rawAll<{ lt: string; st: string }>(pooled.db, sql`select current_setting('lock_timeout') as lt, current_setting('statement_timeout') as st`),
    );
    expect(inside[0]).toEqual({ lt: '300ms', st: '4s' });
    // Local to the transaction: nothing leaks onto the shared connection.
    const [after] = await rawAll<{ lt: string }>(pooled.db, sql`select current_setting('lock_timeout') as lt`);
    expect(after!.lt).toBe('0');
    await pooled.close();
  });
});
