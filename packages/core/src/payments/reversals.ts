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
import { depositReversalKey, postDepositReversed, postDepositRestored, postReceivableCollected } from '../ledger/operations';
import type { Cents } from '../money';
import { settleDepositTx, type DepositRow } from './deposits';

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
  const result = await inTransaction(ctx.db, (tx) => reverseDepositTx(tx, ctx.now(), actor, depositId, reason, opts));
  if (!result.replayed) await alertReversed(ctx, reason, result);
  return result;
}

/** reverseDeposit inside a transaction the caller owns. Alerts nobody: the caller does, once it commits. */
async function reverseDepositTx(tx: Tx, now: Date, actor: Actor, depositId: string, reason: string, opts: { amountCents?: Cents; eventKey?: string }): Promise<DepositReversal> {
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
  if (left <= 0n) return { depositId: dep.id, userId: dep.userId, amountCents: 0n, fromCashCents: 0n, owedCents: 0n, replayed: true };

  const asked = opts.amountCents ?? left;
  if (asked <= 0n) throw new DomainError('VALIDATION', 'Nothing to reverse');
  const amount = asked > left ? left : asked;
  const fromCash = cash.available < amount ? cash.available : amount;
  if (fromCash < amount) await ensureUserReceivableAccount(tx, dep.userId);
  await postDepositReversed(tx, { depositId: dep.id, userId: dep.userId, amount, fromCash, reason, eventKey: opts.eventKey });
  await tx
    .update(schema.users)
    .set({ unplayedDepositCents: sql`GREATEST(${schema.users.unplayedDepositCents} - ${amount}, 0)` })
    .where(eq(schema.users.id, dep.userId));
  await placeHold(tx, actor, dep.userId, `deposit reversed: ${reason}`, now);
  await writeAudit(tx, {
    actor,
    action: 'deposit.reversed',
    entityType: 'deposit',
    entityId: dep.id,
    reason,
    after: { amountCents: amount, fromCashCents: fromCash, owedCents: amount - fromCash },
  });
  return { depositId: dep.id, userId: dep.userId, amountCents: amount, fromCashCents: fromCash, owedCents: amount - fromCash, replayed: false };
}

async function alertReversed(ctx: CoreContext, reason: string, result: DepositReversal): Promise<void> {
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

/**
 * Credit a captured deposit whose payment was refunded in part before the credit landed: the
 * deposit is credited in full and each of those refunds is taken back off it, in one transaction,
 * so the user only ever holds what the processor still holds for them. Each refund is its own
 * reversal under the processor's id for it, exactly as when it comes after the credit
 * (reverseDeposit): the refund's own webhook or the reversal watch arriving later, or this running
 * again, takes nothing twice. A deposit another path credited meanwhile only has the refunds taken
 * back. Throws INVALID_STATE for a closed deposit, as settleDeposit does.
 */
export async function settleDepositNetOfRefunds(
  ctx: CoreContext,
  actor: Actor,
  depositId: string,
  opts: { clearsAt?: Date | null; reason: string; refunds: Array<{ id: string; amountCents: Cents }> },
): Promise<{ deposit: DepositRow; reversals: DepositReversal[] }> {
  const out = await inTransaction(ctx.db, async (tx) => {
    const deposit = await settleDepositTx(tx, ctx.now(), depositId, { clearsAt: opts.clearsAt });
    const reversals: DepositReversal[] = [];
    // Closed for a deleted account: nothing was credited, so nothing is taken back.
    if (deposit.status !== 'succeeded') return { deposit, reversals };
    for (const r of opts.refunds) {
      reversals.push(await reverseDepositTx(tx, ctx.now(), actor, depositId, opts.reason, { amountCents: r.amountCents, eventKey: r.id }));
    }
    return { deposit, reversals };
  });
  for (const r of out.reversals) if (!r.replayed) await alertReversed(ctx, opts.reason, r);
  return out;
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

export interface DepositRestore {
  depositId: string;
  userId: string;
  /** Given back in all. */
  amountCents: Cents;
  /** Of it, what went back to the balance. */
  toCashCents: Cents;
  /** Of it, what cancelled money the user owed us (their receivable). */
  forgivenCents: Cents;
}

/**
 * Undo a deposit's reversal (deposit:restore): a dispute we won, a refund that never went through.
 * Everything taken back off it and not yet restored comes back: first cancelling what the user
 * still owes us, the rest to their balance. Unplayed deposit money goes back up by the same amount
 * (it must be played before it can be withdrawn, like any deposit). Run again, it restores nothing.
 * The payments hold the reversal placed stays: ops lift it (user:release) after a look.
 */
export async function restoreDeposit(ctx: CoreContext, actor: Actor, depositId: string, reason: string): Promise<DepositRestore> {
  const result = await inTransaction(ctx.db, async (tx): Promise<DepositRestore> => {
    const [peek] = await tx.select({ userId: schema.deposits.userId }).from(schema.deposits).where(eq(schema.deposits.id, depositId));
    if (!peek) throw new DomainError('NOT_FOUND', 'Deposit not found');
    await lockUserCash(tx, peek.userId);
    const [dep] = await tx.select().from(schema.deposits).where(eq(schema.deposits.id, depositId)).for('update');
    if (!dep) throw new DomainError('NOT_FOUND', 'Deposit not found');
    if (dep.status !== 'succeeded') throw new DomainError('INVALID_STATE', `Deposit is ${dep.status}; only a credited deposit that was reversed can be restored`);
    const amount = await reversedSoFar(tx, dep.id);
    if (amount <= 0n) throw new DomainError('INVALID_STATE', 'Nothing to restore: this deposit is not reversed (or was restored already)');
    const owedRows = await tx.execute<{ balance: string }>(
      sql`SELECT balance::text AS balance FROM ledger_accounts WHERE code = ${userReceivableAccountCode(dep.userId)} FOR UPDATE`,
    );
    const owed = BigInt(owedRows[0]?.balance ?? '0');
    const forgiven = owed < amount ? (owed > 0n ? owed : 0n) : amount;
    await postDepositRestored(tx, { depositId: dep.id, userId: dep.userId, amount, forgiven, reason, seq: randomUUID() });
    await tx
      .update(schema.users)
      .set({ unplayedDepositCents: sql`${schema.users.unplayedDepositCents} + ${amount}` })
      .where(eq(schema.users.id, dep.userId));
    await writeAudit(tx, { actor, action: 'deposit.restored', entityType: 'deposit', entityId: dep.id, reason, after: { amountCents: amount, toCashCents: amount - forgiven, forgivenCents: forgiven } });
    return { depositId: dep.id, userId: dep.userId, amountCents: amount, toCashCents: amount - forgiven, forgivenCents: forgiven };
  });
  await ctx.alerts.send({
    severity: 'warning',
    code: 'DEPOSIT_RESTORED',
    message: `Deposit restored (${reason}): ${usd(result.amountCents)} given back, ${usd(result.toCashCents)} to the balance${result.forgivenCents > 0n ? `, ${usd(result.forgivenCents)} of what they owed cancelled` : ''}. Their payments hold stays until \`ops user:release\`.`,
    data: { depositId: result.depositId, userId: result.userId, amountCents: result.amountCents.toString(), toCashCents: result.toCashCents.toString(), forgivenCents: result.forgivenCents.toString() },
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
