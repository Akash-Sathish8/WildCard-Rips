/**
 * Withdrawals: where a player's money goes and how it gets there.
 *
 * - `whop` (whop.ts), two kinds of destination:
 *   - a bank typed in (routing + account number), saved as a recipient payout method of ours
 *     (`whop_bank`): paid out from Wildcard's Whop balance;
 *   - a bank linked by signing in (Plaid), saved on the player's own Whop sub-account
 *     (`whop_own`, since 2026-12-15): Whop doesn't take it as a recipient of ours, so the amount is
 *     transferred to the sub-account first, then paid out from it. A payout refused or sent back
 *     leaves the money there: it is transferred back before the player's balance is refunded.
 *   A withdrawal is paid as soon as it's requested (`payWithdrawal`), and the jobs tick retries one
 *   a processor hiccup left unpaid. Whop's payout webhooks and the tick settle or bounce it.
 * - `manual`: ops send a bank transfer by hand and record it with `ops wd:pay`.
 * - `fake`: "pays" instantly. Dev and test only.
 *
 * The ID check before the first withdrawal is separate (KYC_PROVIDER, kyc.ts).
 */
import type { FastifyBaseLogger } from 'fastify';
import { and, asc, desc, eq, inArray, lt, ne, or, sql } from 'drizzle-orm';
import { schema, type PayoutRefusal, type PayoutSend, type Tx } from '@rip/db';
import { formatUsd, holdStateOf, inTransaction, isDomainError, markWithdrawalPaid, openSend, rejectWithdrawal, resolveFlag, resolveSend, triedUnsaved, writeAudit, type Actor, type Cents, type ClientKind, type CoreContext, type WithdrawalRow } from '@rip/core';
import { recordPayoutSent } from './payout-watch';
import { firstSeenAt, forgetReminders, reminderDue, sendAlertSafely, sendReminderAlert } from './reminders';
import { recordedReason } from './provider-said';

export interface PayoutAccount {
  /** The provider's id for it (Whop: the payout method `potk_…`). */
  token: string;
  /** e.g. "Chase ••1234" */
  label: string;
  /** Always a bank (Venmo was taken out on 2026-12-20). */
  kind?: 'bank';
  /**
   * Whop: the player's own sub-account (`biz_…`) the method is saved on, which the payout is sent
   * from (the money is transferred there first). Absent: a recipient of ours, paid from our balance.
   */
  source?: string;
  /** Whop: the supported payout method (`podst_…`) it was saved under, to quote the fee. */
  supportedId?: string;
}

/**
 * A destination just saved. `changedAt`: when it replaced another one (the 48-hour wait runs from
 * then), null when it is the player's first. The provider decides which as it saves, from what was
 * saved at that moment, and writes users.payout_changed_at with it: never from an earlier read.
 */
export interface SavedPayoutAccount {
  account: PayoutAccount;
  changedAt: Date | null;
}

/** Banks linked by signing in (Plaid), saved on the player's own sub-account. */
export interface OwnPayoutMethods {
  /**
   * Whether the provider lets us move money to and from players' own accounts right now (Whop: our
   * key's payout:transfer_funds and payout:transfer:read). Not offered to players until it does.
   */
  available(source?: string): Promise<boolean>;
  /** A Plaid Link token for the player's sub-account: Plaid opens on our page with it. */
  plaidLinkToken(p: { userId: string; source: string }): Promise<string>;
  /** Save the bank the player linked in Plaid (Plaid's one-time public token). */
  savePlaid(p: { userId: string; source: string; publicToken: string }): Promise<SavedPayoutAccount>;
}

/** A US bank account typed into the app. Sent straight to the provider; never stored or logged. */
export interface BankDetails {
  routingNumber: string;
  accountNumber: string;
  accountType: 'checking' | 'savings';
}

/** Who the bank account belongs to: the player's legal name and home address. */
export interface PayoutRecipient {
  firstName: string;
  lastName: string;
  email: string;
  address: { line1: string; city: string; region: string; postalCode: string; country: string };
}

export interface PayoutQuote {
  /** What leaves the balance (the withdrawal). */
  amountCents: Cents;
  /** The provider's payout fee, which the player bears. */
  feeCents: Cents;
  /** What arrives in the bank. */
  receiveCents: Cents;
}

/**
 * Where a payout the provider accepted is now.
 *  - on_its_way: accepted, not in the bank yet (a bank transfer takes days).
 *  - arrived: the provider finished delivering it.
 *  - bounced: it failed, was denied or canceled, or came back after arriving. The money is ours again.
 *  - unknown: a status this code has never seen. Nothing is assumed; ops are told.
 */
export type PayoutPhase = 'on_its_way' | 'arrived' | 'bounced' | 'unknown';

/** The provider's own record of one payout (payout-watch.ts keeps the withdrawal in step with it). */
export interface PayoutState {
  /** The provider's id for the payout (Whop: `wdrl_…`). */
  reference: string;
  phase: PayoutPhase;
  /** The provider's own status, e.g. "processing (in_transit)"; one we don't list is `unlisted`. */
  status: string;
  /** For a status nobody knows: a hash of it as it came, so another one is told apart (never shown). */
  statusHash?: string;
  /** When the provider expects the money in the bank, and the end of its window. Null: it hasn't said yet. */
  expectedAt: Date | null;
  expectedBy: Date | null;
  /** The provider says it is running late. */
  delayed: boolean;
  /** The bank network's reference (an ACH trace number): what a bank needs to find the transfer. */
  traceCode: string | null;
  /** What reaches the bank after the provider's fee, when it says. */
  receiveCents: Cents | null;
  /** Why it bounced, in the provider's words. */
  failure: string | null;
  /** The withdrawal the provider has on the payout (we send it as metadata). Null: it didn't say. */
  withdrawalId: string | null;
  /** What it is for, the fee included. */
  amountCents: Cents | null;
  /** Lower case. Null: it didn't say. */
  currency?: string | null;
  /** The account it is paid from, when the provider says. */
  accountId?: string | null;
  createdAt?: Date | null;
}

/**
 * Why a payout can't be taken for this withdrawal's, or null when it is beyond doubt: it names it, for
 * its amount, from the account it is paid from. Everything read of a payout passes here first.
 */
export function mismatch(w: { id: string; amountCents: Cents }, state: PayoutState, from?: string | null): string | null {
  if (state.withdrawalId !== w.id) return `it names ${state.withdrawalId ?? 'no withdrawal'}`;
  if (state.amountCents !== w.amountCents) return `it is for ${state.amountCents === null ? 'an amount it does not say' : formatUsd(state.amountCents)}, not ${formatUsd(w.amountCents)}`;
  if (from !== undefined && (!from || state.accountId !== from)) return `it is from ${state.accountId ?? 'an account it does not say'}, not ${from ?? 'our account'}`;
  return null;
}

/**
 * As mismatch, for a payout a person made at the provider and recorded (wd:pay): it may name no withdrawal,
 * and nothing we sent says its currency, so the provider must.
 */
export function mismatchByHand(w: { id: string; amountCents: Cents }, state: PayoutState): string | null {
  return mismatch(w, { ...state, withdrawalId: state.withdrawalId ?? w.id }) ?? (state.currency === 'usd' ? null : `it is in ${state.currency ?? 'a currency it does not say'}, not usd`);
}

/** Whether a person recorded this payout, which names no withdrawal, as this one's (told by who recorded it as paid). */
export async function paidByHand(ctx: CoreContext, w: WithdrawalRow, state: PayoutState): Promise<boolean> {
  if (state.withdrawalId || !w.reference || state.reference !== w.reference) return false;
  const a = schema.auditLog;
  const [row] = await ctx.db.select({ id: a.id }).from(a).where(and(eq(a.entityType, 'withdrawal'), eq(a.entityId, w.id), eq(a.action, 'withdrawal.paid'), eq(a.actorType, 'admin'))).limit(1);
  return !!row;
}

/** What a person runs once the bank has sent a payment back. */
export const bankSentBackCommand = (w: { id: string; amountCents: Cents }): string => `ops wd:return ${w.id} --bank-sent-back --confirm ${(Number(w.amountCents) / 100).toFixed(2)} <reason>`;

/** Whether a payout that came back is what became of this open send, and can't be an older one's (both times are the provider's). */
export const endsSend = (send: PayoutSend, createdAt: Date | null | undefined): boolean => send.first || (!!send.quotedAt && !!createdAt && createdAt.getTime() >= Date.parse(send.quotedAt));

/**
 * The provider refused this payout for good (bad bank details, denied): the withdrawal is rejected and
 * refunded. `earlier`: refused on an earlier try, whose words onRefusing recorded (the message is ours).
 * `nameUnconfirmed`: the bank couldn't confirm the account is in the player's name; they can fix or confirm it.
 */
export class PayoutRefused extends Error {
  constructor(
    message: string,
    readonly earlier = false,
    readonly nameUnconfirmed = false,
    /** The provider's payout that was refused or came back, when it made one. */
    readonly reference: string | null = null,
  ) {
    super(message);
  }
}

/** The audit entry onRefusing writes: why the provider refused, before its money comes back. */
const PAYOUT_REFUSED_AUDIT = 'withdrawal.payout_refused';

/** Why a withdrawal's payout was last refused (onRefusing), as it may be told, or null. */
async function refusedBefore(ctx: CoreContext, withdrawalId: string): Promise<string | null> {
  const [row] = await ctx.db
    .select({ reason: schema.auditLog.reason })
    .from(schema.auditLog)
    .where(and(eq(schema.auditLog.entityType, 'withdrawal'), eq(schema.auditLog.entityId, withdrawalId), eq(schema.auditLog.action, PAYOUT_REFUSED_AUDIT)))
    .orderBy(desc(schema.auditLog.id))
    .limit(1);
  return row?.reason ? recordedReason(row.reason) : null;
}

/**
 * What a payout that can't go out yet waits for:
 *  - funds: our Whop balance (the float every payout is paid from) is short of it. The player sees
 *    it (the withdrawal's `waitingFor`), ops are told once per shortfall, and it goes out by itself
 *    once the balance covers it. Tries go oldest first, and any withdrawal the balance covers goes,
 *    so one large withdrawal waiting doesn't hold up the small ones behind it.
 *  - settling: money already on its way between balances (a transfer into or back from the
 *    player's sub-account). It goes by itself.
 */
export type PayoutWaitReason = 'funds' | 'settling';

/** The payout can't go out yet: stays in progress, retried. */
export class PayoutWaiting extends Error {
  constructor(
    message: string,
    readonly waitingFor: PayoutWaitReason = 'settling',
    /** Funds: what our balance had available when it fell short, when the provider said. */
    readonly availableCents: Cents | null = null,
  ) {
    super(message);
  }
}

/**
 * It isn't known whether money sent for this withdrawal went out. It stays open, and nothing new is
 * sent or refunded, until the payout or transfer itself is seen or a person says there is none
 * (wd:unresolved). Time passing, a refused repeat and a list without it say nothing.
 */
export class PayoutUnresolved extends Error {}

/** The withdrawal isn't as this worker left it: another one took it over, or a person settled it. It stops there. */
export class Superseded extends Error {
  constructor() {
    super('another sender took this withdrawal over, its payout became known, or it was closed: nothing more is done here');
  }
}

/** What a transfer to or from a sub-account needs, and where its request is saved. */
export interface TransferLegParams {
  withdrawalId: string;
  userId: string;
  amount: Cents;
  createdAt?: Date;
  /** The transfer into the sub-account, once recorded. */
  transferId?: string | null;
  /** As `send`, for the last transfer asked for, either way. */
  transferSend?: PayoutSend | null;
  /** Must be saved before this returns. Throws when it can't be: nothing is sent then. */
  onTransferSending?: (send: PayoutSend) => Promise<void>;
  /** The provider refused it the first time it was sent: it moved nothing. */
  onTransferOver?: (key: string) => Promise<void>;
}

export interface TransferState {
  id: string | null;
  status: string;
  origin: string | null;
  destination: string | null;
  amountCents: Cents | null;
  /** The withdrawal it names. Null: none. */
  withdrawalId: string | null;
  createdAt: Date | null;
}

/** Where and how withdrawals are paid. */
export interface PayoutsProvider {
  readonly name: string;
  /** True: the API sends the payout itself when a withdrawal is requested. False: ops pay it (`ops wd:pay`). */
  readonly auto: boolean;
  /** Manual only: where the player sends their bank details. */
  payoutAccountLinkUrl?(userId: string, client?: ClientKind): Promise<string>;
  /** The player's saved payout account, or null if there isn't one yet. */
  payoutAccount(userId: string): Promise<PayoutAccount | null>;
  /** Save (or replace) the player's bank. Throws DomainError VALIDATION when the provider refuses the details. */
  saveBank?(p: { userId: string; bank: BankDetails; recipient: PayoutRecipient }): Promise<SavedPayoutAccount>;
  /** The fee and what arrives, for `amount` to `account` (a standard bank payout, 1 to 5 business days). */
  quote?(p: { amount: Cents; account: PayoutAccount }): Promise<PayoutQuote>;
  /** Present when players can link a bank by signing in (their own sub-account). */
  ownMethods?: OwnPayoutMethods;
  /**
   * Send `amount` to the account. Idempotent per withdrawal. Throws PayoutRefused when the provider
   * refused it for good; any other error is temporary (retried later).
   *
   * What is sent is handed to `onSending` first, and comes back as `send` on every later try. Until its
   * outcome is certain (`onSendOver`) it is only repeated as it was, never replaced (PayoutUnresolved).
   *
   * An account with a `source` (the player's sub-account) is paid in two steps: a transfer of the
   * amount there (`transferId`: the one already recorded for this withdrawal; `onTransfer` records a
   * new one before anything else happens), then the payout from it. When the payout is refused after
   * the transfer, the money is transferred back first (`onReturned` records it) and only then is
   * PayoutRefused thrown; if it can't be brought back, a temporary error is thrown instead.
   */
  sendPayout(p: TransferLegParams & {
    account: PayoutAccount;
    /**
     * A typed-in bank that can't confirm the player's name. false: refuse it (PayoutRefused.nameUnconfirmed).
     * true: send it, the player said the name is right (never decided for them). Left out: not checked.
     */
    nameConfirmed?: boolean;
    /** The payout the provider's webhook named for this withdrawal: read and settled, nothing sent. */
    reference?: string | null;
    /** The payout as last sent. With `refused`, that decision is finished (the money back, then PayoutRefused) and nothing is sent. */
    send?: PayoutSend | null;
    /** Must be saved before this returns. Throws when it can't be: nothing is sent then. */
    onSending?: (send: PayoutSend) => Promise<void>;
    /** That send made no payout, or the one it made came back. */
    onSendOver?: (key: string) => Promise<void>;
    /** The payout is refused for good. Saved before anything that can fail is done about it. */
    onRefused?: (refusal: PayoutRefusal) => Promise<void>;
    /** It wasn't: only the money to pay it was short, and it waits. */
    onRefusalDropped?: () => Promise<void>;
    /** The transfer back out of the sub-account, once recorded. */
    returnedId?: string | null;
    onTransfer?: (transferId: string) => Promise<void>;
    onReturned?: (transferId: string) => Promise<void>;
    /** The provider refused the payout, and why: called before the money is brought back. */
    onRefusing?: (why: string) => Promise<void>;
    /** The transfer to the sub-account failed (Whop: final, nothing moved): forget it, and the payout is refused. */
    onTransferFailed?: (refusal: PayoutRefusal) => Promise<void>;
  }): Promise<{ reference: string; state?: PayoutState }>;
  /**
   * Bring a withdrawal's money back from the player's sub-account to our balance after its payout
   * was sent back (bounced). Returns the transfer's id. Idempotent per withdrawal. Throws when it
   * isn't back yet (the sub-account doesn't hold it) or the transfer fails: nothing is refunded then.
   */
  reclaim?(p: TransferLegParams & { source: string }): Promise<string>;
  /**
   * The transfer the provider lists into the player's sub-account for a withdrawal (`back`: out of
   * it), or null when it lists none. Throws when it can't tell. Settles a TRANSFER_STARTED marker.
   */
  findTransfer?(p: { withdrawalId: string; amount: Cents; source: string; createdAt?: Date; leg?: 'out' | 'back' }): Promise<string | null>;
  /** A transfer as the provider has it (ops check one before recording it as the money's way back). */
  transferState?(id: string): Promise<TransferState>;
  /**
   * Where a payout this provider accepted is now, read from the provider. Null: `reference` isn't one
   * of its payouts (a transfer ops recorded by hand). Absent: the provider keeps no record to ask.
   */
  payoutState?(reference: string): Promise<PayoutState | null>;
  /**
   * The payout the provider already has for a withdrawal (sent, but perhaps never recorded here: a
   * crash or an error between the provider accepting it and our record), or null when it lists none
   * (which never settles a send that wasn't answered). Throws when it can't tell. Ops check this
   * before returning a withdrawal's money to the player.
   */
  findPayout?(p: { withdrawalId: string; amount: Cents; createdAt?: Date; source?: string | null }): Promise<PayoutState | null>;
}

/** "Pays" instantly. Dev and test only. */
export const fakePayouts: PayoutsProvider = {
  name: 'fake',
  auto: false,
  async payoutAccountLinkUrl() {
    return 'https://example.com/fake-bank-link';
  },
  async payoutAccount() {
    return { token: 'fake_bank', label: 'Test bank ••0000' };
  },
  async sendPayout({ withdrawalId }) {
    return { reference: `fake:${withdrawalId}` };
  },
};

/**
 * Withdrawals paid by hand: bank details by email, ops send the transfer and record it with
 * `ops wd:pay <id> <reference>`.
 */
export function manualPayouts(opts: { supportEmail: string }): PayoutsProvider {
  return {
    name: 'manual',
    auto: false,
    async payoutAccountLinkUrl() {
      return `mailto:${opts.supportEmail}?subject=${encodeURIComponent('Wildcard withdrawal: bank details')}`;
    },
    async payoutAccount() {
      return { token: 'manual', label: 'Bank transfer (we confirm details by email)' };
    },
    async sendPayout({ withdrawalId }) {
      throw new Error(`Payouts are manual: send the bank transfer, then \`ops wd:pay ${withdrawalId} <reference>\``);
    },
  };
}

/**
 * withdrawals.payout_transfer_id while a transfer into the sub-account is being asked for, before
 * the provider's id is known (a crash or a lost answer leaves it): resolved with findTransfer.
 */
export const TRANSFER_STARTED = 'started';

/** Withdrawals the API pays itself through Whop: to a recipient of ours, or from the player's sub-account. */
export const WHOP_PAYOUT_METHODS = ['whop_bank', 'whop_own'] as const;

/** The withdrawal's own copy of where it goes (fixed when it was requested). */
export function accountOf(w: { payoutMethod: string | null; payoutAddress: string | null; payoutSource?: string | null; payoutLabel?: string | null }): PayoutAccount | null {
  if (!w.payoutAddress) return null;
  if (w.payoutMethod === 'whop_bank') return { token: w.payoutAddress, label: w.payoutLabel ?? 'Bank' };
  if (w.payoutMethod === 'whop_own' && w.payoutSource) return { token: w.payoutAddress, label: w.payoutLabel ?? 'Payout method', source: w.payoutSource };
  return null;
}

/**
 * True while a whop_own withdrawal's money sits in the player's sub-account: transferred there and
 * not brought back. Refunding the withdrawal then would pay the player twice.
 */
export const moneyInSubAccount = (w: { payoutMethod: string | null; payoutTransferId?: string | null; payoutReturnTransferId?: string | null }): boolean =>
  w.payoutMethod === 'whop_own' && !!w.payoutTransferId && !w.payoutReturnTransferId;

const inFlight = new Set<string>();

/** Longer than every provider call of one send added up (sendPayout's timeouts). */
const CLAIM_MS = 10 * 60_000;

/** Nothing sent yet: from here on, a send there is no record of is one that was never made. */
const NOTHING_SENT: PayoutSend = { key: '', body: null, first: true, quotedAt: null, firstSentAt: null, sentAt: null, resolvedAt: new Date(0).toISOString() };

/**
 * Claim a requested withdrawal for one send, across every container and ops process. A sender
 * that dies mid-send leaves the claim to expire; what it sent is on the withdrawal (saveSend). One
 * tried by a version that saved nothing (triedUnsaved) gets an open send with nothing to repeat.
 */
async function claimForSend(ctx: CoreContext, id: string): Promise<WithdrawalRow | null> {
  const now = ctx.now();
  const t = schema.withdrawals;
  return inTransaction(ctx.db, async (tx) => {
    const [w] = await tx.select().from(t).where(eq(t.id, id)).for('update');
    if (!w || w.status !== 'requested' || (w.payoutClaimedUntil && w.payoutClaimedUntil >= now)) return null;
    const at = (w.payoutClaimedUntil ?? now).toISOString();
    const lost: PayoutSend = { key: '', body: null, first: false, quotedAt: null, firstSentAt: at, sentAt: at, resolvedAt: null };
    const moving = w.payoutTransferId === TRANSFER_STARTED;
    const [row] = await tx
      .update(t)
      .set({
        payoutClaimedUntil: new Date(now.getTime() + CLAIM_MS),
        ...(w.payoutSend ? {} : { payoutSend: triedUnsaved(w) && !moving ? lost : NOTHING_SENT }),
        ...(moving && !w.payoutTransferSend ? { payoutTransferSend: lost } : {}),
      })
      .where(eq(t.id, id))
      .returning();
    return row ?? null;
  });
}

/** This claim, still held: a sender that outlived its claim must not write over, or let go of, the next one's. */
const claimedBy = (w: WithdrawalRow) => and(eq(schema.withdrawals.id, w.id), eq(schema.withdrawals.payoutClaimedUntil, w.payoutClaimedUntil!));

/** The same send, in the same state: not repeated, replaced, resolved or refused since. */
const sameSend = (a: PayoutSend | null, b: PayoutSend | null): boolean => a?.key === b?.key && a?.sentAt === b?.sentAt && a?.resolvedAt === b?.resolvedAt && !a?.refused === !b?.refused;

/** The withdrawal is still as `w` has it: the same claim, sends and transfers. (A webhook may have named its payout.) */
const asRead = (row: WithdrawalRow, w: WithdrawalRow): boolean =>
  row.status === w.status &&
  (row.status !== 'requested' || row.payoutClaimedUntil?.getTime() === w.payoutClaimedUntil?.getTime()) &&
  sameSend(row.payoutSend, w.payoutSend) &&
  sameSend(row.payoutTransferSend, w.payoutTransferSend) &&
  row.payoutTransferId === w.payoutTransferId &&
  row.payoutReturnTransferId === w.payoutReturnTransferId;

const unlessSuperseded = (w: WithdrawalRow) => (row: WithdrawalRow) => {
  if (!asRead(row, w)) throw new Superseded();
};

type Writes = Partial<Pick<WithdrawalRow, 'payoutSend' | 'payoutTransferSend' | 'payoutTransferId' | 'payoutReturnTransferId'>>;

/**
 * The one way a withdrawal's sends and transfers are written: only over what `w` was read or last
 * written as (else Superseded, and the worker stops). `ok`: what else must hold of it now.
 */
async function writeOver(ctx: CoreContext, w: WithdrawalRow, set: Writes, ok: (row: WithdrawalRow) => boolean = () => true, also?: (tx: Tx) => Promise<void>): Promise<void> {
  await inTransaction(ctx.db, async (tx) => {
    const [row] = await tx.select().from(schema.withdrawals).where(eq(schema.withdrawals.id, w.id)).for('update');
    if (!row || !asRead(row, w) || !ok(row)) throw new Superseded();
    await tx.update(schema.withdrawals).set(set).where(eq(schema.withdrawals.id, w.id));
    await also?.(tx);
  });
  Object.assign(w, set);
}

/**
 * Money may be asked for now: the claim hasn't run out, no payout is known (a webhook can name one at any
 * moment), and the money isn't back with us (then only the refund is left).
 */
const maySend = (ctx: CoreContext) => (row: WithdrawalRow) => row.status === 'requested' && !row.reference && !row.payoutReturnTransferId && !!row.payoutClaimedUntil && row.payoutClaimedUntil > ctx.now();

/**
 * The provider's no to the send in flight. Kept too when all that changed since is that a person recorded the
 * money as back (wd:returned); the worker stops there all the same, and the next try goes on from both.
 */
async function writeRefusal(ctx: CoreContext, w: WithdrawalRow, payoutSend: PayoutSend | null): Promise<void> {
  try {
    await writeOver(ctx, w, { payoutSend });
  } catch (err) {
    if (!(err instanceof Superseded) || w.payoutReturnTransferId) throw err;
    const [now] = await ctx.db.select({ back: schema.withdrawals.payoutReturnTransferId }).from(schema.withdrawals).where(eq(schema.withdrawals.id, w.id));
    if (now?.back) await writeOver(ctx, { ...w, payoutReturnTransferId: now.back }, { payoutSend });
    throw err;
  }
}

async function releaseClaim(ctx: CoreContext, w: WithdrawalRow): Promise<void> {
  await ctx.db.update(schema.withdrawals).set({ payoutClaimedUntil: null }).where(claimedBy(w));
}

/**
 * How a transfer of this withdrawal is saved before it goes, either way (into the sub-account while
 * it is being sent; back out of it, also after a paid one came back), and settled.
 */
export function transferHooks(ctx: CoreContext, w: WithdrawalRow): Pick<TransferLegParams, 'transferId' | 'transferSend' | 'onTransferSending' | 'onTransferOver'> {
  return {
    transferId: w.payoutTransferId === TRANSFER_STARTED ? null : w.payoutTransferId,
    transferSend: w.payoutTransferSend,
    onTransferSending: (send) => {
      const out = send.key.includes(':transfer:out');
      // Recorded from then on as money in the sub-account: it can't be refunded until it's known.
      return writeOver(ctx, w, { payoutTransferSend: send, ...(out ? { payoutTransferId: TRANSFER_STARTED } : {}) }, (row) =>
        !row.payoutReturnTransferId && (out ? maySend(ctx)(row) && (!row.payoutTransferId || row.payoutTransferId === TRANSFER_STARTED) : row.status === 'paid' || (!!row.payoutClaimedUntil && row.payoutClaimedUntil > ctx.now())),
      );
    },
    onTransferOver: async (key) => {
      if (w.payoutTransferSend?.key !== key) return;
      await writeOver(ctx, w, { payoutTransferSend: resolveSend(w.payoutTransferSend, ctx.now()), ...(key.includes(':transfer:out') ? { payoutTransferId: null } : {}) });
    },
  };
}

/** The money is back from the sub-account. */
export const recordReturned = (ctx: CoreContext, w: WithdrawalRow, transferId: string): Promise<void> =>
  writeOver(ctx, w, { payoutReturnTransferId: transferId, payoutTransferSend: resolveSend(w.payoutTransferSend, ctx.now()) }, (row) => !row.payoutReturnTransferId);

/** The transfer into the sub-account is this one. */
const recordTransfer = (ctx: CoreContext, w: WithdrawalRow, transferId: string): Promise<void> => writeOver(ctx, w, { payoutTransferId: transferId, payoutTransferSend: resolveSend(w.payoutTransferSend, ctx.now()) });

/**
 * ops wd:returned: a person moved the money back in the provider's dashboard. Taken only when that
 * transfer can be this withdrawal's and no other's: from then on nothing is sent for it (maySend), and a refund follows.
 */
export async function recordReturnedByHand(ctx: CoreContext, payouts: PayoutsProvider, id: string, transferId: string, ours: string | null): Promise<void> {
  const t = schema.withdrawals;
  const [w] = await ctx.db.select().from(t).where(eq(t.id, id));
  if (!w) throw new Error('No such withdrawal');
  if (!moneyInSubAccount(w)) throw new Error(`Nothing to record: ${w.payoutTransferId ? `already back (${w.payoutReturnTransferId})` : 'no money was moved to a sub-account'}`);
  if (!payouts.transferState) throw new Error(`Payouts are ${payouts.name}: there is no transfer to check`);
  // What went in has to be known before anything can be its way back (throws when it isn't).
  await settleStartedTransfer(ctx, payouts, w);
  const s = await payouts.transferState(transferId);
  if (openSend(w.payoutTransferSend) && s.withdrawalId !== id) throw new Error(`Our own transfer back is unanswered and may still be made: once that is known (or closed: ${notMadeCommand(w)}), record this one`);
  const wrong = [
    s.id !== transferId && `reads as ${s.id ?? 'no transfer'}`,
    s.status !== 'succeeded' && `is ${s.status}, not succeeded`,
    s.origin !== w.payoutSource && `came from ${s.origin ?? 'nowhere'}, not the player's sub-account ${w.payoutSource}`,
    (!ours || s.destination !== ours) && `went to ${s.destination ?? 'nowhere'}, not our account`,
    s.amountCents !== w.amountCents && `moved ${s.amountCents === null ? 'an unknown amount' : formatUsd(s.amountCents)}, not ${formatUsd(w.amountCents)}`,
    s.withdrawalId && s.withdrawalId !== id && `is for withdrawal ${s.withdrawalId}`,
    (!s.createdAt || s.createdAt < w.createdAt) && `was made ${s.createdAt ? 'before this withdrawal was asked for' : 'at a time Whop does not say'}`,
  ].filter(Boolean);
  if (wrong.length) throw new Error(`Not recorded: Whop's transfer ${transferId} ${wrong.join('; ')}.`);
  await writeOver(ctx, w, { payoutReturnTransferId: transferId, payoutTransferSend: resolveSend(w.payoutTransferSend, ctx.now()) }, (row) => !row.payoutReturnTransferId, async (tx) => {
    // Two at once can't both take it.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${transferId}))`);
    const [other] = await tx.select({ id: t.id }).from(t).where(and(ne(t.id, id), or(eq(t.payoutReturnTransferId, transferId), eq(t.payoutTransferId, transferId)))).limit(1);
    if (other) throw new Error(`Not recorded: Whop's transfer ${transferId} is already withdrawal ${other.id}'s.`);
  });
}

/**
 * Record the payout the provider has. Never over another one on record, or after a refund: the player
 * may have the money twice, so ops hear at once. False then.
 */
async function recordPaid(ctx: CoreContext, provider: string, w: WithdrawalRow, reference: string, log: FastifyBaseLogger): Promise<boolean> {
  let why: string;
  let done = false;
  try {
    const paid = await markWithdrawalPaid(ctx, { type: 'system', name: provider }, w.id, reference, { afterSend: true, check: unlessSuperseded(w) });
    done = paid.reference === reference;
    if (done && !paid.payoutReturnTransferId) return true;
    why = done ? `its money was also moved back to us (${paid.payoutReturnTransferId}), so it was paid from other money of the player's` : `it is recorded as paid by ${paid.reference}`;
  } catch (err) {
    const [now] = await ctx.db.select().from(schema.withdrawals).where(eq(schema.withdrawals.id, w.id));
    if (!now || !(isDomainError(err) || err instanceof Superseded)) throw err;
    // Another worker has the same send, or the same record, and settles it. Changed otherwise, a person must look.
    const same = sameSend(now.payoutSend, w.payoutSend) || (!!openSend(now.payoutSend)?.key && now.payoutSend?.key === w.payoutSend?.key);
    if (err instanceof Superseded && now.status === 'requested' && same && (!now.reference || now.reference === reference)) throw err;
    why = now.reference ? `it is ${now.status}, with payout ${now.reference} on record` : `it is ${now.status}`;
  }
  log.error({ withdrawalId: w.id, payout: reference, why }, 'the provider has a payout that is not the one on record');
  await sendAlertSafely(
    ctx.alerts,
    {
      severity: 'critical',
      code: 'WITHDRAWAL_PAYOUT_MISMATCH',
      message: `${provider} has payout ${reference} for withdrawal ${w.id} (${formatUsd(w.amountCents)}), but ${why}. ${done ? 'It is recorded as paid. The player may be owed that money' : 'Nothing was changed. The player may have the money twice'}: check ${provider} now.`,
      data: { withdrawalId: w.id, userId: w.userId, payoutId: reference },
    },
    (err) => log.error({ err, withdrawalId: w.id }, 'could not send payout mismatch alert'),
  );
  return done;
}

export type PayResult = 'paid' | 'rejected' | 'retry' | 'skipped';

/** The stop for every payout: `flag:set payouts '*' off` (undo: `on`, or `clear`). */
export const PAYOUTS_FLAG = 'payouts';
/** Why a withdrawal waits while payouts are stopped (the WITHDRAWALS_NOT_PAID alert carries it). */
const PAUSED_WHY = "payouts are stopped (flag:set payouts '*' off): nothing leaves; flag:set payouts '*' on sends it";

/**
 * Whether ops stopped every payout (flag:set payouts '*' off). Nothing leaves our Whop balance or a
 * player's sub-account; withdrawals stay "requested" (the player sees "Processing") and go
 * out by themselves at the next tick after it's switched back on. Requests are still taken (to stop
 * those too: flag:set withdrawals US off). Before 2026-12-19 only the "frozen" mode, the whole site
 * down, stopped queued payouts.
 */
export const payoutsStopped = async (ctx: CoreContext): Promise<boolean> => !(await globalFlag(ctx, PAYOUTS_FLAG, true));

/** The bank checks the player's name on a typed-in account: `flag:set bank_name_check '*' on`. Off until ops turn it on (runbook 4.5). */
export const BANK_NAME_CHECK_FLAG = 'bank_name_check';
export const bankNameCheckOn = (ctx: CoreContext): Promise<boolean> => globalFlag(ctx, BANK_NAME_CHECK_FLAG, false);

/** Flags read for every payout at once: only their "*" row counts. */
export const PAYOUT_FLAGS: readonly string[] = [PAYOUTS_FLAG, BANK_NAME_CHECK_FLAG];

async function globalFlag(ctx: CoreContext, flag: string, fallback: boolean): Promise<boolean> {
  const rows = await ctx.db
    .select({ flag: schema.featureFlags.flag, region: schema.featureFlags.region, enabled: schema.featureFlags.enabled })
    .from(schema.featureFlags)
    .where(eq(schema.featureFlags.flag, flag));
  return resolveFlag(rows, flag, null, fallback);
}

/**
 * Pay a requested withdrawal through an automatic provider: paid (reference recorded), rejected
 * and refunded when the provider refuses it for good, or left requested for the next tick to retry.
 * Never runs twice at once for one withdrawal, across containers (claimForSend; the provider's
 * existing-payout check backs this up).
 */
export async function payWithdrawal(ctx: CoreContext, payouts: PayoutsProvider, withdrawalId: string, log: FastifyBaseLogger): Promise<PayResult> {
  if (!payouts.auto || inFlight.has(withdrawalId)) return 'skipped';
  if (await payoutsStopped(ctx)) {
    lastWhy.set(withdrawalId, PAUSED_WHY);
    return 'retry';
  }
  inFlight.add(withdrawalId);
  try {
    const [open] = await ctx.db.select().from(schema.withdrawals).where(eq(schema.withdrawals.id, withdrawalId));
    const account = open ? accountOf(open) : null;
    if (!open || open.status !== 'requested' || !account) return 'skipped';
    // As it is once claimed: what the sender before this one left (its send, its transfer) counts.
    const w = await claimForSend(ctx, open.id);
    if (!w) return 'skipped';
    const result = await sendClaimed(ctx, payouts, w, account, log).catch((err: unknown) => {
      if (err instanceof Superseded) {
        log.warn({ withdrawalId: w.id }, 'this sender was overtaken; it stops, and the withdrawal goes on without it');
        return 'unknown' as const;
      }
      log.error({ err, withdrawalId: w.id }, 'payout failed; the claim expires and a later tick retries it');
      return alertPayoutError(ctx, payouts, w, err, log).then(() => 'unknown' as const);
    });
    // An unknown outcome (a timeout, a crash after the provider took it) keeps the claim until it
    // expires, so nobody resends before the provider's own payout list can show the first one.
    if (result === 'unknown') return 'retry';
    await releaseClaim(ctx, w).catch((err: unknown) => log.error({ err, withdrawalId: w.id }, 'could not release the payout claim; it expires by itself'));
    return result;
  } finally {
    inFlight.delete(withdrawalId);
  }
}

async function sendClaimed(
  ctx: CoreContext,
  payouts: PayoutsProvider,
  w: typeof schema.withdrawals.$inferSelect,
  account: PayoutAccount,
  log: FastifyBaseLogger,
): Promise<PayResult | 'unknown'> {
  {
    // A refund or chargeback (reverseDeposit), ops user:hold or user:block can land while a payout
    // waits for Whop's balance: check right before any money leaves. It stays "requested" (the player sees "On hold")
    // until ops release the hold (user:release) or reject the withdrawal (wd:reject).
    const hold = await holdStateOf(ctx.db, w.userId);
    if (!hold || hold.blockedAt || hold.paymentsHoldAt || hold.deletedAt) {
      // A transfer into the sub-account was being asked for when the last try ended: find out
      // whether Whop made it, so the record says where the money is (until then it can't be refunded).
      await settleStartedTransfer(ctx, payouts, w).catch((err: unknown) => log.error({ err, withdrawalId: w.id }, 'could not tell whether a transfer to the sub-account was made; it stays unrefundable'));
      // Sent before the hold landed, but never recorded here (the provider accepted it, then our
      // record failed)? Then it is paid, hold or not: say so, or it sits "requested" for good and
      // rejecting it would pay the player twice.
      const sent = await payoutOnRecord(payouts, w).catch((err: unknown) => {
        log.error({ err, withdrawalId: w.id }, 'could not ask the provider whether a held withdrawal was already sent');
        return null;
      });
      if (sent && sent.phase !== 'bounced') {
        if (!(await recordPaid(ctx, payouts.name, w, sent.reference, log))) return 'unknown';
        await payoutOver(ctx, w.id, log);
        await recordPayoutSent(ctx, payouts.name, w, sent.reference, sent, log).catch((err: unknown) => log.error({ err, withdrawalId: w.id }, 'could not record the sent payout\'s state; the next tick asks the provider'));
        return 'paid';
      }
      log.warn({ withdrawalId: w.id, userId: w.userId, reason: hold?.holdReason ?? null }, 'withdrawal held; not paying');
      const held = `the account is on hold${hold?.holdReason ? ` (${hold.holdReason})` : ''}`;
      if (moneyInSubAccount(w)) {
        // The player can reach money in their own sub-account at Whop: ops hear now, not in 30 minutes.
        const why = `${held}, and its money (transfer ${w.payoutTransferId}) is already in the player's Whop sub-account ${w.payoutSource}, where they can reach it: transfer it back to ours in Whop and record it (wd:returned ${w.id} <ctt_…>), or release the hold (user:release)`;
        lastWhy.set(w.id, why);
        const heldAt = ctx.now();
        const heldKey = heldInSubKey(w.id);
        if (await reminderDue(ctx.db, heldKey, heldAt, UNPAID_REMIND_EVERY_MS, (err) => log.error({ err, withdrawalId: w.id }, 'could not read the reminder; telling ops anyway'))) {
          await sendReminderAlert(
            ctx.db,
            ctx.alerts,
            [heldKey],
            heldAt,
            {
              severity: 'critical',
              code: 'WITHDRAWAL_HELD_IN_SUB_ACCOUNT',
              message: `Withdrawal ${w.id} for ${formatUsd(w.amountCents)}: ${why}.`,
              data: { withdrawalId: w.id, userId: w.userId, transferId: w.payoutTransferId, source: w.payoutSource, holdReason: hold?.holdReason ?? null },
            },
            (alertErr) => log.error({ err: alertErr, withdrawalId: w.id }, 'could not send held-in-sub-account alert'),
          );
        }
      } else {
        lastWhy.set(w.id, `${held}: release it (user:release) or reject the withdrawal (wd:reject)`);
      }
      await setWaitingFor(ctx, w, null);
      return 'skipped';
    }
    const actor: Actor = { type: 'system', name: payouts.name };
    const lastSent = () => `${w.payoutSend?.sentAt} ${w.payoutTransferSend?.sentAt}`;
    const before = lastSent();
    // Read as it is sent: switched off, the ones already waiting go without the check too.
    const checkName = w.payoutNameCheck !== null && (await bankNameCheckOn(ctx));
    try {
      const { reference, state } = await payouts.sendPayout({
        withdrawalId: w.id,
        userId: w.userId,
        amount: w.amountCents,
        account,
        createdAt: w.createdAt,
        ...(checkName ? { nameConfirmed: w.payoutNameCheck === 'confirmed' } : {}),
        reference: w.reference,
        send: w.payoutSend,
        // Saved before it is sent; when it can't be, nothing is sent.
        onSending: (send) => writeOver(ctx, w, { payoutSend: send }, maySend(ctx)),
        onSendOver: async (key) => {
          if (w.payoutSend?.key === key) await writeRefusal(ctx, w, resolveSend(w.payoutSend, ctx.now()));
        },
        onRefused: (refused) => writeRefusal(ctx, w, { ...resolveSend(w.payoutSend ?? NOTHING_SENT, ctx.now())!, refused }),
        onRefusalDropped: () => writeOver(ctx, w, { payoutSend: { ...w.payoutSend!, refused: null } }),
        ...transferHooks(ctx, w),
        returnedId: w.payoutReturnTransferId,
        // Recorded the moment the money moves, before the payout is asked for: from then on the
        // withdrawal can't be refunded until the money is back (moneyInSubAccount).
        onTransfer: (transferId) => recordTransfer(ctx, w, transferId),
        onReturned: (transferId) => recordReturned(ctx, w, transferId),
        // Never in the money's way: a failed write only loses the words (the WHOP_REFUSED alert has them too).
        onRefusing: (why) =>
          writeAudit(ctx.db, { actor, action: PAYOUT_REFUSED_AUDIT, entityType: 'withdrawal', entityId: w.id, reason: why.slice(0, 500) }).catch((err: unknown) =>
            log.error({ err, withdrawalId: w.id }, 'could not record why the payout was refused'),
          ),
        onTransferFailed: (refused) => writeOver(ctx, w, { payoutTransferId: null, payoutTransferSend: resolveSend(w.payoutTransferSend, ctx.now()), payoutSend: { ...(w.payoutSend ?? NOTHING_SENT), refused } }),
      });
      // The provider has the payout: recorded even if the account was put on hold a moment ago.
      if (!(await recordPaid(ctx, payouts.name, w, reference, log))) return 'unknown';
      await payoutOver(ctx, w.id, log);
      // Where it is and when it lands, and ops hear it went out. Extras: the payout is already recorded.
      await recordPayoutSent(ctx, payouts.name, w, reference, state, log).catch((err: unknown) => log.error({ err, withdrawalId: w.id }, 'could not record the sent payout\'s state; the next tick asks the provider'));
      return 'paid';
    } catch (err) {
      if (err instanceof Superseded) throw err;
      if (err instanceof PayoutRefused) {
        // Refused on an earlier try (its money took a while to come back): that try's words, not ours.
        const why = err.earlier ? ((await refusedBefore(ctx, w.id).catch(() => null)) ?? err.message) : err.message;
        // Never refund while the money sits in the player's sub-account (the provider brings it back
        // before refusing; this is the second lock on that door). Read fresh: the record is the truth.
        const [fresh] = await ctx.db.select().from(schema.withdrawals).where(eq(schema.withdrawals.id, w.id));
        if (!fresh || moneyInSubAccount(fresh)) {
          const stuck = new Error(`${payouts.name} refused the payout (${err.message}), but the money is still in the player's Whop sub-account ${w.payoutSource ?? ''}: not refunded. Transfer it back, then reject the withdrawal.`);
          log.error({ err: stuck, withdrawalId: w.id }, 'refused payout with the money still in the sub-account');
          await setWaitingFor(ctx, w, null);
          await alertPayoutError(ctx, payouts, w, stuck, log);
          return 'unknown';
        }
        await rejectWithdrawal(ctx, actor, w.id, `${payouts.name} refused the payout: ${why}`.slice(0, 500), {
          duringSend: true,
          bounced: err.reference ?? undefined,
          check: unlessSuperseded(w),
          withMoney: async (tx) => {
            if (err.nameUnconfirmed) await tx.update(schema.withdrawals).set({ payoutNameCheck: 'unconfirmed' }).where(eq(schema.withdrawals.id, w.id));
          },
        });
        await payoutOver(ctx, w.id, log);
        await sendAlertSafely(
          ctx.alerts,
          {
            severity: 'warning',
            code: 'WITHDRAWAL_PAYOUT_REFUSED',
            message: `${payouts.name} refused withdrawal ${w.id}; it was rejected and the money is back in the balance`,
            data: { withdrawalId: w.id, userId: w.userId, reason: why },
          },
          (alertErr) => log.error({ err: alertErr, withdrawalId: w.id }, 'could not send payout-refused alert'),
        );
        return 'rejected';
      }
      if (err instanceof PayoutWaiting) {
        log.info({ withdrawalId: w.id, reason: err.message, waitingFor: err.waitingFor }, 'payout waiting; the next tick retries it');
        lastWhy.set(
          w.id,
          err.waitingFor === 'funds'
            ? `waiting on ${payouts.name} (${err.message.slice(0, 200)}): its balance is short; it goes out on its own once ${payouts.name} can pay it, so top the balance up to send it now`
            : `waiting on ${payouts.name} (${err.message.slice(0, 200)}): it goes out on its own once the transfer to the player's sub-account settles`,
        );
        await setWaitingFor(ctx, w, err.waitingFor === 'funds' ? 'funds' : null);
        if (err.waitingFor === 'funds') await tellOpsShortOfFunds(ctx, payouts, w, err, log).catch((e: unknown) => log.error({ err: e }, 'could not tell ops the balance is short'));
        return 'retry';
      }
      log.error({ err, withdrawalId: w.id }, 'payout failed; the claim expires and a later tick retries it');
      await setWaitingFor(ctx, w, null);
      await alertPayoutError(ctx, payouts, w, err, log);
      // Only looked: nothing went out that the claim should wait for (and wd:unresolved needs it free).
      return err instanceof PayoutUnresolved && lastSent() === before ? 'retry' : 'unknown';
    }
  }
}

/**
 * ops wd:reclaim (M11): a requested withdrawal whose money sits in the player's Whop sub-account
 * (held, or its payout refused there) is brought back to our balance and rejected, so the money is
 * in the player's Wildcard balance once, in one step. Before, ops moved it in Whop's dashboard and
 * recorded it with wd:returned. Claims the withdrawal first, so no payout of it can leave meanwhile.
 * A transfer back that is still processing (PayoutWaiting) is found again by the next run.
 */
export async function reclaimWithdrawal(ctx: CoreContext, payouts: PayoutsProvider, actor: Actor, id: string, reason: string): Promise<{ transferId: string; amountCents: Cents }> {
  if (!payouts.reclaim) throw new Error(`Payouts are ${payouts.name}: there is no sub-account to bring money back from`);
  const [w] = await ctx.db.select().from(schema.withdrawals).where(eq(schema.withdrawals.id, id));
  if (!w) throw new Error('No such withdrawal');
  if (w.status !== 'requested') {
    throw new Error(`Withdrawal is ${w.status}: ${w.status === 'paid' ? 'a payout that bounces is brought back by the 5-minute tick (or wd:check)' : 'nothing to bring back'}`);
  }
  await settleStartedTransfer(ctx, payouts, w);
  if (!moneyInSubAccount(w) || !w.payoutSource) {
    throw new Error(`Nothing in the player's sub-account: ${w.payoutTransferId ? `already back (${w.payoutReturnTransferId})` : 'no money was moved there'}. Use wd:reject.`);
  }
  const claimed = await claimForSend(ctx, w.id);
  if (!claimed) throw new Error('A payout of this withdrawal is being sent right now: try again in 10 minutes');
  try {
    // Already paid out of the sub-account (recorded or not): there is nothing there to bring back.
    const bounced = await ruleOutPayout(payouts, claimed, (sent) => `${payouts.name} already has payout ${sent.reference} for it (${sent.status}): it was sent, nothing to bring back. The tick records it as paid.`);
    const back = await payouts.reclaim({ withdrawalId: w.id, userId: w.userId, source: w.payoutSource, amount: w.amountCents, createdAt: w.createdAt, ...transferHooks(ctx, claimed) });
    await recordReturned(ctx, claimed, back);
    await rejectWithdrawal(ctx, actor, w.id, reason, { duringSend: true, bounced, check: unlessSuperseded(claimed) });
    return { transferId: back, amountCents: w.amountCents };
  } finally {
    await releaseClaim(ctx, claimed);
  }
}

/** The payout the provider has for a withdrawal: the one its webhook named, unless that came back and another is on its way. */
async function payoutOnRecord(payouts: PayoutsProvider, w: WithdrawalRow): Promise<PayoutState | null> {
  const named = w.reference ? ((await payouts.payoutState?.(w.reference)) ?? null) : null;
  const wrong = named && mismatch(w, named);
  if (wrong) throw new PayoutUnresolved(`${payouts.name}'s payout ${w.reference} can't be taken for withdrawal ${w.id}'s: ${wrong}`);
  if (named && named.phase !== 'bounced') return named;
  return (await payouts.findPayout?.({ withdrawalId: w.id, amount: w.amountCents, createdAt: w.createdAt, source: w.payoutSource })) ?? named;
}

/**
 * Before a person refunds a withdrawal or pays it by hand: throws while the provider has a payout for
 * it, can't say, or was sent one whose outcome isn't known (whatever provider is set now). Returns the
 * payout that came back, when there was one.
 */
export async function ruleOutPayout(payouts: PayoutsProvider, w: WithdrawalRow, alreadySent: (sent: PayoutState) => string): Promise<string | undefined> {
  const found = await payoutOnRecord(payouts, w);
  if (found && found.phase !== 'bounced') throw new Error(alreadySent(found));
  if (isUnresolved(w)) {
    throw new Error(`Money for this withdrawal was sent and it isn't known whether it went out, so it can't be refunded or paid by hand. The jobs tick settles it once ${payouts.name} says. If its dashboard shows there is none: ${notMadeCommand(w)}`);
  }
  if (!payouts.findPayout && w.payoutSend?.key) throw new Error(`Payouts are ${payouts.name} now, which can't be asked about what was sent before: run this with the provider this withdrawal was sent through`);
  return found?.reference;
}

/**
 * ops wd:return: whether a paid withdrawal really came back, by the provider's own record of its payout
 * (`said` is that record in words). Throws unless the provider says it failed, was canceled or came back,
 * or, for one it finished (a bank can send money back later) or never had (paid by hand), a person
 * says the bank sent it back. Money moved to the player's own account must be back with us as well (moneyInSubAccount:
 * the caller and reversePaidWithdrawal refuse it). One a person made at the provider without naming the withdrawal needs that person too.
 */
export async function assertCameBack(ctx: CoreContext, payouts: PayoutsProvider, w: WithdrawalRow, bankSentBack: boolean, tell: (said: string) => void): Promise<string> {
  const ref = w.reference ?? '';
  if (!payouts.payoutState && /^wdrl_/.test(ref)) throw new Error(`Payouts are ${payouts.name} now, which can't be asked about payout ${ref}: run this with the provider it was sent through`);
  const state = (await payouts.payoutState?.(ref)) ?? null;
  const said = state ? `payout ${state.reference} is ${state.status}` : `paid by hand (${ref || 'no reference'}): ${payouts.name} has no payout to ask about`;
  tell(said);
  const byHand = !!state && (await paidByHand(ctx, w, state));
  const wrong = state && (state.reference !== ref ? `${ref} was asked for` : byHand ? mismatchByHand(w, state) : mismatch(w, state));
  if (wrong) throw new Error(`Not returned: ${said}, and it can't be taken for this withdrawal's: ${wrong}`);
  if (state && state.phase !== 'bounced' && state.phase !== 'arrived') throw new Error(`Not returned: ${said}, so the money may still arrive. Once ${payouts.name} says it came back, the jobs tick returns it`);
  if ((byHand || state?.phase !== 'bounced') && !bankSentBack) throw new Error(`Not returned: ${said}. Only if the bank sent the money back and you have seen it: ${bankSentBackCommand(w)}`);
  return said;
}

/** Whether money sent for this withdrawal may be out without our knowing. */
export const isUnresolved = (w: WithdrawalRow): boolean => !!(openSend(w.payoutSend) || openSend(w.payoutTransferSend)) || triedUnsaved(w);

/**
 * A withdrawal left with TRANSFER_STARTED (a crash or a lost answer while the transfer was asked
 * for): record the transfer the provider made. Throws while it lists none, which proves nothing: the
 * marker stays, and the withdrawal stays unrefundable.
 */
export async function settleStartedTransfer(ctx: CoreContext, payouts: PayoutsProvider, w: WithdrawalRow): Promise<void> {
  if (w.payoutTransferId !== TRANSFER_STARTED || !w.payoutSource || !payouts.findTransfer) return;
  const found = await payouts.findTransfer({ withdrawalId: w.id, amount: w.amountCents, source: w.payoutSource, createdAt: w.createdAt });
  if (!found) throw new PayoutUnresolved(`A transfer to the player's sub-account was sent and it isn't known whether ${payouts.name} made it. If its dashboard shows there is none: ${notMadeCommand(w)}`);
  await recordTransfer(ctx, w, found);
}

/** As a person pastes it: no `$` or comma for a shell to read. */
const notMadeCommand = (w: { id: string; amountCents: Cents }): string => `ops wd:unresolved ${w.id} --not-made --confirm ${(Number(w.amountCents) / 100).toFixed(2)}`;

/** How long after a send was last tried a person can say it made nothing: the provider's list may be slow to show it. */
const NOT_MADE_AFTER_MS = 24 * 60 * 60_000;

/**
 * ops wd:unresolved: a person looked at the provider and there is no such payout or transfer. Refused
 * within a day of the last send and while the provider lists it; then the send is closed, and the next
 * tick may send a new one.
 */
export async function resolveNotMade(ctx: CoreContext, payouts: PayoutsProvider, actor: Actor, id: string): Promise<'payout' | 'transfer'> {
  const t = schema.withdrawals;
  const [w] = await ctx.db.select().from(t).where(eq(t.id, id));
  if (!w) throw new Error('No such withdrawal');
  const transfer = openSend(w.payoutTransferSend);
  const send = transfer ?? openSend(w.payoutSend);
  if (!send) throw new Error(triedUnsaved(w) ? 'The jobs tick looks at this one first: try again after its next run' : 'Nothing is unresolved: every send of this withdrawal was answered');
  const from = new Date(Date.parse(send.sentAt ?? '') + NOT_MADE_AFTER_MS);
  if (!(ctx.now() >= from)) throw new Error(`Last sent less than 24 hours ago: ${payouts.name} may not show it yet. From ${Number.isNaN(from.getTime()) ? 'never' : from.toISOString()}.`);
  if (w.payoutClaimedUntil && w.payoutClaimedUntil > ctx.now()) throw new Error('It is being tried right now: try again in 10 minutes');
  if (!payouts.findPayout || !payouts.findTransfer) throw new Error(`Payouts are ${payouts.name}, which can't be asked: run this with the provider it was sent through`);
  const back = !!transfer && send.key.includes(':transfer:back');
  const found = transfer
    ? await payouts.findTransfer({ withdrawalId: w.id, amount: w.amountCents, source: w.payoutSource!, createdAt: w.createdAt, leg: back ? 'back' : 'out' })
    : await payoutOnRecord(payouts, w).then((s) => (s && s.phase !== 'bounced' ? s.reference : null));
  if (found) throw new Error(`${payouts.name} has it (${found}): it was made. The next tick settles it.`);
  const closed = resolveSend(send, ctx.now());
  await writeOver(
    ctx,
    w,
    transfer ? { payoutTransferSend: closed, ...(back ? {} : { payoutTransferId: null }) } : { payoutSend: closed },
    (row) => row.reference === w.reference && !(row.payoutClaimedUntil && row.payoutClaimedUntil > ctx.now()),
    (tx) => writeAudit(tx, { actor, action: 'withdrawal.send_not_made', entityType: 'withdrawal', entityId: id, reason: `a person checked ${payouts.name}: no ${transfer ? 'transfer' : 'payout'} was made`, after: { key: send.key, firstSentAt: send.firstSentAt, sentAt: send.sentAt } }),
  );
  return transfer ? 'transfer' : 'payout';
}

/** A payout that keeps erroring tells ops again this often. */
const ERROR_ALERT_EVERY_MS = 60 * 60_000;
/** Failing this long (about three tries: an unclear one keeps its claim ten minutes) is no blip: critical. */
const ERROR_CRITICAL_AFTER_MS = 20 * 60_000;

/**
 * What ops were told about each withdrawal, and since when its payout has been failing, kept in
 * Postgres (reminders.ts): before 2026-12-20 these were in memory, so a restart or a second
 * container told ops again (or started the "failing since" clock over).
 */
const errorSinceKey = (id: string) => `withdrawal_payout_failing_since:${id}`;
const errorKey = (id: string) => `withdrawal_payout_error:${id}`;
const errorCriticalKey = (id: string) => `withdrawal_payout_error_critical:${id}`;
const unpaidKey = (id: string) => `withdrawal_unpaid:${id}`;
const heldInSubKey = (id: string) => `withdrawal_held_in_sub:${id}`;

/** The withdrawal is paid or rejected: what ops were told about it, and its wait, are over. */
async function payoutOver(ctx: CoreContext, id: string, log: FastifyBaseLogger): Promise<void> {
  lastWhy.delete(id);
  lastStep.delete(id);
  await forgetReminders(ctx.db, [errorSinceKey(id), errorKey(id), errorCriticalKey(id), unpaidKey(id), heldInSubKey(id)]).catch((err: unknown) => log.error({ err, withdrawalId: id }, 'could not forget the payout reminders'));
  await ctx.db
    .update(schema.withdrawals)
    .set({ payoutWaitingFor: null })
    .where(and(eq(schema.withdrawals.id, id), ne(schema.withdrawals.status, 'requested')))
    .catch((err: unknown) => log.error({ err, withdrawalId: id }, 'could not clear the payout wait'));
}

/** Why the player's withdrawal waits (the app shows it), written only when it changes. */
async function setWaitingFor(ctx: CoreContext, w: WithdrawalRow, waitingFor: 'funds' | null): Promise<void> {
  if (w.payoutWaitingFor === waitingFor) return;
  await ctx.db.update(schema.withdrawals).set({ payoutWaitingFor: waitingFor }).where(claimedBy(w));
  w.payoutWaitingFor = waitingFor;
}

/** One alert per shortfall of our Whop balance (not per withdrawal or retry), and daily while it lasts. */
const SHORT_OF_FUNDS_KEY = 'payouts_short_of_funds';
const SHORT_OF_FUNDS_AGAIN_MS = 24 * 60 * 60_000;

/**
 * Our Whop balance can't pay a withdrawal: it waits until the balance covers it. Ops
 * hear once when it starts (and daily while it lasts, with what all the waiting ones need), not on
 * every try; the shortfall is over when no withdrawal waits for funds (retryWithdrawalPayouts).
 */
async function tellOpsShortOfFunds(ctx: CoreContext, payouts: PayoutsProvider, w: { id: string; amountCents: Cents }, err: PayoutWaiting, log: FastifyBaseLogger): Promise<void> {
  const now = ctx.now();
  if (!(await reminderDue(ctx.db, SHORT_OF_FUNDS_KEY, now, SHORT_OF_FUNDS_AGAIN_MS, (e) => log.error({ err: e }, 'could not read the short-of-funds reminder; telling ops anyway')))) return;
  const [waiting] = await ctx.db
    .select({ count: sql<number>`count(*)::int`, cents: sql<string>`coalesce(sum(${schema.withdrawals.amountCents}), 0)::text` })
    .from(schema.withdrawals)
    .where(and(eq(schema.withdrawals.status, 'requested'), inArray(schema.withdrawals.payoutMethod, [...WHOP_PAYOUT_METHODS]), eq(schema.withdrawals.payoutWaitingFor, 'funds')));
  const count = waiting?.count ?? 1;
  const needed = BigInt(waiting?.cents ?? w.amountCents.toString());
  await sendReminderAlert(ctx.db, ctx.alerts, [SHORT_OF_FUNDS_KEY], now, {
    severity: 'critical',
    code: 'PAYOUTS_SHORT_OF_FUNDS',
    message: `${payouts.name}'s balance can't pay withdrawals: ${err.availableCents === null ? 'too little' : formatUsd(err.availableCents)} available, and ${count === 1 ? `withdrawal ${w.id} needs ${formatUsd(w.amountCents)}` : `${count} waiting withdrawals need ${formatUsd(needed)}`}. They wait (players see "Waiting to send") and go out by themselves once the balance covers them: top up the ${payouts.name} balance.`,
    data: { withdrawalId: w.id, amountCents: w.amountCents.toString(), availableCents: err.availableCents?.toString() ?? null, waiting: count, neededCents: needed.toString() },
  });
}

/**
 * A payout attempt ended in an error nobody planned for (not a refusal, not a wait for funds). It
 * is retried, but a retry that fails the same way every time pays nobody: ops hear about the first
 * failure (often a blip), again once it has failed for twenty minutes (it isn't one, so critical)
 * and then hourly, each with why. Until 2026-12-11 these only reached the log,
 * and a withdrawal sat unpaid.
 */
async function alertPayoutError(ctx: CoreContext, payouts: PayoutsProvider, w: { id: string; userId: string; amountCents: Cents } & Partial<WithdrawalRow>, err: unknown, log: FastifyBaseLogger): Promise<void> {
  const now = ctx.now();
  const onDbError = (e: unknown) => log.error({ err: e, withdrawalId: w.id }, 'could not read the payout-error reminder');
  const reason = (err instanceof Error ? err.message : String(err)).slice(0, 500);
  try {
    const since = await firstSeenAt(ctx.db, errorSinceKey(w.id), now, onDbError);
    const forMs = now.getTime() - since.getTime();
    const minutes = Math.round(forMs / 60_000);
    const why = `${payouts.name} is failing (${reason.slice(0, 300)}), ${minutes >= 1 ? `for ${minutes} minutes` : 'since just now'}`;
    const step = w.payoutReturnTransferId
      ? `its money is back with us, so \`ops wd:reject ${w.id} <reason>\` refunds it`
      : openSend(w.payoutSend) || openSend(w.payoutTransferSend)
        ? `it may have gone out, so don't pay it another way: look for it in ${payouts.name}'s dashboard (runbook 4.5, WITHDRAWAL_UNRESOLVED)`
        : w.payoutMethod && moneyInSubAccount({ ...w, payoutMethod: w.payoutMethod })
          ? "its money is in the player's sub-account: runbook 4.6"
          : `check ${payouts.name}'s status and our key; \`ops wd:send ${w.id}\` tries it again now and can't pay twice (runbook 4.5)`;
    lastWhy.set(w.id, why);
    lastStep.set(w.id, { why, step });
    const critical = forMs >= ERROR_CRITICAL_AFTER_MS;
    // Told daily instead, with what to look for (tellOpsUnresolved).
    if (critical && err instanceof PayoutUnresolved && (openSend(w.payoutSend) || openSend(w.payoutTransferSend))) return;
    const errKey = critical ? errorCriticalKey(w.id) : errorKey(w.id);
    if (!(await reminderDue(ctx.db, errKey, now, ERROR_ALERT_EVERY_MS, onDbError))) return;
    await sendReminderAlert(
      ctx.db,
      ctx.alerts,
      [errKey],
      now,
      {
        severity: critical ? 'critical' : 'warning',
        code: 'WITHDRAWAL_PAYOUT_ERROR',
        message: critical
          ? `Withdrawal ${w.id} is not going out: ${payouts.name} has been failing for ${minutes} minutes (${reason}). ${w.payoutReturnTransferId ? 'It waits for you' : 'It keeps retrying, but this needs a look now'}. Next: ${step}.`
          : `Withdrawal ${w.id}: the payout attempt at ${payouts.name} failed (${reason}).${w.payoutReturnTransferId ? '' : ' It is retried in about ten minutes.'}`,
        data: { withdrawalId: w.id, userId: w.userId, amountCents: w.amountCents.toString(), failingForMinutes: minutes, reason },
      },
      (alertErr) => log.error({ err: alertErr, withdrawalId: w.id }, 'could not send payout-error alert'),
    );
  } catch {
    // The alert is the extra: a failed email never changes what happens to the payout.
  }
}

/**
 * A withdrawal not paid this long after it was requested tells ops, with why. One email lists every
 * such withdrawal; it goes out when a new one joins the list, and again every six hours while any
 * is still on it. Whatever the reason (waiting on Whop's balance, a hold, an error, one nobody
 * planned for), money a player asked for that has not moved is never silent. Until 2026-12-11 this
 * waited a day and only spoke for payouts known to be waiting; a payout failing some other way sat
 * unpaid with nothing said.
 */
export const UNPAID_AFTER_MS = 30 * 60_000;
const UNPAID_REMIND_EVERY_MS = 6 * 60 * 60_000;
/**
 * Why each open withdrawal didn't go out, at its last try. Not what ops were told (that is in
 * Postgres): a restart forgets it, and the next try says again.
 */
const lastWhy = new Map<string, string>();
/** What a person can do about a payout that keeps failing, beside its reason in `lastWhy` (the other reasons say it themselves). */
const lastStep = new Map<string, { why: string; step: string }>();
const stepFor = (id: string): string => {
  const s = lastStep.get(id);
  return s && s.why === lastWhy.get(id) ? `. Next: ${s.step}` : '';
};

const ago = (ms: number): string => (ms < 90 * 60_000 ? `${Math.round(ms / 60_000)} minutes` : ms < 48 * 60 * 60_000 ? `${Math.round(ms / (60 * 60_000))} hours` : `${Math.round(ms / (24 * 60 * 60_000))} days`);

/**
 * How long one run of the payout retries keeps starting sends. Under the 5-minute cron: a slow
 * provider or a long backlog is cut here, and the rest goes out on the next ticks, in turn.
 */
export const RETRY_BUDGET_MS = 4 * 60_000;
/**
 * How long a run waits for one send. A send's own provider calls time out well inside its claim;
 * one that still hasn't ended when the claim would expire is left running (it is never sent a
 * second time by this process: `inFlight`), and the run ends so the next tick can start.
 */
export const SEND_DEADLINE_MS = CLAIM_MS;

export interface RetryLimits {
  budgetMs?: number;
  sendDeadlineMs?: number;
  /** Milliseconds, for the budget (tests move it). */
  clock?: () => number;
}

/**
 * Withdrawals already tried in the pass under way. A run the budget cut short leaves the pass
 * open: the next run goes on with the ones not tried yet (oldest first), so a few slow ones at the
 * head can't keep the rest from ever being tried. A run that reaches the end closes the pass, and
 * the next starts from the oldest again. Empty whenever a run finishes the list, the usual case.
 */
const triedThisPass = new Set<string>();
/**
 * The last run was cut short, paid nothing and reached nobody new: it spent its time asking again for
 * withdrawals our balance can't cover. The next starts with the ones not tried yet, so those at the
 * head can't keep a smaller one we can pay waiting for as long as the shortfall lasts.
 */
let newOnesFirst = false;
let retryRunning = false;

const STILL_SENDING = Symbol('still sending');

/**
 * Jobs tick: retry automatic payouts a temporary error left unpaid (requested over a minute ago),
 * and tell ops about any that are late. Bounded: it starts no send after `budgetMs`, and waits at
 * most `sendDeadlineMs` for one, so a slow or stuck provider or a long backlog can't hold the
 * jobs tick (server.ts also runs it apart from the money watches and the ledger check).
 */
export async function retryWithdrawalPayouts(ctx: CoreContext, payouts: PayoutsProvider, log: FastifyBaseLogger, limits: RetryLimits = {}): Promise<number> {
  try {
    return payouts.auto ? await retryOnce(ctx, payouts, log, limits) : 0;
  } finally {
    // Whatever provider is set, and whatever the retries did.
    await tellOpsUnresolved(ctx, log).catch((err: unknown) => log.error({ err }, 'could not tell ops about unresolved payouts'));
  }
}

/** Long enough for a slow request to arrive while Whop still remembers its key (24 hours): after this, only look. */
export const REPEAT_FOR_MS = 23 * 60 * 60_000;

/** A send unanswered this long needs a person; then daily while it lasts. */
const UNRESOLVED_AFTER_MS = 30 * 60_000;
const UNRESOLVED_EVERY_MS = 24 * 60 * 60_000;
const unresolvedKey = (id: string, send: PayoutSend) => `withdrawal_unresolved:${id}:${send.firstSentAt}`;

/** Money sent for a withdrawal, and nobody knows whether it went out: ops hear what to look for at the provider. */
async function tellOpsUnresolved(ctx: CoreContext, log: FastifyBaseLogger): Promise<void> {
  const now = ctx.now();
  const t = schema.withdrawals;
  const open = (c: typeof t.payoutSend | typeof t.payoutTransferSend) => sql`(${c} IS NOT NULL AND ${c}->>'resolvedAt' IS NULL)`;
  const rows = await ctx.db.select().from(t).where(and(inArray(t.status, ['requested', 'paid']), inArray(t.payoutMethod, [...WHOP_PAYOUT_METHODS]), or(open(t.payoutSend), open(t.payoutTransferSend))));
  for (const w of rows) {
    const transfer = openSend(w.payoutTransferSend);
    const send = (transfer ?? openSend(w.payoutSend))!;
    if (now.getTime() - Date.parse(send.firstSentAt ?? '') < UNRESOLVED_AFTER_MS) continue;
    const key = unresolvedKey(w.id, send);
    if (!(await reminderDue(ctx.db, key, now, UNRESOLVED_EVERY_MS, (err) => log.error({ err, withdrawalId: w.id }, 'could not read the unresolved reminder; telling ops anyway')))) continue;
    const back = send.key.includes(':transfer:back');
    const amount = formatUsd(w.amountCents);
    const why = lastWhy.get(w.id);
    const at = (from: string | null, ms: number) => new Date(Date.parse(from ?? '') + ms).toISOString();
    const repeats = !!send.body && !w.payoutReturnTransferId && now.getTime() - Date.parse(send.firstSentAt!) < REPEAT_FOR_MS;
    const from = repeats
      ? `The same request is repeated for up to 23 hours after the first, and this can be closed 24 hours after the last one, by ${at(send.firstSentAt, REPEAT_FOR_MS + NOT_MADE_AFTER_MS)} at the latest. If it isn't there then`
      : `If it isn't, from ${at(send.sentAt, NOT_MADE_AFTER_MS)}`;
    // One there is no record of (sent by a version that kept none) went out some time after it was asked for.
    const since = send.key ? send.firstSentAt : w.createdAt.toISOString();
    const account = w.payoutSource ? `the player's sub-account ${w.payoutSource}` : 'our account';
    const look = transfer
      ? `the transfers from ${back ? account : 'our account'} to ${back ? 'our account' : account} since ${since}, one of ${amount} with the note "Wildcard withdrawal ${w.id}${back ? ': returned' : ''}"`
      : `the payouts of ${account} since ${since}, one of ${amount}${w.payoutLabel ? ` to ${w.payoutLabel}` : ''} with the note "Wildcard withdrawal ${w.id}"`;
    await sendReminderAlert(
      ctx.db,
      ctx.alerts,
      [key],
      now,
      {
        severity: 'critical',
        code: 'WITHDRAWAL_UNRESOLVED',
        message: `Withdrawal ${w.id} for ${amount}: a ${transfer ? 'transfer' : 'payout'} was sent ${send.key ? `at ${send.firstSentAt}` : 'before our record of it'} and it isn't known whether it was made. Nothing new is sent or refunded until it is. In Whop's dashboard, look at ${look}. ${why ? `Last try: ${why}. ` : ''}If it's there, it settles by itself once Whop's API lists it. ${from}: ${notMadeCommand(w)}`,
        data: { withdrawalId: w.id, userId: w.userId, amountCents: w.amountCents.toString(), firstSentAt: send.firstSentAt, sentAt: send.sentAt },
      },
      (err) => log.error({ err, withdrawalId: w.id }, 'could not send unresolved-payout alert'),
    );
  }
}

async function retryOnce(ctx: CoreContext, payouts: PayoutsProvider, log: FastifyBaseLogger, limits: RetryLimits): Promise<number> {
  // One run at a time in this process: two would each keep their own place in the pass.
  if (retryRunning) return 0;
  retryRunning = true;
  try {
    return await retryRun(ctx, payouts, log, limits);
  } finally {
    retryRunning = false;
  }
}

async function retryRun(ctx: CoreContext, payouts: PayoutsProvider, log: FastifyBaseLogger, limits: RetryLimits): Promise<number> {
  const budgetMs = limits.budgetMs ?? RETRY_BUDGET_MS;
  const sendDeadlineMs = limits.sendDeadlineMs ?? SEND_DEADLINE_MS;
  const clock = limits.clock ?? Date.now;
  const startedAt = clock();
  const before = new Date(ctx.now().getTime() - 60_000);
  const rows = await ctx.db
    .select({ id: schema.withdrawals.id, createdAt: schema.withdrawals.createdAt, amountCents: schema.withdrawals.amountCents, userId: schema.withdrawals.userId, waitingFor: schema.withdrawals.payoutWaitingFor })
    .from(schema.withdrawals)
    .where(and(eq(schema.withdrawals.status, 'requested'), inArray(schema.withdrawals.payoutMethod, [...WHOP_PAYOUT_METHODS]), lt(schema.withdrawals.createdAt, before)))
    // Oldest first: when our balance is short, the money that comes in pays them in the order asked.
    .orderBy(asc(schema.withdrawals.createdAt), asc(schema.withdrawals.id));
  const open = new Set(rows.map((r) => r.id));
  for (const id of triedThisPass) if (!open.has(id)) triedThisPass.delete(id);
  if (rows.every((r) => triedThisPass.has(r.id))) triedThisPass.clear();
  // Still oldest first; the ones a cut-short run already tried wait for the next pass. Except those
  // waiting for our balance: they keep their place ahead of the younger ones not tried yet, so
  // money that comes in is offered in the order asked, as in a run that was never cut. Only after
  // a run that got nowhere that way (newOnesFirst) do they go behind the ones not tried yet.
  const fresh = new Set(rows.filter((r) => !triedThisPass.has(r.id)).map((r) => r.id));
  const inOrder = rows.filter((r) => fresh.has(r.id) || r.waitingFor === 'funds');
  const turn = newOnesFirst ? [...inOrder.filter((r) => fresh.has(r.id)), ...inOrder.filter((r) => !fresh.has(r.id))] : inOrder;
  let paid = 0;
  let cut: string | null = null;
  let reachedNew = false;
  const unpaid: typeof rows = rows.filter((r) => !turn.includes(r));
  for (const [i, r] of turn.entries()) {
    if (i > 0 && clock() - startedAt >= budgetMs) cut = `payouts ahead of it took this tick's ${Math.round(budgetMs / 60_000)} minutes`;
    if (cut) {
      // Not tried: still unpaid, so still on the late list. An earlier try's reason stands.
      if (!lastWhy.has(r.id)) lastWhy.set(r.id, `not tried yet (${cut}); it is next in turn, oldest first`);
      unpaid.push(r);
      continue;
    }
    triedThisPass.add(r.id);
    if (fresh.has(r.id)) reachedNew = true;
    const sending = payWithdrawal(ctx, payouts, r.id, log);
    const result = await within(sendDeadlineMs, sending);
    if (result === STILL_SENDING) {
      // Left running, never resent here: it ends by itself (paid, or an error and a later retry).
      sending.catch((err: unknown) => log.error({ err, withdrawalId: r.id }, 'a payout left running failed'));
      const minutes = Math.round(sendDeadlineMs / 60_000);
      log.error({ withdrawalId: r.id }, 'payout send has not ended; leaving it and ending this run');
      await alertPayoutError(ctx, payouts, r, new Error(`the send has not ended after ${minutes} minutes`), log);
      unpaid.push(r);
      cut = `${payouts.name} was not answering`;
      continue;
    }
    if (result === 'paid') paid++;
    if (result === 'paid' || result === 'rejected') lastWhy.delete(r.id);
    else unpaid.push(r);
  }
  newOnesFirst = cut !== null && paid === 0 && !reachedNew;
  if (!cut) triedThisPass.clear();
  else log.warn({ open: rows.length, notTriedYet: rows.filter((r) => !triedThisPass.has(r.id)).length, reason: cut }, 'payout retries cut short; the rest go on the next tick');
  await shortfallOver(ctx, log);
  await tellOpsAboutLate(ctx, unpaid, log).catch((err: unknown) => log.error({ err }, 'could not tell ops about late withdrawals'));
  return paid;
}

/** `work`'s result, or STILL_SENDING once `ms` pass. `work` goes on either way. */
async function within<T>(ms: number, work: Promise<T>): Promise<T | typeof STILL_SENDING> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<typeof STILL_SENDING>((resolve) => {
    timer = setTimeout(() => resolve(STILL_SENDING), ms);
  });
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}

/** No withdrawal waits for our balance any more: the shortfall is over, and the next one is told at once. */
async function shortfallOver(ctx: CoreContext, log: FastifyBaseLogger): Promise<void> {
  const [still] = await ctx.db
    .select({ id: schema.withdrawals.id })
    .from(schema.withdrawals)
    .where(and(eq(schema.withdrawals.status, 'requested'), inArray(schema.withdrawals.payoutMethod, [...WHOP_PAYOUT_METHODS]), eq(schema.withdrawals.payoutWaitingFor, 'funds')))
    .limit(1);
  if (!still) await forgetReminders(ctx.db, [SHORT_OF_FUNDS_KEY]).catch((err: unknown) => log.error({ err }, 'could not forget the short-of-funds reminder'));
}

async function tellOpsAboutLate(ctx: CoreContext, unpaid: { id: string; createdAt: Date; amountCents: Cents; userId: string }[], log: FastifyBaseLogger): Promise<void> {
  const at = ctx.now();
  const now = at.getTime();
  const old = unpaid.filter((w) => now - w.createdAt.getTime() >= UNPAID_AFTER_MS);
  // Another sender may have just paid one this process skipped: only what is still requested counts.
  const open = old.length
    ? new Set((await ctx.db.select({ id: schema.withdrawals.id }).from(schema.withdrawals).where(and(eq(schema.withdrawals.status, 'requested'), inArray(schema.withdrawals.id, old.map((w) => w.id))))).map((r) => r.id))
    : new Set<string>();
  const late = old.filter((w) => open.has(w.id));
  if (!late.length) return;
  // Which were told, in Postgres (reminders.ts): a restart neither repeats the email nor forgets it.
  const onDbError = (err: unknown) => log.error({ err }, 'could not read the unpaid-withdrawal reminder; telling ops anyway');
  let due = false;
  for (const w of late) if (await reminderDue(ctx.db, unpaidKey(w.id), at, UNPAID_REMIND_EVERY_MS, onDbError)) due = true;
  if (!due) return;
  // One email for all of them: each counts as told now, so they are repeated together.
  for (const w of late) await reminderDue(ctx.db, unpaidKey(w.id), at, 0, onDbError);
  const line = (w: (typeof late)[number]) => `${w.id} (${formatUsd(w.amountCents)}), asked for ${ago(now - w.createdAt.getTime())} ago: ${lastWhy.get(w.id) ?? 'no reason on record yet (another sender had it, or the API restarted); the next try says'}${stepFor(w.id)}`;
  await sendReminderAlert(
    ctx.db,
    ctx.alerts,
    late.map((w) => unpaidKey(w.id)),
    at,
    {
      severity: 'warning',
      code: 'WITHDRAWALS_NOT_PAID',
      message: late.length === 1 ? `Withdrawal ${line(late[0]!)}.` : `${late.length} withdrawals have not been paid. ${late.map(line).join('. ')}.`,
      data: { withdrawals: late.map((w) => ({ withdrawalId: w.id, userId: w.userId, amountCents: w.amountCents.toString(), requestedAt: w.createdAt.toISOString(), why: lastWhy.get(w.id) ?? null })) },
    },
  );
}

/** A US (ABA) routing number's check digit: 3·(d1+d4+d7) + 7·(d2+d5+d8) + (d3+d6+d9) is a multiple of 10. */
export function validRoutingNumber(routing: string): boolean {
  if (!/^\d{9}$/.test(routing) || routing === '000000000') return false;
  const d = [...routing].map(Number);
  return (3 * (d[0]! + d[3]! + d[6]!) + 7 * (d[1]! + d[4]! + d[7]!) + (d[2]! + d[5]! + d[8]!)) % 10 === 0;
}
