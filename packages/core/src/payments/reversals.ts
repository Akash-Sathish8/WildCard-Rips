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
  /** Of what it was for, the cents added by reading a whole-dollar dispute as the whole charge (giveBackRounding). */
  roundedCents?: Cents;
  /** It took nothing (the deposit was taken back in full already) and is on record under this name: what `restoreDeposit` calls it. */
  coveredAs?: string;
}

/**
 * Take a credited deposit back off the books: out of the user's cash up to what they hold, the
 * rest onto their receivable. Unplayed deposit money goes down by the same amount. The user goes on
 * a payments hold and ops get a critical alert. `amountCents` (a partial refund) defaults to the
 * whole deposit: what is left of it is taken, and the claim is recorded as being for all of it.
 *
 * `eventKey` (the processor's refund or dispute id) makes each refund or dispute its own reversal,
 * replayed when the same one comes again; never more than the deposit in all. Without it, once per
 * deposit; with `byHand` (a person made it: deposit:reverse) only for as long as that one stands,
 * and after it is restored the next is a new claim. A webhook with no id never is: it may be the
 * same one delivered again. Until 2026-12-13 every reversal was once per deposit, so after a partial refund a later
 * chargeback of the rest was taken for a replay and the player kept that money.
 */
export async function reverseDeposit(
  ctx: CoreContext,
  actor: Actor,
  depositId: string,
  reason: string,
  opts: { amountCents?: Cents; eventKey?: string; byHand?: boolean; roundedCents?: Cents } = {},
): Promise<DepositReversal> {
  const result = await inTransaction(ctx.db, (tx) => reverseDepositTx(tx, ctx.now(), actor, depositId, reason, opts));
  if (!result.replayed) await alertReversed(ctx, reason, result, opts.eventKey);
  return result;
}

/** reverseDeposit inside a transaction the caller owns. Alerts nobody: the caller does, once it commits. */
async function reverseDepositTx(tx: Tx, now: Date, actor: Actor, depositId: string, reason: string, opts: { amountCents?: Cents; eventKey?: string; byHand?: boolean; roundedCents?: Cents }): Promise<DepositReversal> {
  const [peek] = await tx.select({ userId: schema.deposits.userId }).from(schema.deposits).where(eq(schema.deposits.id, depositId));
  if (!peek) throw new DomainError('NOT_FOUND', 'Deposit not found');
  const cash = await lockUserCash(tx, peek.userId);
  const [dep] = await tx.select().from(schema.deposits).where(eq(schema.deposits.id, depositId)).for('update');
  if (!dep) throw new DomainError('NOT_FOUND', 'Deposit not found');
  if (dep.status !== 'succeeded') throw new DomainError('INVALID_STATE', `Deposit is ${dep.status}; only a credited deposit can be reversed`);

  // A refund or dispute that took nothing when it came is on record too (coveredReversal): it is
  // not taken again once a restore of another reversal has left room for it.
  // Only a person can say that one with no id is a new claim (`byHand`: deposit:reverse). A
  // webhook with no id may be the same one delivered again, so it stays the first one for good.
  const anew = !opts.eventKey && opts.byHand === true;
  let eventKey = opts.eventKey;
  let coveredAs = opts.eventKey ?? BY_HAND_REVERSAL;
  for (let n = 1; ; n++) {
    // One with no id of its own (made by hand, or a dispute Whop gave no id for) cannot be told
    // from the last such one, so it is that one again for as long as that one stands. Once that
    // one is restored it is over, and one made by hand is a new claim, under the next name (`by_hand:2`).
    if (anew && n > 1) eventKey = coveredAs = `${BY_HAND_REVERSAL}:${n}`;
    const [done] = await tx.select({ id: schema.ledgerTransactions.id, metadata: schema.ledgerTransactions.metadata }).from(schema.ledgerTransactions).where(eq(schema.ledgerTransactions.idempotencyKey, depositReversalKey(dep.id, eventKey)));
    if (done && (!anew || !(await ledgerReversalRestored(tx, dep.id, done.id)))) {
      const m = done.metadata as { fromCashCents?: string; owedCents?: string };
      const fromCashCents = BigInt(m.fromCashCents ?? '0');
      const owedCents = BigInt(m.owedCents ?? '0');
      return { depositId: dep.id, userId: dep.userId, amountCents: fromCashCents + owedCents, fromCashCents, owedCents, replayed: true };
    }
    const covered = await coveredReversal(tx, dep.id, coveredAs);
    if (covered && (!anew || !covered.restored)) {
      return { depositId: dep.id, userId: dep.userId, amountCents: 0n, fromCashCents: 0n, owedCents: 0n, replayed: true, ...(opts.eventKey ? {} : { coveredAs }) };
    }
    if (!done && !covered) break;
  }
  // Every reversal of this deposit so far (each refund and dispute), less what ops restored
  // (restoreDeposit): together never more than it.
  const left = dep.amountCents - (await reversedSoFar(tx, dep.id));
  if (left <= 0n) {
    // Nothing left to take, but this refund or dispute still stands against the deposit: record
    // it (once), so winning another dispute does not hand back the money this one is for.
    await writeAudit(tx, { actor, action: COVERED_REVERSAL, entityType: 'deposit', entityId: dep.id, reason, after: { eventKey: coveredAs, askedCents: opts.amountCents ?? dep.amountCents } });
    return { depositId: dep.id, userId: dep.userId, amountCents: 0n, fromCashCents: 0n, owedCents: 0n, replayed: true, ...(opts.eventKey ? {} : { coveredAs }) };
  }

  // No amount given is a claim on the whole deposit, not only on what is left of it: it is
  // recorded as that, so undoing an earlier refund while it stands gives nothing back.
  const asked = opts.amountCents ?? dep.amountCents;
  if (asked <= 0n) throw new DomainError('VALIDATION', 'Nothing to reverse');
  const amount = asked > left ? left : asked;
  const fromCash = cash.available < amount ? cash.available : amount;
  if (fromCash < amount) await ensureUserReceivableAccount(tx, dep.userId);
  await postDepositReversed(tx, { depositId: dep.id, userId: dep.userId, amount, fromCash, reason, eventKey, asked, rounded: opts.roundedCents });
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
  return { depositId: dep.id, userId: dep.userId, amountCents: amount, fromCashCents: fromCash, owedCents: amount - fromCash, replayed: false, ...(opts.roundedCents ? { roundedCents: opts.roundedCents } : {}) };
}

async function alertReversed(ctx: CoreContext, reason: string, result: DepositReversal, eventKey?: string): Promise<void> {
  await ctx.alerts.send({
    severity: 'critical',
    code: 'DEPOSIT_REVERSED',
    message:
      `Deposit reversed (${reason}): ${usd(result.amountCents)} taken back, ${usd(result.fromCashCents)} from the balance` +
      `${result.owedCents > 0n ? `, ${usd(result.owedCents)} still owed` : ''}. The user is on a payments hold; ` +
      'check their withdrawals and shipments, then `ops user:release` if it is fine.' +
      (result.roundedCents && eventKey
        ? ` The dispute was listed in whole dollars, so it was read as the whole charge: ${usd(result.roundedCents)} more than it says. If the bank really took only what it says, \`ops dispute:round-back ${result.depositId} ${eventKey} <reason>\` gives the player back what of that no other refund or dispute covers.`
        : ''),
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

/**
 * What a refund or dispute of `amountCents` of a charge takes off its deposit. The deposit is the
 * price before tax and the charge is the price plus the sales tax on top (which was never
 * balance), so a refund of part of the charge is for the same part of the deposit: $53.50 back of
 * a $107.00 charge for a $100.00 deposit takes $50.00, not $53.50. Rounded up to the cent, each
 * refund on its own (the same from the webhook, the watch and the credit, in any order), so refunds
 * that add up to the whole charge take the whole deposit: the user never holds what the processor
 * gave back. A charge with no tax on top (or none known) takes the amount as it is.
 */
export function depositShareOfCharge(amountCents: Cents, depositCents: Cents, chargedCents: Cents): Cents {
  if (amountCents <= 0n || chargedCents <= depositCents) return amountCents;
  return (amountCents * depositCents + chargedCents - 1n) / chargedCents;
}

/**
 * What a dispute of `amountCents` is of the charge. A dispute can be listed in whole dollars ($107
 * on a $107.25 charge): taken as it reads, a chargeback of the whole charge would leave the player
 * the cents it dropped. So a whole-dollar amount less than a dollar under the charge is the whole
 * charge. Any other amount is what it says.
 */
export function disputedChargeCents(amountCents: Cents, chargedCents: Cents): Cents {
  const short = chargedCents - amountCents;
  return amountCents > 0n && amountCents % 100n === 0n && short > 0n && short < 100n ? chargedCents : amountCents;
}

/**
 * How many reversals of a deposit moved money, each refund and dispute once (one that found
 * nothing left is not among them).
 */
export async function depositReversalCount(db: CoreContext['db'], depositId: string): Promise<number> {
  const [row] = await db.execute<{ n: string }>(
    sql`SELECT COUNT(*)::text AS n FROM ledger_transactions WHERE kind = 'deposit_reversed' AND metadata->>'depositId' = ${depositId}`,
  );
  return Number(row?.n ?? '0');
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

/** What `restoreDeposit` calls a reversal that took nothing and came with no refund or dispute id (the next after it is restored: `by_hand:2`). */
export const BY_HAND_REVERSAL = 'by_hand';
const COVERED_REVERSAL = 'deposit.reversal_covered';
const COVERED_REVERSAL_RESTORED = 'deposit.reversal_covered_restored';
/**
 * A reversal that took money and was restored while the deposit's other refunds and disputes still
 * covered all of it: nothing moved, but it stops standing, so the last of them to be restored
 * gives the money back. Kept in the audit log, named by the reversal's ledger transaction.
 */
const REVERSAL_CLEARED = 'deposit.reversal_cleared';

const clearedReversal = (depositId: string, reversalTransactionId: ReturnType<typeof sql>) =>
  sql`EXISTS (SELECT 1 FROM audit_log a WHERE a.action = ${REVERSAL_CLEARED} AND a.entity_type = 'deposit' AND a.entity_id = ${depositId} AND a.after->>'reversalTransactionId' = ${reversalTransactionId})`;

/** Whether a reversal that took money is over: restored by name, cleared, or given back by a whole-deposit restore from before 2026-12-27 (which names no reversal; both hold the user's cash lock, so their ledger entries are in the order they happened). The id of that old restore, when it was one. */
async function ledgerReversalRestored(tx: Tx, depositId: string, reversalId: string): Promise<{ legacyRestoreId?: string } | undefined> {
  const [done] = await tx.select({ id: schema.ledgerTransactions.id }).from(schema.ledgerTransactions).where(eq(schema.ledgerTransactions.idempotencyKey, depositRestoreKey(depositId, reversalId)));
  if (done) return {};
  const [cleared] = await tx.execute<{ cleared: boolean }>(sql`SELECT ${clearedReversal(depositId, sql`${reversalId}::text`)} AS cleared`);
  if (cleared?.cleared) return {};
  const [legacy] = await tx.execute<{ id: string }>(
    sql`SELECT t.id FROM ledger_transactions t
        WHERE t.kind = 'deposit_restored' AND t.metadata->>'depositId' = ${depositId} AND t.metadata->>'reversalTransactionId' IS NULL
          AND (SELECT MAX(e.id) FROM ledger_entries e WHERE e.transaction_id = t.id) > (SELECT MIN(e.id) FROM ledger_entries e WHERE e.transaction_id = ${reversalId}::uuid)
        LIMIT 1`,
  );
  return legacy ? { legacyRestoreId: legacy.id } : undefined;
}

interface CoveredReversal extends Record<string, unknown> {
  event_key: string;
  asked: string;
  reason: string | null;
  restored: boolean;
}

/**
 * A refund or dispute that found the whole deposit taken back already moves no money, so the ledger
 * has no row for it. It is kept in the audit log, once per event (callers hold the deposit row's
 * lock), and so is its restore. All of the deposit's, or the one with this event key.
 */
function coveredReversals(tx: Tx, depositId: string, eventKey?: string): Promise<CoveredReversal[]> {
  return tx.execute<CoveredReversal>(
    sql`SELECT c.after->>'eventKey' AS event_key, c.after->>'askedCents' AS asked, c.reason,
          EXISTS (SELECT 1 FROM audit_log w WHERE w.action = ${COVERED_REVERSAL_RESTORED} AND w.entity_type = 'deposit' AND w.entity_id = ${depositId} AND w.after->>'eventKey' = c.after->>'eventKey') AS restored
        FROM audit_log c
        WHERE c.action = ${COVERED_REVERSAL} AND c.entity_type = 'deposit' AND c.entity_id = ${depositId}
          AND (${eventKey ?? null}::text IS NULL OR c.after->>'eventKey' = ${eventKey ?? null}::text)
        ORDER BY c.id`,
  );
}

async function coveredReversal(tx: Tx, depositId: string, eventKey: string): Promise<CoveredReversal | undefined> {
  return (await coveredReversals(tx, depositId, eventKey))[0];
}

/** The name a restore of a refund or dispute that took nothing is posted under (it has no ledger transaction). */
const coveredReversalId = (eventKey: string): string => `covered:${eventKey}`;

/**
 * What the deposit's other refunds and disputes are for in all, leaving out the one being restored
 * (`except`: its ledger transaction id, or its event key when it took nothing) and every reversal
 * already restored (by name, or by a whole-deposit restore from before 2026-12-27). A reversal from
 * before `askedCents` was recorded counts for what it took.
 */
async function standingClaims(tx: Tx, depositId: string, except: { reversalId?: string; eventKey?: string }): Promise<Cents> {
  const [ledger] = await tx.execute<{ total: string }>(
    sql`SELECT COALESCE(SUM(COALESCE((r.metadata->>'askedCents')::bigint, (r.metadata->>'fromCashCents')::bigint + (r.metadata->>'owedCents')::bigint)
          - COALESCE((SELECT (b.metadata->>'roundedCents')::bigint FROM ledger_transactions b WHERE b.kind = 'deposit_restored' AND b.metadata->>'depositId' = ${depositId} AND b.metadata->>'roundingOf' = r.id::text), 0)), 0)::text AS total
        FROM ledger_transactions r
        WHERE r.kind = 'deposit_reversed' AND r.metadata->>'depositId' = ${depositId} AND r.id::text IS DISTINCT FROM ${except.reversalId ?? null}::text
          AND NOT ${clearedReversal(depositId, sql`r.id::text`)}
          AND NOT EXISTS (
            SELECT 1 FROM ledger_transactions t
            WHERE t.kind = 'deposit_restored' AND t.metadata->>'depositId' = ${depositId}
              AND (t.metadata->>'reversalTransactionId' = r.id::text
                OR (t.metadata->>'reversalTransactionId' IS NULL
                  AND (SELECT MAX(e.id) FROM ledger_entries e WHERE e.transaction_id = t.id) > (SELECT MIN(e.id) FROM ledger_entries e WHERE e.transaction_id = r.id))))`,
  );
  let total = BigInt(ledger?.total ?? '0');
  for (const c of await coveredReversals(tx, depositId)) if (!c.restored && c.event_key !== except.eventKey) total += BigInt(c.asked);
  return total;
}

export interface DepositRestore {
  depositId: string;
  userId: string;
  /** The reversal that was undone: its ledger transaction, or `covered:<refund or dispute id>` for one that took nothing. */
  reversalTransactionId: string;
  /** Given back in all: what is taken back off the deposit, less what its other refunds and disputes still cover (0 when they cover it all). */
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
  asked: string | null;
}

const reversalColumns = sql`id, kind, idempotency_key, metadata->>'depositId' AS deposit_id, metadata->>'reason' AS reason,
  metadata->>'fromCashCents' AS from_cash, metadata->>'owedCents' AS owed, metadata->>'askedCents' AS asked`;

/**
 * Undo ONE reversal of a deposit (deposit:restore): a dispute we won, a refund that never went
 * through. `reversal` names it: the processor's refund or dispute id it was taken back under, or
 * the reversal's ledger transaction id. What comes back is what is taken back off the deposit, less
 * what its other refunds and disputes that still stand are for (never more than this one was for).
 * So a refund that came after a dispute of the whole deposit stays taken back when the dispute is
 * won, and a refund or dispute that took nothing (the deposit was all taken back when it came)
 * can be restored too: it gives back whatever it alone still holds back, which may be nothing.
 * The money first cancels what the user still owes us, the rest goes to their balance. Every other refund or dispute of the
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
    const covered = rev ? undefined : await coveredReversal(tx, dep.id, name);
    if (!rev && !covered) {
      const all = await tx.execute<ReversalRow>(
        sql`SELECT ${reversalColumns} FROM ledger_transactions WHERE kind = 'deposit_reversed' AND metadata->>'depositId' = ${dep.id} ORDER BY created_at, id`,
      );
      const prefix = `${depositReversalKey(dep.id)}:`;
      const list = all.map((r) => `${r.idempotency_key.startsWith(prefix) ? r.idempotency_key.slice(prefix.length) : r.id} (${usd(BigInt(r.from_cash ?? '0') + BigInt(r.owed ?? '0'))}, ${r.reason ?? 'no reason'})`);
      for (const c of await coveredReversals(tx, dep.id)) list.push(`${c.event_key} (took nothing, for ${usd(BigInt(c.asked))}, ${c.reason ?? 'no reason'})`);
      throw new DomainError('NOT_FOUND', `No reversal "${name}" on this deposit. ${list.length ? `Its reversals: ${list.join('; ')}` : 'It was never reversed'}`);
    }

    /** The most this restore may give back: what the refund or dispute was for. */
    let cap: Cents;
    let reversalId: string;
    let reversalKey: string;
    if (rev) {
      if (rev.kind !== 'deposit_reversed') throw new DomainError('VALIDATION', `Ledger transaction ${rev.id} is a ${rev.kind}, not a deposit reversal`);
      if (rev.deposit_id !== dep.id) throw new DomainError('VALIDATION', `Reversal ${rev.id} belongs to another deposit (${rev.deposit_id ?? 'unknown'})`);
      if (rev.from_cash === null || rev.owed === null) throw new DomainError('INVALID_STATE', `Reversal ${rev.id} does not record what it took: work it out by hand`);
      const took = BigInt(rev.from_cash) + BigInt(rev.owed);
      if (took <= 0n) throw new DomainError('INVALID_STATE', 'Nothing to restore: this reversal took nothing');
      cap = rev.asked === null ? took : BigInt(rev.asked);
      reversalId = rev.id;
      reversalKey = rev.idempotency_key;

      const over = await ledgerReversalRestored(tx, dep.id, rev.id);
      if (over?.legacyRestoreId) throw new DomainError('INVALID_STATE', `Nothing to restore: an earlier whole-deposit restore (${over.legacyRestoreId}) already gave this reversal back`);
      if (over) throw new DomainError('INVALID_STATE', 'Nothing to restore: this reversal was restored already');
    } else {
      if (covered!.restored) throw new DomainError('INVALID_STATE', 'Nothing to restore: this reversal was restored already');
      cap = BigInt(covered!.asked);
      reversalId = coveredReversalId(covered!.event_key);
      reversalKey = depositReversalKey(dep.id, covered!.event_key);
    }

    // What must stay taken back is what the deposit's other refunds and disputes that still stand
    // are for, up to the deposit. The rest of what is taken back now is this reversal's alone, in
    // whatever order they came and are restored: a dispute of the whole deposit then a refund of
    // part, the dispute won, gives back the rest and not the part the cardholder was refunded.
    const outstanding = await reversedSoFar(tx, dep.id);
    const standing = await standingClaims(tx, dep.id, rev ? { reversalId: rev.id } : { eventKey: covered!.event_key });
    const mustStay = standing > dep.amountCents ? dep.amountCents : standing;
    const free = outstanding - mustStay;
    const amount = free < cap ? (free > 0n ? free : 0n) : cap;
    if (amount <= 0n) {
      // The deposit's other refunds and disputes still cover all that is taken back: no money
      // moves yet, but this one stops standing (once), so in whatever order they are restored the
      // last one gives back what is left. Until 2026-12-27 a reversal that took money was refused
      // here, and the player stayed short until someone ran its restore a second time.
      if (rev) await writeAudit(tx, { actor, action: REVERSAL_CLEARED, entityType: 'deposit', entityId: dep.id, reason, after: { reversalTransactionId: rev.id, reversalKey, amountCents: 0n } });
      else await writeAudit(tx, { actor, action: COVERED_REVERSAL_RESTORED, entityType: 'deposit', entityId: dep.id, reason, after: { eventKey: covered!.event_key, amountCents: 0n } });
      return { depositId: dep.id, userId: dep.userId, reversalTransactionId: reversalId, amountCents: 0n, toCashCents: 0n, forgivenCents: 0n };
    }

    const owedRows = await tx.execute<{ balance: string }>(
      sql`SELECT balance::text AS balance FROM ledger_accounts WHERE code = ${userReceivableAccountCode(dep.userId)} FOR UPDATE`,
    );
    const owed = BigInt(owedRows[0]?.balance ?? '0');
    const forgiven = owed < amount ? (owed > 0n ? owed : 0n) : amount;
    const posted = await postDepositRestored(tx, { depositId: dep.id, userId: dep.userId, amount, forgiven, reason, reversalTransactionId: reversalId, reversalKey });
    if (posted.replayed) throw new DomainError('INVALID_STATE', 'Nothing to restore: this reversal was restored already');
    await tx
      .update(schema.users)
      .set({ unplayedDepositCents: sql`${schema.users.unplayedDepositCents} + ${amount}` })
      .where(eq(schema.users.id, dep.userId));
    if (covered) await writeAudit(tx, { actor, action: COVERED_REVERSAL_RESTORED, entityType: 'deposit', entityId: dep.id, reason, after: { eventKey: covered.event_key, amountCents: amount } });
    await writeAudit(tx, {
      actor,
      action: 'deposit.restored',
      entityType: 'deposit',
      entityId: dep.id,
      reason,
      after: { reversalTransactionId: reversalId, reversalKey, amountCents: amount, toCashCents: amount - forgiven, forgivenCents: forgiven },
    });
    return { depositId: dep.id, userId: dep.userId, reversalTransactionId: reversalId, amountCents: amount, toCashCents: amount - forgiven, forgivenCents: forgiven };
  });
  await ctx.alerts.send({
    severity: 'warning',
    code: 'DEPOSIT_RESTORED',
    message: `Deposit reversal restored (${reason}): ${usd(result.amountCents)} given back, ${usd(result.toCashCents)} to the balance${result.forgivenCents > 0n ? `, ${usd(result.forgivenCents)} of what they owed cancelled` : ''}. Other refunds or disputes of the deposit stay taken back. Their payments hold stays until \`ops user:release\`.`,
    data: { depositId: result.depositId, userId: result.userId, reversalTransactionId: result.reversalTransactionId, amountCents: result.amountCents.toString(), toCashCents: result.toCashCents.toString(), forgivenCents: result.forgivenCents.toString() },
  });
  return result;
}

/** What the give-back of a reversal's rounding is posted under: not the reversal itself, which still stands. */
const roundingId = (reversalId: string): string => `${reversalId}:rounding`;

/**
 * Give back the cents a whole-dollar dispute was rounded up by (dispute:round-back), when the bank
 * turns out to have taken only what the dispute said ($107 of a $107.25 charge). Never more than was
 * added, once per dispute, and never money another refund or dispute of the deposit still covers.
 * The dispute itself stands, for what it said: winning it later gives back the rest. It cancels
 * what the user owes us first, then goes to their balance; the payments hold stays.
 */
export async function giveBackRounding(ctx: CoreContext, actor: Actor, depositId: string, disputeId: string, reason: string): Promise<DepositRestore> {
  const result = await inTransaction(ctx.db, async (tx): Promise<DepositRestore> => {
    const [peek] = await tx.select({ userId: schema.deposits.userId }).from(schema.deposits).where(eq(schema.deposits.id, depositId));
    if (!peek) throw new DomainError('NOT_FOUND', 'Deposit not found');
    await lockUserCash(tx, peek.userId);
    const [dep] = await tx.select().from(schema.deposits).where(eq(schema.deposits.id, depositId)).for('update');
    if (!dep) throw new DomainError('NOT_FOUND', 'Deposit not found');
    const name = disputeId.trim();
    const reversalKey = depositReversalKey(dep.id, name);
    const [rev] = name ? await tx.select({ id: schema.ledgerTransactions.id, metadata: schema.ledgerTransactions.metadata }).from(schema.ledgerTransactions).where(eq(schema.ledgerTransactions.idempotencyKey, reversalKey)) : [];
    if (!rev) throw new DomainError('NOT_FOUND', `No dispute "${name}" took money from this deposit`);
    const m = rev.metadata as { askedCents?: string; roundedCents?: string };
    const rounded = BigInt(m.roundedCents ?? '0');
    if (rounded <= 0n) throw new DomainError('INVALID_STATE', 'Nothing to give back: this one was not rounded up');
    if (await ledgerReversalRestored(tx, dep.id, rev.id)) throw new DomainError('INVALID_STATE', 'Nothing to give back: this dispute was restored already, its rounding included');
    const id = roundingId(rev.id);
    const [done] = await tx.select({ id: schema.ledgerTransactions.id }).from(schema.ledgerTransactions).where(eq(schema.ledgerTransactions.idempotencyKey, depositRestoreKey(dep.id, id)));
    if (done) throw new DomainError('INVALID_STATE', 'Nothing to give back: this rounding was given back already');

    const standing = (await standingClaims(tx, dep.id, { reversalId: rev.id })) + BigInt(m.askedCents ?? '0') - rounded;
    const free = (await reversedSoFar(tx, dep.id)) - (standing > dep.amountCents ? dep.amountCents : standing);
    const amount = free < rounded ? free : rounded;
    if (amount <= 0n) throw new DomainError('INVALID_STATE', "Nothing to give back: the deposit's other refunds and disputes cover it");
    const [row] = await tx.execute<{ balance: string }>(sql`SELECT balance::text AS balance FROM ledger_accounts WHERE code = ${userReceivableAccountCode(dep.userId)} FOR UPDATE`);
    const owed = BigInt(row?.balance ?? '0');
    const forgiven = owed < amount ? (owed > 0n ? owed : 0n) : amount;
    await postDepositRestored(tx, { depositId: dep.id, userId: dep.userId, amount, forgiven, reason, reversalTransactionId: id, reversalKey, roundingOf: { reversalId: rev.id, rounded } });
    await tx
      .update(schema.users)
      .set({ unplayedDepositCents: sql`${schema.users.unplayedDepositCents} + ${amount}` })
      .where(eq(schema.users.id, dep.userId));
    await writeAudit(tx, { actor, action: 'deposit.rounding_given_back', entityType: 'deposit', entityId: dep.id, reason, after: { reversalTransactionId: rev.id, reversalKey, amountCents: amount, toCashCents: amount - forgiven, forgivenCents: forgiven } });
    return { depositId: dep.id, userId: dep.userId, reversalTransactionId: id, amountCents: amount, toCashCents: amount - forgiven, forgivenCents: forgiven };
  });
  await ctx.alerts.send({
    severity: 'warning',
    code: 'DEPOSIT_RESTORED',
    message: `Dispute rounding given back (${reason}): ${usd(result.amountCents)}, ${usd(result.toCashCents)} to the balance${result.forgivenCents > 0n ? `, ${usd(result.forgivenCents)} of what they owed cancelled` : ''}. The dispute still stands and so does their payments hold.`,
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
