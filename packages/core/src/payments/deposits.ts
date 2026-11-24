import { randomInt } from 'node:crypto';
import { and, eq, gt, gte, isNull, lt, sql } from 'drizzle-orm';
import { schema } from '@rip/db';
import { assertRegionAllows, type GeoContext } from '../compliance/regions';
import { inTransaction, type CoreContext } from '../context';
import { DomainError } from '../errors';
import { withIdempotency } from '../idempotency';
import { getUserCashBalance, lockUserCash } from '../ledger/ledger';
import { postDepositSettled } from '../ledger/operations';
import type { Cents } from '../money';
import type { Tx } from '@rip/db';

export type DepositRow = typeof schema.deposits.$inferSelect;

/** $10: card fees are roughly 3% plus a fixed part, which stays small on the smallest top-up. */
export const MIN_DEPOSIT_CENTS = 1_000n;
/** $2,500 per deposit: a ceiling the underwriting packet commits to. */
export const MAX_DEPOSIT_CENTS = 250_000n;

/** How long the deposit screen tells a player to send USDC within. */
export const USDC_SEND_WINDOW_MS = 30 * 60_000;
/**
 * How long a USDC deposit stays open: a transfer arriving this late still matches it, and its
 * exact amount is never handed to another deposit within this window (whatever became of it).
 */
export const USDC_MATCH_WINDOW_MS = 72 * 3_600_000;

/** What a player needs to send USDC for a deposit. Public values only. */
export interface UsdcInstructions {
  network: 'solana';
  token: 'USDC';
  mint: string;
  /** Where to send it (Wildcard's Altitude account). */
  address: string;
  /** The exact amount to send, as typed: "50.07". */
  amount: string;
  amountCents: Cents;
  /** Send by this time (the screen's countdown). */
  expiresAt: Date;
}

/** A card processor (NMI or Coinflow in production, a fake in dev/test), or USDC on Solana. */
export interface PaymentsProvider {
  readonly name: string;
  /**
   * Payments carry no reference back to the deposit (USDC sent from Cash App), so each open deposit
   * asks for its own exact amount: the requested amount rounded up to a dollar plus 1 to 99 cents.
   */
  readonly uniqueAmounts?: boolean;
  /** For alerts when a payment must be given back and the provider can't do it itself. */
  readonly manualRefundHint?: string;
  /**
   * Start collecting `amount` for a deposit. `settled: true` means the money is already captured
   * (fake provider). Otherwise the app either opens `checkoutUrl` (a hosted checkout, settled later
   * by a webhook) or shows `cardForm` (the processor's card fields in our page, which return a
   * single-use token the app sends back for `chargeToken`). Called again for a deposit that is
   * still unpaid, so a retry (same idempotency key) can pay the same deposit; the processor must
   * refuse to charge one deposit twice.
   */
  createPayment(p: { depositId: string; userId: string; amount: Cents; payer: Payer; client?: ClientKind }): Promise<{
    /** The processor's payment id when it is known now; otherwise the webhook supplies it. */
    providerRef: string | null;
    checkoutUrl: string | null;
    /** Card fields to embed (processors that tokenize in the page, e.g. NMI's Collect.js). */
    cardForm?: CardForm | null;
    /** Where and how much to send (USDC). */
    usdc?: UsdcInstructions | null;
    settled: boolean;
  }>;
  /**
   * Charge the single-use token the card form produced, for this deposit. Must not charge a deposit
   * that the processor already holds a successful payment for (it returns that payment instead).
   */
  chargeToken?(p: { depositId: string; userId: string; amount: Cents; token: string; payer: Payer }): Promise<TokenCharge>;
  /**
   * Give back a captured payment in full. Throws if it can't. Returns the processor's id for the
   * refund (or void) it sent, or null when the payment was already refunded and nothing was sent.
   */
  refundPayment?(providerRef: string, depositId: string): Promise<RefundOutcome | null>;
  /** Whether a captured payment still stands (not refunded or voided). For telling whose refund a webhook reports. */
  paymentStanding?(providerRef: string, depositId: string): Promise<boolean>;
}

/** A refund or void sent to the processor. */
export interface RefundOutcome {
  kind: 'refund' | 'void';
  /** The processor's id for the refund or void itself. */
  refundId: string;
  /** What was refunded, when the processor says. */
  amountCents: Cents | null;
}

/** What the client needs to show a processor's card fields. Public values only. */
export interface CardForm {
  provider: string;
  /** The processor's public tokenization key (safe in the browser). */
  tokenizationKey: string;
  /** The processor's script that renders the card fields. */
  scriptUrl: string;
}

export type TokenCharge =
  | { approved: true; paymentId: string; amountCents: Cents }
  | { approved: false; reason: string; paymentId: string | null };

/** Which app is asking: decides where a hosted page sends the user back (the iOS app's URL scheme, or the web app). */
export type ClientKind = 'app' | 'web';

/** Who is paying, as the processor's fraud checks want it. */
export interface Payer {
  email: string | null;
  firstName: string | null;
  lastName: string | null;
  address: { line1: string; city: string; region: string; postalCode: string; country: string } | null;
  /** The ZIP typed beside the card fields; wins over `address.postalCode` when given. */
  billingZip?: string | null;
  /** The device's public IP (hosted checkout links only open from the address they were made for). */
  ip: string;
}

/** failureReason of a deposit captured after its account was deleted: never credited, refunded instead. */
export const ACCOUNT_DELETED_REASON = 'account deleted before the payment settled';

export interface DepositResult {
  deposit: DepositRow;
  /** Where the app sends the user to pay; null once there is nothing (left) to pay. */
  checkoutUrl: string | null;
  /** Card fields to show instead of a hosted checkout; null once there is nothing (left) to pay. */
  cardForm: CardForm | null;
  /** What to send, for a USDC deposit still waiting for its transfer. */
  usdc: UsdcInstructions | null;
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
        const unique = provider.uniqueAmounts === true;
        if (unique) {
          const [open] = await tx
            .select({ n: sql<number>`count(*)` })
            .from(schema.deposits)
            .where(and(eq(schema.deposits.userId, input.userId), eq(schema.deposits.provider, provider.name), eq(schema.deposits.status, 'pending'), isNull(schema.deposits.providerRef)));
          if ((open?.n ?? 0) >= MAX_OPEN_USDC_DEPOSITS) {
            throw new DomainError('RATE_LIMITED', 'You have USDC deposits waiting for a transfer. Send one of those, or try again later.');
          }
        }
        const amountCents = unique ? await allocateUniqueAmount(tx, input.amountCents, ctx.now()) : input.amountCents;
        const [row] = await tx
          .insert(schema.deposits)
          .values({
            userId: input.userId,
            provider: provider.name,
            amountCents,
            idempotencyKey: input.idempotencyKey,
            expiresAt: unique ? new Date(ctx.now().getTime() + USDC_SEND_WINDOW_MS) : null,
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
  let cardForm: CardForm | null = null;
  let usdc: UsdcInstructions | null = null;
  // providerRef is set once the processor has taken the money (or authorized it); until then the
  // deposit is unpaid and each retry gets a fresh checkout link for it.
  if (deposit.status === 'pending' && !deposit.providerRef && deposit.provider === provider.name) {
    const payment = await provider.createPayment({
      depositId: deposit.id,
      userId: input.userId,
      amount: deposit.amountCents,
      payer: input.payer,
      client: input.client ?? 'app',
    });
    checkoutUrl = payment.checkoutUrl;
    cardForm = payment.cardForm ?? null;
    usdc = payment.usdc ?? null;
    if (payment.providerRef) {
      await ctx.db
        .update(schema.deposits)
        .set({ providerRef: payment.providerRef, updatedAt: ctx.now() })
        .where(and(eq(schema.deposits.id, deposit.id), isNull(schema.deposits.providerRef)));
    }
    if (payment.settled) await settleDeposit(ctx, deposit.id);
    deposit = await getDeposit(ctx, deposit.id);
  }
  return { deposit, checkoutUrl, cardForm, usdc, balanceCents: await getUserCashBalance(ctx.db, input.userId), replayed };
}

/** Open USDC deposits one player can have at once (each reserves an amount; this is not a limit on how much). */
export const MAX_OPEN_USDC_DEPOSITS = 5;

/** Offsets 1 to 99 cents: a USDC deposit's amount never ends in .00, so a round transfer (ours) can never match one. */
const OFFSETS = Array.from({ length: 99 }, (_, i) => BigInt(i + 1));

/**
 * The exact amount a new USDC deposit asks for: at least `requested`, the dollar above it plus 1 to
 * 99 cents, and not used by any USDC deposit made within USDC_MATCH_WINDOW_MS (open, credited or
 * closed: a player who sends twice must never pay into someone else's deposit). Serialized by a
 * transaction lock, and the partial unique index on open USDC amounts backs it up.
 */
export async function allocateUniqueAmount(tx: Tx, requested: Cents, now: Date, random: () => number = () => randomInt(0, 2 ** 32) / 2 ** 32): Promise<Cents> {
  // No lock needed: transactions run one at a time (see @rip/db), so no two allocate at once.
  const since = new Date(now.getTime() - USDC_MATCH_WINDOW_MS);
  let base = ((requested + 99n) / 100n) * 100n;
  for (let i = 0; i < 100; i++, base += 100n) {
    const rows = await tx
      .select({ a: schema.deposits.amountCents })
      .from(schema.deposits)
      .where(
        and(
          eq(schema.deposits.provider, 'usdc'),
          gt(schema.deposits.amountCents, base),
          lt(schema.deposits.amountCents, base + 100n),
          // Open ones whatever their age (the expiry job may lag), and anything recent.
          sql`(${schema.deposits.status} = 'pending' OR ${schema.deposits.createdAt} >= ${since.getTime()})`,
        ),
      );
    const taken = new Set(rows.map((r) => r.a));
    const free = OFFSETS.map((o) => base + o).filter((a) => !taken.has(a));
    if (free.length > 0) return free[Math.min(free.length - 1, Math.floor(random() * free.length))]!;
  }
  throw new DomainError('RATE_LIMITED', 'Too many deposits are open right now. Try again in a few minutes.');
}

/** Open USDC deposits older than the match window: closed, so their amounts can be reused later. */
export async function expireUsdcDeposits(ctx: CoreContext, provider = 'usdc'): Promise<number> {
  const before = new Date(ctx.now().getTime() - USDC_MATCH_WINDOW_MS);
  const rows = await ctx.db
    .update(schema.deposits)
    .set({ status: 'failed', failureReason: 'expired: no matching USDC transfer arrived', updatedAt: ctx.now() })
    .where(
      and(
        eq(schema.deposits.provider, provider),
        eq(schema.deposits.status, 'pending'),
        isNull(schema.deposits.providerRef),
        lt(schema.deposits.createdAt, before),
      ),
    )
    .returning({ id: schema.deposits.id });
  return rows.length;
}

/** The open USDC deposits a transfer of `amountCents` at `at` could be paying for (should be 0 or 1). */
export async function usdcDepositsMatching(ctx: CoreContext, amountCents: Cents, at: Date, provider = 'usdc'): Promise<DepositRow[]> {
  // A deposit made after the transfer can't be what it paid for (allow 30 s of clock difference
  // between the chain's block time and ours); one made more than the window before doesn't count.
  const earliest = new Date(at.getTime() - USDC_MATCH_WINDOW_MS);
  const latest = new Date(at.getTime() + 30_000);
  return ctx.db
    .select()
    .from(schema.deposits)
    .where(
      and(
        eq(schema.deposits.provider, provider),
        eq(schema.deposits.status, 'pending'),
        isNull(schema.deposits.providerRef),
        eq(schema.deposits.amountCents, amountCents),
        gte(schema.deposits.createdAt, earliest),
        lt(schema.deposits.createdAt, latest),
      ),
    );
}

async function getDeposit(ctx: CoreContext, id: string): Promise<DepositRow> {
  const [row] = await ctx.db.select().from(schema.deposits).where(eq(schema.deposits.id, id));
  if (!row) throw new DomainError('NOT_FOUND', 'Deposit not found');
  return row;
}

/** Credit a captured deposit to the user's balance. Safe to call more than once (webhook retries). */
export async function settleDeposit(ctx: CoreContext, depositId: string): Promise<DepositRow> {
  return inTransaction(ctx.db, async (tx) => {
    const [peek] = await tx.select({ userId: schema.deposits.userId }).from(schema.deposits).where(eq(schema.deposits.id, depositId));
    if (!peek) throw new DomainError('NOT_FOUND', 'Deposit not found');
    await lockUserCash(tx, peek.userId);
    const [dep] = await tx.select().from(schema.deposits).where(eq(schema.deposits.id, depositId));
    if (!dep) throw new DomainError('NOT_FOUND', 'Deposit not found');
    if (dep.status === 'succeeded') return dep;
    if (dep.status === 'failed') throw new DomainError('INVALID_STATE', 'Deposit already failed');
    // Money that lands after the account was deleted would be credited to nobody. Close the
    // deposit uncredited; the caller refunds it.
    const [owner] = await tx.select({ deletedAt: schema.users.deletedAt }).from(schema.users).where(eq(schema.users.id, dep.userId));
    if (owner?.deletedAt) {
      const [closed] = await tx
        .update(schema.deposits)
        .set({ status: 'failed', failureReason: ACCOUNT_DELETED_REASON, updatedAt: ctx.now() })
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
      .set({ status: 'succeeded', ledgerTransactionId: posted.transactionId, updatedAt: ctx.now() })
      .where(eq(schema.deposits.id, dep.id))
      .returning();
    return updated!;
  });
}

/** Mark a deposit failed (processor declined). No ledger movement. */
export async function failDeposit(ctx: CoreContext, depositId: string, reason: string): Promise<void> {
  await ctx.db
    .update(schema.deposits)
    .set({ status: 'failed', failureReason: reason, updatedAt: ctx.now() })
    .where(and(eq(schema.deposits.id, depositId), eq(schema.deposits.status, 'pending')));
}
