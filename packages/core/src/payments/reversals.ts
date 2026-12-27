/**
 * Money that came back after we credited or paid it out: a deposit refunded, voided or charged
 * back at the processor, and a payout that bounced.
 */
import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { schema, type Tx } from '@rip/db';
import { placeHold } from '../accounts/holds';
import { writeAudit } from '../audit';
import { inTransaction, type Actor, type CoreContext } from '../context';
import { DomainError } from '../errors';
import { ensureUserReceivableAccount, lockUserCash, userReceivableAccountCode } from '../ledger/ledger';
import { depositReversalKey, depositRestoreKey, postDepositReversed, postDepositRestored, postReceivableCollected } from '../ledger/operations';
import type { Cents } from '../money';

const usd = (c: bigint) => `$${(Number(c) / 100).toFixed(2)}`;

export interface DepositReversal {
  depositId: string;
  userId: string;
  amountCents: Cents;
  /** Taken from the user's balance. */
  fromCashCents: Cents;
  /** What the balance couldn't cover: now on the user's receivable. */
  owedCents: Cents;
  /** Already reversed before (webhook retry, a second event for the same deposit). */
  replayed: boolean;
}

/**
 * Take a credited deposit back off the books: out of the user's cash up to what they hold, the
 * rest onto their receivable. Unplayed deposit money goes down by the same amount. The user goes on
 * a payments hold and ops get a critical alert. `amountCents` (a partial refund) defaults to what
 * is left of the deposit.
 *
 * `eventKey` (the processor's refund or dispute id) makes each refund or dispute its own reversal,
 * replayed when the same one comes again; never more than the deposit in all. Without it, once per
 * deposit. Until 2026-12-13 every reversal was once per deposit, so after a partial refund a later
 * chargeback of the rest was taken for a replay and the player kept that money.
 */
export async function reverseDeposit(
  ctx: CoreContext,
  actor: Actor,
  depositId: string,
  reason: string,
  opts: { amountCents?: Cents; eventKey?: string } = {},
): Promise<DepositReversal> {
  const result = await inTransaction(ctx.db, async (tx): Promise<DepositReversal> => {
    const [peek] = await tx.select({ userId: schema.deposits.userId }).from(schema.deposits).where(eq(schema.deposits.id, depositId));
    if (!peek) throw new DomainError('NOT_FOUND', 'Deposit not found');
    const cash = await lockUserCash(tx, peek.userId);
    const [dep] = await tx.select().from(schema.deposits).where(eq(schema.deposits.id, depositId)).for('update');
    if (!dep) throw new DomainError('NOT_FOUND', 'Deposit not found');
    if (dep.status !== 'succeeded') throw new DomainError('INVALID_STATE', `Deposit is ${dep.status}; only a credited deposit can be reversed`);

    const key = depositReversalKey(dep.id, opts.eventKey);
    const [done] = await tx.select({ metadata: schema.ledgerTransactions.metadata }).from(schema.ledgerTransactions).where(eq(schema.ledgerTransactions.idempotencyKey, key));
    if (done) {
      const m = done.metadata as { fromCashCents?: string; owedCents?: string };
      const fromCashCents = BigInt(m.fromCashCents ?? '0');
      const owedCents = BigInt(m.owedCents ?? '0');
      return { depositId: dep.id, userId: dep.userId, amountCents: fromCashCents + owedCents, fromCashCents, owedCents, replayed: true };
    }
    // Every reversal of this deposit so far (each refund and dispute), less what ops restored
    // (restoreDeposit): together never more than it.
    const left = dep.amountCents - (await reversedSoFar(tx, dep.id));
    if (left <= 0n) {
      // Nothing left to take, but this refund or dispute still stands against the deposit: record
      // it (once), so winning another dispute does not hand back the money this one is for.
      if (opts.eventKey) await recordCoveredReversal(tx, actor, dep.id, opts.eventKey, opts.amountCents ?? dep.amountCents, reason);
      return { depositId: dep.id, userId: dep.userId, amountCents: 0n, fromCashCents: 0n, owedCents: 0n, replayed: true };
    }

    const asked = opts.amountCents ?? left;
    if (asked <= 0n) throw new DomainError('VALIDATION', 'Nothing to reverse');
    const amount = asked > left ? left : asked;
    const fromCash = cash.available < amount ? cash.available : amount;
    if (fromCash < amount) await ensureUserReceivableAccount(tx, dep.userId);
    await postDepositReversed(tx, { depositId: dep.id, userId: dep.userId, amount, fromCash, reason, eventKey: opts.eventKey, asked });
    await tx
      .update(schema.users)
      .set({ unplayedDepositCents: sql`GREATEST(${schema.users.unplayedDepositCents} - ${amount}, 0)` })
      .where(eq(schema.users.id, dep.userId));
    await placeHold(tx, actor, dep.userId, `deposit reversed: ${reason}`, ctx.now());
    await writeAudit(tx, {
      actor,
      action: 'deposit.reversed',
      entityType: 'deposit',
      entityId: dep.id,
      reason,
      after: { amountCents: amount, fromCashCents: fromCash, owedCents: amount - fromCash },
    });
    return { depositId: dep.id, userId: dep.userId, amountCents: amount, fromCashCents: fromCash, owedCents: amount - fromCash, replayed: false };
  });

  if (!result.replayed) {
    await ctx.alerts.send({
      severity: 'critical',
      code: 'DEPOSIT_REVERSED',
      message:
        `Deposit reversed (${reason}): ${usd(result.amountCents)} taken back, ${usd(result.fromCashCents)} from the balance` +
        `${result.owedCents > 0n ? `, ${usd(result.owedCents)} still owed` : ''}. The user is on a payments hold; ` +
        'check their withdrawals and shipments, then `ops user:release` if it is fine.',
      data: {
        depositId: result.depositId,
        userId: result.userId,
        amountCents: result.amountCents.toString(),
        fromCashCents: result.fromCashCents.toString(),
        owedCents: result.owedCents.toString(),
      },
    });
  }
  return result;
}

/** What is taken back off a deposit now: every reversal of it, less every restore. */
async function reversedSoFar(tx: Tx, depositId: string): Promise<Cents> {
  const [row] = await tx.execute<{ reversed: string; restored: string }>(
    sql`SELECT
          COALESCE(SUM(CASE WHEN kind = 'deposit_reversed' THEN (metadata->>'fromCashCents')::bigint + (metadata->>'owedCents')::bigint END), 0)::text AS reversed,
          COALESCE(SUM(CASE WHEN kind = 'deposit_restored' THEN (metadata->>'amountCents')::bigint END), 0)::text AS restored
        FROM ledger_transactions WHERE kind IN ('deposit_reversed', 'deposit_restored') AND metadata->>'depositId' = ${depositId}`,
  );
  return BigInt(row?.reversed ?? '0') - BigInt(row?.restored ?? '0');
}

const COVERED_REVERSAL = 'deposit.reversal_covered';

/**
 * A refund or dispute that found the whole deposit taken back already moves no money, so the ledger
 * has no row for it. It is kept in the audit log, once per event, in the caller's transaction (the
 * deposit row is locked).
 */
async function recordCoveredReversal(tx: Tx, actor: Actor, depositId: string, eventKey: string, asked: Cents, reason: string): Promise<void> {
  const [seen] = await tx.execute<{ id: string }>(
    sql`SELECT id::text AS id FROM audit_log WHERE action = ${COVERED_REVERSAL} AND entity_type = 'deposit' AND entity_id = ${depositId} AND after->>'eventKey' = ${eventKey} LIMIT 1`,
  );
  if (seen) return;
  await writeAudit(tx, { actor, action: COVERED_REVERSAL, entityType: 'deposit', entityId: depositId, reason, after: { eventKey, askedCents: asked } });
}

/**
 * What the deposit's other refunds and disputes are for in all, leaving out `exceptReversalId` and
 * every reversal already restored (by name, or by a whole-deposit restore from before 2026-12-27).
 * A reversal from before `askedCents` was recorded counts for what it took.
 */
async function standingClaims(tx: Tx, depositId: string, exceptReversalId: string): Promise<Cents> {
  const [ledger] = await tx.execute<{ total: string }>(
    sql`SELECT COALESCE(SUM(COALESCE((r.metadata->>'askedCents')::bigint, (r.metadata->>'fromCashCents')::bigint + (r.metadata->>'owedCents')::bigint)), 0)::text AS total
        FROM ledger_transactions r
        WHERE r.kind = 'deposit_reversed' AND r.metadata->>'depositId' = ${depositId} AND r.id <> ${exceptReversalId}::uuid
          AND NOT EXISTS (
            SELECT 1 FROM ledger_transactions t
            WHERE t.kind = 'deposit_restored' AND t.metadata->>'depositId' = ${depositId}
              AND (t.metadata->>'reversalTransactionId' = r.id::text
                OR (t.metadata->>'reversalTransactionId' IS NULL
                  AND (SELECT MAX(e.id) FROM ledger_entries e WHERE e.transaction_id = t.id) > (SELECT MIN(e.id) FROM ledger_entries e WHERE e.transaction_id = r.id))))`,
  );
  const [covered] = await tx.execute<{ total: string }>(
    sql`SELECT COALESCE(SUM((after->>'askedCents')::bigint), 0)::text AS total FROM audit_log
        WHERE action = ${COVERED_REVERSAL} AND entity_type = 'deposit' AND entity_id = ${depositId}`,
  );
  return BigInt(ledger?.total ?? '0') + BigInt(covered?.total ?? '0');
}

export interface DepositRestore {
  depositId: string;
  userId: string;
  /** The reversal that was undone: its ledger transaction. */
  reversalTransactionId: string;
  /** Given back in all: what that one reversal took, less what the deposit's other refunds and disputes still cover. */
  amountCents: Cents;
  /** Of it, what went back to the balance. */
  toCashCents: Cents;
  /** Of it, what cancelled money the user owed us (their receivable). */
  forgivenCents: Cents;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface ReversalRow extends Record<string, unknown> {
  id: string;
  kind: string;
  idempotency_key: string;
  deposit_id: string | null;
  reason: string | null;
  from_cash: string | null;
  owed: string | null;
}

const reversalColumns = sql`id, kind, idempotency_key, metadata->>'depositId' AS deposit_id, metadata->>'reason' AS reason,
  metadata->>'fromCashCents' AS from_cash, metadata->>'owedCents' AS owed`;

/**
 * Undo ONE reversal of a deposit (deposit:restore): a dispute we won, a refund that never went
 * through. `reversal` names it: the processor's refund or dispute id it was taken back under, or
 * the reversal's ledger transaction id. Only what that reversal took comes back, less any part of it another refund or dispute that still
 * stands is for (a refund that came after a dispute of the whole deposit): first cancelling
 * what the user still owes us, the rest to their balance. Every other refund or dispute of the
 * same deposit stays taken back. Unplayed deposit money goes back up by the same amount (it must
 * be played before it can be withdrawn, like any deposit). A reversal is restored once: again, it
 * is refused. The payments hold the reversal placed stays: ops lift it (user:release) after a look.
 *
 * Until 2026-12-27 a restore gave back everything reversed on the deposit, so winning a dispute
 * also handed back a refund the cardholder had really received.
 */
export async function restoreDeposit(ctx: CoreContext, actor: Actor, depositId: string, reversal: string, reason: string): Promise<DepositRestore> {
  const result = await inTransaction(ctx.db, async (tx): Promise<DepositRestore> => {
    const [peek] = await tx.select({ userId: schema.deposits.userId }).from(schema.deposits).where(eq(schema.deposits.id, depositId));
    if (!peek) throw new DomainError('NOT_FOUND', 'Deposit not found');
    await lockUserCash(tx, peek.userId);
    const [dep] = await tx.select().from(schema.deposits).where(eq(schema.deposits.id, depositId)).for('update');
    if (!dep) throw new DomainError('NOT_FOUND', 'Deposit not found');
    if (dep.status !== 'succeeded') throw new DomainError('INVALID_STATE', `Deposit is ${dep.status}; only a credited deposit that was reversed can be restored`);

    const name = reversal.trim();
    if (!name) throw new DomainError('VALIDATION', 'Name the reversal to restore: the refund or dispute id, or its ledger transaction id');
    let [rev] = await tx.execute<ReversalRow>(sql`SELECT ${reversalColumns} FROM ledger_transactions WHERE idempotency_key = ${depositReversalKey(dep.id, name)}`);
    if (!rev && UUID.test(name)) [rev] = await tx.execute<ReversalRow>(sql`SELECT ${reversalColumns} FROM ledger_transactions WHERE id = ${name}::uuid`);
    if (!rev) {
      const all = await tx.execute<ReversalRow>(
        sql`SELECT ${reversalColumns} FROM ledger_transactions WHERE kind = 'deposit_reversed' AND metadata->>'depositId' = ${dep.id} ORDER BY created_at, id`,
      );
      const prefix = `${depositReversalKey(dep.id)}:`;
      const list = all.map((r) => `${r.idempotency_key.startsWith(prefix) ? r.idempotency_key.slice(prefix.length) : r.id} (${usd(BigInt(r.from_cash ?? '0') + BigInt(r.owed ?? '0'))}, ${r.reason ?? 'no reason'})`);
      throw new DomainError('NOT_FOUND', `No reversal "${name}" on this deposit. ${list.length ? `Its reversals: ${list.join('; ')}` : 'It was never reversed'}`);
    }
    if (rev.kind !== 'deposit_reversed') throw new DomainError('VALIDATION', `Ledger transaction ${rev.id} is a ${rev.kind}, not a deposit reversal`);
    if (rev.deposit_id !== dep.id) throw new DomainError('VALIDATION', `Reversal ${rev.id} belongs to another deposit (${rev.deposit_id ?? 'unknown'})`);
    if (rev.from_cash === null || rev.owed === null) throw new DomainError('INVALID_STATE', `Reversal ${rev.id} does not record what it took: work it out by hand`);
    const took = BigInt(rev.from_cash) + BigInt(rev.owed);
    if (took <= 0n) throw new DomainError('INVALID_STATE', 'Nothing to restore: this reversal took nothing');

    const [done] = await tx.select({ id: schema.ledgerTransactions.id }).from(schema.ledgerTransactions).where(eq(schema.ledgerTransactions.idempotencyKey, depositRestoreKey(dep.id, rev.id)));
    if (done) throw new DomainError('INVALID_STATE', 'Nothing to restore: this reversal was restored already');
    // A restore from before 2026-12-27 names no reversal: it gave back everything reversed until
    // then. Both hold the user's cash lock, so their ledger entries are in the order they happened.
    const [legacy] = await tx.execute<{ id: string }>(
      sql`SELECT t.id FROM ledger_transactions t
          WHERE t.kind = 'deposit_restored' AND t.metadata->>'depositId' = ${dep.id} AND t.metadata->>'reversalTransactionId' IS NULL
            AND (SELECT MAX(e.id) FROM ledger_entries e WHERE e.transaction_id = t.id) > (SELECT MIN(e.id) FROM ledger_entries e WHERE e.transaction_id = ${rev.id}::uuid)
          LIMIT 1`,
    );
    if (legacy) throw new DomainError('INVALID_STATE', `Nothing to restore: an earlier whole-deposit restore (${legacy.id}) already gave this reversal back`);

    // Every other refund or dispute of the deposit that still stands keeps its money taken back,
    // also where it overlapped this reversal and so took less than it was for (a dispute of the
    // whole deposit, then a refund of part: winning the dispute gives back the rest, not the part
    // the cardholder was refunded).
    const outstanding = await reversedSoFar(tx, dep.id);
    const standing = await standingClaims(tx, dep.id, rev.id);
    const mustStay = standing > dep.amountCents ? dep.amountCents : standing;
    const free = outstanding - mustStay;
    const amount = free < took ? free : took;
    if (amount <= 0n) throw new DomainError('INVALID_STATE', `Nothing to restore: the deposit's other refunds and disputes (${usd(standing)}) still cover all ${usd(outstanding)} that is taken back`);

    const owedRows = await tx.execute<{ balance: string }>(
      sql`SELECT balance::text AS balance FROM ledger_accounts WHERE code = ${userReceivableAccountCode(dep.userId)} FOR UPDATE`,
    );
    const owed = BigInt(owedRows[0]?.balance ?? '0');
    const forgiven = owed < amount ? (owed > 0n ? owed : 0n) : amount;
    const posted = await postDepositRestored(tx, { depositId: dep.id, userId: dep.userId, amount, forgiven, reason, reversalTransactionId: rev.id, reversalKey: rev.idempotency_key });
    if (posted.replayed) throw new DomainError('INVALID_STATE', 'Nothing to restore: this reversal was restored already');
    await tx
      .update(schema.users)
      .set({ unplayedDepositCents: sql`${schema.users.unplayedDepositCents} + ${amount}` })
      .where(eq(schema.users.id, dep.userId));
    await writeAudit(tx, {
      actor,
      action: 'deposit.restored',
      entityType: 'deposit',
      entityId: dep.id,
      reason,
      after: { reversalTransactionId: rev.id, reversalKey: rev.idempotency_key, amountCents: amount, toCashCents: amount - forgiven, forgivenCents: forgiven },
    });
    return { depositId: dep.id, userId: dep.userId, reversalTransactionId: rev.id, amountCents: amount, toCashCents: amount - forgiven, forgivenCents: forgiven };
  });
  await ctx.alerts.send({
    severity: 'warning',
    code: 'DEPOSIT_RESTORED',
    message: `Deposit reversal restored (${reason}): ${usd(result.amountCents)} given back, ${usd(result.toCashCents)} to the balance${result.forgivenCents > 0n ? `, ${usd(result.forgivenCents)} of what they owed cancelled` : ''}. Other refunds or disputes of the deposit stay taken back. Their payments hold stays until \`ops user:release\`.`,
    data: { depositId: result.depositId, userId: result.userId, reversalTransactionId: result.reversalTransactionId, amountCents: result.amountCents.toString(), toCashCents: result.toCashCents.toString(), forgivenCents: result.forgivenCents.toString() },
  });
  return result;
}

/**
 * Ops: let cash the user holds now pay down what they owe us from a reversed deposit. Returns the
 * amount collected (0 if they owe nothing or hold nothing).
 */
export async function collectReceivable(ctx: CoreContext, actor: Actor, userId: string): Promise<Cents> {
  return inTransaction(ctx.db, async (tx) => {
    const cash = await lockUserCash(tx, userId);
    const rows = await tx.execute<{ balance: string }>(
      sql`SELECT balance::text AS balance FROM ledger_accounts WHERE code = ${userReceivableAccountCode(userId)} FOR UPDATE`,
    );
    const owed = BigInt(rows[0]?.balance ?? '0');
    const amount = cash.available < owed ? cash.available : owed;
    if (amount <= 0n) return 0n;
    await postReceivableCollected(tx, { userId, amount, seq: randomUUID() });
    await writeAudit(tx, { actor, action: 'receivable.collected', entityType: 'user', entityId: userId, after: { amountCents: amount, owedBeforeCents: owed } });
    return amount;
  });
}
