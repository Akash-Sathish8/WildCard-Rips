import { createHash } from 'node:crypto';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { schema, type Tx } from '@rip/db';
import { assertRegionAllows, type GeoContext } from '../compliance/regions';
import { assertNotDemoAccount } from '../accounts/demo';
import { writeAudit } from '../audit';
import { inTransaction, type Actor, type CoreContext } from '../context';
import { DomainError } from '../errors';
import { withIdempotency } from '../idempotency';
import { getUserCashBalance, lockUserCash } from '../ledger/ledger';
import { postDepositSettled } from '../ledger/operations';
import type { Cents } from '../money';
import { hasLiveCharge } from './charges';

export type DepositRow = typeof schema.deposits.$inferSelect;

/** $10: card fees are roughly 3% plus a fixed part, which stays small on the smallest top-up. */
export const MIN_DEPOSIT_CENTS = 1_000n;
/** $2,500 per deposit: a ceiling the underwriting packet commits to. */
export const MAX_DEPOSIT_CENTS = 250_000n;

/** The payment processor (Whop in production, a fake in dev/test). */
export interface PaymentsProvider {
  readonly name: string;
  /**
   * Card money can be pulled back until the processor settles it: how long a credited payment stays
   * "clearing" (playable, not withdrawable) when the processor gives no settlement time. Unset: never.
   */
  readonly clearingMs?: number;
  /**
   * Start collecting `amount` for a deposit. `settled: true` means the money is already captured
   * (fake provider). Otherwise the app opens the processor's checkout (`checkoutUrl`, or the
   * checkout embedded in the web app for `checkoutId`) and a webhook settles the deposit later.
   * Called again for a deposit that is still unpaid, so a retry (same idempotency key) can pay the
   * same deposit; the processor must refuse to charge one deposit twice.
   */
  createPayment(p: { depositId: string; userId: string; amount: Cents; payer: Payer; client?: ClientKind }): Promise<{
    /** The processor's payment id when it is known now; otherwise the webhook supplies it. */
    providerRef: string | null;
    /** The processor's hosted checkout page. */
    checkoutUrl: string | null;
    /** The processor's checkout session, for a checkout embedded in the web app. */
    checkoutId?: string | null;
    settled: boolean;
  }>;
  /**
   * Give back a captured payment in full. Throws if it can't. Returns the processor's id for the
   * refund it sent, or null when the payment was already refunded and nothing was sent.
   */
  refundPayment?(providerRef: string, depositId: string): Promise<RefundOutcome | null>;
  /** Whether a captured payment still stands (not refunded). For telling whose refund a webhook reports. */
  paymentStanding?(providerRef: string, depositId: string): Promise<boolean>;
  /**
   * How much of this payment the processor shows given back, in cents (0: none of it). Null when
   * it shows a refund it can't size. Asked before a payment is credited: one refunded in full before
   * its credit landed (the webhook missed, ops refunded it, then the processor retried the old
   * "paid" event) must not be credited as well, and one refunded in part is credited the rest.
   */
  paymentRefundedCents?(providerRef: string): Promise<Cents | null>;
  /**
   * Every refund that went through on this payment, by the processor's own records, each with the
   * id its webhook and `reversals` report it under. Throws when it can't read them all.
   */
  paymentRefunds?(providerRef: string): Promise<PaymentRefund[]>;
  /**
   * The whole charge of this payment, in cents: the deposit's price plus any sales tax on top.
   * Refunds and disputes are amounts of it, not of the deposit (depositShareOfCharge). Null when
   * the processor doesn't say. A processor that adds nothing on top leaves this out.
   */
  paymentChargedCents?(providerRef: string): Promise<Cents | null>;
  /**
   * A wallet sheet in the app (Apple Pay): price the deposit with any sales tax for the payer's
   * address, so the sheet shows exactly what is charged.
   */
  quoteWallet?(p: { amount: Cents; payer: Payer }): Promise<{
    quoteId: string;
    totalCents: Cents;
    /** What the app's wallet sheet is opened for: the processor's account and environment. */
    sheet: { accountId: string; environment: 'production' | 'sandbox' };
  }>;
  /**
   * Charge the sheet's confirmation token at that quote. Like the checkout, the processor's webhook
   * then credits the deposit: this only starts the charge.
   */
  payWallet?(p: { depositId: string; /** Ours for this charge (charges.ts): the processor names it whenever it reports the payment. */ chargeId: string; userId: string; amount: Cents; payer: Payer; quoteId: string; confirmationToken: string }): Promise<{
    paymentId: string;
    /** The processor's word: paid, or still going (pending, processing), or needing a step from the player. */
    status: string;
    clientSecret: string | null;
    /** The processor's reason, when it answered that the charge was declined. */
    declineReason?: string | null;
  }>;
  /**
   * Every payment the processor took (paid, by its own records) since `since`, newest first. For
   * checking that each one was credited when its webhook may never have arrived.
   */
  paidPayments?(since: Date): Promise<PaidPayment[]>;
  /** One payment, when the processor says it collected it on our account; null when it didn't. Throws when it can't tell. */
  paidPayment?(paymentId: string): Promise<PaidPayment | null>;
  /**
   * Every refund that went through and every chargeback opened on our payments since `since`, by
   * the processor's own records. For checking that each one was taken back off its deposit when its
   * webhook may never have arrived (reversal-watch.ts). Throws when it can't read them all.
   */
  reversals?(since: Date): Promise<PaymentReversal[]>;
}

/** One refund the processor made on a payment. */
export interface PaymentRefund {
  /** The processor's id for the refund: what the deposit's reversal is keyed by. */
  id: string;
  /** How much came back (null: the processor didn't say). */
  amountCents: Cents | null;
}

/** A refund or a chargeback the processor made on one of our payments. */
export interface PaymentReversal {
  kind: 'refund' | 'dispute';
  /** The processor's id for the refund or dispute: what the webhook reverses the deposit under. */
  id: string;
  paymentId: string;
  /** How much came back (null: the processor didn't say; then all that's left of the deposit). */
  amountCents: Cents | null;
  createdAt: Date;
}

/** A payment the processor says it collected. */
export interface PaidPayment {
  paymentId: string;
  /** The deposit it was for (our id, carried in the payment's metadata), when it names one. */
  depositId: string | null;
  /** The wallet charge that made it (our id, likewise), when it was one. */
  chargeId?: string | null;
  /** What the deposit is credited: the price before any sales tax on top. */
  amountCents: Cents | null;
  currency: string;
  paidAt: Date;
  /** When the processor settles it (Whop's settlement_time_at), if it says. */
  settlesAt?: Date | null;
  /** Some or all of it has been given back. */
  refunded: boolean;
  /** How much of it has been given back (0: none). Null when the processor shows a refund it can't size. */
  refundedCents: Cents | null;
}

/** A refund or void sent to the processor. */
export interface RefundOutcome {
  kind: 'refund' | 'void';
  /** The processor's id for the refund or void itself. */
  refundId: string;
  /** What was refunded, when the processor says. */
  amountCents: Cents | null;
}

/** Which app is asking: decides where a hosted page sends the user back (the iOS app's URL scheme, or the web app). */
export type ClientKind = 'app' | 'web';

/** Who is paying, as the processor's fraud checks want it. */
export interface Payer {
  email: string | null;
  firstName: string | null;
  lastName: string | null;
  address: { line1: string; city: string; region: string; postalCode: string; country: string } | null;
  /** The device's public IP. */
  ip: string;
}

/** failureReason of a deposit captured after its account was deleted: never credited, refunded instead. */
export const ACCOUNT_DELETED_REASON = 'account deleted before the payment settled';

export interface DepositResult {
  deposit: DepositRow;
  /** Where the app sends the user to pay; null once there is nothing (left) to pay. */
  checkoutUrl: string | null;
  /** The checkout to embed (web); null once there is nothing (left) to pay. */
  checkoutId: string | null;
  balanceCents: Cents;
  replayed: boolean;
}

/**
 * Create (or replay) a deposit. The deposit row is created idempotently first;
 * the provider call happens outside the DB transaction, then the deposit is
 * settled onto the ledger if the provider captured it synchronously.
 */
export async function startDeposit(
  ctx: CoreContext,
  provider: PaymentsProvider,
  input: { userId: string; amountCents: Cents; idempotencyKey: string; geo: GeoContext; payer: Payer; client?: ClientKind },
): Promise<DepositResult> {
  if (input.amountCents < MIN_DEPOSIT_CENTS || input.amountCents > MAX_DEPOSIT_CENTS) {
    throw new DomainError('VALIDATION', 'Deposit must be between $10.00 and $2,500.00', {
      minCents: MIN_DEPOSIT_CENTS.toString(),
      maxCents: MAX_DEPOSIT_CENTS.toString(),
    });
  }
  await assertNotDemoAccount(ctx.db, input.userId);
  await assertRegionAllows(ctx, input.geo, { feature: 'deposits' });

  const { result, replayed } = await inTransaction(ctx.db, (tx) =>
    withIdempotency(
      tx,
      {
        principal: `user:${input.userId}`,
        scope: 'wallet.deposit',
        key: input.idempotencyKey,
        request: { amountCents: input.amountCents },
      },
      async () => {
        await assertNotDemoAccount(tx, input.userId);
        const [row] = await tx
          .insert(schema.deposits)
          .values({
            userId: input.userId,
            provider: provider.name,
            amountCents: input.amountCents,
            idempotencyKey: input.idempotencyKey,
            createdAt: ctx.now(),
            updatedAt: ctx.now(),
          })
          .returning({ id: schema.deposits.id });
        return { depositId: row!.id };
      },
    ),
  );

  let deposit = await getDeposit(ctx, result.depositId);
  let checkoutUrl: string | null = null;
  let checkoutId: string | null = null;
  // providerRef is set once the processor has taken the money (or authorized it); until then the
  // deposit is unpaid and each retry gets a fresh checkout link for it. Not while a wallet charge may
  // have paid it: no checkout, which the apps read as "wait for the credit".
  if (deposit.status === 'pending' && !deposit.providerRef && deposit.provider === provider.name && !(await hasLiveCharge(ctx.db, deposit.id))) {
    // The last look before real money is asked for: a retry of a deposit begun before the account
    // became a demo account is refused here.
    await assertNotDemoAccount(ctx.db, input.userId);
    const payment = await provider.createPayment({
      depositId: deposit.id,
      userId: input.userId,
      amount: deposit.amountCents,
      payer: input.payer,
      client: input.client ?? 'app',
    });
    checkoutUrl = payment.checkoutUrl;
    checkoutId = payment.checkoutId ?? null;
    if (payment.providerRef) {
      await ctx.db
        .update(schema.deposits)
        .set({ providerRef: payment.providerRef, updatedAt: ctx.now() })
        .where(and(eq(schema.deposits.id, deposit.id), isNull(schema.deposits.providerRef)));
    }
    if (payment.settled) await settleDeposit(ctx, deposit.id);
    deposit = await getDeposit(ctx, deposit.id);
  }
  return { deposit, checkoutUrl, checkoutId, balanceCents: await getUserCashBalance(ctx.db, input.userId), replayed };
}

async function getDeposit(ctx: CoreContext, id: string): Promise<DepositRow> {
  const [row] = await ctx.db.select().from(schema.deposits).where(eq(schema.deposits.id, id));
  if (!row) throw new DomainError('NOT_FOUND', 'Deposit not found');
  return row;
}

/**
 * Credit a captured deposit to the user's balance. Safe to call more than once (webhook retries).
 * `clearsAt`: until then the money can be played but not withdrawn (the processor can still pull it back).
 */
export async function settleDeposit(ctx: CoreContext, depositId: string, opts: { clearsAt?: Date | null } = {}): Promise<DepositRow> {
  return inTransaction(ctx.db, (tx) => settleDepositTx(tx, ctx.now(), depositId, opts));
}

/** settleDeposit inside a transaction the caller owns (reversals.ts credits and takes back in one). */
export async function settleDepositTx(tx: Tx, now: Date, depositId: string, opts: { clearsAt?: Date | null } = {}): Promise<DepositRow> {
  const [peek] = await tx.select({ userId: schema.deposits.userId }).from(schema.deposits).where(eq(schema.deposits.id, depositId));
  if (!peek) throw new DomainError('NOT_FOUND', 'Deposit not found');
  await lockUserCash(tx, peek.userId);
  const [dep] = await tx.select().from(schema.deposits).where(eq(schema.deposits.id, depositId)).for('update');
  if (!dep) throw new DomainError('NOT_FOUND', 'Deposit not found');
  if (dep.status === 'succeeded') return dep;
  if (dep.status === 'failed') throw new DomainError('INVALID_STATE', 'Deposit already failed');
  // Money that lands after the account was deleted would be credited to nobody. Close the
  // deposit uncredited; the caller refunds it.
  const [owner] = await tx.select({ deletedAt: schema.users.deletedAt }).from(schema.users).where(eq(schema.users.id, dep.userId));
  if (owner?.deletedAt) {
    const [closed] = await tx
      .update(schema.deposits)
      .set({ status: 'failed', failureReason: ACCOUNT_DELETED_REASON, updatedAt: now })
      .where(eq(schema.deposits.id, dep.id))
      .returning();
    return closed!;
  }
  const posted = await postDepositSettled(tx, { depositId: dep.id, userId: dep.userId, amount: dep.amountCents, provider: dep.provider });
  // Deposited money has to be played before it can be withdrawn (see users.unplayedDepositCents).
  await tx
    .update(schema.users)
    .set({ unplayedDepositCents: sql`${schema.users.unplayedDepositCents} + ${dep.amountCents}` })
    .where(eq(schema.users.id, dep.userId));
  const [updated] = await tx
    .update(schema.deposits)
    .set({ status: 'succeeded', ledgerTransactionId: posted.transactionId, clearsAt: opts.clearsAt ?? null, updatedAt: now })
    .where(eq(schema.deposits.id, dep.id))
    .returning();
  return updated!;
}

/**
 * Ops (deposit:credit): a deposit closed uncredited (it expired, a try failed) whose payment, it
 * turns out, stands at the processor: open it again so that payment can be credited. Never one
 * closed because the account was deleted, and never one holding another payment.
 */
export async function reopenDeposit(ctx: CoreContext, actor: Actor, depositId: string, paymentId: string, reason: string): Promise<void> {
  await inTransaction(ctx.db, async (tx) => {
    const [dep] = await tx.select().from(schema.deposits).where(eq(schema.deposits.id, depositId)).for('update');
    if (!dep) throw new DomainError('NOT_FOUND', 'Deposit not found');
    if (dep.status !== 'failed') throw new DomainError('INVALID_STATE', `Deposit is ${dep.status}, not closed`);
    if (dep.failureReason === ACCOUNT_DELETED_REASON) throw new DomainError('INVALID_STATE', 'The account was deleted: refund the payment instead');
    if (dep.providerRef && dep.providerRef !== paymentId) throw new DomainError('INVALID_STATE', `Deposit belongs to payment ${dep.providerRef}`);
    await tx.update(schema.deposits).set({ status: 'pending', failureReason: null, updatedAt: ctx.now() }).where(eq(schema.deposits.id, dep.id));
    await writeAudit(tx, { actor, action: 'deposit.reopened', entityType: 'deposit', entityId: dep.id, reason, before: { status: dep.status, failureReason: dep.failureReason }, after: { status: 'pending', paymentId } });
  });
}

/** Mark a deposit failed (processor declined). No ledger movement. */
export async function failDeposit(ctx: CoreContext, depositId: string, reason: string): Promise<void> {
  await ctx.db
    .update(schema.deposits)
    .set({ status: 'failed', failureReason: reason, updatedAt: ctx.now() })
    .where(and(eq(schema.deposits.id, depositId), eq(schema.deposits.status, 'pending')));
}

/**
 * A charge the processor declined: kept in `payment_declines` with its raw reason, and written on
 * the deposit while it is still unpaid (decline-watch reads it there). The deposit stays open, so
 * the player can pay another way. No ledger movement.
 *
 * `attempt` names the declined charge (the processor's payment id when there is one): the same
 * charge reported again (a webhook retried, or the webhook after the charge's own answer) is
 * recorded once. Returns whether this call recorded it.
 */
export async function recordPaymentDecline(
  ctx: CoreContext,
  p: { depositId: string; provider: string; attempt: string; reason: string | null },
): Promise<boolean> {
  const detailed = !!p.reason;
  const reason = (p.reason || 'declined').slice(0, 500);
  return inTransaction(ctx.db, async (tx) => {
    const [dep] = await tx.select({ id: schema.deposits.id, userId: schema.deposits.userId }).from(schema.deposits).where(eq(schema.deposits.id, p.depositId));
    if (!dep) return false;
    const stillOpen = eq(schema.deposits.status, 'pending');
    const { result: first, replayed } = await withIdempotency(
      tx,
      { principal: 'system', scope: 'deposit.decline', key: createHash('sha256').update(`${dep.id}:${p.attempt}`).digest('hex'), request: {} },
      async () => {
        const [row] = await tx
          .insert(schema.paymentDeclines)
          .values({ userId: dep.userId, depositId: dep.id, provider: p.provider, reason, createdAt: ctx.now() })
          .returning({ id: schema.paymentDeclines.id });
        // Only the first report of a charge writes the deposit: one that arrives again later must
        // not replace a newer charge's reason, or make an old decline look recent to decline-watch.
        await tx.update(schema.deposits).set({ failureReason: reason, updatedAt: ctx.now() }).where(and(eq(schema.deposits.id, dep.id), stillOpen));
        return { declineId: row!.id, detailed };
      },
    );
    if (replayed && detailed && !first.detailed) {
      // The first report carried no reason (a bare status); this one has the processor's words.
      await tx.update(schema.paymentDeclines).set({ reason }).where(eq(schema.paymentDeclines.id, first.declineId));
      await tx
        .update(schema.deposits)
        .set({ failureReason: reason })
        .where(and(eq(schema.deposits.id, dep.id), stillOpen, eq(schema.deposits.failureReason, 'declined')));
    }
    return !replayed;
  });
}
