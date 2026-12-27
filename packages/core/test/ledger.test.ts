import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fc from 'fast-check';
import { sql } from 'drizzle-orm';
import { openDb, pgCode, rawRun, rawAll, runtimeOf, schema } from '@rip/db';
import { createTestDb, testDatabaseUrl } from '@rip/db/testing';
import {
  assertBalanced,
  checkLedgerInvariants,
  credit,
  debit,
  getUserCashBalance,
  inTransaction,
  isDomainError,
  postTransaction,
  purchasePack,
  sellBack,
  systemAccountCode,
  userCashAccountCode,
  type LedgerInvariantReport,
} from '../src/index';
import { GEO_NC, createActivePack, createItems, createUser, fund, idem, makeEnv, resetData } from './helpers';

const env = makeEnv();
afterAll(() => env.handle.close());
beforeEach(() => resetData(env));

async function expectInvariants() {
  const report = await checkLedgerInvariants(env.ctx.db);
  expect(report.totalSum).toBe(0n);
  expect(report.unbalancedTransactions).toEqual([]);
  expect(report.cacheMismatches).toEqual([]);
  expect(report.overdrawnUsers).toEqual([]);
  // Inventory book value equals the cost basis of every platform-held item.
  const [row] = await rawAll<{ inv: string; items: string }>(env.ctx.db, sql`
    SELECT CAST((SELECT balance FROM ledger_balances WHERE code = 'system:inventory') AS TEXT) AS inv,
           CAST((SELECT COALESCE(SUM(cost_basis_cents), 0) FROM items WHERE owner_user_id IS NULL) AS TEXT) AS items`);
  expect(BigInt(row!.inv)).toBe(BigInt(row!.items));
}

describe('ledger guards', () => {
  it('rejects unbalanced postings in application code', () => {
    expect(() => assertBalanced([debit('a', 100n), credit('b', 99n)])).toThrow(/differ/);
    expect(() => assertBalanced([debit('a', 100n)])).toThrow(/two lines/);
    expect(() => assertBalanced([debit('a', 0n), credit('b', 0n)])).toThrow(/positive/);
  });

  it('database rejects an unbalanced transaction at commit', async () => {
    await expect(
      env.ctx.db.transaction(async (tx) => {
        const [t] = await tx.insert(schema.ledgerTransactions).values({ kind: 'bad', idempotencyKey: 'bad-1' }).returning();
        const accts = await tx.select().from(schema.ledgerAccounts);
        await tx.insert(schema.ledgerEntries).values([
          { transactionId: t!.id, accountId: accts[0]!.id, amount: 100n },
          { transactionId: t!.id, accountId: accts[1]!.id, amount: -99n },
        ]);
      }),
    ).rejects.toThrow();
    await expectInvariants();
  });

  it('database rejects a transaction with no entries', async () => {
    await expect(env.ctx.db.insert(schema.ledgerTransactions).values({ kind: 'empty', idempotencyKey: 'empty-1' })).rejects.toThrow();
  });

  it('database blocks direct balance writes and edits to entries', async () => {
    await expect(rawRun(env.ctx.db, sql`UPDATE ledger_accounts SET balance = 5 WHERE code = 'system:inventory'`)).rejects.toThrow();
    const user = await createUser(env, 1000n);
    const pgMessage = (e: unknown) => String((e as { cause?: { message?: string } }).cause?.message ?? (e as Error).message);
    await expect(rawRun(env.ctx.db, sql`UPDATE ledger_entries SET amount = amount + 1`)).rejects.toSatisfy((e) => /append-only/.test(pgMessage(e)));
    await expect(rawRun(env.ctx.db, sql`DELETE FROM ledger_entries`)).rejects.toSatisfy((e) => /append-only/.test(pgMessage(e)));
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(1000n);
  });

  it('database refuses to overdraw a user even if the app forgets to check', async () => {
    const user = await createUser(env, 500n);
    await expect(
      inTransaction(env.ctx.db, (tx) =>
        postTransaction(tx, {
          kind: 'test_spend',
          idempotencyKey: 'overdraft-1',
          lines: [debit(userCashAccountCode(user), 600n), credit(systemAccountCode('platform_revenue'), 600n)],
        }),
      ),
    ).rejects.toThrow();
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(500n);
  });

  it('re-posting the same idempotency key is a no-op', async () => {
    const user = await createUser(env);
    const post = () =>
      inTransaction(env.ctx.db, (tx) =>
        postTransaction(tx, {
          kind: 'deposit',
          idempotencyKey: 'dep-same',
          lines: [debit(systemAccountCode('processor_clearing'), 700n), credit(userCashAccountCode(user), 700n)],
        }),
      );
    await env.ctx.db.insert(schema.ledgerAccounts).values({ code: userCashAccountCode(user), kind: 'user_cash', type: 'liability', userId: user }).onConflictDoNothing();
    const a = await post();
    const b = await post();
    expect(b.replayed).toBe(true);
    expect(b.transactionId).toBe(a.transactionId);
    expect(await getUserCashBalance(env.ctx.db, user)).toBe(700n);
  });
});

describe('ledger invariants under random activity (property-based)', () => {
  type Op =
    | { t: 'deposit'; user: number; amount: number }
    | { t: 'buy'; user: number; pack: number }
    | { t: 'sell'; user: number; pick: number };

  const opArb: fc.Arbitrary<Op> = fc.oneof(
    fc.record({ t: fc.constant('deposit' as const), user: fc.nat({ max: 2 }), amount: fc.integer({ min: 1, max: 5000 }) }),
    fc.record({ t: fc.constant('buy' as const), user: fc.nat({ max: 2 }), pack: fc.nat({ max: 1 }) }),
    fc.record({ t: fc.constant('sell' as const), user: fc.nat({ max: 2 }), pick: fc.nat({ max: 20 }) }),
  );

  it('every transaction balances, the total is zero, and cash matches a simple model', async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(opArb, { minLength: 5, maxLength: 25 }), async (ops) => {
        await resetData(env);
        const users = [await createUser(env), await createUser(env), await createUser(env)];
        const cheap = await createItems(env, [300n, 400n, 500n, 700n, 900n, 1200n, 2500n]);
        const pricey = await createItems(env, [2000n, 3000n, 5000n, 8000n, 12000n]);
        const packs = [
          await createActivePack(env, cheap.map((itemId, i) => ({ itemId, weight: 10 - i })), { priceCents: 800n }),
          await createActivePack(env, pricey.map((itemId, i) => ({ itemId, weight: 6 - i })), { priceCents: 5000n }),
        ];
        const model = [0n, 0n, 0n];
        const owned: Array<Array<{ pullId: string }>> = [[], [], []];

        for (const op of ops) {
          const u = users[op.user]!;
          try {
            if (op.t === 'deposit') {
              await fund(env, u, BigInt(op.amount));
              model[op.user]! += BigInt(op.amount);
            } else if (op.t === 'buy') {
              const before = await getUserCashBalance(env.ctx.db, u);
              const { pullId } = await purchasePack(env.ctx, { userId: u, packId: packs[op.pack]!, idempotencyKey: idem(), geo: GEO_NC });
              model[op.user]! -= before - (await getUserCashBalance(env.ctx.db, u));
              owned[op.user]!.push({ pullId });
            } else {
              const mine = owned[op.user]!;
              if (mine.length === 0) continue;
              const [pull] = mine.splice(op.pick % mine.length, 1);
              const { soldForCents } = await sellBack(env.ctx, { userId: u, pullId: pull!.pullId, idempotencyKey: idem(), geo: GEO_NC });
              model[op.user]! += BigInt(soldForCents);
            }
          } catch (err) {
            if (!isDomainError(err, 'INSUFFICIENT_FUNDS') && !isDomainError(err, 'PACK_UNAVAILABLE')) throw err;
          }
          env.clock.advance(30_000);
        }
        for (let i = 0; i < users.length; i++) expect(await getUserCashBalance(env.ctx.db, users[i]!)).toBe(model[i]);
        await expectInvariants();
      }),
      { numRuns: 12 },
    );
  });
});

describe('the ledger audit reads everything in bounded statements', () => {
  afterEach(() => vi.restoreAllMocks());

  const CHUNKS = [
    { entryChunk: 1, accountChunk: 1 },
    { entryChunk: 2, accountChunk: 2 },
    { entryChunk: 3, accountChunk: 1 },
    { entryChunk: 7, accountChunk: 3 },
    {},
  ];
  const sorted = (r: LedgerInvariantReport) => ({
    totalSum: r.totalSum,
    unbalancedTransactions: [...r.unbalancedTransactions].sort(),
    cacheMismatches: [...r.cacheMismatches].sort((a, b) => a.code.localeCompare(b.code)),
    overdrawnUsers: [...r.overdrawnUsers].sort(),
  });
  const CLEAN = { totalSum: 0n, unbalancedTransactions: [], cacheMismatches: [], overdrawnUsers: [] };

  /** What only a broken or bypassed database could hold: written with the guards' triggers off. */
  async function corrupt(statements: Array<ReturnType<typeof sql>>) {
    await inTransaction(env.ctx.db, async (tx) => {
      await rawRun(tx, sql`SET LOCAL session_replication_role = replica`);
      for (const s of statements) await rawRun(tx, s);
    });
  }
  const accountId = async (code: string) => (await rawAll<{ id: string }>(env.ctx.db, sql`SELECT id FROM ledger_accounts WHERE code = ${code}`))[0]!.id;

  async function activity(users = 5) {
    const ids: string[] = [];
    for (let i = 0; i < users; i++) ids.push(await createUser(env, 1_000n * BigInt(i + 1)));
    for (const id of ids) await fund(env, id, 250n);
    return ids;
  }

  it('no statement reads more entries than its chunk, and none are skipped', async () => {
    await activity(); // 10 deposits: 20 entries
    const route = vi.spyOn(runtimeOf(env.ctx.db), 'route');
    expect(sorted(await checkLedgerInvariants(env.ctx.db, { entryChunk: 3 }))).toEqual(CLEAN);
    // 20 entries, 3 per statement: 7 statements over the entries, and the page of accounts.
    expect(route.mock.calls.length).toBe(8);
    const totals = (await Promise.all(route.mock.results.map((r) => r.value as Promise<Array<{ k?: string; b?: string }>>))).flat().filter((r) => r.k === 'total');
    expect(totals.map((t) => Number(t.b))).toEqual([3, 3, 3, 3, 3, 3, 2]);
  });

  it('reads entries whose id is zero or negative (the column allows them)', async () => {
    const [u] = await activity(1);
    const txn = '55555555-5555-4555-8555-555555555555';
    const cash = await accountId(`user:${u}:cash`);
    await corrupt([
      sql`INSERT INTO ledger_transactions (id, kind, idempotency_key) VALUES (${txn}::uuid, 'deposit', 'bad-neg')`,
      sql`INSERT INTO ledger_entries (id, transaction_id, account_id, amount) VALUES (0, ${txn}::uuid, ${cash}::uuid, -5), (-1, ${txn}::uuid, ${cash}::uuid, -2)`,
    ]);
    for (const opts of CHUNKS) {
      const r = await checkLedgerInvariants(env.ctx.db, opts);
      expect(r.totalSum).toBe(-7n);
      expect(r.unbalancedTransactions).toEqual([txn]);
      expect(r.cacheMismatches.map((m) => m.cached - m.actual)).toEqual([7n]);
    }
  });

  it('a clean ledger is clean at every chunk size (transactions that straddle chunks are not reported)', async () => {
    await activity();
    for (const opts of CHUNKS) expect(sorted(await checkLedgerInvariants(env.ctx.db, opts))).toEqual(CLEAN);
    await expectInvariants();
  });

  it('finds every injected difference at every chunk size', async () => {
    const [u1, , u3] = await activity();
    const inventory = await accountId(systemAccountCode('inventory'));
    const capital = await accountId(systemAccountCode('platform_capital'));
    const cash1 = await accountId(userCashAccountCode(u1!));
    const off = '11111111-1111-4111-8111-111111111111';
    const lone = '22222222-2222-4222-8222-222222222222';
    const split = '33333333-3333-4333-8333-333333333333';
    // A transaction off by one cent, whose two entries sit far apart (other postings between them).
    await corrupt([
      sql`INSERT INTO ledger_transactions (id, kind, idempotency_key) VALUES (${off}::uuid, 'bad', 'bad-off'), (${lone}::uuid, 'bad', 'bad-lone'), (${split}::uuid, 'ok', 'ok-split')`,
      sql`INSERT INTO ledger_entries (transaction_id, account_id, amount) VALUES (${off}::uuid, ${inventory}::uuid, 100), (${split}::uuid, ${inventory}::uuid, 40)`,
    ]);
    await fund(env, u3!, 75n);
    await fund(env, u1!, 75n);
    await corrupt([
      // ...its other half; a transaction with a single entry; the second half of a balanced one (not a finding).
      sql`INSERT INTO ledger_entries (transaction_id, account_id, amount) VALUES (${off}::uuid, ${capital}::uuid, -99), (${lone}::uuid, ${inventory}::uuid, 7), (${split}::uuid, ${capital}::uuid, -40)`,
      // An entry the stored balance never saw, and a stored balance nudged by hand.
      sql`INSERT INTO ledger_transactions (id, kind, idempotency_key) VALUES ('44444444-4444-4444-8444-444444444444'::uuid, 'ok', 'ok-unseen')`,
      sql`INSERT INTO ledger_entries (transaction_id, account_id, amount) VALUES ('44444444-4444-4444-8444-444444444444'::uuid, ${inventory}::uuid, 30), ('44444444-4444-4444-8444-444444444444'::uuid, ${cash1}::uuid, -30)`,
      // (A positive cash balance is also refused by a CHECK, which is put back below.)
      sql`ALTER TABLE ledger_accounts DROP CONSTRAINT ledger_accounts_user_cash_no_overdraft`,
      sql`UPDATE ledger_accounts SET balance = 5 WHERE code = ${userCashAccountCode(u3!)}`,
    ]);
    const expected = {
      totalSum: 8n, // 100 - 99, and the lone 7
      unbalancedTransactions: [off, lone],
      cacheMismatches: [
        { code: userCashAccountCode(u1!), cached: -1_325n, actual: -1_355n },
        { code: userCashAccountCode(u3!), cached: 5n, actual: -3_325n },
      ].sort((a, b) => a.code.localeCompare(b.code)),
      overdrawnUsers: [userCashAccountCode(u3!)],
    };
    try {
      for (const opts of CHUNKS) expect(sorted(await checkLedgerInvariants(env.ctx.db, opts))).toEqual(expected);
      // Inside a caller's transaction too.
      expect(sorted(await inTransaction(env.ctx.db, (tx) => checkLedgerInvariants(tx, { entryChunk: 2, accountChunk: 2 })))).toEqual(expected);
    } finally {
      await corrupt([
        sql`UPDATE ledger_accounts SET balance = -3325 WHERE code = ${userCashAccountCode(u3!)}`,
        sql`ALTER TABLE ledger_accounts ADD CONSTRAINT ledger_accounts_user_cash_no_overdraft CHECK (kind <> 'user_cash' OR balance <= 0)`,
      ]);
    }
  });

  it('postings that commit while the audit runs neither break it nor wait for it', async () => {
    const users = await activity();
    const writer = createTestDb({ max: 2 });
    const writerEnv = { ...env, ctx: { ...env.ctx, db: writer.db } };
    try {
      const rt = runtimeOf(env.ctx.db);
      const route = rt.route.bind(rt);
      let statements = 0;
      let written = 0;
      vi.spyOn(rt, 'route').mockImplementation(async (...args) => {
        const rows = await route(...args);
        // Between the audit's statements, on another connection: a deposit to an account already
        // read and one to an account not read yet, committed before the audit goes on.
        if (++statements <= 6) {
          await fund(writerEnv, users[statements % users.length]!, 100n);
          written++;
        }
        return rows;
      });
      const report = await checkLedgerInvariants(env.ctx.db, { entryChunk: 2, accountChunk: 2 });
      expect(written).toBe(6);
      expect(sorted(report)).toEqual(CLEAN);
      vi.restoreAllMocks();

      // And truly at once: audits and deposits racing.
      const reports = await Promise.all([
        ...Array.from({ length: 4 }, (_, i) => checkLedgerInvariants(env.ctx.db, { entryChunk: 1 + i, accountChunk: 1 + i })),
        ...Array.from({ length: 20 }, (_, i) => fund(writerEnv, users[i % users.length]!, 10n).then(() => null)),
      ]);
      for (const r of reports) if (r) expect(sorted(r)).toEqual(CLEAN);
      let cash = 0n;
      for (const u of users) cash += await getUserCashBalance(env.ctx.db, u);
      expect(cash).toBe(15_000n + 5n * 250n + 6n * 100n + 20n * 10n);
      await expectInvariants();
    } finally {
      await writer.close();
    }
  });

  it('an audit that cannot finish throws: a timeout is never a clean report', async () => {
    await activity();
    const impatient = openDb({ url: testDatabaseUrl(), max: 1, statementTimeoutMs: 150 });
    const blocker = createTestDb({ max: 1 });
    try {
      let release!: () => void;
      const held = new Promise<void>((r) => (release = r));
      let locked!: () => void;
      const isLocked = new Promise<void>((r) => (locked = r));
      const blocking = inTransaction(blocker.db, async (tx) => {
        await rawRun(tx, sql`LOCK TABLE ledger_entries IN ACCESS EXCLUSIVE MODE`);
        locked();
        await held;
      });
      await isLocked;
      const outcome = await checkLedgerInvariants(impatient.db).then(
        (report) => ({ report }),
        (err: unknown) => ({ err }),
      );
      release();
      await blocking;
      expect(outcome).not.toHaveProperty('report');
      expect(pgCode((outcome as { err: unknown }).err)).toBe('57014'); // query_canceled: statement timeout
      // The same handle audits fine once the ledger answers again.
      expect(sorted(await checkLedgerInvariants(impatient.db))).toEqual(CLEAN);
    } finally {
      await blocker.close();
      await impatient.close();
    }
  });

  it('a failure part-way through throws instead of reporting what was read so far', async () => {
    await activity();
    const rt = runtimeOf(env.ctx.db);
    const route = rt.route.bind(rt);
    let statements = 0;
    vi.spyOn(rt, 'route').mockImplementation(async (...args) => {
      if (++statements === 4) throw Object.assign(new Error('canceling statement due to statement timeout'), { code: '57014' });
      return route(...args);
    });
    await expect(checkLedgerInvariants(env.ctx.db, { entryChunk: 3 })).rejects.toSatisfy((e) => pgCode(e) === '57014');
    expect(statements).toBe(4);
    vi.restoreAllMocks();
    // The audit's transaction ended with it: the pool is usable and the next audit is whole.
    expect(sorted(await checkLedgerInvariants(env.ctx.db, { entryChunk: 3 }))).toEqual(CLEAN);
  });

  it('refuses a chunk size that would read nothing', async () => {
    await expect(checkLedgerInvariants(env.ctx.db, { entryChunk: 0 })).rejects.toThrow(/positive integer/);
    await expect(checkLedgerInvariants(env.ctx.db, { accountChunk: 1.5 })).rejects.toThrow(/positive integer/);
  });
});
