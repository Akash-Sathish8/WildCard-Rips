/**
 * Money that came back after we credited or paid it out: a deposit refunded, voided or charged
 * back at the processor, and a payout that bounced.
 */
import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { schema } from '@rip/db';
import { placeHold } from '../accounts/holds';
import { writeAudit } from '../audit';
import { inTransaction, type Actor, type CoreContext } from '../context';
import { DomainError } from '../errors';
import { ensureUserReceivableAccount, lockUserCash, userReceivableAccountCode } from '../ledger/ledger';
import { postDepositReversed, postReceivableCollected } from '../ledger/operations';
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
 * Take a credited deposit back off the books (key `deposit:<id>:reversed`, so once per deposit):
 * out of the user's cash up to what they hold, the rest onto their receivable. Unplayed deposit
 * money goes down by the same amount. The user goes on a payments hold and ops get a critical alert.
 * `amountCents` (a partial refund) defaults to the whole deposit.
 */
export async function reverseDeposit(
  ctx: CoreContext,
  actor: Actor,
  depositId: string,
  reason: string,
  opts: { amountCents?: Cents } = {},
): Promise<DepositReversal> {
  const result = await inTransaction(ctx.db, async (tx): Promise<DepositReversal> => {
    const [peek] = await tx.select({ userId: schema.deposits.userId }).from(schema.deposits).where(eq(schema.deposits.id, depositId));
    if (!peek) throw new DomainError('NOT_FOUND', 'Deposit not found');
    const cash = await lockUserCash(tx, peek.userId);
    const [dep] = await tx.select().from(schema.deposits).where(eq(schema.deposits.id, depositId)).for('update');
    if (!dep) throw new DomainError('NOT_FOUND', 'Deposit not found');
    if (dep.status !== 'succeeded') throw new DomainError('INVALID_STATE', `Deposit is ${dep.status}; only a credited deposit can be reversed`);

    const [done] = await tx
      .select({ metadata: schema.ledgerTransactions.metadata })
      .from(schema.ledgerTransactions)
      .where(eq(schema.ledgerTransactions.idempotencyKey, `deposit:${dep.id}:reversed`));
    if (done) {
      const m = done.metadata as { fromCashCents?: string; owedCents?: string };
      const fromCashCents = BigInt(m.fromCashCents ?? '0');
      const owedCents = BigInt(m.owedCents ?? '0');
      return { depositId: dep.id, userId: dep.userId, amountCents: fromCashCents + owedCents, fromCashCents, owedCents, replayed: true };
    }

    const asked = opts.amountCents ?? dep.amountCents;
    if (asked <= 0n) throw new DomainError('VALIDATION', 'Nothing to reverse');
    const amount = asked > dep.amountCents ? dep.amountCents : asked;
    const fromCash = cash.available < amount ? cash.available : amount;
    if (fromCash < amount) await ensureUserReceivableAccount(tx, dep.userId);
    await postDepositReversed(tx, { depositId: dep.id, userId: dep.userId, amount, fromCash, reason });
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
