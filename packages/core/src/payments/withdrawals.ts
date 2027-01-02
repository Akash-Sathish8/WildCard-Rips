/**
 * Cash withdrawals. The API gates them on WITHDRAWALS_ENABLED.
 *
 * Rules:
 *  - Deposited money has to be played first: withdrawable = balance - unplayed deposits.
 *  - ID verification (KYC) before the first withdrawal.
 *  - Paid out by hand by ops, who record a reference; a rejected request returns the money.
 *  - What the player owes us (a deposit charged back after it was spent: their receivable) comes
 *    out first. A withdrawal collects it from the balance, and only the rest can be withdrawn
 *    (Akash, 2026-12-13: yes, take it out of the next withdrawal).
 */
import { randomUUID } from 'node:crypto';
import { and, desc, eq, gt, inArray, sql } from 'drizzle-orm';
import { schema, type PayoutSend } from '@rip/db';
import { assertNoHold } from '../accounts/holds';
import { assertNotDemoAccount } from '../accounts/demo';
import { writeAudit } from '../audit';
import { assertRegionAllows, type GeoContext } from '../compliance/regions';
import { inTransaction, type Actor, type CoreContext, type DbOrTx, type Tx } from '../context';
import { DomainError } from '../errors';
import { idempotentResult, withIdempotency, type IdempotencyScope } from '../idempotency';
import { getUserCashBalance, getUserReceivable, lockUserCash, userReceivableAccountCode } from '../ledger/ledger';
import { postClosedAccountForfeit, postReceivableCollected, postWithdrawalPaid, postWithdrawalRequested, postWithdrawalReturned, postWithdrawalReversed } from '../ledger/operations';
import type { Cents } from '../money';

export const MIN_WITHDRAWAL_CENTS: Cents = 1_000n;

export type WithdrawalRow = typeof schema.withdrawals.$inferSelect;
export type KycStatus = (typeof schema.kycStatus.enumValues)[number];

export interface WithdrawalLimits {
  balanceCents: Cents;
  unplayedCents: Cents;
  withdrawableCents: Cents;
  /** Card deposits the processor hasn't settled yet (capped at the balance): playable, not withdrawable. */
  clearingCents: Cents;
  /** When the last of them clears (null when nothing is clearing). */
  clearsAt: Date | null;
  kycStatus: KycStatus;
}

/** What can go out of `balance` while `heldBack` of it can't (unplayed deposits, or deposits still clearing). */
export function withdrawableFrom(balance: Cents, heldBack: Cents): Cents {
  const w = balance - heldBack;
  return w > 0n ? w : 0n;
}

/** clearingOf's query. Its lookup of each deposit's reversals and restores is on ledger_transactions_deposit_reversal_idx: keep the two in step. */
export function clearingQuery(db: DbOrTx, userId: string, now: Date) {
  // What is still credited of each: the deposit less what refunds and disputes took back (and restores gave back).
  const credited = sql`GREATEST(${schema.deposits.amountCents} - COALESCE((
    SELECT SUM(CASE WHEN t.kind = 'deposit_reversed' THEN (t.metadata->>'fromCashCents')::bigint + (t.metadata->>'owedCents')::bigint ELSE -(t.metadata->>'amountCents')::bigint END)
    FROM ledger_transactions t WHERE t.kind IN ('deposit_reversed', 'deposit_restored') AND t.metadata->>'depositId' = ${schema.deposits.id}::text), 0), 0)`;
  return db
    .select({ cents: sql<string>`COALESCE(SUM(${credited}), 0)::text`, until: sql<Date | null>`MAX(${schema.deposits.clearsAt}) FILTER (WHERE ${credited} > 0)` })
    .from(schema.deposits)
    .where(and(eq(schema.deposits.userId, userId), eq(schema.deposits.status, 'succeeded'), gt(schema.deposits.clearsAt, now)));
}

/**
 * Card deposits still clearing: the processor can pull that money back until it settles, so it can
 * be played but not withdrawn. A refund or dispute meanwhile reverses the deposit and holds the account anyway.
 */
export async function clearingOf(db: DbOrTx, userId: string, now: Date): Promise<{ cents: Cents; until: Date | null }> {
  const [row] = await clearingQuery(db, userId, now);
  const cents = BigInt(row?.cents ?? '0');
  return { cents, until: cents > 0n && row?.until ? new Date(row.until) : null };
}

/**
 * Held back from a withdrawal: unplayed deposit money and money still clearing overlap (a fresh
 * deposit is both), so the larger of the two, not their sum.
 */
const heldBackOf = (unplayed: Cents, clearing: Cents): Cents => (unplayed > clearing ? unplayed : clearing);

/**
 * What of `balance` can be withdrawn now, and what once card money still clearing has cleared, by
 * the same rules as a withdrawal (money owed comes off first). Account deletion asks: it must never
 * say "withdraw first" for money a withdrawal would refuse.
 */
export async function withdrawableNowAndLater(
  db: DbOrTx,
  userId: string,
  balance: Cents,
  unplayed: Cents,
  now: Date,
): Promise<{ now: Cents; later: Cents; clearsAt: Date | null; owed: Cents }> {
  const owed = await getUserReceivable(db, userId);
  const clearing = await clearingOf(db, userId, now);
  const free = balance - (owed < balance ? owed : balance);
  return { owed, now: withdrawableFrom(free, heldBackOf(unplayed, clearing.cents)), later: withdrawableFrom(free, unplayed), clearsAt: clearing.until };
}

export async function withdrawalLimits(db: DbOrTx, userId: string, now: Date): Promise<WithdrawalLimits> {
  const [u] = await db
    .select({ unplayed: schema.users.unplayedDepositCents, kyc: schema.users.kycStatus })
    .from(schema.users)
    .where(eq(schema.users.id, userId));
  if (!u) throw new DomainError('NOT_FOUND', 'User not found');
  const balance = await getUserCashBalance(db, userId);
  const owed = await getUserReceivable(db, userId);
  const clearing = await clearingOf(db, userId, now);
  const unplayed = u.unplayed > balance ? balance : u.unplayed;
  return {
    balanceCents: balance,
    unplayedCents: unplayed,
    withdrawableCents: withdrawableFrom(balance - (owed < balance ? owed : balance), heldBackOf(u.unplayed, clearing.cents)),
    clearingCents: clearing.cents > balance ? balance : clearing.cents,
    clearsAt: clearing.until,
    kycStatus: u.kyc,
  };
}

export interface RequestWithdrawalInput {
  userId: string;
  amountCents: Cents;
  idempotencyKey: string;
  geo: GeoContext;
  /**
   * Where it goes, fixed now: changing the saved bank later doesn't move this withdrawal. `whop_bank`
   * is the player's bank saved at Whop (its payout method id); `bank` is paid by hand. Default: bank.
   */
  payout?:
    | {
        method: 'whop_bank';
        payoutMethodId: string;
        label?: string;
        /** The page can ask the player about the name if the bank can't confirm it. */
        asksName?: boolean;
        /** The refused withdrawal whose question they answered "yes, it's my name". Counts once, for that bank and amount. */
        confirmsName?: string;
      }
    /** A method on the player's own Whop sub-account (`source`): the money moves there, then out (apps/api/src/payouts.ts). */
    | { method: 'whop_own'; payoutMethodId: string; source: string; label: string }
    | { method: 'bank' };
}

type AskedWithdrawal = Pick<RequestWithdrawalInput, 'userId' | 'amountCents' | 'idempotencyKey'>;
const withdrawalKey = (input: AskedWithdrawal): IdempotencyScope => ({
  principal: `user:${input.userId}`,
  scope: 'wallet.withdraw',
  key: input.idempotencyKey,
  // Not the name's answer: one key is one withdrawal, so a retry without it gets the first answer, never a second payout.
  request: { amountCents: input.amountCents },
});

/**
 * The withdrawal this player already made with this key, as it is now, or null. Ask before anything
 * that can change between a request and its repeat (the bank, a hold, the balance): a repeat gets what
 * the first one made, whatever changed since. The same key for another amount is refused.
 *
 * `refusal`: about to refuse the request with this. Waits for one with the same key that is still being
 * made, so a refusal always means none was.
 */
export async function earlierWithdrawal(ctx: CoreContext, input: AskedWithdrawal, refusal?: DomainError): Promise<WithdrawalRow | null> {
  const key = withdrawalKey(input);
  const made = refusal
    ? await inTransaction(ctx.db, (tx) =>
        withIdempotency<{ id: string }>(tx, key, () => Promise.reject(refusal)),
      ).catch((err: unknown) => {
        if (err === refusal) return null;
        throw err;
      })
    : await idempotentResult<{ id: string }>(ctx.db, key);
  if (!made) return null;
  const [withdrawal] = await ctx.db.select().from(schema.withdrawals).where(eq(schema.withdrawals.id, made.result.id));
  if (!withdrawal) throw new Error(`withdrawal ${made.result.id} vanished`);
  return withdrawal;
}

export async function requestWithdrawal(ctx: CoreContext, input: RequestWithdrawalInput): Promise<{ withdrawal: WithdrawalRow; replayed: boolean }> {
  if (input.amountCents < MIN_WITHDRAWAL_CENTS) {
    throw new DomainError('VALIDATION', 'The minimum withdrawal is $10', { minCents: MIN_WITHDRAWAL_CENTS.toString() });
  }
  await assertNotDemoAccount(ctx.db, input.userId);
  await assertRegionAllows(ctx, input.geo, { feature: 'withdrawals' });

  const { result, replayed } = await inTransaction(ctx.db, (tx) =>
    withIdempotency(
      tx,
      withdrawalKey(input),
      async () => {
        const cash = await lockUserCash(tx, input.userId);
        // Again under the lock: demo funding takes this lock, so an account flagged and funded
        // while this request waited is refused too.
        await assertNotDemoAccount(tx, input.userId);
        // One at a time to the player's own account: the sub-account's balance is one pool, and each
        // withdrawal's money must be told apart in it. Checked under the lock above, so two sent at once
        // can't both pass (the route's earlier check only spares the Whop quote).
        if (input.payout?.method === 'whop_own') {
          const [open] = await tx
            .select({ id: schema.withdrawals.id })
            .from(schema.withdrawals)
            .where(and(eq(schema.withdrawals.userId, input.userId), eq(schema.withdrawals.status, 'requested'), eq(schema.withdrawals.payoutMethod, 'whop_own')))
            .limit(1);
          if (open) throw new DomainError('INVALID_STATE', 'Your last withdrawal is still going out. Try again later.');
        }
        const [u] = await tx
          .select({
            unplayed: schema.users.unplayedDepositCents,
            kyc: schema.users.kycStatus,
            deletedAt: schema.users.deletedAt,
            bank: schema.users.payoutProviderAccountId,
            ownId: schema.users.payoutOwnMethodId,
            ownKind: schema.users.payoutOwnKind,
            source: schema.users.whopAccountId,
          })
          .from(schema.users)
          .where(eq(schema.users.id, input.userId))
          // Whatever changes where withdrawals go waits for this one, or this one sees the change. Always after the cash row.
          .for('share');
        if (!u || u.deletedAt) throw new DomainError('NOT_FOUND', 'User not found');
        await assertNoHold(tx, input.userId, 'self');
        if (u.kyc !== 'verified') throw new DomainError('KYC_REQUIRED', 'Verify your ID before your first withdrawal', { kycStatus: u.kyc });
        // The bank was read before the lock: it may have been replaced or removed since. Nothing stored at all
        // is a provider that keeps its banks itself: a stored one is only ever replaced or marked, never cleared.
        if ((input.payout?.method === 'whop_bank' || input.payout?.method === 'whop_own') && (u.bank ?? u.ownId)) {
          // As the API reads it (dbPayoutMethodStore): a linked one first, on older rows with both; never Venmo.
          const linked = u.ownId && u.source && u.ownKind !== 'venmo' ? u.ownId : null;
          const now = linked ?? (u.bank?.startsWith('potk_') ? u.bank.split('|')[0]! : null);
          if (!now) throw new DomainError('PAYOUT_ACCOUNT_REQUIRED', 'Add your bank account first');
          if (now !== input.payout.payoutMethodId) throw new DomainError('INVALID_STATE', 'Your bank changed. Check it and try again.', { bankChanged: true });
        }
        // What they owe us comes out first (locked: the cash row above serializes this user).
        const owedRows = await tx.execute<{ balance: string }>(sql`SELECT balance::text AS balance FROM ledger_accounts WHERE code = ${userReceivableAccountCode(input.userId)} FOR UPDATE`);
        const owed = BigInt(owedRows[0]?.balance ?? '0');
        const collect = owed > 0n ? (owed < cash.available ? owed : cash.available) : 0n;
        const clearing = await clearingOf(tx, input.userId, ctx.now());
        const withdrawable = withdrawableFrom(cash.available - collect, heldBackOf(u.unplayed, clearing.cents));
        if (input.amountCents > withdrawable) {
          throw new DomainError('INSUFFICIENT_FUNDS', 'That is more than you can withdraw right now', {
            availableCents: withdrawable.toString(),
            priceCents: input.amountCents.toString(),
            unplayedCents: (u.unplayed > cash.available ? cash.available : u.unplayed).toString(),
            ...(clearing.cents > 0n ? { clearingCents: (clearing.cents > cash.available ? cash.available : clearing.cents).toString(), clearsAt: clearing.until?.toISOString() ?? null } : {}),
            ...(owed > 0n ? { owedCents: owed.toString() } : {}),
          });
        }
        if (collect > 0n) {
          await postReceivableCollected(tx, { userId: input.userId, amount: collect, seq: randomUUID() });
          await writeAudit(tx, {
            actor: { type: 'user', userId: input.userId },
            action: 'receivable.collected',
            entityType: 'user',
            entityId: input.userId,
            reason: 'collected before a withdrawal',
            after: { amountCents: collect, owedBeforeCents: owed },
          });
        }
        // Used up in this transaction, under the lock above. An answer to anything else isn't one: the bank is asked again.
        let nameCheck: 'ask' | 'confirmed' | null = null;
        if (input.payout?.method === 'whop_bank') {
          const { confirmsName, payoutMethodId } = input.payout;
          const w = schema.withdrawals;
          const answered = confirmsName
            ? await tx
                .update(w)
                .set({ payoutNameCheck: 'answered' })
                .where(and(eq(w.id, confirmsName), eq(w.userId, input.userId), eq(w.status, 'rejected'), eq(w.payoutNameCheck, 'unconfirmed'), eq(w.payoutAddress, payoutMethodId), eq(w.amountCents, input.amountCents)))
                .returning({ id: w.id })
            : [];
          nameCheck = answered.length ? 'confirmed' : input.payout.asksName || confirmsName ? 'ask' : null;
        }
        const [row] = await tx
          .insert(schema.withdrawals)
          .values({
            userId: input.userId,
            amountCents: input.amountCents,
            idempotencyKey: input.idempotencyKey,
            payoutMethod: input.payout?.method ?? 'bank',
            payoutAddress: input.payout?.method === 'whop_bank' || input.payout?.method === 'whop_own' ? input.payout.payoutMethodId : null,
            payoutLabel: input.payout?.method === 'whop_bank' || input.payout?.method === 'whop_own' ? (input.payout.label ?? null) : null,
            payoutSource: input.payout?.method === 'whop_own' ? input.payout.source : null,
            payoutSpeed: 'standard',
            payoutNameCheck: nameCheck,
            createdAt: ctx.now(),
          })
          .returning();
        const posted = await postWithdrawalRequested(tx, { withdrawalId: row!.id, userId: input.userId, amount: input.amountCents });
        const [updated] = await tx
          .update(schema.withdrawals)
          .set({ requestTransactionId: posted.transactionId })
          .where(eq(schema.withdrawals.id, row!.id))
          .returning();
        await writeAudit(tx, {
          actor: { type: 'user', userId: input.userId },
          action: 'withdrawal.requested',
          entityType: 'withdrawal',
          entityId: row!.id,
          after: { amountCents: input.amountCents, ...(nameCheck === 'confirmed' ? { nameConfirmed: true } : {}) },
        });
        // Stored as JSON for replays: keep it to the id and re-read the row below.
        return { id: updated!.id };
      },
    ),
  );
  const [withdrawal] = await ctx.db.select().from(schema.withdrawals).where(eq(schema.withdrawals.id, result.id));
  if (!withdrawal) throw new Error(`withdrawal ${result.id} vanished`);
  if (!replayed) {
    void Promise.resolve(
      ctx.alerts.send({
        severity: 'warning',
        code: 'WITHDRAWAL_REQUESTED',
        message: `Withdrawal ${withdrawal.id} for $${(Number(withdrawal.amountCents) / 100).toFixed(2)}`,
        data: { withdrawalId: withdrawal.id, userId: input.userId },
      }),
    ).catch(() => {});
  }
  return { withdrawal, replayed };
}

/** The player's latest withdrawals, newest first. */
export async function listWithdrawals(db: DbOrTx, userId: string, limit = 20): Promise<WithdrawalRow[]> {
  return db.select().from(schema.withdrawals).where(eq(schema.withdrawals.userId, userId)).orderBy(desc(schema.withdrawals.createdAt)).limit(limit);
}

/** These withdrawals of the player's, newest first. */
export async function withdrawalsById(db: DbOrTx, userId: string, ids: string[]): Promise<WithdrawalRow[]> {
  if (ids.length === 0) return [];
  return db
    .select()
    .from(schema.withdrawals)
    .where(and(eq(schema.withdrawals.userId, userId), inArray(schema.withdrawals.id, ids)))
    .orderBy(desc(schema.withdrawals.createdAt));
}

async function lockRequested(tx: Tx, id: string): Promise<WithdrawalRow> {
  const [peek] = await tx.select({ userId: schema.withdrawals.userId }).from(schema.withdrawals).where(eq(schema.withdrawals.id, id));
  if (!peek) throw new DomainError('NOT_FOUND', 'Withdrawal not found');
  await lockUserCash(tx, peek.userId);
  const [row] = await tx.select().from(schema.withdrawals).where(eq(schema.withdrawals.id, id)).for('update');
  return row!;
}

/** A send whose outcome isn't known, or null. */
export const openSend = (send: PayoutSend | null | undefined): PayoutSend | null => (send && !send.resolvedAt ? send : null);

/** The send, its outcome known: its key and times stay, its body (a quote, a payout method) goes. */
export const resolveSend = (send: PayoutSend | null, now: Date): PayoutSend | null => (openSend(send) ? { ...send!, body: null, resolvedAt: now.toISOString() } : send);

/**
 * Tried by a version that didn't save its sends: whether it paid isn't on record. Told by what such a
 * try leaves: a claim it never let go of, or a transfer into the sub-account.
 */
export const triedUnsaved = (row: Pick<WithdrawalRow, 'status' | 'payoutSend' | 'payoutClaimedUntil' | 'payoutTransferId'>): boolean =>
  row.status === 'requested' && !row.payoutSend && !!(row.payoutClaimedUntil || row.payoutTransferId);

/**
 * The last lock on a refund or a payment by hand: refused while the provider may have, or has, a
 * payout for this withdrawal. `bounced`: the payout the provider says came back, so it counts for none.
 */
function assertNoPayoutOpen(row: WithdrawalRow, bounced: string | undefined): void {
  if (openSend(row.payoutSend) || openSend(row.payoutTransferSend) || triedUnsaved(row)) {
    throw new DomainError('INVALID_STATE', "Money for this withdrawal was sent and it isn't known whether it went out: it waits until that is known (ops wd:unresolved)");
  }
  if (row.reference && row.reference !== bounced) {
    throw new DomainError('INVALID_STATE', `Payout ${row.reference} is on record for this withdrawal; the next try settles it`);
  }
  assertNotInSubAccount(row);
}

function assertNotInSubAccount(row: WithdrawalRow): void {
  if (row.payoutMethod === 'whop_own' && row.payoutTransferId && !row.payoutReturnTransferId) {
    throw new DomainError('INVALID_STATE', `The money (transfer ${row.payoutTransferId}) is in the player's own account at the provider: bring it back first`);
  }
}

/** Throws when the withdrawal, locked, isn't as the caller knew it: nothing is changed then. */
interface WithCheck {
  check?: (row: WithdrawalRow) => void;
}

/**
 * The payout went out: recorded by the sender once the provider accepted it, or by ops for a
 * transfer made by hand.
 *
 * `afterSend`: the provider has already taken the payout, so it is recorded whatever happened to
 * the account in the meantime. A hold that lands between the sender's own check and this record (a
 * chargeback, ops user:hold) must not leave money that already left us looking unpaid: the
 * withdrawal would sit "requested", never retried (held), and rejecting it would pay the player twice.
 *
 * By hand (no `afterSend`): refused while the account is held, and while the automatic sender has
 * the withdrawal claimed (it may be paying it right now; recording a second, manual payment on top
 * would pay twice).
 */
export async function markWithdrawalPaid(ctx: CoreContext, actor: Actor, id: string, reference: string, opts: { afterSend?: boolean; bounced?: string; /** In the same transaction, before anything is written: a throw records nothing. */ also?: (tx: Tx) => Promise<void> } & WithCheck = {}): Promise<WithdrawalRow> {
  return inTransaction(ctx.db, async (tx) => {
    const row = await lockRequested(tx, id);
    if (row.status === 'paid') return row;
    opts.check?.(row);
    if (row.status !== 'requested') throw new DomainError('INVALID_STATE', `Withdrawal is ${row.status}`);
    if (!opts.afterSend) {
      await assertNoHold(tx, row.userId, 'ops');
      if (row.payoutClaimedUntil && row.payoutClaimedUntil.getTime() > ctx.now().getTime()) {
        throw new DomainError('INVALID_STATE', 'A payout for this withdrawal is being sent right now; try again later');
      }
      if (row.payoutReturnTransferId) throw new DomainError('INVALID_STATE', `The money (transfer ${row.payoutReturnTransferId}) is back from the player's own account at the provider: reject the withdrawal, which returns it to them`);
      assertNoPayoutOpen(row, opts.bounced);
    } else if (row.reference && row.reference !== reference) {
      throw new DomainError('INVALID_STATE', `Payout ${row.reference} is on record for this withdrawal, not ${reference}`);
    }
    await opts.also?.(tx);
    const posted = await postWithdrawalPaid(tx, { withdrawalId: id, amount: row.amountCents });
    const [updated] = await tx
      .update(schema.withdrawals)
      .set({ status: 'paid', reference, payoutSend: resolveSend(row.payoutSend, ctx.now()), payoutTransferSend: resolveSend(row.payoutTransferSend, ctx.now()), settleTransactionId: posted.transactionId, decidedAt: ctx.now() })
      .where(and(eq(schema.withdrawals.id, id), eq(schema.withdrawals.status, 'requested')))
      .returning();
    await writeAudit(tx, { actor, action: 'withdrawal.paid', entityType: 'withdrawal', entityId: id, after: { reference } });
    return updated!;
  });
}

/** Whether the withdrawal's owner deleted their account (money for them is forfeited, not credited). */
async function ownerDeleted(tx: Tx, userId: string): Promise<boolean> {
  const [u] = await tx.select({ deletedAt: schema.users.deletedAt }).from(schema.users).where(eq(schema.users.id, userId));
  return Boolean(u?.deletedAt);
}

/** Where a withdrawal's money went when it came back: the player's balance, or revenue when their account was already deleted. */
export type ReturnedTo = 'balance' | 'revenue';

/** Written in the transaction that moves the money back, and only by the call that moves it (not a repeat). */
interface WithMoney {
  withMoney?: (tx: Tx, to: ReturnedTo) => Promise<void>;
}

/**
 * Ops: refuse the payout. The money goes back to the user's balance, or, when the account was
 * deleted meanwhile, to platform revenue like the rest of its balance. Refused while a payout for it
 * may exist (assertNoPayoutOpen); `bounced`: the provider's payout that came back, kept as its reference.
 */
export async function rejectWithdrawal(ctx: CoreContext, actor: Actor, id: string, reason: string, opts: { duringSend?: boolean; bounced?: string } & WithMoney & WithCheck = {}): Promise<WithdrawalRow> {
  return inTransaction(ctx.db, async (tx) => {
    const row = await lockRequested(tx, id);
    if (row.status === 'rejected') return row;
    opts.check?.(row);
    if (row.status !== 'requested') throw new DomainError('INVALID_STATE', `Withdrawal is ${row.status}`);
    // A payout being sent right now may still go out: refunding now could pay the player twice.
    // (The sender itself rejects with duringSend when the provider refuses for good.)
    if (!opts.duringSend && row.payoutClaimedUntil && row.payoutClaimedUntil.getTime() > ctx.now().getTime()) {
      throw new DomainError('INVALID_STATE', 'A payout for this withdrawal is being sent right now; try again later');
    }
    assertNoPayoutOpen(row, opts.bounced);
    const deleted = await ownerDeleted(tx, row.userId);
    const posted = deleted
      ? await postClosedAccountForfeit(tx, { userId: row.userId, eventId: id, amount: row.amountCents, from: 'pending_withdrawals' })
      : await postWithdrawalReversed(tx, { withdrawalId: id, userId: row.userId, amount: row.amountCents });
    const [updated] = await tx
      .update(schema.withdrawals)
      .set({ status: 'rejected', ...(opts.bounced ? { reference: opts.bounced } : {}), settleTransactionId: posted.transactionId, decidedAt: ctx.now() })
      .where(eq(schema.withdrawals.id, id))
      .returning();
    await writeAudit(tx, { actor, action: 'withdrawal.rejected', entityType: 'withdrawal', entityId: id, reason });
    await opts.withMoney?.(tx, deleted ? 'revenue' : 'balance');
    return updated!;
  });
}

/**
 * Ops (or Coinflow's 'Withdraw Failure'/'Unclaimed'): a paid withdrawal came back. The money goes
 * back to the user's balance (key `withdrawal:<id>:returned`), or to platform revenue if the
 * account was deleted, and the withdrawal becomes 'returned'. Safe to repeat.
 */
export async function reversePaidWithdrawal(ctx: CoreContext, actor: Actor, id: string, reason: string, opts: WithMoney & WithCheck = {}): Promise<WithdrawalRow> {
  return inTransaction(ctx.db, async (tx) => {
    const row = await lockRequested(tx, id);
    if (row.status === 'returned') return row;
    if (row.status !== 'paid') {
      throw new DomainError('INVALID_STATE', `Withdrawal is ${row.status}; only a paid one can be returned${row.status === 'requested' ? ' (reject it instead)' : ''}`);
    }
    opts.check?.(row);
    assertNotInSubAccount(row);
    const deleted = await ownerDeleted(tx, row.userId);
    if (deleted) await postClosedAccountForfeit(tx, { userId: row.userId, eventId: id, amount: row.amountCents, from: 'processor_clearing' });
    else await postWithdrawalReturned(tx, { withdrawalId: id, userId: row.userId, amount: row.amountCents });
    const [updated] = await tx
      .update(schema.withdrawals)
      .set({ status: 'returned', decidedAt: ctx.now() })
      .where(eq(schema.withdrawals.id, id))
      .returning();
    await writeAudit(tx, { actor, action: 'withdrawal.returned', entityType: 'withdrawal', entityId: id, reason, after: { forfeited: deleted } });
    await opts.withMoney?.(tx, deleted ? 'revenue' : 'balance');
    return updated!;
  });
}

/**
 * Record the ID-verification result from the identity provider. Returns whether anything changed.
 * `opts.manual` is an operator's decision (ops user:kyc), which may also send a verified user back
 * to pending.
 */
export async function setKycStatus(
  ctx: CoreContext,
  userId: string,
  status: KycStatus,
  source: string,
  opts: { manual?: boolean; reference?: string } = {},
): Promise<boolean> {
  return inTransaction(ctx.db, async (tx) => {
    const [u] = await tx.select({ kyc: schema.users.kycStatus, reference: schema.users.kycReference }).from(schema.users).where(eq(schema.users.id, userId)).for('update');
    if (!u) throw new DomainError('NOT_FOUND', 'User not found');
    // The result of a provider's check counts only while that check is still the user's (a dropped
    // or replaced one's doesn't).
    if (opts.reference !== undefined && u.reference !== opts.reference) return false;
    // A verified user stays verified unless the provider explicitly rejects later (or ops says so).
    if (u.kyc === status || (u.kyc === 'verified' && status === 'pending' && !opts.manual)) return false;
    await tx
      .update(schema.users)
      .set({ kycStatus: status, kycVerifiedAt: status === 'verified' ? ctx.now() : null })
      .where(eq(schema.users.id, userId));
    await writeAudit(tx, {
      actor: { type: 'system', name: source },
      action: 'kyc.status',
      entityType: 'user',
      entityId: userId,
      before: { kycStatus: u.kyc },
      after: { kycStatus: status },
    });
    return true;
  });
}
