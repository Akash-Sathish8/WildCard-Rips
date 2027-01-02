/**
 * Ops CLI: the team's admin tools until there's an admin screen.
 *
 *   pnpm --filter @rip/api ops <command> [args]   (prod: with OPS_URL + OPS_SECRET set, runs in the API)
 *
 *   launch [--with-demo] [--json]             launch-day snapshot: deposits, first-time and repeat depositors,
 *                                             withdrawals waiting, sold-out wins, sign-ups, first deposits and rips
 *          [--pending-deposits]               per creator link, API errors/p95, and alerts today
 *   stats [days=7] [--with-demo]              the money: GMV (every pack opened, at its price), deposits, sell-backs,
 *                                             withdrawals and what the house kept, plus sign-ups, first and repeat
 *                                             depositors, parcels, payouts arrived, refunds and disputes, for today,
 *                                             the last <days> and all time. Demo (play money) and staff accounts are
 *                                             left out unless --with-demo
 *   reports [days=30]                         recent user reports
 *   user:rename <username|email> <new>        rename a username (e.g. after a report)
 *   user:clear-username <username|email>      remove a username and make the collection private
 *   user:block <username|email> <reason...>   block sign-in, hide the collection, end sessions and hold payments
 *                                             (their requested withdrawals and shipments stay queued, held)
 *   user:unblock <username|email>
 *   user:close <username|email> --dry-run     close an account for a player who asked: what they'd give up, or what is in
 *                                             the way (the app's own rules). Then, with the code it showed (each dry run
 *                                             gives one; it's refused if the account or parcel isn't as it was shown):
 *   user:close <username|email> <code> <how they asked...>
 *   user:move-email <username|email> <new email> --dry-run, then
 *   user:move-email <username|email> <new email> <code> --checked <how identity was checked...>
 *                                             the player lost the old address: ends every session, code, password and
 *                                             Apple or Google link, blocks and holds the account, emails both addresses
 *   user:legal-name <username|email> <first> <last> --dry-run, then
 *   user:legal-name <username|email> <first> <last> <code> --checked <how the ID was checked, no names...>
 *                                             correct a verified name that isn't the one on their ID (they can't themselves);
 *                                             they save their bank again after
 *   user:identity <username|email>           legal name, birthday, address, ID-check status, and whether blocked or on hold (every reason)
 *   user:kyc <username|email> <verified|rejected|pending>   record a manual ID check (KYC_PROVIDER=manual); also revokes one; errors if nothing changed
 *   user:kyc-sync <username|email>            read the ID check's result back from the provider (KYC_PROVIDER=whop) and record it
 *   ship:list [status=requested]              shipments to pack (requested|shipped|delivered|canceled|all)
 *   ship:mark <id> <carrier> <tracking>       parcel left: record carrier + tracking
 *   ship:delivered <id>
 *   ship:cancel <id> <reason...>              before it leaves: refund the fee, bottle back to the collection
 *   ship:credit <id> <lost|damaged|wrong> --dry-run   a parcel that left went wrong: what crediting it pays (the item's
 *                                             value at the pull, plus the shipping fee). Then, once ever:
 *   ship:credit <id> <lost|damaged|wrong> <code> <reason...>
 *   ship:replaced <id> <lost|damaged|wrong> --dry-run, then ship:replaced <id> <lost|damaged|wrong> <code> <reason...>
 *                                             another one was sent instead: it can't be credited after
 *   pull:buyout <pullId|shipmentId> <reason...>   a won item nobody can buy (sold out everywhere): pay the player 100%
 *                                             of its value at the reveal (ship:cancel a requested shipment first)
 *   wd:list [status=requested]                withdrawal requests; a paid one shows where its payout is (Whop's word),
 *                                             when the bank should have it, and when it arrived
 *   wd:check [--dry-run]                      ask Whop about every sent withdrawal now (the 5-minute tick does this by
 *                                             itself): records arrival dates and arrivals, returns a bounced one's money.
 *                                             --dry-run only prints what Whop says
 *   wd:send <id>                              pay a requested withdrawal through Whop to the player's saved bank now
 *                                             (the API does this itself, and its jobs tick retries; this is by hand).
 *                                             With PAYOUTS_PROVIDER=manual, send the transfer yourself and use wd:pay
 *   wd:pay <id> <reference>                   paid some other way: record the bank transfer's reference. Refused when
 *                                             Whop already has a payout for it (that would be paying twice). A payout made
 *                                             in Whop's dashboard (wdrl_…) is read first: it must be for the same amount
 *   wd:reject <id> <reason...>                refuse: money returns to the balance. Refused when Whop already has a
 *                                             payout for it (it was sent: the tick records it; rejecting would pay twice)
 *   wd:reclaim <id> <reason...>               a requested Plaid withdrawal whose money sits   in the player's Whop
 *                                             sub-account (held, or refused there): transfer it back to ours and reject
 *                                             it, in one step (the money is back in their Wildcard balance, once)
 *   wd:unresolved <id> --not-made --confirm 20.00   (its amount) a payout or transfer whose answer never came, and Whop's
 *                                             dashboard shows there is none: close it, so the next tick can send a new
 *                                             one. Refused within 24 hours of the last send, or if Whop lists it
 *   flag:set payouts '*' off                  stop every payout: nothing leaves Whop, withdrawals wait "requested" and
 *                                             go out by themselves once it's on again (flag:set payouts '*' on)
 *   invite:add <email...>                     let these emails create an account while INVITE_ONLY is on
 *   invite:import <file>                      invite every email in a file (lines, CSV, or the waitlist's
 *                                             `wrangler kv key list` JSON)
 *   invite:list [pending|accepted|revoked|all=all]
 *   invite:revoke <email>                     take an invite back (an account already made stays)
 *   invite:requests                           uninvited emails that tried to sign up, oldest first (invite with invite:add)
 *   user:hold <username|email> <reason...>   payments hold: no withdrawal, payout, shipment or card charge
 *   user:release <username|email> <code>     lift a payments hold (a blocked user stays blocked). It lifts every reason
 *                                            at once, so it needs the code of the hold you checked: user:identity shows
 *                                            the reasons and the code (so does this without one, and it lifts nothing)
 *   user:collect <username|email>            let the balance pay down what a reversed deposit left owed
 *   deposit:check [--dry-run]                 check every payment Whop took in the last 48 hours has its deposit credited;
 *                                             credits one whose webhook never came (the 5-minute tick does this too)
 *   dispute:round-back <depositId> <dispute id> <reason...>  give back the cents (under $1) a whole-dollar
 *                                           dispute was rounded up by, once, when the bank took only what it says
 *   deposit:reverse <depositId> <reason...>  take a credited deposit back (refund/chargeback found by hand):
 *                                            out of the balance, the rest owed; holds the user
 *   deposit:credit <whop payment id>         credit one payment Whop took, whatever its age (deposit:check looks back
 *                                            48 hours); reopens a deposit closed uncredited. Same amount check, once
 *   deposit:restore <depositId> <reversal> <reason...>  undo ONE reversal (a dispute won), named by its refund or
 *                                            dispute id (or the reversal's ledger transaction id): only what it took
 *                                            comes back, what's owed is cancelled first, the rest goes to the balance.
 *                                            Other refunds and disputes stay taken back. The hold stays: user:release
 *   wd:return <id> [--bank-sent-back --confirm 20.00] <reason...>
 *                                             a paid withdrawal came back: money returns to the balance. Whop is asked
 *                                             first; the flag is for a payout it finished, or one paid by hand
 *   catalog:restock --images <base> [--packs a,b] [--keys <file>] [--dry-run]
 *                                             add catalog products packs on sale lack (or only those listed), sync descriptions, re-solve
 *   pool:remove --keys <file> [--packs a,b] <reason...>
 *                                             take products out of every pack (or only these) for good (never restored), re-solve
 *   catalog:prune --category <id>[,<id>] [--dry-run] <reason...>
 *                                             take out of those categories' packs every product their catalog pool no
 *                                             longer lists (for good), re-solve: with catalog:restock, packs match the catalog
 *   catalog:facts [--dry-run | --undo <ids>]   fill missing confirmed product details on existing units
 *   catalog:link [--dry-run]                   set every item's product_key from the catalog (by title); needed before reprice
 *   catalog:photos [--images <https base>] [--dry-run]
 *                                             point every catalog item at its current photo in docs/bottle-images.json
 *                                             (a re-cut photo gets a new URL); items whose product has no photo keep theirs
 *   joker:draft [--dry-run]                  prepare only the three $5 packs, leaving them off sale
 *   catalog:stock [--category <id>[,<id>]] [--images <https base>] [--dry-run]
 *                                             stock every catalog pack the database doesn't have yet (new category or
 *                                             pack), same as the seed: intake, solve odds, put on sale. Photos from
 *                                             --images (else IMAGE_BASE_URL), e.g. https://img.ripwildcard.com/bottles.
 *                                             A category that is off by default is stocked only when named
 *   stock:claim <store>                       the evening store check asks before it reads a store, and gets the claim's id:
 *                                             one at a time, once an Eastern day, an hour apart (docs/stock-check.md)
 *   stock:upload <store> <claim> --feed <csv> [--blocked <why>] [--accept-removals] [--dry-run]
 *                                             what it read there: prices apply; if enough was read the store is done for
 *                                             today and its products not read for 3 days leave. More than 10 out at once, or
 *                                             a pack paused, changes nothing and alerts, unless --accept-removals.
 *                                             Gaming: what is sold out or gone always leaves, whatever comes of the rest
 *   stock:blocked <store> <claim> <why...>    the store asked for a human check, refused us or said to slow down: no Mac
 *                                             reads it again that Eastern day, nor within the hour
 *   stock:release <store> <claim>             nothing to upload: it can be read again in an hour
 *   reprice (--feed <csv> | --sku-feed <supplier file>) [--category <id>[,<id>]] [--dry-run] [--accept-moves] [--only-listed]
 *                                             (--category: the feed prices only those categories' packs)
 *                                             reprice every bottle from a feed CSV (rounded up to the dollar), pull the
 *                                             unpriced ones, and re-solve every pack's odds to its target. --accept-moves
 *                                             applies price moves over ±50% (otherwise those bottles are held out).
 *                                             --only-listed: products not in the file stay as they are, and a row's
 *                                             price is dated now. With no in_stock, the stock we have stays
 *                                             (Gaming: "false" takes it out, "true" does nothing: only its store says so)
 *   rebalance [--dry-run]                      re-solve every pack's odds on current prices (no feed)
 *   price:override <product_key> <usd> <reason...>   price every unit of a product by hand (vintage, testers); then rebalance
 *   pools:restore [--dry-run]                  refill pools emptied by the old depleting draw: reactivate pulled entries
 *                                             whose unit is back in inventory, restock (new unit + intake, same weights)
 *                                             the ones a player still holds. Then run `ops rebalance` to re-solve the
 *                                             odds and lift the automatic pauses
 *
 *   db:stats                                   transaction counters since the last minute's [metrics] line
 *   db:maintain                                the daily housekeeping now: move old pulls' pools to pool_snapshots, delete
 *                                             expired sessions, sign-in codes and idempotency keys older than 30 days
 *   flag:list                                  feature flag rows (region and per-user) and each category's default
 *   flag:set <flag> <region|*> <on|off|clear> switch a flag for a region ("*" = everywhere), e.g.
 *                                             flag:set category:makeup US-WA off   (hides a category in one state, no deploy)
 *   flag:user <username|email> <flag> <on|off|clear>
 *                                             switch a flag for one person
 *   user:role <username|email> <admin|user>   admins see every category, even one switched off
 *   pack:pause <slug> <reason...>             stop sales of one pack (never lifted automatically)
 *   pack:activate <slug>                      put a paused or draft pack on sale (its odds must be in band)
 *   pack:price <slug> <usd> <reason...>       change a pack's price, re-solve its odds
 *   pack:ev <slug> <percent> [--shape=standard|centered] <reason...>      change a pack's payout target (band ±5 points), re-solve its odds
 *
 *   db:verify                                 recompute the ledger's invariants from every entry
 *
 * Every change writes an audit row with an admin actor (OPS_ACTOR_EMAIL, default admin@rip.local).
 * Over HTTP that is the API's own OPS_ACTOR_EMAIL, the one identity OPS_SECRET proves: a caller
 * can't name another admin (app.ts /ops/run).
 */
import { and, desc, eq, gt, gte, inArray, isNotNull, isNull, like, lte, ne, sql, type SQL } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';
import { rawRun, runtimeOf, schema, type Tx } from '@rip/db';
import {
  assertNoHold,
  blockUser,
  cancelShipment,
  collectReceivable,
  creditParcel,
  deletionPreview,
  holdLabel,
  holdStateOf,
  openHold,
  holdUser,
  inTransaction,
  isDomainError,
  PARCEL_PROBLEMS,
  recordParcelReplaced,
  releaseHold,
  reverseDeposit,
  reversePaidWithdrawal,
  itemCard,
  markShipmentDelivered,
  markShipmentShipped,
  markWithdrawalPaid,
  categoryFlag,
  FEATURE_DEFAULTS,
  pausePack,
  setPackEvTarget,
  setPackPrice,
  removeProductsFromPools,
  REGION_RE,
  setKycStatus,
  rejectWithdrawal,
  restorePools,
  writeAudit,
  type Actor,
  type CoreContext,
  type DeletionExpectation,
  type ParcelProblem,
  type ParcelShown,
} from '@rip/core';
import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { accountOf, assertCameBack, fakePayouts, manualPayouts, mismatchByHand, moneyInSubAccount, BANK_NAME_CHECK_FLAG, bankNameCheckOn, PAYOUT_FLAGS, PAYOUTS_FLAG, payoutsStopped, payWithdrawal, reclaimWithdrawal, recordReturnedByHand, resolveNotMade, ruleOutPayout, settleStartedTransfer, WHOP_PAYOUT_METHODS } from '../payouts';
import { watchSentPayouts } from '../payout-watch';
import { dbPayoutMethodStore, whopConfigFromEnv, whopPayments, whopPayouts } from '../whop';
import { creditMissedDeposits, creditPaymentByHand } from '../deposit-watch';
import { compactAllPullSnapshots, parseFeedCsv, parseSkuFeed, parseUsd, pruneExpired, isStoreReading, repriceAndRebalance, buyOutPull, giveBackRounding, restoreDeposit, resumePack, setPriceOverrides, withPriceLock } from '@rip/core';
import { loadCatalogs, lookupCatalogs, productKeysBySku, productKeysByTitle } from '../catalog';
import { loadPhotos, pruneCatalogPacks, restockCatalogPacks, stockCatalogPacks } from '../stock';
import { summarize } from '../jobs';
import { claimStore, endClaim, uploadStore } from '../stock-check';
import { addInvites, listInvites, listInviteRequests, parseEmails, revokeInvite, type InviteResult } from '../invites';
import { lockUser, setUsername } from '../community';
import type { Env } from '../env';
import { shellWord } from '../shell';
import type { AccountNotice, EmailSender } from '../providers';
import { closeAccount, correctLegalName, moveAccountEmail, waitingToLeave, type WaitingToLeave } from '../accounts';
import { deleteAccount } from '../auth';
import { appleTokensFromEnv, type AppleTokenClient } from '../identity';
import { verifyLedger } from '../database';
import { kycProviderFor, recordKycResult } from '../kyc';
import { DEMO_EMAIL_DOMAIN, DEMO_FLAG, fundDemoAccount, renameDemoAccount, upsertDemoAccount } from '../demo';
import type { AlertHistory, RequestMetrics } from '../metrics';
import { catalogFacts } from './catalog-facts';
import { collectLaunchMetrics, formatLaunchReport, playersOnly } from './launch';

export interface OpsIO {
  out: (...parts: unknown[]) => void;
  err: (...parts: unknown[]) => void;
}

export interface OpsOptions {
  readTextFile?: (path: string) => Promise<string>;
  metrics?: RequestMetrics;
  alertHistory?: AlertHistory;
  /** Default: made from the environment's Sign in with Apple key. */
  appleTokens?: AppleTokenClient | null;
}

export type OpsFileSlot =
  | { kind: 'positional'; index: number; label: string }
  | { kind: 'flag'; flags: readonly string[]; label: string; optional?: boolean };

export interface OpsFileArg {
  argIndex: number;
  name: string;
  label: string;
}

/** Explicit file-argument slots for ops commands that read a caller-supplied file. */
export const OPS_FILE_SLOTS: Readonly<Record<string, readonly OpsFileSlot[]>> = {
  'invite:import': [{ kind: 'positional', index: 0, label: '<file>' }],
  reprice: [{ kind: 'flag', flags: ['--feed', '--sku-feed'], label: '--feed or --sku-feed' }],
  'stock:upload': [{ kind: 'flag', flags: ['--feed'], label: '--feed' }],
  'pool:remove': [{ kind: 'flag', flags: ['--keys'], label: '--keys' }],
  'catalog:facts': [{ kind: 'flag', flags: ['--apply', '--undo'], label: '--apply or --undo', optional: true }],
  'catalog:restock': [{ kind: 'flag', flags: ['--keys'], label: '--keys', optional: true }],
};

/** Commands that change prices, or packs by their prices. */
const PRICE_COMMANDS = ['reprice', 'rebalance', 'price:override', 'stock:upload', 'stock:blocked', 'stock:release', 'joker:draft', 'catalog:stock', 'catalog:restock', 'catalog:prune', 'catalog:link', 'pools:restore', 'pool:remove', 'pack:price', 'pack:ev', 'pack:activate'];

/** A --keys file: one product_key per line; anything after it, and lines starting with #, are notes. */
const productKeys = (text: string) => text.split(/\r?\n/).map((l) => l.trim().split(/\s+/)[0] ?? '').filter((k) => k && !k.startsWith('#'));

/** Resolve the declared file-argument slots for one ops command, rejecting missing or ambiguous flags. */
export function resolveOpsFileArgs(command: string, args: readonly string[]): OpsFileArg[] {
  const slots = OPS_FILE_SLOTS[command];
  if (!slots) return [];
  const resolved: OpsFileArg[] = [];
  for (const slot of slots) {
    if (slot.kind === 'positional') {
      const name = args[slot.index];
      if (!name) throw new Error(`missing file argument for ${command} (${slot.label})`);
      if (command === 'invite:import' && args.length > 1) throw new Error('usage: invite:import <file>');
      resolved.push({ argIndex: slot.index, name, label: slot.label });
      continue;
    }
    for (const arg of args) {
      if (slot.flags.some((f) => arg.startsWith(`${f}=`))) {
        throw new Error(`pass ${slot.label} as two arguments, not with "="`);
      }
    }
    const matches: number[] = [];
    for (let i = 0; i < args.length; i++) {
      if (slot.flags.includes(args[i]!)) matches.push(i);
    }
    if (matches.length === 0 && slot.optional) continue;
    if (matches.length === 0) throw new Error(`missing file argument for ${command} (${slot.label})`);
    if (matches.length > 1) throw new Error(`duplicate or conflicting file flag for ${command} (${slot.label})`);
    const flagIndex = matches[0]!;
    const argIndex = flagIndex + 1;
    const name = args[argIndex];
    if (!name) throw new Error(`missing file path after ${args[flagIndex]}`);
    resolved.push({ argIndex, name, label: slot.label });
  }
  return resolved;
}

/** The admin ops act as where nothing else names one: this process's OPS_ACTOR_EMAIL. */
export const defaultOpsActorEmail = () => (process.env.OPS_ACTOR_EMAIL ?? 'admin@rip.local').trim().toLowerCase();

/**
 * The ops commands, bound to a database. Run in the API process (see routes /ops) or locally in
 * development. `email`: how players are told; absent locally, where nothing is sent.
 */
export function makeOps(env: Env, ctx: CoreContext, io: OpsIO, actorEmail?: string, email?: EmailSender, opts?: OpsOptions): Record<string, (args: string[]) => Promise<void>> {
  const db = ctx.db;
  const readTextFile = opts?.readTextFile ?? ((path: string) => readFile(path, 'utf8'));

  const usd = (c: bigint) => `$${(Number(c) / 100).toFixed(2)}`;

  const jsonSafe = (o: unknown) => (typeof o === 'object' ? JSON.stringify(o, (_k, v) => (typeof v === 'bigint' ? v.toString() : v)) : String(o));
  const opsLog = {
    info: (o: unknown, m?: string) => io.out(m ?? '', jsonSafe(o)),
    warn: (o: unknown, m?: string) => io.err(m ?? '', jsonSafe(o)),
    error: (o: unknown, m?: string) => io.err(m ?? '', jsonSafe(o)),
    fatal: (o: unknown, m?: string) => io.err(m ?? '', jsonSafe(o)),
    debug: () => {},
    trace: () => {},
    silent: () => {},
    level: 'info',
    child() {
      return opsLog;
    },
  } as unknown as import('fastify').FastifyBaseLogger;

  const day = (d: Date | null) => (d ? d.toISOString().slice(0, 16).replace('T', ' ') : '');

  const opsActorEmail = () => actorEmail?.trim().toLowerCase() ?? defaultOpsActorEmail();

  async function adminActor(): Promise<Actor> {
    const email = opsActorEmail();
    const [u] = await db.select({ id: schema.users.id, role: schema.users.role }).from(schema.users).where(eq(schema.users.email, email));
    if (!u || u.role !== 'admin') throw new Error(`OPS_ACTOR_EMAIL ${email} is not an admin user (set users.role = 'admin')`);
    return { type: 'admin', userId: u.id };
  }

  /** A HOLD or BLOCKED marker for listings. */
  /** The payouts provider the API runs with. */
  const payoutsProvider = () => {
    const whop = whopConfigFromEnv(env);
    return env.PAYOUTS_PROVIDER === 'whop' && whop
      ? whopPayouts(whop, dbPayoutMethodStore(ctx))
      : env.PAYOUTS_PROVIDER === 'manual'
        ? manualPayouts({ supportEmail: env.SUPPORT_EMAIL ?? 'support@ripwildcard.com' })
        : fakePayouts;
  };

  /**
   * Before ops settle a requested withdrawal by hand (wd:pay, wd:reject): refuse when the provider
   * already has a payout for it that hasn't bounced. A payout can be accepted and then go
   * unrecorded here (a crash or a database error between the two); the tick finds and records it,
   * but paying or refunding by hand in that window pays the player twice. When the provider can't
   * be asked, or a send it never answered is on record, nothing is settled either (wd:unresolved).
   * Returns the payout that bounced, if there was one.
   */
  const assertNotSentAlready = async (id: string, why: string): Promise<string | undefined> => {
    const [w] = await db.select().from(schema.withdrawals).where(eq(schema.withdrawals.id, id));
    if (!w || w.status !== 'requested' || !(WHOP_PAYOUT_METHODS as readonly string[]).includes(w.payoutMethod ?? '')) return;
    const payouts = payoutsProvider();
    // A transfer whose answer was lost: ask Whop whether it was made before anything else (throws when it can't tell).
    await settleStartedTransfer(ctx, payouts, w);
    assertMoneyNotInSubAccount(w, why);
    return ruleOutPayout(payouts, w, (sent) => `${payouts.name} already has payout ${sent.reference} for this withdrawal (${sent.status}): ${why}. The jobs tick records it as paid; if the account is on hold, release it first (user:release).`);
  };

  /** A payout of Whop's recorded by hand (wd:pay): throws unless it can be this withdrawal's. True when it names none. */
  const assertPayoutFits = async (id: string, ref: string): Promise<boolean> => {
    if (!ref.startsWith('wdrl_')) return false;
    const payouts = payoutsProvider();
    const [w] = await db.select().from(schema.withdrawals).where(eq(schema.withdrawals.id, id));
    if (!w || w.status !== 'requested') return false; // markWithdrawalPaid says so
    if (!payouts.payoutState) throw new Error(`Payouts are ${payouts.name}, which can't be asked about payout ${ref}: run this with Whop's`);
    const state = await payouts.payoutState(ref);
    if (!state || state.reference !== ref) throw new Error(`Not recorded: payout ${ref} can't be read`);
    const wrong = mismatchByHand(w, state) ?? (state.phase === 'bounced' ? `it is ${state.status}: it paid nobody` : null);
    if (wrong) throw new Error(`Not recorded: payout ${ref} can't be taken for this withdrawal's: ${wrong}`);
    return !state.withdrawalId;
  };

  /** In the transaction that records it: two wd:pay at once can't both take one payout. */
  const assertPayoutFree = async (tx: Tx, id: string, ref: string): Promise<void> => {
    if (!ref.startsWith('wdrl_')) return;
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${ref}))`);
    const [other] = await tx.select({ id: schema.withdrawals.id }).from(schema.withdrawals).where(and(eq(schema.withdrawals.reference, ref), ne(schema.withdrawals.id, id))).limit(1);
    if (other) throw new Error(`Not recorded: payout ${ref} is already withdrawal ${other.id}'s`);
  };

  /** The amount a person confirms, as the alerts write it or as people do. */
  const assertAmount = (w: { amountCents: bigint }, said: string) => {
    if (said.replace(/[$,]/g, '') !== (Number(w.amountCents) / 100).toFixed(2)) throw new Error(`This withdrawal is for ${usd(w.amountCents)}, not ${said}: is it the right one?`);
  };

  /**
   * A Plaid withdrawal's money moved to the player's own Whop sub-account and not back: the
   * player can reach it there, so refunding it too would pay twice. Move it back in Whop first
   * (from the sub-account to ours), record that with wd:returned, then settle.
   */
  const assertMoneyNotInSubAccount = (w: typeof schema.withdrawals.$inferSelect, why: string) => {
    if (moneyInSubAccount(w)) {
      throw new Error(
        `the money (transfer ${w.payoutTransferId}) is in the player's Whop sub-account ${w.payoutSource}: ${why}. Transfer it back to ours in Whop, then wd:returned ${w.id} <ctt_…>.`,
      );
    }
  };

  const marker = (u: { blockedAt: Date | null; paymentsHoldAt: Date | null }) => {
    const label = holdLabel(u);
    return label ? `  ${label}` : '';
  };

  /**
   * By email, username or whole id (alerts name players by id). A username that is also the start of
   * another player's id could mean either: `@name` always means the username.
   */
  async function findUser(handle: string) {
    const h = handle.replace(/^@/, '').toLowerCase();
    const where = h.includes('@') ? eq(schema.users.email, h) : /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(h) ? eq(schema.users.id, h) : sql`lower(${schema.users.username}) = ${h}`;
    const [u] = await db.select().from(schema.users).where(and(where, isNull(schema.users.deletedAt)));
    if (!u) throw new Error(`No user ${handle}`);
    if (/^[0-9a-f-]+$/.test(handle.toLowerCase()) && h !== u.id) {
      const [other] = await db.select({ id: schema.users.id }).from(schema.users).where(and(like(sql`${schema.users.id}::text`, `${h}%`), ne(schema.users.id, u.id))).limit(1);
      if (other) throw new Error(`${handle} is a username and also the start of another player's id. Give the whole id, the email, or @${h} for the username.`);
    }
    return u;
  }

  function need(args: string[], n: number, usage: string): void {
    if (args.length < n) throw new Error(`usage: ${usage}`);
  }

  function printInvites(r: InviteResult): void {
    io.out(`Invited ${r.added.length} new, ${r.restored.length} restored, ${r.existing.length} already invited.`);
  }

  const accountDeps = () => ({ appleTokens: opts?.appleTokens ?? appleTokensFromEnv(env), log: opsLog });

  /** Takes `--dry-run` out of the rest; any other flag is refused, never read as part of a reason. */
  function dryRunOf(args: string[], usage: string): { rest: string[]; dryRun: boolean } {
    if (args.some((a) => a.startsWith('--') && a !== '--dry-run')) throw new Error(`usage: ${usage}`);
    return { rest: args.filter((a) => a !== '--dry-run'), dryRun: args.includes('--dry-run') };
  }

  /** The words after a code: why, or how they checked. The placeholder a dry run printed isn't an answer. */
  function wordsArg(words: string, usage: string): string {
    if (/^[^a-z]*$/.test(words) && /\b(HOW|WHY)\b/.test(words)) throw new Error(`Replace ${words} with your own words. usage: ${usage}`);
    return words;
  }

  /** Our own addresses that aren't staff. */
  const reservedEmails = env.REVIEW_ACCOUNT_EMAIL ? [env.REVIEW_ACCOUNT_EMAIL] : [];

  /** The code a dry run printed. A reason in its place is a usage error. */
  function codeArg(raw: string | undefined, usage: string): string {
    if (!/^[0-9a-f]{8}$/.test(raw ?? '')) throw new Error(`usage: ${usage}`);
    return raw!;
  }

  /** Email the player about a change already made; when it doesn't go, ops write it themselves. */
  async function tellPlayer(to: string, notice: AccountNotice): Promise<void> {
    if (!email?.sendNotice) return io.out(`No email sender here: ${to} was not told.`);
    try {
      await email.sendNotice(to, notice);
      io.out(`Emailed ${to}.`);
    } catch (err) {
      io.out(`It is done, but the email to ${to} didn't send (${err instanceof Error ? err.message : String(err)}). Tell them yourself.`);
    }
  }

  /** What stops an account closing, for the operator: forfeitHoldings decides, this only words it. */
  function closingBlocker(err: unknown, holdReason: string | null | undefined): Error {
    if (!isDomainError(err)) return err as Error;
    const d = (err.details ?? {}) as Record<string, string | number | undefined>;
    const cents = (k: string) => usd(BigInt(d[k] ?? 0));
    switch (err.code) {
      case 'PAYMENTS_HOLD':
        return new Error(`Can't close yet: ${BigInt(d.owedCents ?? 0) > 0n ? `they owe ${cents('owedCents')} from a payment taken back` : `the account is on hold (${holdReason ?? 'no reason given'}; user:identity lists every reason)`}. Settle that first.`);
      case 'WITHDRAW_FIRST':
        return new Error(
          `Can't close yet: ${
            d.pendingWithdrawals ? `${d.pendingWithdrawals} withdrawal(s) still on the way. Wait until they arrive`
            : d.withdrawableLaterCents ? `${cents('withdrawableLaterCents')} can be withdrawn once it clears on ${String(d.clearsAt).slice(0, 10)}. They withdraw it first`
            : `${cents('withdrawableCents')} can be withdrawn. They withdraw it first`
          }.`,
        );
      case 'RIP_FIRST':
        return new Error(`Can't close yet: ${cents('ripFirstCents')} in added funds is unused. Refund it or let them play it first: ask Akash (runbook, section 6). Never ask for a purchase.`);
      case 'ACCOUNT_BLOCKED':
        return new Error("Can't close yet: the account is blocked. user:unblock it first if closing is right.");
      default:
        return err;
    }
  }

  const parcelProblem = (raw: string | undefined, usage: string): ParcelProblem => {
    if (!PARCEL_PROBLEMS.includes(raw as ParcelProblem)) throw new Error(`usage: ${usage}`);
    return raw as ParcelProblem;
  };

  /** What is queued to leave an account, with where it goes, for the operator to check with the player. */
  function printWaiting({ withdrawals, shipments }: WaitingToLeave): void {
    if (!withdrawals.length && !shipments.length) return io.out('  No withdrawals or shipments waiting.');
    io.out(`  Waiting: ${withdrawals.length} withdrawal(s) and ${shipments.length} shipment(s). They go ahead once the account is released and not blocked. Not the player's: wd:reject or ship:cancel.`);
    for (const w of withdrawals) io.out(`    withdrawal ${w.id}  ${day(w.createdAt)}  ${usd(w.amountCents)}${w.payoutLabel ? `  to ${w.payoutLabel}` : ''}`);
    for (const { s, item } of shipments) {
      io.out(`    shipment ${s.id}  ${day(s.createdAt)}  fee ${usd(s.feeCents)}  ${itemCard(ctx, item).display.fullLabel}`);
      io.out(`      to ${s.recipientName}, ${s.line1}${s.line2 ? `, ${s.line2}` : ''}, ${s.city}, ${s.region} ${s.postalCode}`);
    }
  }

  /** The parcel's item and player, for the operator to check against the message. */
  const parcelLine = ({ shipment: s, title, email, closed }: ParcelShown): string =>
    `${title}, ${s.status} ${day(s.deliveredAt ?? s.shippedAt)} (${s.carrier} ${s.trackingNumber}), ${closed ? 'account closed' : email}`;

  const commands: Record<string, (args: string[]) => Promise<void>> = {
    async 'invite:add'(args) {
      need(args, 1, 'invite:add <email...>');
      const emails = parseEmails(args.join(' '));
      if (emails.length !== args.length) throw new Error('Every argument must be one email address');
      const actor = await adminActor();
      printInvites(await addInvites(ctx, actor, opsActorEmail(), emails));
    },

    async 'invite:import'(args) {
      need(args, 1, 'invite:import <file>');
      if (args.length > 1) throw new Error('usage: invite:import <file>');
      const emails = parseEmails(await readTextFile(args[0]!));
      if (emails.length === 0) throw new Error(`No email addresses in ${basename(args[0]!)}`);
      printInvites(await addInvites(ctx, await adminActor(), `import:${basename(args[0]!)}`, emails));
    },

    async 'invite:list'([filter = 'all']) {
      if (!['pending', 'accepted', 'revoked', 'all'].includes(filter)) throw new Error('usage: invite:list [pending|accepted|revoked|all]');
      const rows = await listInvites(db, filter as 'pending' | 'accepted' | 'revoked' | 'all');
      for (const r of rows) {
        const state = r.revokedAt ? 'revoked' : r.acceptedAt ? `joined ${day(r.acceptedAt)}` : 'pending';
        io.out(`${r.email.padEnd(40)} ${state.padEnd(24)} by ${r.invitedBy} ${day(r.createdAt)}`);
      }
      io.out(`${rows.length} invite(s).`);
    },

    async 'invite:requests'() {
      const rows = await listInviteRequests(db);
      for (const r of rows) io.out(`${r.email.padEnd(40)} ${r.source.padEnd(8)} ${day(r.requestedAt)}`);
      io.out(`${rows.length} waiting. Let them in with: invite:add <email...>`);
    },

    async 'invite:revoke'(args) {
      need(args, 1, 'invite:revoke <email>');
      io.out((await revokeInvite(ctx, await adminActor(), args[0]!)) ? 'Revoked.' : 'No live invite for that email.');
    },

    async launch(args) {
      const allowed = new Set(['--with-demo', '--pending-deposits', '--json']);
      const unknown = args.filter((a) => !allowed.has(a));
      if (unknown.length) throw new Error('usage: launch [--with-demo] [--pending-deposits] [--json]');
      const withDemo = args.includes('--with-demo');
      const asJson = args.includes('--json');
      const now = ctx.now?.() ?? new Date();
      const metrics = await collectLaunchMetrics(ctx, now, {
        withDemo,
        listPending: args.includes('--pending-deposits'),
        metrics: opts?.metrics,
        alertHistory: opts?.alertHistory,
      });
      if (asJson) {
        io.out(jsonSafe(metrics));
        return;
      }
      for (const line of formatLaunchReport(metrics)) io.out(line);
    },

    async stats(args) {
      const withDemo = args.includes('--with-demo');
      const days = Number(args.find((a) => !a.startsWith('--')) ?? '7');
      if (!Number.isInteger(days) || days < 1) throw new Error('stats [days=7] [--with-demo]');
      const now = ctx.now?.() ?? new Date();
      const startOfDay = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
      const windows: [string, Date | null][] = [
        ['Today (UTC)', startOfDay],
        [`Last ${days} days`, new Date(now.getTime() - days * 86_400_000)],
        ['All time', null],
      ];
      // Players only: demo accounts play with $10,000 that was never paid in, and staff test.
      const real = (userId: PgColumn) => (withDemo ? undefined : playersOnly(userId));
      // Every period ends at the report's own clock.
      const since = (col: PgColumn, from: Date | null) => and(from ? gte(col, from) : undefined, lte(col, now));
      const n = (v: unknown) => BigInt(String(v ?? 0));

      io.out(withDemo ? 'Including demo accounts (play money) and staff.' : 'Real money only (demo and staff accounts left out).');
      // One read of each table for all the windows: `n0`, `c0` are the first window's count and cents.
      const inWindow = (at: PgColumn | SQL, from: Date | null) => (from ? sql`${at} >= ${from} AND ${at} <= ${now}` : sql`${at} <= ${now}`);
      const perWindow = (key: string, value: (from: Date | null) => SQL) =>
        Object.fromEntries(windows.map(([, from], i) => [`${key}${i}`, sql<string>`coalesce(${value(from)}, 0)`]));
      const countAndSum = (at: PgColumn, cents: PgColumn | SQL) => ({
        ...perWindow('n', (from) => sql`count(*) filter (where ${inWindow(at, from)})`),
        ...perWindow('c', (from) => sql`sum(${cents}) filter (where ${inWindow(at, from)})`),
      });
      const { deposits: d, withdrawals: w, ledgerTransactions: tx, shipments: s, users: u } = schema;

      // Deposits once per player first, so a first one is told from a repeat without sorting them all.
      const perPlayer = db
        .select({
          firstAt: sql`min(${d.updatedAt})`.as('first_at'),
          ...Object.fromEntries(
            windows.flatMap(([, from], i) => [
              [`n${i}`, sql`count(*) filter (where ${inWindow(d.updatedAt, from)})`.as(`n${i}`)],
              [`c${i}`, sql`sum(${d.amountCents}) filter (where ${inWindow(d.updatedAt, from)})`.as(`c${i}`)],
            ]),
          ),
        })
        .from(d)
        .where(and(eq(d.status, 'succeeded'), real(d.userId)))
        .groupBy(d.userId)
        .as('per_player');
      const col = (name: string) => sql`${sql.identifier('per_player')}.${sql.identifier(name)}`;
      const isFirst = (from: Date | null) => inWindow(col('first_at'), from);
      const [dep] = await db
        .select(
          Object.fromEntries(
            windows.flatMap(([, from], i) => [
              [`n${i}`, sql<string>`coalesce(sum(${col(`n${i}`)}), 0)`],
              [`c${i}`, sql<string>`coalesce(sum(${col(`c${i}`)}), 0)`],
              [`first${i}`, sql<string>`count(*) filter (where ${isFirst(from)})`],
              // A credited deposit in the window that wasn't their first ever.
              [`repeat${i}`, sql<string>`count(*) filter (where ${col(`n${i}`)} > case when ${isFirst(from)} then 1 else 0 end)`],
            ]),
          ),
        )
        .from(perPlayer);
      // Sent: the ledger's own record, which stays when the payout comes back later.
      const [sent] = await db
        .select(countAndSum(tx.createdAt, w.amountCents))
        .from(w)
        .innerJoin(tx, and(eq(tx.id, w.settleTransactionId), eq(tx.kind, 'withdrawal_paid')))
        .where(real(w.userId));
      // Arrived: when Whop said so, also for one the bank sent back afterwards.
      const [arrived] = await db.select(countAndSum(w.payoutArrivedAt, w.amountCents)).from(w).where(and(isNotNull(w.payoutArrivedAt), real(w.userId)));
      const [signedUp] = await db.select(perWindow('n', (from) => sql`count(*) filter (where ${inWindow(u.createdAt, from)})`)).from(u).where(real(u.id));
      const [parcels] = await db
        .select({
          ...perWindow('shipped', (from) => sql`count(*) filter (where ${inWindow(s.shippedAt, from)})`),
          ...perWindow('delivered', (from) => sql`count(*) filter (where ${inWindow(s.deliveredAt, from)})`),
        })
        .from(s)
        .where(real(s.userId));
      // Refunds and disputes as they were applied to the balance; one won later is not taken off.
      const [reversed] = await db
        .select(countAndSum(tx.createdAt, sql`(${tx.metadata}->>'fromCashCents')::bigint + (${tx.metadata}->>'owedCents')::bigint`))
        .from(tx)
        .innerJoin(d, sql`${d.id} = (${tx.metadata}->>'depositId')::uuid`)
        .where(and(eq(tx.kind, 'deposit_reversed'), real(d.userId)));

      // Parcels credited after they left: the item still counts as kept, and its value was paid too.
      const [credits] = await db
        .select(countAndSum(tx.createdAt, schema.ledgerEntries.amount))
        .from(tx)
        .innerJoin(schema.ledgerEntries, and(eq(schema.ledgerEntries.transactionId, tx.id), gt(schema.ledgerEntries.amount, 0n)))
        .innerJoin(s, sql`${s.id} = (${tx.metadata}->>'shipmentId')::uuid`)
        .where(and(eq(tx.kind, 'parcel_credit'), real(s.userId)));

      for (const [i, [label, from]] of windows.entries()) {
        const [rips] = await db
          .select({
            packs: sql<number>`count(*)::int`,
            gmv: sql<string>`coalesce(sum(${schema.pulls.priceCents}), 0)`,
            players: sql<number>`count(distinct ${schema.pulls.userId})::int`,
          })
          .from(schema.pulls)
          .where(and(since(schema.pulls.createdAt, from), real(schema.pulls.userId)));
        // Sell-backs by when they were sold, kept bottles by when they were pulled (one sold after the
        // report's clock was still kept then).
        const [sold] = await db
          .select({ count: sql<number>`count(*)::int`, cents: sql<string>`coalesce(sum(${schema.pulls.soldForCents}), 0)` })
          .from(schema.pulls)
          .where(and(eq(schema.pulls.status, 'sold'), since(schema.pulls.soldAt, from), real(schema.pulls.userId)));
        const [kept] = await db
          .select({ count: sql<number>`count(*)::int`, cents: sql<string>`coalesce(sum(${schema.pulls.fmvAtRevealCents}), 0)` })
          .from(schema.pulls)
          .where(and(sql`(${schema.pulls.status} <> 'sold' OR ${schema.pulls.soldAt} > ${now})`, since(schema.pulls.createdAt, from), real(schema.pulls.userId)));
        const gmv = n(rips!.gmv);
        const soldCents = n(sold!.cents);
        const keptCents = n(kept!.cents);
        io.out('');
        io.out(label);
        io.out(`  GMV (packs opened)      ${usd(gmv)}  ${rips!.packs} ${rips!.packs === 1 ? 'pack' : 'packs'}, ${rips!.players} ${rips!.players === 1 ? 'player' : 'players'}`);
        io.out(`  Sold back               ${usd(soldCents)}  ${sold!.count} bottles`);
        io.out(`  Kept (value at pull)    ${usd(keptCents)}  ${kept!.count} bottles in collections or shipped`);
        const creditedCents = n(credits![`c${i}`]);
        io.out(`  Credited parcels        ${usd(creditedCents)}  ${credits![`n${i}`]} lost, damaged or wrong`);
        io.out(`  House kept              ${usd(gmv - soldCents - keptCents - creditedCents)}  GMV − sold back − kept bottles − credited parcels`);
        io.out(`  Deposits                ${usd(n(dep![`c${i}`]))}  ${dep![`n${i}`]}`);
        io.out(`  Withdrawals sent        ${usd(n(sent![`c${i}`]))}  ${sent![`n${i}`]}`);
        io.out(`  Payouts arrived         ${usd(n(arrived![`c${i}`]))}  ${arrived![`n${i}`]} (Whop said so; before its payout fees)`);
        io.out(`  Refunds and disputes    ${usd(n(reversed![`c${i}`]))}  ${reversed![`n${i}`]}`);
        io.out(`  Sign-ups                ${signedUp![`n${i}`]}`);
        io.out(`  Depositors              ${dep![`first${i}`]} first-time, ${dep![`repeat${i}`]} repeat`);
        io.out(`  Parcels                 ${parcels![`shipped${i}`]} shipped, ${parcels![`delivered${i}`]} marked delivered`);
      }
    },

    async reports([days = '30']) {
      const since = new Date(Date.now() - Number(days) * 86_400_000);
      const rows = await db
        .select()
        .from(schema.auditLog)
        .where(and(eq(schema.auditLog.action, 'user.reported'), gte(schema.auditLog.createdAt, since)))
        .orderBy(desc(schema.auditLog.createdAt));
      if (!rows.length) return io.out('No reports.');
      for (const r of rows) {
        const a = (r.after ?? {}) as { username?: string; reason?: string; note?: string; reportId?: string };
        io.out(`${day(r.createdAt)}  @${a.username}  ${a.reason}${a.note ? `  "${a.note}"` : ''}  (target ${r.entityId}, by ${r.actorUserId}${a.reportId ? `, report ${a.reportId}` : ''})`);
      }
    },

    async 'user:rename'(args) {
      need(args, 2, 'user:rename <username|email> <new>');
      const u = await findUser(args[0]!);
      const actor = await adminActor();
      const [before, after] = await inTransaction(db, async (tx) => {
        const now = await lockUser(tx, u.id);
        if (now.username !== u.username) throw new Error(`@${u.username} just became @${now.username}. Nothing was changed: check the new name and run this again.`);
        const updated = await setUsername(tx, now, args[1]!);
        await writeAudit(tx, {
          actor,
          action: 'ops.username_renamed',
          entityType: 'user',
          entityId: u.id,
          before: { username: now.username },
          after: { username: updated.username },
        });
        return [now.username, updated.username];
      });
      io.out(`@${before} -> @${after}`);
    },

    async 'user:clear-username'(args) {
      need(args, 1, 'user:clear-username <username|email>');
      const u = await findUser(args[0]!);
      const actor = await adminActor();
      const before = await inTransaction(db, async (tx) => {
        const now = await lockUser(tx, u.id);
        if (now.username !== u.username) throw new Error(`@${u.username} just became @${now.username}. Nothing was changed: check the new name and run this again.`);
        await tx.update(schema.users).set({ username: null, collectionPublic: false }).where(eq(schema.users.id, u.id));
        await writeAudit(tx, { actor, action: 'ops.username_cleared', entityType: 'user', entityId: u.id, before: { username: now.username } });
        return now.username;
      });
      io.out(`Cleared @${before}; collection is private.`);
    },

    async 'user:close'(args) {
      const usage = 'user:close <username|email> --dry-run, then user:close <username|email> <code> <how they asked...>';
      const { rest, dryRun } = dryRunOf(args, usage);
      need(rest, dryRun ? 1 : 3, usage);
      const code = dryRun ? '' : codeArg(rest[1], usage);
      const u = await findUser(rest[0]!);
      const reason = dryRun ? '' : wordsArg(rest.slice(2).join(' '), usage);
      // Unlike in the app, any unused added funds wait for a person, whatever is on sale.
      const rules: DeletionExpectation = { withdrawalsEnabled: env.WITHDRAWALS_ENABLED, cheapestRipCents: 0n };
      try {
        if (dryRun) {
          const unused = (await deletionPreview(db, u.id, ctx.now(), 0n)).ripFirstCents;
          io.out(`Unused added funds: ${usd(unused)}${unused > 0n ? '. Refund it or let them play it first: ask Akash' : ''}.`);
          const p = await deleteAccount(ctx, u.id, rules, { reserved: reservedEmails });
          io.out(`${p.email} would give up ${usd(p.forfeitedCents)} and ${p.forfeitedItems} item(s)${p.shipmentsCanceled ? `, ${p.shipmentsCanceled} of them waiting to ship (canceled, the fee is kept)` : ''}. It can't be undone.`);
          io.out('Nothing was done. Tell the player that, and once they agree in writing:');
          io.out(`  ops user:close ${shellWord(p.email)} ${p.code} "HOW THEY ASKED"`);
          return;
        }
        const closed = await closeAccount(
          ctx,
          u.id,
          rules,
          { ...accountDeps(), operator: { reserved: reservedEmails, confirmed: { actor: await adminActor(), reason, code } } },
        );
        if (closed.alreadyClosed) return io.out(`${u.email} was already closed. Nothing was done.`);
        io.out(`Closed ${closed.email} (account ${u.id}): ${usd(closed.forfeitedCents)} and ${closed.forfeitedItems} item(s) given up. Now tell the player it is closed.`);
      } catch (err) {
        throw closingBlocker(err, (await holdStateOf(db, u.id))?.holdReason);
      }
    },

    async 'user:move-email'(args) {
      const usage = 'user:move-email <username|email> <new email> --dry-run, then user:move-email <username|email> <new email> <code> --checked <how identity was checked...>';
      const at = args.indexOf('--checked');
      const { rest, dryRun } = dryRunOf(at < 0 ? args : args.slice(0, at), usage);
      const checked = at < 0 ? '' : wordsArg(args.slice(at + 1).join(' ').trim(), usage);
      if (rest.length !== (dryRun ? 2 : 3)) throw new Error(`usage: ${usage}`);
      const code = dryRun ? undefined : codeArg(rest[2], usage);
      if (/(^|\s)--/.test(checked)) throw new Error(`Put --checked last. usage: ${usage}`);
      if (!dryRun && checked.split(/\s+/).length < 3) throw new Error(`Say how you checked who they are, in a few words. usage: ${usage}`);
      const u = await findUser(rest[0]!);
      const m = await moveAccountEmail(
        ctx,
        await adminActor(),
        { userId: u.id, from: u.email, to: rest[1]!, checked, reserved: reservedEmails },
        { ...accountDeps(), dryRun, code },
      );
      io.out(`${dryRun ? 'Would move' : 'Moved'} ${m.from} to ${m.to}.`);
      io.out(`  Signed out everywhere; the password${m.unlinked.length ? ` and the ${m.unlinked.map((p) => (p === 'apple' ? 'Apple' : 'Google')).join(' and ')} sign-in` : ''} removed.`);
      io.out(`  Blocked and on hold: nobody signs in, plays or withdraws. After the wait: user:release, then user:unblock. Whoever reads ${m.to} can sign in from then on.${m.holdReasons.length > 1 ? ` ${m.holdReasons.length} reasons, to settle one by one: ${m.holdReasons.join('; ')}.` : ''}`);
      if (m.wasBlocked) io.out('  It was blocked before this too: settle why before user:unblock.');
      if (m.atWhop) io.out(`  Whop still has ${m.from} on their sub-account: change it in Whop's dashboard before user:release.`);
      printWaiting(m.waiting);
      if (dryRun) {
        io.out(`Nothing was done. ${m.from} and ${m.to} are both emailed when it is. Check the new address letter by letter against the message they sent from it, then:`);
        return io.out(`  ops user:move-email ${shellWord(m.from)} ${shellWord(m.to)} ${m.code} --checked "HOW YOU CHECKED WHO THEY ARE"`);
      }
      await tellPlayer(m.from, { kind: 'email_moved_from' });
      await tellPlayer(m.to, { kind: 'email_moved_to' });
    },

    async 'user:legal-name'(args) {
      const usage = 'user:legal-name <username|email> <first> <last> --dry-run, then user:legal-name <username|email> <first> <last> <code> --checked <how the ID was checked, no names...>';
      const at = args.indexOf('--checked');
      const { rest, dryRun } = dryRunOf(at < 0 ? args : args.slice(0, at), usage);
      const checked = at < 0 ? '' : wordsArg(args.slice(at + 1).join(' ').trim(), usage);
      if (rest.length !== (dryRun ? 3 : 4)) throw new Error(`usage: ${usage}`);
      const code = dryRun ? undefined : codeArg(rest[3], usage);
      if (/(^|\s)--/.test(checked)) throw new Error(`Put --checked last. usage: ${usage}`);
      if (!dryRun && checked.split(/\s+/).length < 3) throw new Error(`Say how you checked the name, in a few words. usage: ${usage}`);
      const u = await findUser(rest[0]!);
      const n = await correctLegalName(ctx, await adminActor(), { userId: u.id, first: rest[1]!, last: rest[2]!, checked, reserved: reservedEmails }, { dryRun, code });
      io.out(`${dryRun ? 'Would change' : 'Changed'} the verified name on ${n.email} from ${n.from} to ${n.to}.`);
      if (n.bank) io.out(`  ${n.bank} was saved under the old name, so it is removed: they enter it again in Withdraw, and it can be used 48 hours after.`);
      if (!dryRun) return io.out('Now tell the player.');
      io.out("Nothing was done. Compare it letter by letter with the name on the ID in Whop's dashboard, then:");
      io.out(`  ops user:legal-name ${shellWord(n.email)} ${shellWord(n.first)} ${shellWord(n.last)} ${n.code} --checked "HOW YOU CHECKED THE ID, NO NAMES"`);
    },

    async 'user:identity'(args) {
      need(args, 1, 'user:identity <username|email>');
      const u = await findUser(args[0]!);
      const [addr] = await db.select().from(schema.addresses).where(eq(schema.addresses.userId, u.id));
      io.out(`${u.email}  ${u.legalFirstName ?? '?'} ${u.legalLastName ?? '?'}  born ${u.claimedDateOfBirth ?? '?'}  ID check: ${u.kycStatus}`);
      io.out(addr ? `${addr.line1}${addr.line2 ? `, ${addr.line2}` : ''}, ${addr.city}, ${addr.region} ${addr.postalCode}, ${addr.country}` : 'No address on file');
      if (u.whopAccountId || u.kycReference) io.out(`Whop: sub-account ${u.whopAccountId ?? '-'}  check ${u.kycReference ?? '-'}`);
      // Two separate restrictions: user:unblock lifts one, user:release the other.
      io.out(u.blockedAt ? `Blocked since ${day(u.blockedAt)}` : 'Not blocked');
      const hold = await openHold(db, u.id);
      io.out(hold.code ? `Payments hold, ${hold.reasons.length} reason(s), code ${hold.code}:` : 'No payments hold');
      for (const r of hold.reasons) io.out(`  ${day(r.at)}  ${r.reason}`);
    },

    async 'user:kyc-sync'(args) {
      need(args, 1, 'user:kyc-sync <username|email>');
      const u = await findUser(args[0]!);
      const kyc = kycProviderFor(env.KYC_PROVIDER, { alerts: ctx.alerts, whop: whopConfigFromEnv(env), ctx });
      if (!kyc.refresh) throw new Error(`KYC_PROVIDER=${kyc.name} has nothing to read back (record a result with user:kyc)`);
      const result = await kyc.refresh(u.id);
      if (!result) return io.out(`${u.email}: no ID check at ${kyc.name} yet (it starts when they tap Withdraw).`);
      const changed = await recordKycResult(ctx, kyc, u.id, result);
      io.out(`${u.email}: ${kyc.name} says ${result.status}${changed ? ` (was ${u.kycStatus}, now recorded)` : ' (already recorded)'}.`);
    },

    async 'user:kyc'(args) {
      need(args, 2, 'user:kyc <username|email> <verified|rejected|pending>');
      const status = args[1]!;
      if (status !== 'verified' && status !== 'rejected' && status !== 'pending') throw new Error('status must be verified, rejected or pending');
      const u = await findUser(args[0]!);
      const actor = await adminActor();
      const changed = await setKycStatus(ctx, u.id, status, `identity:manual:${actor.type === 'admin' ? actor.userId : 'ops'}`, { manual: true });
      if (!changed) throw new Error(`${u.email}: ID check is already ${u.kycStatus}. Nothing changed.`);
      io.out(`${u.email}: ID check ${u.kycStatus} -> ${status}.`);
    },

    async 'user:block'(args) {
      need(args, 2, 'user:block <username|email> <reason...>');
      const u = await findUser(args[0]!);
      const reason = args.slice(1).join(' ');
      const held = await blockUser(ctx, await adminActor(), u.id, reason);
      io.out(
        `Blocked ${u.email}. Sessions ended, payments on hold. ${held.heldWithdrawals} withdrawal(s) and ${held.heldShipments} shipment(s) stay queued, held (wd:reject / ship:cancel to close them).`,
      );
    },

    async 'user:unblock'(args) {
      need(args, 1, 'user:unblock <username|email>');
      const u = await findUser(args[0]!);
      const actor = await adminActor();
      await inTransaction(db, async (tx) => {
        await tx.update(schema.users).set({ blockedAt: null }).where(eq(schema.users.id, u.id));
        await writeAudit(tx, { actor, action: 'ops.user_unblocked', entityType: 'user', entityId: u.id });
      });
      io.out(`Unblocked ${u.email}.${u.paymentsHoldAt ? ' The payments hold stays; user:release lifts it.' : ''}`);
    },

    async 'ship:list'([status = 'requested']) {
      const rows = await db
        .select({ s: schema.shipments, email: schema.users.email, item: schema.items, blockedAt: schema.users.blockedAt, paymentsHoldAt: schema.users.paymentsHoldAt })
        .from(schema.shipments)
        .innerJoin(schema.users, eq(schema.users.id, schema.shipments.userId))
        .innerJoin(schema.items, eq(schema.items.id, schema.shipments.itemId))
        .where(status === 'all' ? undefined : eq(schema.shipments.status, status as 'requested'))
        .orderBy(schema.shipments.createdAt);
      if (!rows.length) return io.out(`No ${status} shipments.`);
      for (const { s, email, item, ...u } of rows) {
        const title = itemCard(ctx, item).display.fullLabel;
        io.out(`${s.id}  ${s.status}  ${day(s.createdAt)}  fee ${usd(s.feeCents)}  ${title}${marker(u)}`);
        io.out(`    ${s.recipientName}, ${s.line1}${s.line2 ? `, ${s.line2}` : ''}, ${s.city}, ${s.region} ${s.postalCode}  <${email}>`);
        if (s.trackingNumber) io.out(`    ${s.carrier} ${s.trackingNumber}`);
      }
    },

    async 'ship:mark'(args) {
      need(args, 3, 'ship:mark <id> <carrier> <tracking>');
      const [before] = await db
        .select({ status: schema.shipments.status, carrier: schema.shipments.carrier, trackingNumber: schema.shipments.trackingNumber, item: schema.items, email: schema.users.email, deletedAt: schema.users.deletedAt, blockedAt: schema.users.blockedAt })
        .from(schema.shipments)
        .innerJoin(schema.items, eq(schema.items.id, schema.shipments.itemId))
        .innerJoin(schema.users, eq(schema.users.id, schema.shipments.userId))
        .where(eq(schema.shipments.id, args[0]!));
      const s = await markShipmentShipped(ctx, await adminActor(), args[0]!, args[1]!, args[2]!);
      io.out(`Shipment ${s.id} shipped (${s.carrier} ${s.trackingNumber}).`);
      // The player hears it left, and again if the tracking is corrected; the same command twice sends nothing new.
      if (!before || before.deletedAt || (before.status === 'shipped' && before.carrier === s.carrier && before.trackingNumber === s.trackingNumber)) return;
      if (before.blockedAt) return io.out('The account is blocked: the player was not emailed the tracking.');
      if (!email?.sendNotice) return io.out('No email sender here: the player was not told.');
      try {
        await email.sendNotice(before.email, { kind: 'shipped', title: itemCard(ctx, before.item).display.fullLabel, carrier: s.carrier!, trackingNumber: s.trackingNumber! });
        io.out('The player was emailed the tracking.');
      } catch (err) {
        // The parcel has left either way: say so, so a person tells the player.
        io.out(`It is marked shipped, but the email to the player didn't send (${err instanceof Error ? err.message : String(err)}). Tell them yourself: ${before.email}`);
      }
    },

    async 'ship:delivered'(args) {
      need(args, 1, 'ship:delivered <id>');
      const s = await markShipmentDelivered(ctx, await adminActor(), args[0]!);
      io.out(`Shipment ${s.id} delivered.`);
    },

    async 'ship:cancel'(args) {
      need(args, 2, 'ship:cancel <id> <reason...>');
      const s = await cancelShipment(ctx, await adminActor(), args[0]!, args.slice(1).join(' '));
      const [owner] = await db.select({ deletedAt: schema.users.deletedAt }).from(schema.users).where(eq(schema.users.id, s.userId));
      io.out(
        owner?.deletedAt
          ? `Shipment ${s.id} canceled; the account was deleted, so the fee stays forfeited and the bottle is back in inventory.`
          : `Shipment ${s.id} canceled; ${usd(s.feeCents)} refunded, bottle back in the collection.`,
      );
    },

    async 'ship:credit'(args) {
      const usage = 'ship:credit <id> <lost|damaged|wrong> --dry-run, then ship:credit <id> <lost|damaged|wrong> <code> <reason...>';
      const { rest, dryRun } = dryRunOf(args, usage);
      need(rest, dryRun ? 2 : 4, usage);
      const problem = parcelProblem(rest[1], usage);
      const code = dryRun ? undefined : codeArg(rest[2], usage);
      const r = await creditParcel(ctx, await adminActor(), rest[0]!, problem, wordsArg(rest.slice(3).join(' '), usage), { dryRun, code });
      const sum = `${usd(r.totalCents)} (${usd(r.valueCents)} for the item, its value at the pull, and ${usd(r.feeCents)} shipping)`;
      if (dryRun) {
        io.out(parcelLine(r));
        io.out(`Would credit ${sum} to their balance, once. They can withdraw it. It can't be replaced after.`);
        io.out(`Nothing was done. To do it: ops ship:credit ${r.shipmentId} ${problem} ${r.code} "WHY"`);
        return;
      }
      io.out(`Credited ${sum} for shipment ${r.shipmentId}.`);
      await tellPlayer(r.email, { kind: 'parcel_credited', title: r.title, valueCents: r.valueCents, feeCents: r.feeCents });
    },

    async 'ship:replaced'(args) {
      const usage = 'ship:replaced <id> <lost|damaged|wrong> --dry-run, then ship:replaced <id> <lost|damaged|wrong> <code> <reason...>';
      const { rest, dryRun } = dryRunOf(args, usage);
      need(rest, dryRun ? 2 : 4, usage);
      const problem = parcelProblem(rest[1], usage);
      const code = dryRun ? undefined : codeArg(rest[2], usage);
      const p = await recordParcelReplaced(ctx, await adminActor(), rest[0]!, problem, wordsArg(rest.slice(3).join(' '), usage), { dryRun, code });
      if (dryRun) {
        io.out(parcelLine(p));
        io.out("Would record it as replaced. No money moves, and it can't be credited after.");
        if (p.closed) io.out('The account is closed: answer them in the support thread.');
        io.out(`Nothing was done. To do it: ops ship:replaced ${p.shipment.id} ${problem} ${p.code} "WHY"`);
        return;
      }
      io.out(`Recorded shipment ${p.shipment.id} as replaced. No money moved, and it can't be credited now. ${p.closed ? 'The account is closed: send the new tracking in the support thread.' : `Email ${p.email} the new tracking.`}`);
    },

    async 'pull:buyout'(args) {
      need(args, 2, 'pull:buyout <pullId|shipmentId> <reason...>');
      const [ship] = await db.select({ pullId: schema.shipments.pullId, status: schema.shipments.status }).from(schema.shipments).where(eq(schema.shipments.id, args[0]!));
      if (ship && ship.status === 'requested') throw new Error(`Shipment ${args[0]} is still requested: ship:cancel ${args[0]} <reason> first (that refunds its fee)`);
      const r = await buyOutPull(ctx, await adminActor(), ship?.pullId ?? args[0]!, args.slice(1).join(' '));
      io.out(`Pull ${r.pullId} bought out: ${usd(r.paidCents)} (100% of its value) in the player's balance.`);
    },

    async 'wd:list'([status = 'requested']) {
      const rows = await db
        .select({ w: schema.withdrawals, email: schema.users.email, kyc: schema.users.kycStatus, blockedAt: schema.users.blockedAt, paymentsHoldAt: schema.users.paymentsHoldAt })
        .from(schema.withdrawals)
        .innerJoin(schema.users, eq(schema.users.id, schema.withdrawals.userId))
        .where(status === 'all' ? undefined : eq(schema.withdrawals.status, status as 'requested'))
        .orderBy(schema.withdrawals.createdAt);
      if (!rows.length) return io.out(`No ${status} withdrawals.`);
      for (const { w, email, kyc, ...u } of rows) {
        const payout =
          w.status !== 'paid' || !(WHOP_PAYOUT_METHODS as readonly string[]).includes(w.payoutMethod ?? '')
            ? ''
            : w.payoutArrivedAt
              ? `  arrived ${day(w.payoutArrivedAt)}`
              : `  ${w.payoutStatus ?? 'not asked yet'}${w.payoutExpectedAt ? `, expected ${day(w.payoutExpectedAt)}` : ''}`;
        const via = w.payoutLabel ? `  to ${w.payoutLabel}` : '';
        const moved = w.payoutTransferId ? `  moved ${w.payoutTransferId}${w.payoutReturnTransferId ? `, back ${w.payoutReturnTransferId}` : ' (in their Whop sub-account)'}` : '';
        io.out(`${w.id}  ${w.status}  ${day(w.createdAt)}  ${usd(w.amountCents)}${w.payoutSpeed === 'instant' ? ' INSTANT' : ''}  ${email}  kyc=${kyc}${via}${w.reference ? `  ref ${w.reference}` : ''}${payout}${moved}${marker(u)}`);
      }
    },

    async 'wd:check'(args) {
      const payouts = payoutsProvider();
      if (!payouts.payoutState) throw new Error(`Payouts are ${payouts.name}: there is no provider record to ask`);
      if (args.includes('--dry-run')) {
        const rows = await db.select().from(schema.withdrawals).where(and(eq(schema.withdrawals.status, 'paid'), inArray(schema.withdrawals.payoutMethod, [...WHOP_PAYOUT_METHODS]))).orderBy(schema.withdrawals.createdAt);
        if (!rows.length) return io.out('No sent withdrawals.');
        for (const w of rows) {
          const s = w.reference ? await payouts.payoutState(w.reference) : null;
          io.out(
            s
              ? `${w.id}  ${usd(w.amountCents)}  ${s.reference}  ${s.status} (${s.phase})${s.expectedAt ? `  expected ${day(s.expectedAt)}` : ''}${s.receiveCents !== null ? `  ${usd(s.receiveCents)} to the bank` : ''}${s.traceCode ? `  trace ${s.traceCode}` : ''}${s.failure ? `  ${s.failure}` : ''}`
              : `${w.id}  ${usd(w.amountCents)}  ref ${w.reference ?? 'none'}: not a Whop payout (recorded by hand)`,
          );
        }
        return;
      }
      const r = await watchSentPayouts(ctx, payouts, opsLog, { all: true });
      io.out(`Asked about ${r.asked} sent withdrawal(s): ${r.arrived} newly arrived, ${r.bounced} bounced (money back in the balance), ${r.late} late, ${r.failed} Whop couldn't answer for.`);
      if (r.failed) process.exitCode = 1;
    },

    async 'wd:send'(args) {
      need(args, 1, 'wd:send <id>');
      await adminActor();
      const payouts = payoutsProvider();
      if (!payouts.auto) throw new Error(`Payouts are ${payouts.name}: send the transfer yourself, then wd:pay <id> <reference>`);
      if (await payoutsStopped(ctx)) throw new Error("Every payout is stopped (flag:set payouts '*' off): switch it back on first");
      const [w] = await db.select().from(schema.withdrawals).where(eq(schema.withdrawals.id, args[0]!));
      if (!w) throw new Error('No such withdrawal');
      if (w.status !== 'requested') throw new Error(`Withdrawal is ${w.status}`);
      // Before any money moves: markWithdrawalPaid checks again, but the payout would already be sent.
      await assertNoHold(db, w.userId, 'ops');
      if (!accountOf(w)) throw new Error('This withdrawal has no saved bank to pay (requested before Whop payouts): pay it by hand and use wd:pay');
      // Idempotent at Whop (key = withdrawal id, and an earlier payout for it is found first): can't pay twice.
      const result = await payWithdrawal(ctx, payouts, w.id, opsLog);
      const [after] = await db.select().from(schema.withdrawals).where(eq(schema.withdrawals.id, w.id));
      io.out(`Withdrawal ${w.id}: ${result} (now ${after?.status}${after?.reference ? `, ref ${after.reference}` : ''}).`);
      if (result === 'retry') process.exitCode = 1;
    },

    async 'wd:pay'(args) {
      need(args, 2, 'wd:pay <id> <reference>');
      const bounced = await assertNotSentAlready(args[0]!, 'recording a second payment by hand would pay the player twice');
      const unnamed = await assertPayoutFits(args[0]!, args[1]!);
      const w = await markWithdrawalPaid(ctx, await adminActor(), args[0]!, args[1]!, { bounced, also: (tx) => assertPayoutFree(tx, args[0]!, args[1]!) });
      if (unnamed) io.out(`Payout ${args[1]} names no withdrawal: recorded by hand as this one's. If it comes back, an alert says so and wd:return refunds it.`);
      io.out(`Withdrawal ${w.id} paid (${usd(w.amountCents)}, ref ${w.reference}).`);
    },

    async 'catalog:facts'(args) {
      await catalogFacts(ctx, args, io, adminActor, readTextFile);
    },

    async 'catalog:link'(args) {
      const dryRun = args.includes('--dry-run');
      const byTitle = productKeysByTitle(await lookupCatalogs(ctx.registry));
      const items = await db.select({ id: schema.items.id, title: schema.items.title, productKey: schema.items.productKey }).from(schema.items);
      const unmatched = items.filter((i) => !byTitle.has(i.title));
      if (unmatched.length) {
        const titles = [...new Set(unmatched.map((i) => i.title))];
        throw new Error(`${unmatched.length} of ${items.length} items have a title that isn't in the catalog, so nothing was linked: ${titles.slice(0, 10).join('; ')}${titles.length > 10 ? '; ...' : ''}`);
      }
      const todo = items.filter((i) => i.productKey !== byTitle.get(i.title));
      io.out(`${items.length} items, all in the catalog (${new Set(items.map((i) => byTitle.get(i.title))).size} products). ${todo.length} need linking.`);
      if (dryRun || todo.length === 0) return;
      for (let i = 0; i < todo.length; i += 500) {
        const chunk = todo.slice(i, i + 500);
        await rawRun(db, sql`
          WITH v(id, key) AS (VALUES ${sql.join(chunk.map((c) => sql`(${c.id}::uuid, ${byTitle.get(c.title)!})`), sql`, `)})
          UPDATE items SET product_key = v.key FROM v WHERE items.id = v.id`);
      }
      io.out(`Linked ${todo.length} items.`);
    },

    async 'catalog:photos'(args) {
      const at = args.indexOf('--images');
      const imageBaseUrl = at >= 0 ? args[at + 1] : process.env.IMAGE_BASE_URL;
      if (!imageBaseUrl?.startsWith('https://')) throw new Error('Usage: catalog:photos [--images https://...] [--dry-run] (or set IMAGE_BASE_URL)');
      const photos = loadPhotos(imageBaseUrl, env.NODE_ENV === 'production');
      const items = await db.select({ id: schema.items.id, productKey: schema.items.productKey, photos: schema.items.photos }).from(schema.items);
      const todo = items.flatMap((i) => {
        const want = i.productKey ? photos.get(i.productKey) : undefined;
        return want && i.photos[0] !== want.url ? [{ id: i.id, url: want.url, credit: want.credit }] : [];
      });
      const keys = new Set(todo.map((t) => items.find((i) => i.id === t.id)!.productKey));
      io.out(`${items.length} items; ${todo.length} (${keys.size} products) have a newer photo.${keys.size ? ` ${[...keys].slice(0, 10).join(', ')}${keys.size > 10 ? ', ...' : ''}` : ''}`);
      if (args.includes('--dry-run') || todo.length === 0) return;
      for (let i = 0; i < todo.length; i += 500) {
        const chunk = todo.slice(i, i + 500);
        await rawRun(db, sql`
          WITH v(id, photos, credit) AS (VALUES ${sql.join(chunk.map((c) => sql`(${c.id}::uuid, ${JSON.stringify([c.url])}::jsonb, ${c.credit})`), sql`, `)})
          UPDATE items SET photos = v.photos, photo_credit = v.credit FROM v WHERE items.id = v.id`);
      }
      io.out(`Updated ${todo.length} items.`);
    },

    /**
     * Stored item titles brought up to the catalog's (the catalog names a product; an item keeps
     * the title it was taken in with). Run after a change to how a category words its titles.
     */
    async 'catalog:titles'(args) {
      const titles = new Map<string, string>();
      for (const catalog of await lookupCatalogs(ctx.registry)) {
        for (const pool of Object.values(catalog.pools)) for (const c of pool) titles.set(c.key, c.title);
      }
      const items = await db.select({ id: schema.items.id, productKey: schema.items.productKey, title: schema.items.title }).from(schema.items);
      const todo = items.flatMap((i) => {
        const want = i.productKey ? titles.get(i.productKey) : undefined;
        return want && i.title !== want ? [{ id: i.id, key: i.productKey!, from: i.title, to: want }] : [];
      });
      const byKey = new Map(todo.map((t) => [t.key, t]));
      io.out(`${items.length} items; ${todo.length} (${byKey.size} products) have a different title in the catalog.`);
      for (const t of [...byKey.values()].slice(0, args.includes('--all') ? byKey.size : 12)) io.out(`  ${t.from}  ->  ${t.to}`);
      if (args.includes('--dry-run') || todo.length === 0) return;
      for (let i = 0; i < todo.length; i += 500) {
        const chunk = todo.slice(i, i + 500);
        await rawRun(db, sql`
          WITH v(id, title) AS (VALUES ${sql.join(chunk.map((c) => sql`(${c.id}::uuid, ${c.to})`), sql`, `)})
          UPDATE items SET title = v.title FROM v WHERE items.id = v.id`);
      }
      io.out(`Updated ${todo.length} items.`);
    },

    /**
     * What a player would see wrong in a pack on sale: a bottle in its pool with no photo (it is
     * drawn instead), or one whose stored title is not the catalog's. Fails when it finds any.
     */
    async 'catalog:check'() {
      const titles = new Map<string, string>();
      for (const catalog of await lookupCatalogs(ctx.registry)) {
        for (const pool of Object.values(catalog.pools)) for (const c of pool) titles.set(c.key, c.title);
      }
      const rows = await db
        .select({ slug: schema.packs.slug, title: schema.items.title, productKey: schema.items.productKey, photos: schema.items.photos })
        .from(schema.poolEntries)
        .innerJoin(schema.items, eq(schema.items.id, schema.poolEntries.itemId))
        .innerJoin(schema.packs, eq(schema.packs.id, schema.poolEntries.packId))
        .where(and(eq(schema.packs.status, 'active'), eq(schema.poolEntries.status, 'active')));
      const noPhoto = new Map<string, Set<string>>();
      const staleTitle = new Map<string, string>();
      for (const r of rows) {
        if (!r.photos[0]) noPhoto.set(r.title, (noPhoto.get(r.title) ?? new Set()).add(r.slug));
        const want = r.productKey ? titles.get(r.productKey) : undefined;
        if (want && want !== r.title) staleTitle.set(r.title, want);
      }
      io.out(`${rows.length} bottles in packs on sale; ${noPhoto.size} products without a photo; ${staleTitle.size} with an old title.`);
      for (const [title, slugs] of noPhoto) io.out(`  no photo: ${title} (${[...slugs].join(', ')})`);
      for (const [from, to] of [...staleTitle].slice(0, 12)) io.out(`  title: ${from}  ->  ${to}`);
      // Thrown, not an exit code: run through OPS_URL this is inside the API's own process.
      if (noPhoto.size || staleTitle.size) throw new Error(`${noPhoto.size} without a photo, ${staleTitle.size} with an old title (listed above)`);
    },

    async reprice(args) {
      const at = args.indexOf('--feed');
      const skuAt = args.indexOf('--sku-feed');
      if (at >= 0 && skuAt >= 0) throw new Error('Pass either --feed or --sku-feed, not both');
      if (args.filter((a) => a === '--feed' || a === '--sku-feed').length > 1) throw new Error('Pass --feed or --sku-feed only once');
      const file = at >= 0 ? args[at + 1] : skuAt >= 0 ? args[skuAt + 1] : undefined;
      if (!file) throw new Error('Usage: reprice (--feed <our csv> | --sku-feed <supplier file>) [--category <id>[,<id>]] [--dry-run] [--accept-moves] [--only-listed]');
      const askedAt = ctx.now();
      const text = await readTextFile(file);
      const rows =
        skuAt >= 0
          ? parseSkuFeed(text, { keysBySku: productKeysBySku(await loadCatalogs(ctx.registry)), source: basename(file), asOf: ctx.now() })
          : parseFeedCsv(text);
      const ci = args.indexOf('--category');
      const categories = ci >= 0 ? args[ci + 1]?.split(',').filter(Boolean) : undefined;
      for (const c of categories ?? []) if (!ctx.registry.has(c)) throw new Error(`No installed category "${c}"`);
      const actor = await adminActor();
      const onlyListed = args.includes('--only-listed');
      const readings = rows.filter((r) => isStoreReading(r.source)).map((r) => r.productKey);
      if (readings.length) {
        throw new Error(`Only the store check sends store readings (stock:upload; if this is one, update its checkout to main). To set a price by hand, give its row the source "manual": ${readings.join(', ')}. Nothing was changed.`);
      }
      const dryRun = args.includes('--dry-run');
      const report = await repriceAndRebalance(ctx, actor, {
        feed: { name: basename(file).replace(/\.csv$/, ''), rows, categories, askedAt },
        dryRun,
        acceptMoves: args.includes('--accept-moves'),
        onlyListed,
      });
      io.out(summarize(report).text);
      if (report.aborted) throw new Error(report.aborted);
    },

    async 'stock:claim'(args) {
      await adminActor();
      if (args.length !== 1) throw new Error('Usage: stock:claim <store>');
      io.out(JSON.stringify(await claimStore(ctx, args[0]!)));
    },

    async 'stock:blocked'(args) {
      await adminActor();
      const [store, claim, ...why] = args;
      if (!store || !claim || !why.join('').trim()) throw new Error('Usage: stock:blocked <store> <claim> <why...>');
      await endClaim(ctx, store, claim, 'failed', why.join(' '));
      io.out(`${store} is left alone for the rest of today, and for an hour at least.`);
    },

    async 'stock:release'(args) {
      await adminActor();
      const [store, claim] = args;
      if (!store || !claim || args.length !== 2) throw new Error('Usage: stock:release <store> <claim>');
      await endClaim(ctx, store, claim, 'released', null);
      io.out(`${store} can be read again in an hour.`);
    },

    async 'stock:upload'(args) {
      const actor = await adminActor();
      const usage = 'Usage: stock:upload <store> <claim> --feed <csv> [--blocked <why>] [--accept-removals] [--dry-run]';
      const [store, claim, ...flags] = args;
      const given: Record<string, string> = {};
      while (flags.length) {
        const flag = flags.shift()!;
        if (!['--feed', '--blocked', '--accept-removals', '--dry-run'].includes(flag)) throw new Error(usage);
        given[flag] = flag === '--feed' || flag === '--blocked' ? (flags.shift() ?? '') : 'yes';
        if (!given[flag]) throw new Error(usage);
      }
      if (!store || !claim || !given['--feed']) throw new Error(usage);
      const { report, notes, done, why } = await uploadStore(ctx, actor, {
        store,
        claim,
        csv: await readTextFile(given['--feed']),
        blocked: given['--blocked'],
        acceptRemovals: !!given['--accept-removals'],
        dryRun: !!given['--dry-run'],
      });
      if (report) io.out(summarize(report).text);
      for (const n of notes) io.out(n);
      // Last: the check reads it.
      io.out(JSON.stringify({ done, why }));
    },

    async 'joker:draft'(args) {
      if (args.some(arg => arg !== '--dry-run')) throw Error('Usage: joker:draft [--dry-run]');
      const dryRun = args.includes('--dry-run');
      const report = await stockCatalogPacks(ctx, await adminActor(), {
        joker: 'draft-only',
        imageBaseUrl: 'https://ripwildcard.com',
        hidePlaceholderCredit: true,
        dryRun,
        log: (line) => io.out(line),
      });
      io.out(`${dryRun ? 'Would draft' : 'Drafted'} ${report.created.length} Joker pack(s). Skipped ${report.skipped}. No sales enabled.`);
    },

    async 'catalog:stock'(args) {
      const at = args.indexOf('--images');
      const imageBaseUrl = at >= 0 ? args[at + 1] : process.env.IMAGE_BASE_URL;
      if (at >= 0 && !imageBaseUrl?.startsWith('https://')) throw new Error('Usage: catalog:stock [--category <id>[,<id>]] [--images https://...] [--dry-run]');
      const ci = args.indexOf('--category');
      const categories = ci >= 0 ? (args[ci + 1] ?? '').split(',').filter(Boolean) : undefined;
      if (categories && (!categories.length || categories[0]!.startsWith('--'))) throw new Error('Usage: catalog:stock --category <id>[,<id>]');
      const dryRun = args.includes('--dry-run');
      if (!imageBaseUrl && env.NODE_ENV === 'production' && !dryRun) {
        throw new Error('Pass --images <base URL> (e.g. https://img.ripwildcard.com/bottles): without it new items show as gift boxes, not their 3D models');
      }
      const report = await stockCatalogPacks(ctx, await adminActor(), {
        categories,
        imageBaseUrl,
        hidePlaceholderCredit: env.NODE_ENV === 'production',
        dryRun,
        log: (line) => io.out(line),
      });
      io.out(`${dryRun ? 'Would stock' : 'Stocked'} ${report.created.length} pack(s); ${report.skipped} already there.${imageBaseUrl ? '' : ' No --images or IMAGE_BASE_URL: items get no photos.'}`);
    },

    async 'catalog:restock'(args) {
      const at = args.indexOf('--images');
      const imageBaseUrl = at >= 0 ? args[at + 1] : process.env.IMAGE_BASE_URL;
      const si = args.indexOf('--packs');
      const slugs = si >= 0 ? args[si + 1]?.split(',').filter(Boolean) : undefined;
      const ki = args.indexOf('--keys');
      if (ki >= 0 && !args[ki + 1]) throw new Error('Usage: catalog:restock --keys <file: one product_key per line>');
      const keys = ki >= 0 ? productKeys(await readTextFile(args[ki + 1]!)) : undefined;
      if (keys?.length === 0) throw new Error('--keys: no product keys in that file');
      if (!imageBaseUrl && env.NODE_ENV === 'production' && !args.includes('--dry-run')) {
        throw new Error('Pass --images <base URL> (e.g. https://img.ripwildcard.com/bottles): new stock would have no photos');
      }
      const dryRun = args.includes('--dry-run');
      const report = await restockCatalogPacks(ctx, await adminActor(), {
        imageBaseUrl,
        hidePlaceholderCredit: env.NODE_ENV === 'production',
        dryRun,
        slugs,
        keys,
        log: (line) => io.out(line),
      });
      const units = report.packs.reduce((n, p) => n + p.added, 0);
      io.out(dryRun
        ? `Dry run: ${report.packs.length} pack(s) would get ${units} units. Nothing was saved, and whether their odds can be solved with them was not checked.`
        : `${report.packs.length} pack(s) restocked with ${units} units.`);
    },

    async rebalance(args) {
      const report = await repriceAndRebalance(ctx, await adminActor(), { feed: null, dryRun: args.includes('--dry-run') });
      io.out(summarize(report).text);
    },

    async 'price:override'(args) {
      need(args, 3, 'price:override <product_key> <usd> <reason...>');
      const [key, amount, ...why] = args;
      const cents = parseUsd(amount!);
      if (cents <= 0n) throw new Error('The price must be positive');
      const units = await db.select({ id: schema.items.id }).from(schema.items).where(eq(schema.items.productKey, key!));
      if (units.length === 0) throw new Error(`No items with product_key ${key} (run catalog:link first?)`);
      const actor = await adminActor();
      await setPriceOverrides(ctx, actor, units.map((u) => u.id), cents, why.join(' '));
      io.out(`${units.length} units of ${key} priced at ${usd(cents)}; the packs holding them were re-solved. Run "rebalance" to put back units the price feed had taken out.`);
    },

    // A Plaid withdrawal's money moved back from the player's Whop sub-account to ours by
    // hand (in Whop's dashboard): recorded, so the withdrawal can be refunded (wd:reject, wd:return).
    async 'wd:returned'(args) {
      need(args, 2, 'wd:returned <id> <ctt_… transfer back>');
      const [id, transferId] = args as [string, string];
      if (!/^ctt_[A-Za-z0-9]+$/.test(transferId)) throw new Error('Give the transfer id Whop shows (ctt_…)');
      await adminActor();
      await recordReturnedByHand(ctx, payoutsProvider(), id, transferId, whopConfigFromEnv(env)?.accountId ?? null);
      io.out(`Withdrawal ${id}: the money is recorded as back in our Whop balance (${transferId}). Nothing more is sent for it: wd:reject returns it to the player (wd:return if it was paid).`);
    },

    async 'wd:reclaim'(args) {
      need(args, 2, 'wd:reclaim <id> <reason...>');
      const r = await reclaimWithdrawal(ctx, payoutsProvider(), await adminActor(), args[0]!, args.slice(1).join(' '));
      io.out(`Withdrawal ${args[0]} rejected: ${usd(r.amountCents)} brought back from the player's Whop sub-account (${r.transferId}) and back in their Wildcard balance.`);
    },

    async 'wd:unresolved'(args) {
      const [id, notMade, confirm, amount] = args;
      if (!id || notMade !== '--not-made' || confirm !== '--confirm' || !amount || args.length !== 4) throw new Error('Usage: wd:unresolved <id> --not-made --confirm 20.00  (its amount; after looking for it in Whop\'s dashboard)');
      const [w] = await db.select().from(schema.withdrawals).where(eq(schema.withdrawals.id, id));
      if (!w) throw new Error('No such withdrawal');
      assertAmount(w, amount);
      const what = await resolveNotMade(ctx, payoutsProvider(), await adminActor(), id);
      io.out(`Withdrawal ${id}: recorded that no ${what} was made. ${w.payoutReturnTransferId ? 'Its money is back with us: wd:reject returns it to the player.' : "The next tick sends a new one, or wd:reject returns the money (wd:reclaim if it is in the player's sub-account)."}`);
    },

    async 'wd:reject'(args) {
      need(args, 2, 'wd:reject <id> <reason...>');
      const bounced = await assertNotSentAlready(args[0]!, 'returning the money to the balance would pay the player twice');
      const w = await rejectWithdrawal(ctx, await adminActor(), args[0]!, args.slice(1).join(' '), { bounced });
      io.out(`Withdrawal ${w.id} rejected; ${usd(w.amountCents)} back in the balance (forfeited to revenue if the account was deleted).`);
    },

    async 'wd:return'(args) {
      const usage = 'wd:return <id> [--bank-sent-back --confirm 20.00] <reason...>';
      const flagged = args[1] === '--bank-sent-back';
      const reason = args.slice(flagged ? 4 : 1);
      need([args[0]!, ...reason].filter(Boolean), 2, usage);
      if ((flagged && args[2] !== '--confirm') || reason.some((a) => a.startsWith('--'))) throw new Error(`Usage: ${usage}`);
      const [row] = await db.select().from(schema.withdrawals).where(eq(schema.withdrawals.id, args[0]!));
      const actor = await adminActor();
      let said: string | undefined;
      if (row) {
        if (flagged) assertAmount(row, args[3]!);
        await settleStartedTransfer(ctx, payoutsProvider(), row);
        assertMoneyNotInSubAccount(row, 'returning the money to the balance would pay the player twice');
        if (row.status === 'paid') said = await assertCameBack(ctx, payoutsProvider(), row, flagged, (now) => io.out(`Withdrawal ${row.id} for ${usd(row.amountCents)}: ${now}.`));
      }
      const w = await reversePaidWithdrawal(ctx, actor, args[0]!, reason.join(' '), {
        check: (now) => {
          if (now.reference !== row!.reference || now.payoutReturnTransferId !== row!.payoutReturnTransferId) throw new Error('This withdrawal changed meanwhile: nothing returned, look again');
        },
        withMoney: async (tx) => {
          if (flagged) await writeAudit(tx, { actor, action: 'withdrawal.bank_sent_back', entityType: 'withdrawal', entityId: row!.id, reason: reason.join(' '), after: { reference: row!.reference, said } });
        },
      });
      io.out(`Withdrawal ${w.id} returned; ${usd(w.amountCents)} back in the balance (forfeited to revenue if the account was deleted).`);
    },

    async 'user:hold'(args) {
      need(args, 2, 'user:hold <username|email> <reason...>');
      const u = await findUser(args[0]!);
      const placed = await holdUser(ctx, await adminActor(), u.id, args.slice(1).join(' '));
      io.out(placed ? `${u.email} is on a payments hold.` : `${u.email} was already on hold (${u.holdReason ?? 'no reason'}); this reason was added.`);
    },

    async 'user:release'(args) {
      const usage = 'user:release <username|email> <code>  (the hold\'s code, from user:identity)';
      need(args, 1, usage);
      if (args.length > 2) throw new Error(`usage: ${usage}`);
      const u = await findUser(args[0]!);
      // Before the hold is lifted, and when it's refused for want of the code.
      if (u.paymentsHoldAt) printWaiting(await waitingToLeave(db, u.id));
      const released = await releaseHold(ctx, await adminActor(), u.id, { code: args[1] ?? null });
      io.out(released ? `Released ${u.email}.${u.blockedAt ? ' Still blocked; user:unblock to lift that.' : ''}` : `${u.email} had no payments hold.`);
    },

    async 'user:collect'(args) {
      need(args, 1, 'user:collect <username|email>');
      const u = await findUser(args[0]!);
      const amount = await collectReceivable(ctx, await adminActor(), u.id);
      io.out(`Collected ${usd(amount)} of what ${u.email} owed from their balance.`);
    },

    async 'deposit:check'(args) {
      const whop = whopConfigFromEnv(env);
      if (!whop) throw new Error('Whop is not configured (WHOP_API_KEY)');
      const dryRun = args.includes('--dry-run');
      const r = await creditMissedDeposits(ctx, whopPayments(whop), opsLog, { dryRun });
      io.out(
        `Whop took ${r.seen} payment(s) for deposits in the last 48 hours: ${r.alreadyCredited} credited, ${r.waiting} paid under 10 minutes ago${r.unknown ? `, ${r.unknown} for deposits not in this database` : ''}.`,
      );
      if (!r.missed.length) return io.out('Every one that should be credited is.');
      io.out(dryRun ? `Paid and NOT credited (nothing done, --dry-run): ${r.missed.join(', ')}` : `Paid and not credited: ${r.missed.join(', ')}. Credited now: ${r.credited}. Need a look: ${r.unresolved} (see the alert emails).`);
    },

    async 'deposit:credit'(args) {
      need(args, 1, 'deposit:credit <whop payment id>');
      const whop = whopConfigFromEnv(env);
      if (!whop) throw new Error('Whop is not configured (WHOP_API_KEY)');
      const r = await creditPaymentByHand(ctx, whopPayments(whop), opsLog, await adminActor(), args[0]!);
      io.out(r.outcome === 'already' ? `Deposit ${r.depositId} was already credited with ${args[0]} (${usd(r.amountCents)}): nothing done.` : r.refundedCents > 0n ? `Deposit ${r.depositId} credited: Whop shows refunds that take ${usd(r.refundedCents)} of the ${usd(r.amountCents)} price before tax, so ${usd(r.amountCents - r.refundedCents)} is in the player's balance and they are on a payments hold (user:release when it's fine).` : `Deposit ${r.depositId} credited: ${usd(r.amountCents)} in the player's balance.`);
    },

    async 'deposit:restore'(args) {
      need(args, 3, 'deposit:restore <depositId> <refund or dispute id> <reason...>');
      const r = await restoreDeposit(ctx, await adminActor(), args[0]!, args[1]!, args.slice(2).join(' '));
      io.out(
        `Deposit ${r.depositId}: reversal ${args[1]} restored: ${usd(r.amountCents)} given back, ${usd(r.toCashCents)} to the balance${r.forgivenCents > 0n ? `, ${usd(r.forgivenCents)} of what they owed cancelled` : ''}.${r.amountCents === 0n ? " Nothing moved: the deposit's other refunds and disputes, or a deposit:reverse made by hand, still hold it all back. Restore each of those that is over too." : ''} Their payments hold stays: user:release when it's fine.`,
      );
    },

    async 'dispute:round-back'(args) {
      need(args, 3, 'dispute:round-back <depositId> <dispute id> <reason...>');
      const r = await giveBackRounding(ctx, await adminActor(), args[0]!, args[1]!, args.slice(2).join(' '));
      io.out(`Deposit ${r.depositId}: ${usd(r.amountCents)} of rounding given back, ${usd(r.toCashCents)} to the balance${r.forgivenCents > 0n ? `, ${usd(r.forgivenCents)} of what they owed cancelled` : ''}. The dispute and their payments hold stand.`);
    },

    async 'deposit:reverse'(args) {
      need(args, 2, 'deposit:reverse <depositId> <reason...>');
      const r = await reverseDeposit(ctx, await adminActor(), args[0]!, args.slice(1).join(' '), { byHand: true });
      if (r.coveredAs) {
        return io.out(`Deposit ${r.depositId} was already taken back in full, so nothing moved. This claim is on record as "${r.coveredAs}" and holds the money back until: deposit:restore ${r.depositId} ${r.coveredAs} <reason>`);
      }
      if (r.replayed) return io.out(`Deposit ${r.depositId} was already reversed (${usd(r.amountCents)}).`);
      io.out(
        `Deposit ${r.depositId} reversed: ${usd(r.fromCashCents)} from the balance${r.owedCents > 0n ? `, ${usd(r.owedCents)} owed` : ''}. User on payments hold.`,
      );
    },

    async 'pools:restore'(args) {
      const report = await restorePools(ctx, await adminActor(), { dryRun: args.includes('--dry-run') });
      if (report.dryRun) io.out('DRY RUN: nothing was saved.');
      let reactivated = 0;
      let restocked = 0;
      let intake = 0n;
      for (const p of report.packs) {
        reactivated += p.reactivated;
        restocked += p.restocked;
        intake += p.intakeCents;
        if (p.reactivated + p.restocked + p.skipped.length === 0) continue;
        io.out(
          `${p.slug.padEnd(28)} ${p.status.padEnd(8)} pool ${p.activeBefore} -> ${p.activeAfter}: ${p.reactivated} reactivated, ${p.restocked} restocked (${usd(p.intakeCents)} intake)${p.skipped.length ? `, ${p.skipped.length} skipped` : ''}`,
        );
        for (const k of p.skipped) io.out(`    skipped entry ${k.entryId} (item ${k.itemId}): ${k.reason}`);
      }
      io.out(`${report.packs.length} packs: ${reactivated} entries reactivated, ${restocked} restocked, ${usd(intake)} booked into inventory.`);
      if (!report.dryRun && reactivated + restocked > 0) io.out('Now run "ops rebalance" to re-solve the odds and lift the automatic pauses.');
    },

    async 'flag:list'() {
      const [rows, perUser] = await Promise.all([
        db.select().from(schema.featureFlags).orderBy(schema.featureFlags.flag, schema.featureFlags.region),
        db
          .select({ flag: schema.featureFlagUsers.flag, enabled: schema.featureFlagUsers.enabled, email: schema.users.email })
          .from(schema.featureFlagUsers)
          .innerJoin(schema.users, eq(schema.users.id, schema.featureFlagUsers.userId))
          .orderBy(schema.featureFlagUsers.flag),
      ]);
      io.out(`Vault tab (code default): ${FEATURE_DEFAULTS.vault ? 'on' : 'off'}`);
      io.out('Categories (code default):');
      for (const p of ctx.registry.list()) io.out(`  ${categoryFlag(p.id).padEnd(24)} ${p.defaultEnabled === false ? 'off' : 'on'}${p.rippable === false ? ' (not rippable yet)' : ''}`);
      io.out(rows.length ? 'Region rows:' : 'No region rows.');
      for (const r of rows) io.out(`  ${r.flag.padEnd(24)} ${r.region.padEnd(8)} ${r.enabled ? 'on' : 'off'}  ${day(r.updatedAt)}`);
      io.out(perUser.length ? 'Per-user rows:' : 'No per-user rows.');
      for (const r of perUser) io.out(`  ${r.flag.padEnd(24)} ${r.enabled ? 'on ' : 'off'} ${r.email}`);
      const admins = await db.select({ email: schema.users.email }).from(schema.users).where(and(eq(schema.users.role, 'admin'), isNull(schema.users.deletedAt)));
      io.out(`Admins (see every category): ${admins.map((a) => a.email).join(', ') || 'none'}`);
    },

    async 'flag:set'(args) {
      need(args, 3, "flag:set <flag> <region|*> <on|off|clear>");
      const [flag, region, value] = [args[0]!, args[1]!.toUpperCase(), args[2]!];
      if (region !== '*' && !REGION_RE.test(region)) throw new Error(`Bad region "${args[1]}": use "*", a country (US) or a state (US-WA)`);
      if (!['on', 'off', 'clear'].includes(value)) throw new Error('Value must be on, off or clear');
      if (flag.startsWith('category:') && !ctx.registry.has(flag.slice('category:'.length))) throw new Error(`No installed category "${flag.slice(9)}"`);
      // Payouts aren't per region: only the "*" row is read (payouts.ts).
      if (PAYOUT_FLAGS.includes(flag) && region !== '*') throw new Error(`${flag} is for every payout at once: flag:set ${flag} '*' ${value}`);
      const actor = await adminActor();
      await inTransaction(db, async (tx) => {
        const where = and(eq(schema.featureFlags.flag, flag), eq(schema.featureFlags.region, region));
        const [before] = await tx.select().from(schema.featureFlags).where(where);
        if (value === 'clear') await tx.delete(schema.featureFlags).where(where);
        else
          await tx
            .insert(schema.featureFlags)
            .values({ flag, region, enabled: value === 'on' })
            .onConflictDoUpdate({ target: [schema.featureFlags.flag, schema.featureFlags.region], set: { enabled: value === 'on', updatedAt: new Date() } });
        await writeAudit(tx, { actor, action: 'ops.flag_set', entityType: 'feature_flag', entityId: `${flag}@${region}`, before: before ?? null, after: value });
      });
      io.out(`${flag} for ${region}: ${value}.`);
      if (flag === PAYOUTS_FLAG) io.out((await payoutsStopped(ctx)) ? 'Every payout is stopped: withdrawals wait, nothing leaves Whop.' : 'Payouts go out again (queued ones at the next 5-minute tick).');
      if (flag === BANK_NAME_CHECK_FLAG) io.out((await bankNameCheckOn(ctx)) ? 'Typed-in banks are asked to confirm the name. Watch the first withdrawal: runbook 4.5.' : 'Typed-in banks are paid without the name check.');
    },

    async 'flag:user'(args) {
      need(args, 3, 'flag:user <username|email> <flag> <on|off|clear>');
      const u = await findUser(args[0]!);
      const [flag, value] = [args[1]!, args[2]!];
      if (!['on', 'off', 'clear'].includes(value)) throw new Error('Value must be on, off or clear');
      if (PAYOUT_FLAGS.includes(flag)) throw new Error(`${flag} is for every payout at once: flag:set ${flag} '*' ${value}`);
      const actor = await adminActor();
      await inTransaction(db, async (tx) => {
        const where = and(eq(schema.featureFlagUsers.flag, flag), eq(schema.featureFlagUsers.userId, u.id));
        if (value === 'clear') await tx.delete(schema.featureFlagUsers).where(where);
        else
          await tx
            .insert(schema.featureFlagUsers)
            .values({ flag, userId: u.id, enabled: value === 'on' })
            .onConflictDoUpdate({ target: [schema.featureFlagUsers.flag, schema.featureFlagUsers.userId], set: { enabled: value === 'on', updatedAt: new Date() } });
        await writeAudit(tx, { actor, action: 'ops.flag_user', entityType: 'user', entityId: u.id, after: { flag, value } });
      });
      io.out(`${flag} for ${u.email}: ${value}.`);
    },

    async 'demo:add'(args) {
      need(args, 2, 'demo:add <login> <password>  (makes the demo account, or resets its password)');
      const { user, created } = await upsertDemoAccount(ctx, await adminActor(), args[0]!, args.slice(1).join(' '));
      io.out(`${created ? 'Created' : 'Reset'} demo account ${args[0]!.toLowerCase()} (${user.email}). It signs in with that login and password, no code.`);
    },

    async 'demo:fund'(args) {
      need(args, 2, 'demo:fund <login> <dollars>  (adds play money on top of the balance)');
      const { user, balance } = await fundDemoAccount(ctx, await adminActor(), args[0]!, parseUsd(args[1]!));
      io.out(`Added ${usd(parseUsd(args[1]!))} of play money to ${user.email}. Balance now ${usd(balance)}.`);
    },

    async 'demo:rename'(args) {
      need(args, 2, 'demo:rename <login> <new login>  (keeps the balance, collection and password)');
      const user = await renameDemoAccount(ctx, await adminActor(), args[0]!, args[1]!);
      io.out(`Demo account ${args[0]!.toLowerCase()} now signs in as ${args[1]!.toLowerCase()} (${user.email}).`);
    },

    async 'demo:list'() {
      const rows = await db
        .select({ email: schema.users.email, blockedAt: schema.users.blockedAt, createdAt: schema.users.createdAt })
        .from(schema.featureFlagUsers)
        .innerJoin(schema.users, eq(schema.users.id, schema.featureFlagUsers.userId))
        .where(and(eq(schema.featureFlagUsers.flag, DEMO_FLAG), eq(schema.featureFlagUsers.enabled, true)));
      for (const r of rows) io.out(`${r.email.replace(`@${DEMO_EMAIL_DOMAIN}`, '').padEnd(24)} made ${day(r.createdAt)}${r.blockedAt ? '  BLOCKED' : ''}`);
      io.out(`${rows.length} demo account(s). Remove one with: user:block <login>@${DEMO_EMAIL_DOMAIN} <reason>`);
    },

    async 'user:role'(args) {
      need(args, 2, 'user:role <username|email> <admin|user>');
      const u = await findUser(args[0]!);
      const role = args[1]!;
      if (role !== 'admin' && role !== 'user') throw new Error('Role must be admin or user');
      const actor = await adminActor();
      await inTransaction(db, async (tx) => {
        await tx.update(schema.users).set({ role }).where(eq(schema.users.id, u.id));
        await writeAudit(tx, { actor, action: 'ops.user_role', entityType: 'user', entityId: u.id, before: u.role, after: role });
      });
      io.out(`${u.email} is now ${role}.`);
    },

    async 'db:stats'() {
      io.out(JSON.stringify(runtimeOf(db).peekStats()));
    },

    async 'db:maintain'() {
      const compacted = await compactAllPullSnapshots(ctx);
      const pruned = await pruneExpired(ctx);
      io.out(`Moved ${compacted} pull pools to pool_snapshots. Deleted ${pruned.sessions} sessions, ${pruned.emailCodes} sign-in codes, ${pruned.idempotencyKeys} idempotency keys, ${pruned.walletLinkRequests} wallet-link requests.`);
    },

    async 'db:verify'() {
      const r = await verifyLedger(db);
      io.out(r.ok ? `The ledger checks out: every balance equals its entries, every transaction balances, nobody is overdrawn (${r.ms} ms).` : `PROBLEMS: ${r.problems.join('; ')}`);
      if (!r.ok) throw new Error('the ledger check failed');
    },

    async 'pack:pause'(args) {
      need(args, 2, 'pack:pause <slug> <reason...>');
      const [p] = await db.select({ id: schema.packs.id }).from(schema.packs).where(eq(schema.packs.slug, args[0]!));
      if (!p) throw new Error(`No pack ${args[0]}`);
      const pack = await pausePack(ctx, await adminActor(), p.id, args.slice(1).join(' '));
      io.out(`${pack.slug} is ${pack.status}.`);
    },

    async 'pack:price'(args) {
      need(args, 3, 'pack:price <slug> <usd> <reason...>  (then re-solves its odds)');
      const [p] = await db.select({ id: schema.packs.id }).from(schema.packs).where(eq(schema.packs.slug, args[0]!));
      if (!p) throw new Error(`No pack ${args[0]}`);
      const pack = await setPackPrice(ctx, await adminActor(), p.id, parseUsd(args[1]!), args.slice(2).join(' '));
      const report = await repriceAndRebalance(ctx, await adminActor(), { feed: null, packIds: [p.id] });
      io.out(summarize(report).text);
      const [after] = await db.select({ status: schema.packs.status, pausedReason: schema.packs.pausedReason }).from(schema.packs).where(eq(schema.packs.id, p.id));
      io.out(`${pack.slug}: ${usd(pack.priceCents)}, ${after!.status}${after!.status === 'paused' ? ` (${after!.pausedReason})` : ''}.`);
    },

    async 'pack:ev'(args) {
      need(args, 3, 'pack:ev <slug> <percent> [--shape=standard|centered] <reason...>  (payout target, band ±5 points; then re-solves its odds)');
      const [p] = await db.select({ id: schema.packs.id }).from(schema.packs).where(eq(schema.packs.slug, args[0]!));
      if (!p) throw new Error(`No pack ${args[0]}`);
      const pct = Number(args[1]);
      if (!Number.isFinite(pct)) throw new Error(`"${args[1]}" is not a percent`);
      const shape = args[2]?.startsWith('--shape=') ? args[2].slice(8) : undefined;
      if (shape !== undefined && shape !== 'standard' && shape !== 'centered') throw new Error('Use --shape=standard or --shape=centered');
      const pack = await setPackEvTarget(ctx, await adminActor(), p.id, Math.round(pct * 100), args.slice(shape ? 3 : 2).join(' '), shape);
      const report = await repriceAndRebalance(ctx, await adminActor(), { feed: null, packIds: [p.id] });
      io.out(summarize(report).text);
      const [after] = await db.select({ status: schema.packs.status, pausedReason: schema.packs.pausedReason }).from(schema.packs).where(eq(schema.packs.id, p.id));
      io.out(`${pack.slug}: payout target ${pack.targetEvBps / 100}%, ${after!.status}${after!.status === 'paused' ? ` (${after!.pausedReason})` : ''}.`);
    },

    async 'pool:remove'(args) {
      if (args.filter((a) => a === '--keys').length > 1) throw new Error('Pass --keys only once');
      const at = args.indexOf('--keys');
      const file = at >= 0 ? args[at + 1] : undefined;
      const pi = args.indexOf('--packs');
      const slugs = pi >= 0 ? (args[pi + 1] ?? '').split(',').filter(Boolean) : null;
      const reason = args.filter((_, i) => i !== at && i !== at + 1 && i !== pi && i !== pi + 1).join(' ');
      if (!file || !reason || (slugs && slugs.length === 0)) {
        throw new Error('Usage: pool:remove --keys <file: one product_key per line> [--packs a,b] <reason...>  (for good; then re-solves those packs)');
      }
      const keys = productKeys(await readTextFile(file));
      let packIds: string[] | undefined;
      if (slugs) {
        const found = await db.select({ id: schema.packs.id, slug: schema.packs.slug }).from(schema.packs).where(inArray(schema.packs.slug, slugs));
        const unknown = slugs.filter((s) => !found.some((f) => f.slug === s));
        if (unknown.length) throw new Error(`No pack ${unknown.join(', ')}`);
        packIds = found.map((f) => f.id);
      }
      const { packIds: changed, entries } = await removeProductsFromPools(ctx, await adminActor(), keys, reason, packIds ? { packIds } : {});
      io.out(`${keys.length} products: ${entries} pool entries removed from ${changed.length} packs.`);
      if (changed.length) io.out(summarize(await repriceAndRebalance(ctx, await adminActor(), { feed: null, packIds: changed })).text);
    },

    async 'catalog:prune'(args) {
      const at = args.indexOf('--category');
      const categories = at >= 0 ? (args[at + 1] ?? '').split(',').filter(Boolean) : [];
      const dryRun = args.includes('--dry-run');
      const reason = args.filter((a, i) => i !== at && i !== at + 1 && a !== '--dry-run').join(' ');
      if (categories.length === 0 || (!reason && !dryRun)) throw new Error('Usage: catalog:prune --category <id>[,<id>] [--dry-run] <reason...>');
      const unknown = categories.filter((c) => !ctx.registry.has(c));
      if (unknown.length) throw new Error(`No category ${unknown.join(', ')}`);
      const report = await pruneCatalogPacks(ctx, await adminActor(), { categories, reason: reason || 'dry run', dryRun, log: (line) => io.out(line) });
      io.out(`${dryRun ? 'Would take' : 'Took'} ${report.packs.reduce((n, p) => n + p.products.length, 0)} product(s) out of ${report.packs.length} pack(s).`);
    },

    async 'pack:activate'(args) {
      need(args, 1, 'pack:activate <slug>  (re-solves its odds on today\'s prices first)');
      const [p] = await db.select({ id: schema.packs.id }).from(schema.packs).where(eq(schema.packs.slug, args[0]!));
      if (!p) throw new Error(`No pack ${args[0]}`);
      const pack = await resumePack(ctx, await adminActor(), p.id);
      io.out(`${pack.slug} is ${pack.status}.`);
    },
  };
  // From their first check to their last write, no other price command runs. (Pausing a pack never waits.)
  for (const name of PRICE_COMMANDS) {
    const run = commands[name]!;
    commands[name] = (args) => withPriceLock(ctx, () => run(args));
  }
  return commands;
}
