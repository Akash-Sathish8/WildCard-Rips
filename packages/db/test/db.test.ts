import { randomUUID } from 'node:crypto';
import { inspect } from 'node:util';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { DbBusy, DbError, DbUnavailable, inTransaction, LedgerUnbalanced, openDb, rawAll, rawRun, pgCode, runtimeOf, schema, migrate, type Db } from '../src/index';
import { withoutLiterals } from '../src/db-error';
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
    expect(await fails(db.update(schema.ledgerAccounts).set({ balance: 99n }).where(eq(schema.ledgerAccounts.id, inventory.id)))).toMatchObject({ code: 'P0001', constraint_name: 'ledger_balance_is_derived', table_name: 'ledger_accounts' });
    expect(await fails(rawRun(db, sql`DELETE FROM ledger_entries`))).toMatchObject({ code: 'P0001', constraint_name: 'append_only', table_name: 'ledger_entries' });
    expect(await fails(rawRun(db, sql`UPDATE ledger_transactions SET kind = 'x'`))).toMatchObject({ constraint_name: 'append_only', table_name: 'ledger_transactions' });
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

  describe('withLock', () => {
    const other = createTestDb();
    afterAll(() => other.close());
    const rt = other.runtime;
    const user = (email: string) => other.db.insert(schema.users).values({ email });
    const count = async () => (await db.select().from(schema.users)).length;

    it('one holder at a time, and the next waits', async () => {
      const order: string[] = [];
      const hold = () => rt.withLock('t', 5_000, async () => {
        order.push('in');
        await new Promise((r) => setTimeout(r, 150));
        order.push('out');
        return 1;
      });
      expect(await Promise.all([hold(), hold()])).toEqual([1, 1]);
      expect(order).toEqual(['in', 'out', 'in', 'out']);
      await rt.withLock('t', 0, async () => expect(await rt.withLock('t', 0, async () => 1)).toBeUndefined());
    });

    it('writes nothing more once the lock is lost, in a transaction or not, taken over or not', async () => {
      const before = await count();
      const late: string[] = [];
      let work!: Promise<void>;
      const ended = await rt.withLock('t', 0, async () => {
        await user('one@synthetic.test');
        work = (async () => {
          await rt.route("SELECT pg_terminate_backend(pid) FROM pg_locks WHERE locktype = 'advisory' AND granted AND database = (SELECT oid FROM pg_database WHERE datname = current_database())", [], 'array');
          for (const takenOver of [false, true]) {
            if (takenOver) await createTestDbOnce((h) => h.runtime.withLock('t', 2_000, async () => undefined));
            await user('two@synthetic.test').then(() => late.push('wrote'), (e: unknown) => late.push((e as Error).constructor.name));
            await inTransaction(other.db, () => user('three@synthetic.test')).then(() => late.push('wrote'), (e: unknown) => late.push((e as Error).constructor.name));
          }
        })();
        await work;
      }).then(() => 'ended', () => 'failed');
      await work;
      expect([ended, late]).toEqual(['failed', ['LockLost', 'LockLost', 'LockLost', 'LockLost']]);
      expect(await count()).toBe(before + 1);
    });

    it('gives back what was saved when the lock is lost after its last write', async () => {
      const before = await count();
      const drop = () => db.execute(sql`SELECT pg_terminate_backend(pid) FROM pg_locks WHERE locktype = 'advisory' AND granted AND database = (SELECT oid FROM pg_database WHERE datname = current_database())`);
      // In the transaction, before its COMMIT; and after it.
      expect(await rt.withLock('t', 0, () => inTransaction(other.db, async () => {
        await user('five@synthetic.test');
        await drop();
        await new Promise((r) => setTimeout(r, 50));
        return 'saved';
      }))).toBe('saved');
      expect(await rt.withLock('t', 2_000, async () => {
        await user('six@synthetic.test');
        await drop();
        return 'saved';
      })).toBe('saved');
      expect(await count()).toBe(before + 2);
      // What `fn` itself throws still comes out as it was thrown.
      await expect(rt.withLock('t', 2_000, async () => {
        await drop();
        throw new Error('its own');
      })).rejects.toThrow('its own');
    });

    it('the one before is shut out even if its connection still answers', async () => {
      await rt.withLock('t', 0, async () => {
        await db.execute(sql`UPDATE job_runs SET attempts = attempts + 1 WHERE job = 'lock:t'`);
        await expect(user('four@synthetic.test')).rejects.toThrow('lock');
      });
    });

    it('needs a second connection, and says so', async () => {
      const one = createTestDb({ max: 1 });
      await expect(one.runtime.withLock('t', 0, async () => 1)).rejects.toThrow('DB_POOL_MAX');
      await one.close();
    });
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

async function createTestDbOnce<T>(fn: (h: ReturnType<typeof createTestDb>) => Promise<T>): Promise<T> {
  const h = createTestDb();
  try {
    return await fn(h);
  } finally {
    await h.close();
  }
}

describe('An error from the database says what failed, never the values', () => {
  const EMAIL = 'someone@synthetic.test';
  const thrown = (p: Promise<unknown>) => p.then(() => { throw new Error('it should have failed'); }, (e: unknown) => e as DbError);
  /** Every way an error gets written down: inspected with its hidden fields, as JSON, and each field of its causes. */
  const written = (err: unknown): string => {
    const parts = [inspect(err, { depth: 20, showHidden: true })];
    for (let e = err as Error | undefined; e; e = e.cause as Error | undefined) parts.push(JSON.stringify(e), ...Object.getOwnPropertyNames(e).map((k) => `${k}: ${String((e as unknown as Record<string, unknown>)[k])}`));
    return parts.join('\n');
  };
  const user = { email: EMAIL };
  const taken = sql`INSERT INTO users (email) VALUES (${EMAIL})`;
  const notANumber = sql`SELECT ${EMAIL}::text::int`;

  /** A function that repeats what it was given in its error, under the code it is told to. */
  const refuse = (code: string) => sql.raw(`DO $do$ BEGIN RAISE EXCEPTION 'not ${EMAIL}' USING ERRCODE = '${code}', DETAIL = '${EMAIL}', HINT = '${EMAIL}'; END $do$`);
  const invalid = new Date(Number.NaN);
  const secretive = { toJSON() { throw Object.assign(new Error(`no JSON for ${EMAIL}`), { parameters: [EMAIL], args: [EMAIL] }); } };

  const paths: Record<string, { run: () => Promise<unknown>; code?: string; says: RegExp }> = {
    'Drizzle, a unique value': { run: () => db.insert(schema.users).values(user), code: '23505', says: /^duplicate value \(23505\), constraint users_email\w*, table users: insert into "users"/ },
    'Drizzle, in a transaction': { run: () => inTransaction(db, (tx) => tx.insert(schema.users).values(user)), code: '23505', says: /insert into "users"/ },
    'Drizzle, a value of the wrong type': { run: () => db.select({ n: sql`${EMAIL}::text::int` }).from(schema.users), code: '22P02', says: /^value of the wrong type \(22P02\): select \$1::text::int/ },
    'Drizzle, a value written into the statement': { run: () => db.execute(sql`SELECT ${EMAIL}::text::int`.inlineParams()), code: '22P02', says: /: SELECT \?::text::int$/ },
    'rawAll, a unique value': { run: () => rawAll(db, taken), code: '23505', says: /INSERT INTO users \(email\) VALUES \(\$1\)$/ },
    'rawAll, a value of the wrong type': { run: () => rawAll(db, notANumber), code: '22P02', says: /^value of the wrong type/ },
    'rawRun': { run: () => rawRun(db, taken), code: '23505', says: /INSERT INTO users/ },
    'rawRun, in a transaction': { run: () => inTransaction(db, async () => { await rawRun(db, notANumber); }), code: '22P02', says: /SELECT \$1::text::int/ },
    'a message that quotes the value under a code about names': { run: () => rawAll(db, sql`SELECT current_setting(${EMAIL})`), code: '42704', says: /^database error 42704: SELECT current_setting\(\$1\)$/ },
    "a database function's own error": { run: () => rawRun(db, refuse('P0001')), code: 'P0001', says: /^refused by one of the database's own functions \(P0001\): DO \?$/ },
    "a database function's own error, as a failed check": { run: () => rawRun(db, refuse('check_violation')), code: '23514', says: /^check violation \(23514\): DO \?$/ },
    'a statement with values written into it': { run: () => runtimeOf(db).route(`INSERT INTO users (email, unplayed_deposit_cents) VALUES ('${EMAIL}', 4417)`, [], 'object'), code: '23505', says: /VALUES \(\?, \?\)$/ },
    'a syntax error': { run: () => rawAll(db, sql`SELECT ${EMAIL}::text, ${sql.raw(`'${EMAIL}'`)} FROM users WHER id = 1`), code: '42601', says: /^syntax error \(42601\), at character 36: SELECT \$1::text, \? FROM users WHER id = \?$/ },
    'Drizzle, a date that is not one': { run: () => db.select({ a: sql`${EMAIL}`, b: sql`${invalid}` }).from(schema.users), says: /^database error RangeError: select \$1, \$2 from "users"$/ },
    'rawAll, a bigint inside JSON': { run: () => rawAll(db, sql`SELECT ${EMAIL}, ${{ email: EMAIL, cents: 5n }}`), says: /^database error TypeError: SELECT \$1, \$2$/ },
    'rawRun, a value that fails to become JSON': { run: () => rawRun(db, sql`SELECT ${EMAIL}, ${secretive}`), says: /^database error without a code: SELECT \$1, \$2$/ },
  };
  for (const [name, p] of Object.entries(paths)) {
    it(name, async () => {
      await db.insert(schema.users).values(user);
      const err = await thrown(p.run());
      expect(written(err)).not.toContain(EMAIL);
      expect(written(err)).not.toContain('4417');
      expect(err).toBeInstanceOf(DbError);
      expect(err.message).toMatch(p.says);
      expect(pgCode(err)).toBe(p.code);
      expect(err.stack).toContain('runtime.ts');
      if (name.startsWith('raw')) expect(err.stack).toContain('db.test.ts');
      if (p.code === '23505') expect(err).toMatchObject({ table_name: 'users', constraint_name: expect.stringContaining('email') });
    });
  }

  it('a unique value refused only at COMMIT', async () => {
    await rawRun(db, sql`CREATE TABLE late_unique (email text CONSTRAINT late_email UNIQUE DEFERRABLE INITIALLY DEFERRED)`);
    try {
      const twice = () => rawRun(db, sql`INSERT INTO late_unique VALUES (${EMAIL})`);
      const err = await thrown(inTransaction(db, async () => { await twice(); await twice(); }));
      expect(written(err)).not.toContain(EMAIL);
      expect(err).toMatchObject({ code: '23505', constraint_name: 'late_email', table_name: 'late_unique', message: 'duplicate value (23505), constraint late_email, table late_unique' });
    } finally {
      await rawRun(db, sql`DROP TABLE late_unique`);
    }
  });

  it('a migration, by the name of its file', async () => {
    const err = await thrown(migrate(runtimeOf(db), [{ name: '9999_test', statements: [`INSERT INTO users (email) VALUES ('${EMAIL}')`, `SELECT '${EMAIL}'::int`] }]));
    expect(written(err)).not.toContain(EMAIL);
    expect(err.message).toBe('migration 9999_test failed: value of the wrong type (22P02), at character 8: SELECT ?::int');
    expect(pgCode(err)).toBe('22P02');
  });

  it('a migration whose rows are only refused at COMMIT, by the name of its file too', async () => {
    const late = { name: '9998_late', statements: ['CREATE TABLE late_unique (email text CONSTRAINT late_email UNIQUE DEFERRABLE INITIALLY DEFERRED)', `INSERT INTO late_unique VALUES ('${EMAIL}'), ('${EMAIL}')`] };
    const err = await thrown(migrate(runtimeOf(db), [late, { name: '9999_after', statements: ['SELECT 1'] }]));
    expect(written(err)).not.toContain(EMAIL);
    expect(err.message).toMatch(/^migration 9998_late failed: duplicate value \(23505\), constraint late_email, table late_unique/);
  });

  it('a statement keeps its names and `$1`, and loses every value however it is written', () => {
    const cases: [string, string][] = [
      [`select "a""b".x1, $12 from t2`, `select "a""b".x1, $12 from t2`],
      [`('it''s ${EMAIL}', 'b')`, '(?, ?)'],
      [`"it's" = '${EMAIL}'`, `"it's" = ?`],
      [`$$${EMAIL}'$$, $1, $a$ $$ $A$ ${EMAIL} $a$, 'x'`, '?, $1, ?, ?'],
      [`a$$, 'x$$', '${EMAIL}'`, 'a$$, ?, ?'],
      [`E'\\'${EMAIL}' and 'x'`, '?'],
      [`E'a'\n'\\'', '${EMAIL}'`, '?'],
      [`U&'${EMAIL}', x'1f', B'01'`, 'U&?, x?, B?'],
      [`1 -2.5e10 .5 0x1F`, '? -? .? ?'],
      [`a -- it's ${EMAIL}\n, 'b'`, 'a ?\n, ?'],
      [`a /* /* it's */ ${EMAIL} */ , 'b'`, 'a ?'],
      [`a = '${EMAIL}`, 'a = ?'],
      [`a = "${EMAIL}`, 'a = ?'],
      [`a = $x$${EMAIL}`, 'a = ?'],
    ];
    for (const [text, shown] of cases) expect(withoutLiterals(text)).toBe(shown);
  });

  it('a connection lost in a transaction, with a statement on it', async () => {
    const err = await thrown(
      inTransaction(db, async () => {
        const [me] = await rawAll<{ pid: number }>(db, sql`SELECT pg_backend_pid() AS pid`);
        const other = createTestDb({ max: 1 });
        try {
          await Promise.all([
            rawAll(db, sql`SELECT ${EMAIL}::text, pg_sleep(5)`),
            rawAll(other.db, sql`SELECT pg_terminate_backend(${me!.pid})`),
          ]);
        } finally {
          await other.close();
        }
      }),
    );
    expect(err instanceof DbUnavailable || pgCode(err) === '57P01').toBe(true);
    expect(written(err)).not.toContain(EMAIL);
  });

  it("our own error thrown in a transaction comes out as it was, even one that looks like a connection's", async () => {
    for (const own of [new Error(`no such player ${EMAIL}`), Object.assign(new Error('the mail service is down'), { code: 'ECONNREFUSED', detail: 'kept', parameters: [], args: [] })]) {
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
