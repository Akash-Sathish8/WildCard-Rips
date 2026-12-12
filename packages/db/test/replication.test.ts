import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { inTransaction, migrations, openReplicated, rawAll, schema, verifyAgainstD1, type DbHandle } from '../src/index';
import { rowJsonSql, tables } from '../src/ddl';
import { LedgerUnbalanced, type Db } from '../src/runtime';
import { NotApplied, ReplicationFatal } from '../src/replication';
import { testDbFile } from '../src/testing';
import { FakeD1 } from './fake-d1';

const T = tables();
/** Drizzle wraps a failing statement's error: the original is its cause. */
const root = (e: unknown): unknown => (e && typeof e === 'object' && 'cause' in e && (e as { cause?: unknown }).cause ? root((e as { cause: unknown }).cause) : e);
async function fails(p: Promise<unknown>, match: RegExp | (new (...a: never[]) => Error)) {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err, 'expected a rejection').not.toBeNull();
  const chain: unknown[] = [];
  for (let e: unknown = err; e; e = (e as { cause?: unknown }).cause) chain.push(e);
  const ok = chain.some((e) => (match instanceof RegExp ? match.test(String((e as Error).message)) : e instanceof match));
  expect(ok, `got: ${chain.map((e) => (e as Error).message).join(' <- ')}`).toBe(true);
}
const noLog = () => {};

async function boot(d1: FakeD1, versionTs = 1, fatal: Error[] = []) {
  return openReplicated({
    file: testDbFile(),
    transport: d1,
    versionTs,
    log: noLog,
    onFatal: (e) => void fatal.push(e),
    replicatorOptions: { resolveForMs: 2_000, sleep: async () => {}, log: noLog },
  });
}

/** Local copy and D1 hold exactly the same rows. */
function same(d1: FakeD1, h: DbHandle) {
  expect(d1.dump(T, h.runtime.writer)).toEqual(d1.dump(T));
}

async function accounts(db: Db) {
  const rows = await db.select().from(schema.ledgerAccounts);
  const by = (code: string) => rows.find((r) => r.code === code)!;
  return { capital: by('system:platform_capital'), inventory: by('system:inventory'), revenue: by('system:platform_revenue') };
}

/** A balanced two-entry ledger transaction. */
async function post(db: Db, debit: string, credit: string, cents: bigint) {
  await inTransaction(db, async (tx) => {
    const [t] = await tx.insert(schema.ledgerTransactions).values({ kind: 'test', idempotencyKey: randomUUID() }).returning();
    await tx.insert(schema.ledgerEntries).values([
      { transactionId: t!.id, accountId: debit, amount: cents },
      { transactionId: t!.id, accountId: credit, amount: -cents },
    ]);
  });
}

describe('local copy + D1', () => {
  it('boots on an empty D1: migrates it, seeds it, and the copies match', async () => {
    const d1 = new FakeD1();
    const h = await boot(d1);
    const names = (d1.db.prepare(`SELECT name FROM _migrations ORDER BY name`).pluck().all() as string[]);
    expect(names).toEqual(migrations().map((m) => m.name));
    expect((await h.db.select().from(schema.ledgerAccounts)).length).toBe(6);
    same(d1, h);
    await h.close();
  });

  it('a deploy with a new migration upgrades a D1 that has data, and the new tables replicate', async () => {
    const d1 = new FakeD1();
    let h = await boot(d1, 1);
    const [user] = await h.db.insert(schema.users).values({ email: `${randomUUID()}@test.local` }).returning();
    await h.close();
    // D1 as the previous deploy left it: without 0002 (dropping a table drops its triggers too).
    d1.db.exec(`DROP TABLE linked_wallets; DROP TABLE wallet_link_requests; DELETE FROM _migrations WHERE name = '0002_linked_wallets'`);
    h = await boot(d1, 2);
    expect(d1.db.prepare(`SELECT name FROM _migrations ORDER BY name`).pluck().all()).toEqual(migrations().map((m) => m.name));
    await h.db.insert(schema.linkedWallets).values({ userId: user!.id, address: 'So1anaWa11et111111111111111111111111111111', message: 'm', signature: 's' });
    await h.db.insert(schema.walletLinkRequests).values({ userId: user!.id, tokenHash: 'h', expiresAt: new Date() });
    same(d1, h);
    // The unique wallet is enforced in D1 too.
    expect(() => d1.db.prepare(`INSERT INTO linked_wallets (id, user_id, address, message, signature) VALUES ('x', ?, 'So1anaWa11et111111111111111111111111111111', 'm', 's')`).run(user!.id)).toThrow(/UNIQUE/);
    await h.close();
  });

  it('every commit lands in D1 as the same rows: inserts, updates, deletes, JSON, exact big integers', async () => {
    const d1 = new FakeD1();
    const h = await boot(d1);
    const { capital, inventory } = await accounts(h.db);
    await post(h.db, inventory.id, capital.id, 9_007_199_254_740_000n);
    await post(h.db, capital.id, inventory.id, 1n);
    const [u] = await h.db.insert(schema.users).values({ email: 'a@b.co', collectionPublic: true }).returning();
    await h.db.update(schema.users).set({ displayName: 'Ann', homeRegion: 'NC' }).where(eq(schema.users.id, u!.id));
    await h.db.insert(schema.settings).values({ key: 'k', value: { nested: [1, 'two', { three: null }] } });
    await h.db.insert(schema.featureFlags).values([{ flag: 'f', region: '*', enabled: true }, { flag: 'f', region: 'US', enabled: false }]);
    await h.db.delete(schema.featureFlags).where(eq(schema.featureFlags.region, 'US'));
    same(d1, h);
    const bal = d1.db.prepare(`SELECT balance FROM ledger_accounts WHERE id = ?`).safeIntegers(true).pluck().get(inventory.id);
    expect(bal).toBe(9_007_199_254_739_999n);
    expect((await h.db.select().from(schema.settings))[0]!.value).toEqual({ nested: [1, 'two', { three: null }] });
    await h.close();
  });

  it('a reboot loads exactly what D1 holds', async () => {
    const d1 = new FakeD1();
    const h1 = await boot(d1, 1);
    const { capital, inventory } = await accounts(h1.db);
    for (let i = 0; i < 30; i++) await post(h1.db, inventory.id, capital.id, BigInt(100 + i));
    await h1.db.insert(schema.users).values({ email: 'x@y.z' });
    await h1.close();
    const h2 = await boot(d1, 2);
    same(d1, h2);
    expect((await accounts(h2.db)).inventory.balance).toBe(BigInt(30 * 100 + (29 * 30) / 2));
    // And it keeps writing.
    await post(h2.db, inventory.id, capital.id, 5n);
    same(d1, h2);
    await h2.close();
  });

  it('an unbalanced or one-sided ledger transaction is refused, locally and never sent', async () => {
    const d1 = new FakeD1();
    const h = await boot(d1);
    const { capital, inventory } = await accounts(h.db);
    const before = d1.batches;
    await expect(
      inTransaction(h.db, async (tx) => {
        const [t] = await tx.insert(schema.ledgerTransactions).values({ kind: 'bad', idempotencyKey: randomUUID() }).returning();
        await tx.insert(schema.ledgerEntries).values([
          { transactionId: t!.id, accountId: inventory.id, amount: 5n },
          { transactionId: t!.id, accountId: capital.id, amount: -4n },
        ]);
      }),
    ).rejects.toBeInstanceOf(LedgerUnbalanced);
    await expect(
      inTransaction(h.db, async (tx) => {
        await tx.insert(schema.ledgerTransactions).values({ kind: 'empty', idempotencyKey: randomUUID() });
      }),
    ).rejects.toBeInstanceOf(LedgerUnbalanced);
    expect(d1.batches).toBe(before);
    expect(await h.db.select().from(schema.ledgerTransactions)).toEqual([]);
    same(d1, h);
    await h.close();
  });

  it('balances only change through entries; ledger rows are append-only; no overdraft', async () => {
    const d1 = new FakeD1();
    const h = await boot(d1);
    const { capital, inventory } = await accounts(h.db);
    await fails(h.db.update(schema.ledgerAccounts).set({ balance: 5n }).where(eq(schema.ledgerAccounts.id, capital.id)), /derived from ledger_entries/);
    await post(h.db, inventory.id, capital.id, 10n);
    await fails(h.db.update(schema.ledgerEntries).set({ amount: 11n }), /append-only/);
    await fails(h.db.delete(schema.ledgerTransactions), /append-only/);
    const [u] = await h.db.insert(schema.users).values({ email: 'p@q.r' }).returning();
    const [cash] = await h.db.insert(schema.ledgerAccounts).values({ code: `user:${u!.id}:cash`, kind: 'user_cash', type: 'liability', userId: u!.id }).returning();
    // Paying a user out more than they have would leave a positive (owed-to-us) cash balance.
    await fails(post(h.db, cash!.id, capital.id, 1n), /CHECK constraint failed/);
    await fails(h.db.insert(schema.ledgerAccounts).values({ code: 'x', kind: 'k', type: 'asset', balance: 3n }), /zero balance/);
    await fails(h.db.insert(schema.users).values({ email: 'r@s.t', role: 'root' as never }), /value not allowed/);
    same(d1, h);
    await h.close();
  });

  it('D1 never answered: the commit is not applied anywhere, and the next one works', async () => {
    const d1 = new FakeD1();
    const fatal: Error[] = [];
    const h = await boot(d1, 1, fatal);
    const { capital, inventory } = await accounts(h.db);
    d1.fault = 'lose-request';
    d1.faultCount = 1;
    await fails(post(h.db, inventory.id, capital.id, 7n), NotApplied);
    expect((await accounts(h.db)).inventory.balance).toBe(0n);
    same(d1, h);
    await post(h.db, inventory.id, capital.id, 8n);
    expect((await accounts(h.db)).inventory.balance).toBe(8n);
    same(d1, h);
    expect(fatal).toEqual([]);
    await h.close();
  });

  it('D1 applied it but the answer was lost: settled as committed, once', async () => {
    const d1 = new FakeD1();
    const fatal: Error[] = [];
    const h = await boot(d1, 1, fatal);
    const { capital, inventory } = await accounts(h.db);
    d1.fault = 'lose-response';
    d1.faultCount = 1;
    await post(h.db, inventory.id, capital.id, 9n);
    expect((await accounts(h.db)).inventory.balance).toBe(9n);
    same(d1, h);
    await post(h.db, inventory.id, capital.id, 1n);
    same(d1, h);
    expect(fatal).toEqual([]);
    await h.close();
  });

  it('D1 down for good: the commit is held, then the process is told to restart', async () => {
    const d1 = new FakeD1();
    const fatal: Error[] = [];
    const h = await boot(d1, 1, fatal);
    const { capital, inventory } = await accounts(h.db);
    d1.fault = 'down';
    d1.faultCount = 1_000_000;
    await fails(post(h.db, inventory.id, capital.id, 3n), ReplicationFatal);
    expect(fatal.length).toBe(1);
    // Nothing is served from a copy that may be behind.
    await fails(h.db.select().from(schema.users), ReplicationFatal);
    d1.fault = 'none';
    expect(d1.db.prepare(`SELECT balance FROM ledger_accounts WHERE id = ?`).pluck().get(inventory.id)).toBe(0);
    await h.close();
  });

  it('a newer deploy fences the old process: its writes are refused atomically and it stops', async () => {
    const d1 = new FakeD1();
    const oldFatal: Error[] = [];
    const old = await boot(d1, 1, oldFatal);
    const { capital, inventory } = await accounts(old.db);
    await post(old.db, inventory.id, capital.id, 1n);
    const next = await boot(d1, 2);
    await fails(post(old.db, inventory.id, capital.id, 50n), /refused a commit/);
    expect(oldFatal.length).toBe(1);
    expect(d1.db.prepare(`SELECT balance FROM ledger_accounts WHERE id = ?`).pluck().get(inventory.id)).toBe(1);
    await post(next.db, inventory.id, capital.id, 2n);
    same(d1, next);
    // And an older deploy can't take D1 back.
    await fails(boot(d1, 1), /newer deploy/);
    await old.close();
    await next.close();
  });

  it('D1 refusing rows the local copy accepted (drift) stops the process instead of serving a wrong copy', async () => {
    const d1 = new FakeD1();
    const fatal: Error[] = [];
    const h = await boot(d1, 1, fatal);
    const [u] = await h.db.insert(schema.users).values({ email: 'd@r.i' }).returning();
    // Someone changes D1 behind the writer's back.
    d1.db.prepare(`UPDATE users SET display_name = 'tampered' WHERE id = ?`).run(u!.id);
    await fails(h.db.update(schema.users).set({ displayName: 'mine' }).where(eq(schema.users.id, u!.id)), /replication drift in users/);
    expect(fatal.length).toBe(1);
    expect(d1.db.prepare(`SELECT display_name FROM users WHERE id = ?`).pluck().get(u!.id)).toBe('tampered');
    await h.close();
  });

  it('D1 refuses a commit whose balance change is not the sum of the entries it carries', async () => {
    const d1 = new FakeD1();
    const fatal: Error[] = [];
    const h = await boot(d1, 1, fatal);
    const { capital, inventory } = await accounts(h.db);
    // Earlier entries: the per-commit check reads only this commit's rows.
    for (let i = 0; i < 40; i++) await post(h.db, inventory.id, capital.id, 1n);
    const accountsTable = T.find((t) => t.name === 'ledger_accounts')!;
    const rowOf = (id: string) => JSON.parse(d1.db.prepare(`SELECT ${rowJsonSql(accountsTable)} FROM ledger_accounts WHERE id = ?`).pluck().get(id) as string) as Record<string, unknown>;
    const before = rowOf(inventory.id);
    const after = { ...before, balance: Number(before.balance) + 5 };
    const image = JSON.stringify([{ s: 1, t: 'ledger_accounts', o: 'U', k: { id: inventory.id }, b: before, a: after }]);
    await fails(h.replicator.ship([image]), /refused a commit/);
    expect(rowOf(inventory.id).balance).toBe(40);
    await h.close();
  });

  it('the daily check re-sums every ledger account in D1', async () => {
    const d1 = new FakeD1();
    const h = await boot(d1);
    const { capital, inventory } = await accounts(h.db);
    await post(h.db, inventory.id, capital.id, 7n);
    expect(await verifyAgainstD1(h.runtime, d1)).toMatchObject({ ok: true });
    // A balance changed behind both copies' backs, the same way on each: rows still hash equal.
    for (const db of [d1.db, h.runtime.writer]) {
      db.exec(`DROP TRIGGER IF EXISTS _g_ledger_accounts_guard_balance`);
      db.prepare(`UPDATE ledger_accounts SET balance = 8 WHERE id = ?`).run(inventory.id);
    }
    const report = await verifyAgainstD1(h.runtime, d1);
    expect(report.ok).toBe(false);
    expect(report.mismatches[0]!.table).toMatch(/ledger_accounts.balance/);
    await h.close();
  });

  it('Postgres transaction rules: an error poisons the transaction; transactions do not nest', async () => {
    const d1 = new FakeD1();
    const h = await boot(d1);
    await fails(
      inTransaction(h.db, async (tx) => {
        await tx.insert(schema.users).values({ email: 'dup@x.y' });
        await tx.insert(schema.users).values({ email: 'dup@x.y' }).catch(() => {});
        await tx.insert(schema.users).values({ email: 'other@x.y' });
      }),
      /aborted after an earlier error/,
    );
    expect(await h.db.select().from(schema.users)).toEqual([]);
    await fails(inTransaction(h.db, async (tx) => inTransaction(tx, async () => 1)), /do not nest/);
    same(d1, h);
    await h.close();
  });

  it('reads outside a transaction never see uncommitted writes', async () => {
    const d1 = new FakeD1();
    const h = await boot(d1);
    let seen = -1;
    await inTransaction(h.db, async (tx) => {
      await tx.insert(schema.users).values({ email: 'u@v.w' });
      // A read from another request (its own async context, not this transaction's) uses the reader.
      seen = Number(await h.runtime.als.exit(() => outsideCount(h.db)));
    });
    expect(seen).toBe(0);
    expect(Number(await outsideCount(h.db))).toBe(1);
    await h.close();
  });

  it('50 concurrent transactions: serialized, all applied once, copies equal', async () => {
    const d1 = new FakeD1();
    const h = await boot(d1);
    const { capital, inventory } = await accounts(h.db);
    await Promise.all(Array.from({ length: 50 }, (_, i) => post(h.db, inventory.id, capital.id, BigInt(i + 1))));
    expect((await accounts(h.db)).inventory.balance).toBe(1275n);
    same(d1, h);
    await h.close();
  });

  it('verifyAgainstD1 says equal when equal, and names the table that drifted', async () => {
    const d1 = new FakeD1();
    const h = await boot(d1);
    await h.db.insert(schema.users).values({ email: 'v@e.r' });
    expect(await verifyAgainstD1(h.runtime, d1)).toMatchObject({ ok: true, mismatches: [] });
    d1.db.prepare(`UPDATE users SET display_name = 'x'`).run();
    expect(await verifyAgainstD1(h.runtime, d1)).toMatchObject({ ok: false, mismatches: [{ table: 'users', localRows: 1, d1Rows: 1 }] });
    await h.close();
  });

  it('random writes across tables, with faults: D1 always equals the local copy', async () => {
    const d1 = new FakeD1();
    const fatal: Error[] = [];
    const h = await boot(d1, 1, fatal);
    const { capital, inventory } = await accounts(h.db);
    let seed = 42;
    const rnd = (n: number) => ((seed = (seed * 1103515245 + 12345) % 2 ** 31), seed % n);
    const users: string[] = [];
    for (let i = 0; i < 300; i++) {
      if (rnd(10) === 0) {
        d1.fault = rnd(2) === 0 ? 'lose-request' : 'lose-response';
        d1.faultCount = 1;
      }
      const op = rnd(6);
      try {
        if (op === 0 || users.length === 0) users.push((await h.db.insert(schema.users).values({ email: `u${i}@t.t` }).returning())[0]!.id);
        else if (op === 1) await h.db.update(schema.users).set({ displayName: `n${i}` }).where(eq(schema.users.id, users[rnd(users.length)]!));
        else if (op === 2) await post(h.db, inventory.id, capital.id, BigInt(rnd(1000) + 1));
        else if (op === 3) await h.db.insert(schema.settings).values({ key: `k${rnd(20)}`, value: { i } }).onConflictDoUpdate({ target: schema.settings.key, set: { value: { i } } });
        else if (op === 4) await h.db.delete(schema.settings).where(eq(schema.settings.key, `k${rnd(20)}`));
        else
          await inTransaction(h.db, async (tx) => {
            await tx.insert(schema.featureFlags).values({ flag: `f${rnd(5)}`, region: '*', enabled: true }).onConflictDoNothing();
            await tx.update(schema.featureFlags).set({ enabled: false }).where(eq(schema.featureFlags.region, '*'));
          });
      } catch (err) {
        if (!(root(err) instanceof NotApplied)) throw err;
      }
      d1.fault = 'none';
    }
    same(d1, h);
    expect(await verifyAgainstD1(h.runtime, d1)).toMatchObject({ ok: true });
    expect(fatal).toEqual([]);
    await h.close();
  });
});

async function outsideCount(db: Db) {
  const [r] = await rawAll<{ n: number }>(db, sql`SELECT count(*) AS n FROM users`);
  return r!.n;
}

describe('the writer queue', () => {
  it('refuses at once when the queue ahead cannot clear before the timeout, and counts it', async () => {
    const d1 = new FakeD1();
    const h = await boot(d1);
    const rt = h.runtime;
    rt.busyTimeoutMs = 200;
    const hold = (ms: number) => inTransaction(h.db, () => new Promise((r) => setTimeout(r, ms)));
    await hold(80); // teaches the runtime a transaction holds the writer ~80 ms
    const queued = [hold(80), hold(80), hold(80), hold(80)].map((p) => p.then(() => 'ok', (e: Error) => e.constructor.name));
    const started = Date.now();
    const late = await hold(10).then(() => 'ok', (e: Error) => e.constructor.name);
    expect(late).toBe('DbBusy');
    expect(Date.now() - started).toBeLessThan(50);
    await Promise.all(queued);
    const stats = rt.takeStats();
    expect(stats.busy).toBeGreaterThanOrEqual(1);
    expect(stats.transactions).toBeGreaterThanOrEqual(2);
    expect(stats.queuedMax).toBeGreaterThanOrEqual(3);
    expect(rt.takeStats().transactions).toBe(0);
    await h.close();
  });
});

describe('group commit', () => {
  it('writes that queue during a D1 round trip ship together, and every one lands once', async () => {
    const d1 = new FakeD1();
    const h = await boot(d1);
    const { capital, inventory } = await accounts(h.db);
    d1.delayMs = 20;
    const before = d1.batches;
    await Promise.all(Array.from({ length: 30 }, (_, i) => post(h.db, inventory.id, capital.id, BigInt(i + 1))));
    expect((await accounts(h.db)).inventory.balance).toBe(465n);
    expect(d1.batches - before).toBeLessThan(10);
    same(d1, h);
    expect(await verifyAgainstD1(h.runtime, d1)).toMatchObject({ ok: true });
    const stats = h.runtime.takeStats();
    expect(stats.transactions).toBe(30);
    expect(stats.groups).toBe(d1.batches - before);
    await h.close();
  });

  it('a member that fails takes only its own writes back; the rest of its group lands', async () => {
    const d1 = new FakeD1();
    const h = await boot(d1);
    const { capital, inventory } = await accounts(h.db);
    d1.delayMs = 20;
    const bad = inTransaction(h.db, async (tx) => {
      await tx.insert(schema.users).values({ email: 'bad@t.t' });
      throw new Error('validation failed');
    });
    const unbalanced = inTransaction(h.db, async (tx) => {
      const [t] = await tx.insert(schema.ledgerTransactions).values({ kind: 'test', idempotencyKey: randomUUID() }).returning();
      await tx.insert(schema.ledgerEntries).values({ transactionId: t!.id, accountId: inventory.id, amount: 5n });
    });
    const good = Array.from({ length: 6 }, () => post(h.db, inventory.id, capital.id, 10n));
    const dup = h.db.insert(schema.users).values({ email: 'dup@t.t' });
    const dup2 = h.db.insert(schema.users).values({ email: 'dup@t.t' });
    await fails(bad, /validation failed/);
    await fails(unbalanced, LedgerUnbalanced);
    await Promise.all(good);
    await dup;
    await fails(dup2, /UNIQUE/);
    expect((await accounts(h.db)).inventory.balance).toBe(60n);
    expect(await h.db.select().from(schema.users).where(eq(schema.users.email, 'bad@t.t'))).toEqual([]);
    expect((await h.db.select().from(schema.users).where(eq(schema.users.email, 'dup@t.t'))).length).toBe(1);
    same(d1, h);
    await h.close();
  });

  it("when a group's batch doesn't land, every member fails and nothing is written; the next group works", async () => {
    const d1 = new FakeD1();
    const fatal: Error[] = [];
    const h = await boot(d1, 1, fatal);
    const { capital, inventory } = await accounts(h.db);
    d1.delayMs = 20;
    await post(h.db, inventory.id, capital.id, 1n);
    d1.fault = 'lose-request';
    d1.faultCount = 1;
    const before = d1.batches;
    const results = await Promise.allSettled(Array.from({ length: 6 }, () => post(h.db, inventory.id, capital.id, 100n)));
    d1.fault = 'none';
    expect(results.map((r) => r.status === 'rejected' && root(r.reason) instanceof NotApplied)).toEqual(Array(6).fill(true));
    expect(d1.batches - before).toBe(2); // the lost batch, then the tombstone that settled it
    expect((await accounts(h.db)).inventory.balance).toBe(1n);
    same(d1, h);
    await post(h.db, inventory.id, capital.id, 2n);
    expect((await accounts(h.db)).inventory.balance).toBe(3n);
    same(d1, h);
    expect(fatal).toEqual([]);
    await h.close();
  });

  it('after D1 says it is overloaded, writes go out as fewer, paced batches', async () => {
    const d1 = new FakeD1();
    const fatal: Error[] = [];
    const h = await boot(d1, 1, fatal);
    const { capital, inventory } = await accounts(h.db);
    d1.fault = 'overloaded';
    d1.faultCount = 1;
    await fails(post(h.db, inventory.id, capital.id, 1n), NotApplied);
    d1.fault = 'none';
    const before = d1.batches;
    const writes: Array<Promise<void>> = [];
    for (let i = 0; i < 12; i++) {
      writes.push(post(h.db, inventory.id, capital.id, 1n));
      await new Promise((r) => setTimeout(r, 40));
    }
    await Promise.all(writes);
    expect((await accounts(h.db)).inventory.balance).toBe(12n);
    expect(d1.batches - before).toBeLessThanOrEqual(4); // ~500 ms of writes, one batch per 250 ms
    same(d1, h);
    expect(fatal).toEqual([]);
    await h.close();
  });

  it('readers never see a write before its group is in D1', async () => {
    const d1 = new FakeD1();
    const h = await boot(d1);
    const { capital, inventory } = await accounts(h.db);
    d1.delayMs = 50;
    const write = post(h.db, inventory.id, capital.id, 7n);
    await new Promise((r) => setTimeout(r, 20));
    expect((await accounts(h.db)).inventory.balance).toBe(0n);
    await write;
    expect((await accounts(h.db)).inventory.balance).toBe(7n);
    await h.close();
  });
});
