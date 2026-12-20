import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { sql } from 'drizzle-orm';
import { rawRun, rawAll, schema } from '@rip/db';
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
