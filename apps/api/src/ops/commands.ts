/**
 * Ops CLI: the team's admin tools until there's an admin screen.
 *
 *   pnpm --filter @rip/api ops <command> [args]   (prod: railway run pnpm --filter @rip/api ops ...)
 *
 *   reports [days=30]                         recent user reports
 *   user:rename <username|email> <new>        rename a username (e.g. after a report)
 *   user:clear-username <username|email>      remove a username and make the collection private
 *   user:block <username|email> <reason...>   block sign-in, hide the collection, end sessions and hold payments
 *                                             (their requested withdrawals and shipments stay queued, held)
 *   user:unblock <username|email>
 *   user:identity <username|email>           legal name, birthday, address and ID-check status (for a manual ID check)
 *   user:kyc <username|email> <verified|rejected|pending>   record a manual ID check (KYC_PROVIDER=manual); also revokes one; errors if nothing changed
 *   ship:list [status=requested]              shipments to pack (requested|shipped|delivered|canceled|all)
 *   ship:mark <id> <carrier> <tracking>       parcel left: record carrier + tracking
 *   ship:delivered <id>
 *   ship:cancel <id> <reason...>              before it leaves: refund the fee, bottle back to the collection
 *   wd:list [status=requested]                withdrawal requests
 *   wd:send <id>                              pay out through PAYOUTS_PROVIDER (Coinflow) to the linked account;
 *                                             with PAYOUTS_PROVIDER=manual, send the transfer yourself and use wd:pay
 *   wd:pay <id> <reference>                   paid some other way: record the reference. A USDC withdrawal takes the
 *                                             Solana transaction signature and is checked on-chain first (finalized,
 *                                             exactly the amount, to the saved address, from Altitude Account 1)
 *   wd:reject <id> <reason...>                refuse: money returns to the balance
 *   invite:add <email...>                     let these emails create an account while INVITE_ONLY is on
 *   invite:import <file>                      invite every email in a file (lines, CSV, or the waitlist's
 *                                             `wrangler kv key list` JSON)
 *   invite:list [pending|accepted|revoked|all=all]
 *   invite:revoke <email>                     take an invite back (an account already made stays)
 *   invite:requests                           uninvited emails that tried to sign up, oldest first (invite with invite:add)
 *   user:hold <username|email> <reason...>   payments hold: no withdrawal, payout, shipment or card charge
 *   user:release <username|email>            lift a payments hold (a blocked user stays blocked)
 *   user:collect <username|email>            let the balance pay down what a reversed deposit left owed
 *   deposit:reverse <depositId> <reason...>  take a credited deposit back (refund/chargeback found by hand):
 *                                            out of the balance, the rest owed; holds the user
 *   wd:return <id> <reason...>               a paid withdrawal came back: money returns to the balance
 *   catalog:link [--dry-run]                   set every item's product_key from the catalog (by title); needed before reprice
 *   catalog:stock [--images <https base>] [--dry-run]
 *                                             stock every catalog pack the database doesn't have yet (new category or
 *                                             pack), same as the seed: intake, solve odds, put on sale. Photos from
 *                                             --images (else IMAGE_BASE_URL), e.g. https://img.ripwildcard.com/bottles
 *   reprice --feed <csv> [--category <id>[,<id>]] [--dry-run] [--accept-moves]
 *                                             (--category: the feed prices only those categories' packs)
 *                                             reprice every bottle from a feed CSV (rounded up to the dollar), pull the
 *                                             unpriced ones, and re-solve every pack's odds to its target. --accept-moves
 *                                             applies price moves over ±50% (otherwise those bottles are held out)
 *   rebalance [--dry-run]                      re-solve every pack's odds on current prices (no feed)
 *   price:override <product_key> <usd> <reason...>   price every unit of a product by hand (vintage, testers); then rebalance
 *   pools:restore [--dry-run]                  refill pools emptied by the old depleting draw: reactivate pulled entries
 *                                             whose unit is back in inventory, restock (new unit + intake, same weights)
 *                                             the ones a player still holds. Then run `ops rebalance` to re-solve the
 *                                             odds and lift the automatic pauses
 *
 *   flag:list                                  feature flag rows (region and per-user) and each category's default
 *   flag:set <flag> <region|*> <on|off|clear> switch a flag for a region ("*" = everywhere), e.g.
 *                                             flag:set category:makeup US-WA off   (hides a category in one state, no deploy)
 *   flag:user <username|email> <flag> <on|off|clear>
 *                                             switch a flag for one person
 *   user:role <username|email> <admin|user>   admins see every category, even one switched off
 *   pack:pause <slug> <reason...>             stop sales of one pack (never lifted automatically)
 *   pack:activate <slug>                      put a paused or draft pack on sale (its odds must be in band)
 *
 *   usdc:status                               the USDC watcher: cursor, last pass, transfers by status, open deposits
 *   usdc:list [unmatched|all|<status>]        USDC transfers into/out of the Altitude account (default unmatched)
 *   usdc:credit <signature> <username|email>  credit an unmatched transfer to a player (exact amount received)
 *   usdc:ignore <signature> <reason...>       not a player's money (ours, a test, a settlement): never credited
 *   usdc:refunded <signature> <refund signature> [--to-other-address]
 *                                             an unmatched transfer was sent back from Altitude (checked on-chain: same
 *                                             amount, out of our account; to the sender unless --to-other-address)
 *   usdc:reconcile                            on-chain balance vs recorded transfers vs credited deposits (read-only)
 *   db:verify                                 D1 holds exactly the API's working copy (row counts and a hash per table)
 *   (usdc:* read SOLANA_RPC_URL, else Solana's public RPC; addresses are the pinned production ones
 *   unless USDC_RECEIVE_ADDRESS/USDC_MINT say otherwise outside production)
 *
 * Every change writes an audit row with an admin actor (OPS_ACTOR_EMAIL, default admin@rip.local).
 */
import { and, desc, eq, gte, isNull, sql } from 'drizzle-orm';
import { rawRun, schema } from '@rip/db';
import {
  assertNoHold,
  blockUser,
  cancelShipment,
  collectReceivable,
  holdLabel,
  holdUser,
  inTransaction,
  releaseHold,
  reverseDeposit,
  reversePaidWithdrawal,
  markShipmentDelivered,
  markShipmentShipped,
  markWithdrawalPaid,
  activatePack,
  categoryFlag,
  FEATURE_DEFAULTS,
  pausePack,
  REGION_RE,
  setKycStatus,
  rejectWithdrawal,
  restorePools,
  writeAudit,
  type Actor,
  type CoreContext,
} from '@rip/core';
import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { coinflowConfigFromEnv, coinflowPayouts, fakePayouts } from '../coinflow';
import { manualPayouts } from '../manual-payouts';
import { parseFeedCsv, parseUsd, repriceAndRebalance, setPriceOverride } from '@rip/core';
import { loadCatalogs, productKeysByTitle } from '../catalog';
import { stockCatalogPacks } from '../stock';
import { summarize } from '../jobs';
import { addInvites, listInvites, listInviteRequests, parseEmails, revokeInvite, type InviteResult } from '../invites';
import { setUsername } from '../community';
import type { Env } from '../env';
import { verifyDatabase } from '../database';
import { DEMO_EMAIL_DOMAIN, DEMO_FLAG, upsertDemoAccount } from '../demo';
import { ALTITUDE_USDC_OWNER, USDC_MINT_MAINNET, associatedTokenAddress, microToUsdcString } from '@rip/core';
import { PUBLIC_SOLANA_RPCS, httpSolanaRpc, rpcHost } from '../solana-rpc';
import { usdcConfigFromEnv, usdcPayments, type UsdcConfig } from '../usdc';
import { usdcWatcher } from '../usdc-watcher';
import { payWithdrawalBySignature } from '../usdc-payouts';
import { creditUnmatched, ignoreUnmatched, markRefunded } from '../usdc-ops';

export interface OpsIO {
  out: (...parts: unknown[]) => void;
  err: (...parts: unknown[]) => void;
}

/** The ops commands, bound to a database. Run in the API process (see routes /ops) or locally in development. */
export function makeOps(env: Env, ctx: CoreContext, io: OpsIO, actorEmail?: string): Record<string, (args: string[]) => Promise<void>> {
  const db = ctx.db;

  const usd = (c: bigint) => `$${(Number(c) / 100).toFixed(2)}`;

  /** The USDC settings ops act on: the API's own when USDC is on, else the pinned production addresses. */
  function usdcOps(): { cfg: UsdcConfig; rpc: ReturnType<typeof httpSolanaRpc> } {
    const fromEnv = usdcConfigFromEnv(env);
    const owner = fromEnv?.owner ?? ALTITUDE_USDC_OWNER;
    const mint = fromEnv?.mint ?? USDC_MINT_MAINNET;
    const rpcUrl = env.SOLANA_RPC_URL ?? PUBLIC_SOLANA_RPCS;
    const cfg: UsdcConfig = fromEnv ?? {
      owner,
      mint,
      account: associatedTokenAddress(owner, mint),
      display: 'owner',
      rpcUrl,
      ignoreSenders: new Set(),
      deposits: true,
      payouts: true,
    };
    io.err(`(USDC account ${cfg.account}, RPC ${rpcHost(rpcUrl)})`);
    return { cfg, rpc: httpSolanaRpc(rpcUrl) };
  }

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

  function opsWatcher() {
    const { cfg, rpc } = usdcOps();
    return usdcWatcher({ ctx, rpc, payments: usdcPayments(ctx, cfg), cfg, log: opsLog });
  }
  const day = (d: Date | null) => (d ? d.toISOString().slice(0, 16).replace('T', ' ') : '');

  const opsActorEmail = () => (actorEmail ?? process.env.OPS_ACTOR_EMAIL ?? 'admin@rip.local').toLowerCase();

  async function adminActor(): Promise<Actor> {
    const email = opsActorEmail();
    const [u] = await db.select({ id: schema.users.id, role: schema.users.role }).from(schema.users).where(eq(schema.users.email, email));
    if (!u || u.role !== 'admin') throw new Error(`OPS_ACTOR_EMAIL ${email} is not an admin user (set users.role = 'admin')`);
    return { type: 'admin', userId: u.id };
  }

  /** A HOLD or BLOCKED marker for listings. */
  const marker = (u: { blockedAt: Date | null; paymentsHoldAt: Date | null }) => {
    const label = holdLabel(u);
    return label ? `  ${label}` : '';
  };

  async function findUser(handle: string) {
    const h = handle.replace(/^@/, '').toLowerCase();
    const where = h.includes('@') ? eq(schema.users.email, h) : sql`lower(${schema.users.username}) = ${h}`;
    const [u] = await db.select().from(schema.users).where(and(where, isNull(schema.users.deletedAt)));
    if (!u) throw new Error(`No user ${handle}`);
    return u;
  }

  function need(args: string[], n: number, usage: string): void {
    if (args.length < n) throw new Error(`usage: ${usage}`);
  }

  function printInvites(r: InviteResult): void {
    io.out(`Invited ${r.added.length} new, ${r.restored.length} restored, ${r.existing.length} already invited.`);
  }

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
      const emails = parseEmails(await readFile(args[0]!, 'utf8'));
      if (emails.length === 0) throw new Error(`No email addresses in ${args[0]}`);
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

    async reports([days = '30']) {
      const since = new Date(Date.now() - Number(days) * 86_400_000);
      const rows = await db
        .select()
        .from(schema.auditLog)
        .where(and(eq(schema.auditLog.action, 'user.reported'), gte(schema.auditLog.createdAt, since)))
        .orderBy(desc(schema.auditLog.createdAt));
      if (!rows.length) return io.out('No reports.');
      for (const r of rows) {
        const a = (r.after ?? {}) as { username?: string; reason?: string; note?: string };
        io.out(`${day(r.createdAt)}  @${a.username}  ${a.reason}${a.note ? `  "${a.note}"` : ''}  (target ${r.entityId}, by ${r.actorUserId})`);
      }
    },

    async 'user:rename'(args) {
      need(args, 2, 'user:rename <username|email> <new>');
      const u = await findUser(args[0]!);
      const actor = await adminActor();
      const updated = await setUsername(ctx, u, args[1]!);
      await writeAudit(db, {
        actor,
        action: 'ops.username_renamed',
        entityType: 'user',
        entityId: u.id,
        before: { username: u.username },
        after: { username: updated.username },
      });
      io.out(`@${u.username} -> @${updated.username}`);
    },

    async 'user:clear-username'(args) {
      need(args, 1, 'user:clear-username <username|email>');
      const u = await findUser(args[0]!);
      const actor = await adminActor();
      await inTransaction(db, async (tx) => {
        await tx.update(schema.users).set({ username: null, collectionPublic: false }).where(eq(schema.users.id, u.id));
        await writeAudit(tx, { actor, action: 'ops.username_cleared', entityType: 'user', entityId: u.id, before: { username: u.username } });
      });
      io.out(`Cleared @${u.username}; collection is private.`);
    },

    async 'user:identity'(args) {
      need(args, 1, 'user:identity <username|email>');
      const u = await findUser(args[0]!);
      const [addr] = await db.select().from(schema.addresses).where(eq(schema.addresses.userId, u.id));
      io.out(`${u.email}  ${u.legalFirstName ?? '?'} ${u.legalLastName ?? '?'}  born ${u.claimedDateOfBirth ?? '?'}  ID check: ${u.kycStatus}`);
      io.out(addr ? `${addr.line1}${addr.line2 ? `, ${addr.line2}` : ''}, ${addr.city}, ${addr.region} ${addr.postalCode}, ${addr.country}` : 'No address on file');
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
        .select({ s: schema.shipments, email: schema.users.email, title: schema.items.title, blockedAt: schema.users.blockedAt, paymentsHoldAt: schema.users.paymentsHoldAt })
        .from(schema.shipments)
        .innerJoin(schema.users, eq(schema.users.id, schema.shipments.userId))
        .innerJoin(schema.items, eq(schema.items.id, schema.shipments.itemId))
        .where(status === 'all' ? undefined : eq(schema.shipments.status, status as 'requested'))
        .orderBy(schema.shipments.createdAt);
      if (!rows.length) return io.out(`No ${status} shipments.`);
      for (const { s, email, title, ...u } of rows) {
        io.out(`${s.id}  ${s.status}  ${day(s.createdAt)}  fee ${usd(s.feeCents)}  ${title}${marker(u)}`);
        io.out(`    ${s.recipientName}, ${s.line1}${s.line2 ? `, ${s.line2}` : ''}, ${s.city}, ${s.region} ${s.postalCode}  <${email}>`);
        if (s.trackingNumber) io.out(`    ${s.carrier} ${s.trackingNumber}`);
      }
    },

    async 'ship:mark'(args) {
      need(args, 3, 'ship:mark <id> <carrier> <tracking>');
      const s = await markShipmentShipped(ctx, await adminActor(), args[0]!, args[1]!, args[2]!);
      io.out(`Shipment ${s.id} shipped (${s.carrier} ${s.trackingNumber}).`);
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

    async 'wd:list'([status = 'requested']) {
      const rows = await db
        .select({ w: schema.withdrawals, email: schema.users.email, kyc: schema.users.kycStatus, blockedAt: schema.users.blockedAt, paymentsHoldAt: schema.users.paymentsHoldAt })
        .from(schema.withdrawals)
        .innerJoin(schema.users, eq(schema.users.id, schema.withdrawals.userId))
        .where(status === 'all' ? undefined : eq(schema.withdrawals.status, status as 'requested'))
        .orderBy(schema.withdrawals.createdAt);
      if (!rows.length) return io.out(`No ${status} withdrawals.`);
      for (const { w, email, kyc, ...u } of rows) {
        io.out(`${w.id}  ${w.status}  ${day(w.createdAt)}  ${usd(w.amountCents)}  ${email}  kyc=${kyc}${w.reference ? `  ref ${w.reference}` : ''}${marker(u)}`);
      }
    },

    async 'wd:send'(args) {
      need(args, 1, 'wd:send <id>');
      const payouts =
        env.PAYOUTS_PROVIDER === 'coinflow'
          ? coinflowPayouts(coinflowConfigFromEnv(env)!)
          : env.PAYOUTS_PROVIDER === 'manual'
            ? manualPayouts({ alerts: ctx.alerts, supportEmail: env.SUPPORT_EMAIL ?? 'support@ripwildcard.com' })
            : fakePayouts;
      const [w] = await db.select().from(schema.withdrawals).where(eq(schema.withdrawals.id, args[0]!));
      if (!w) throw new Error('No such withdrawal');
      if (w.status !== 'requested') throw new Error(`Withdrawal is ${w.status}`);
      // Before any money moves: markWithdrawalPaid checks again, but the payout would already be sent.
      await assertNoHold(db, w.userId, 'ops');
      const account = await payouts.payoutAccount(w.userId);
      if (!account) throw new Error('The user has no linked bank account or debit card');
      // Idempotent on Coinflow's side (key = withdrawal id), so re-running after a crash can't pay twice.
      const { reference } = await payouts.sendPayout({ withdrawalId: w.id, userId: w.userId, amount: w.amountCents, account });
      const paid = await markWithdrawalPaid(ctx, await adminActor(), w.id, reference);
      io.out(`Withdrawal ${paid.id}: ${usd(paid.amountCents)} sent to ${account.label} via ${payouts.name} (ref ${reference}).`);
    },

    async 'wd:pay'(args) {
      need(args, 2, 'wd:pay <id> <reference>');
      const [w0] = await db.select().from(schema.withdrawals).where(eq(schema.withdrawals.id, args[0]!));
      if (!w0) throw new Error(`No withdrawal ${args[0]}`);
      if (w0.payoutMethod === 'usdc_solana') {
        const { cfg, rpc } = usdcOps();
        const w = await payWithdrawalBySignature(ctx, rpc, cfg, await adminActor(), w0.id, args[1]!);
        io.out(`Withdrawal ${w.id} paid: ${usd(w.amountCents)} in USDC to ${w.payoutAddress}, checked on-chain (${w.reference}).`);
        return;
      }
      const w = await markWithdrawalPaid(ctx, await adminActor(), args[0]!, args[1]!);
      io.out(`Withdrawal ${w.id} paid (${usd(w.amountCents)}, ref ${w.reference}).`);
    },

    async 'usdc:status'() {
      const { cfg } = usdcOps();
      const [cur] = await db.select().from(schema.chainCursors).where(eq(schema.chainCursors.account, cfg.account));
      io.out(`Account ${cfg.account} (owner ${cfg.owner})`);
      io.out(`Last pass OK: ${cur?.lastSuccessAt?.toISOString() ?? 'never'}; last signature: ${cur?.lastSignature ?? 'none'}`);
      if (cur?.lastError) io.out(`Last error (${cur.lastErrorAt?.toISOString()}): ${cur.lastError}`);
      const byStatus = await db
        .select({ status: schema.chainTransfers.status, n: sql<number>`count(*)`, micro: sql<string>`CAST(coalesce(sum(${schema.chainTransfers.amountMicro}),0) AS TEXT)` })
        .from(schema.chainTransfers)
        .groupBy(schema.chainTransfers.status);
      for (const r of byStatus) io.out(`  ${r.status.padEnd(14)} ${String(r.n).padStart(5)}  ${microToUsdcString(BigInt(r.micro))} USDC`);
      const open = await db
        .select({ n: sql<number>`count(*)` })
        .from(schema.deposits)
        .where(and(eq(schema.deposits.provider, 'usdc'), eq(schema.deposits.status, 'pending')));
      io.out(`Open USDC deposits: ${open[0]?.n ?? 0}`);
    },

    async 'usdc:list'(args) {
      const status = args[0] ?? 'unmatched';
      const rows = await db
        .select()
        .from(schema.chainTransfers)
        .where(status === 'all' ? sql`1` : eq(schema.chainTransfers.status, status))
        .orderBy(desc(schema.chainTransfers.slot))
        .limit(200);
      for (const t of rows) {
        const side = t.direction === 'in' ? 'from' : 'to';
        io.out(`${day(t.blockTime)}  ${t.direction.padEnd(4)} ${microToUsdcString(t.amountMicro).padStart(12)} USDC  ${t.status.padEnd(13)} ${side} ${t.counterparty ?? '?'}`);
        io.out(`    ${t.signature}${t.depositId ? `  deposit ${t.depositId}` : ''}${t.withdrawalId ? `  withdrawal ${t.withdrawalId}` : ''}`);
        if (t.note) io.out(`    ${t.note}`);
      }
      if (!rows.length) io.out(`No ${status} transfers.`);
    },

    async 'usdc:credit'(args) {
      need(args, 2, 'usdc:credit <signature> <username|email>');
      const user = await findUser(args[1]!);
      const dep = await creditUnmatched(ctx, await adminActor(), args[0]!, user.id);
      io.out(`Credited ${usd(dep.amountCents)} to ${user.email} (deposit ${dep.id}).`);
    },

    async 'usdc:ignore'(args) {
      need(args, 2, 'usdc:ignore <signature> <reason...>');
      await ignoreUnmatched(ctx, await adminActor(), args[0]!, args.slice(1).join(' '));
      io.out(`Transfer ${args[0]} marked ignored.`);
    },

    async 'usdc:refunded'(args) {
      need(args, 2, 'usdc:refunded <signature> <refund signature> [--to-other-address]');
      const { cfg, rpc } = usdcOps();
      const r = await markRefunded(ctx, rpc, cfg, await adminActor(), args[0]!, args[1]!, { toOtherAddress: args.includes('--to-other-address') });
      io.out(`Transfer ${args[0]} marked refunded (sent back to ${r.to ?? 'unknown'}).`);
    },

    async 'usdc:reconcile'() {
      // Read-only: the API's own watcher does every pass; ops never credit by amount from a laptop.
      const r = await opsWatcher().reconcile({ readOnly: true });
      io.out(`On-chain ${microToUsdcString(BigInt(r.onChainMicro))} USDC, recorded ${microToUsdcString(BigInt(r.recordedMicro))} USDC; credited ${usd(BigInt(r.creditedCents))}, matched ${usd(BigInt(r.matchedCents))}.`);
      if (r.ok) io.out('OK: everything agrees.');
      else {
        io.out('PROBLEMS:');
        for (const p of r.problems) io.out(`- ${p}`);
        process.exitCode = 1;
      }
    },

    async 'catalog:link'(args) {
      const dryRun = args.includes('--dry-run');
      const byTitle = productKeysByTitle(await loadCatalogs(ctx.registry));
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
          WITH v(id, key) AS (VALUES ${sql.join(chunk.map((c) => sql`(${c.id}, ${byTitle.get(c.title)!})`), sql`, `)})
          UPDATE items SET product_key = v.key FROM v WHERE items.id = v.id`);
      }
      io.out(`Linked ${todo.length} items.`);
    },

    async reprice(args) {
      const at = args.indexOf('--feed');
      const file = at >= 0 ? args[at + 1] : undefined;
      if (!file) throw new Error('Usage: reprice --feed <csv> [--category <id>[,<id>]] [--dry-run] [--accept-moves]');
      const rows = parseFeedCsv(await readFile(file, 'utf8'));
      const ci = args.indexOf('--category');
      const categories = ci >= 0 ? args[ci + 1]?.split(',').filter(Boolean) : undefined;
      for (const c of categories ?? []) if (!ctx.registry.has(c)) throw new Error(`No installed category "${c}"`);
      const report = await repriceAndRebalance(ctx, await adminActor(), {
        feed: { name: basename(file).replace(/\.csv$/, ''), rows, categories },
        dryRun: args.includes('--dry-run'),
        acceptMoves: args.includes('--accept-moves'),
      });
      io.out(summarize(report).text);
      if (report.aborted) process.exitCode = 1;
    },

    async 'catalog:stock'(args) {
      const at = args.indexOf('--images');
      const imageBaseUrl = at >= 0 ? args[at + 1] : process.env.IMAGE_BASE_URL;
      if (at >= 0 && !imageBaseUrl?.startsWith('https://')) throw new Error('Usage: catalog:stock [--images https://...] [--dry-run]');
      const dryRun = args.includes('--dry-run');
      const report = await stockCatalogPacks(ctx, await adminActor(), {
        imageBaseUrl,
        hidePlaceholderCredit: env.NODE_ENV === 'production',
        dryRun,
        log: (line) => io.out(line),
      });
      io.out(`${dryRun ? 'Would stock' : 'Stocked'} ${report.created.length} pack(s); ${report.skipped} already there.${imageBaseUrl ? '' : ' No --images or IMAGE_BASE_URL: items get no photos.'}`);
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
      for (const u of units) await setPriceOverride(ctx, actor, u.id, cents, why.join(' '));
      io.out(`${units.length} units of ${key} priced at ${usd(cents)}. Run "rebalance" to put them back in their packs.`);
    },

    async 'wd:reject'(args) {
      need(args, 2, 'wd:reject <id> <reason...>');
      const w = await rejectWithdrawal(ctx, await adminActor(), args[0]!, args.slice(1).join(' '));
      io.out(`Withdrawal ${w.id} rejected; ${usd(w.amountCents)} back in the balance (forfeited to revenue if the account was deleted).`);
    },

    async 'wd:return'(args) {
      need(args, 2, 'wd:return <id> <reason...>');
      const w = await reversePaidWithdrawal(ctx, await adminActor(), args[0]!, args.slice(1).join(' '));
      io.out(`Withdrawal ${w.id} returned; ${usd(w.amountCents)} back in the balance (forfeited to revenue if the account was deleted).`);
    },

    async 'user:hold'(args) {
      need(args, 2, 'user:hold <username|email> <reason...>');
      const u = await findUser(args[0]!);
      const placed = await holdUser(ctx, await adminActor(), u.id, args.slice(1).join(' '));
      io.out(placed ? `${u.email} is on a payments hold.` : `${u.email} was already on hold (${u.holdReason ?? 'no reason'}).`);
    },

    async 'user:release'(args) {
      need(args, 1, 'user:release <username|email>');
      const u = await findUser(args[0]!);
      const released = await releaseHold(ctx, await adminActor(), u.id);
      io.out(released ? `Released ${u.email}.${u.blockedAt ? ' Still blocked; user:unblock to lift that.' : ''}` : `${u.email} had no payments hold.`);
    },

    async 'user:collect'(args) {
      need(args, 1, 'user:collect <username|email>');
      const u = await findUser(args[0]!);
      const amount = await collectReceivable(ctx, await adminActor(), u.id);
      io.out(`Collected ${usd(amount)} of what ${u.email} owed from their balance.`);
    },

    async 'deposit:reverse'(args) {
      need(args, 2, 'deposit:reverse <depositId> <reason...>');
      const r = await reverseDeposit(ctx, await adminActor(), args[0]!, args.slice(1).join(' '));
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
      for (const p of ctx.registry.list()) io.out(`  ${categoryFlag(p.id).padEnd(24)} on${p.rippable === false ? ' (not rippable yet)' : ''}`);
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
    },

    async 'flag:user'(args) {
      need(args, 3, 'flag:user <username|email> <flag> <on|off|clear>');
      const u = await findUser(args[0]!);
      const [flag, value] = [args[1]!, args[2]!];
      if (!['on', 'off', 'clear'].includes(value)) throw new Error('Value must be on, off or clear');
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

    async 'db:verify'() {
      if (!verifyDatabase) throw new Error('no D1 here (DB_MODE=local): nothing to compare');
      const r = await verifyDatabase();
      io.out(r.ok ? `D1 matches the working copy: ${r.tables} tables, ${r.rows} rows (${r.ms} ms).` : `MISMATCH: ${JSON.stringify(r.mismatches)}`);
      if (!r.ok) throw new Error('D1 and the working copy differ');
    },

    async 'pack:pause'(args) {
      need(args, 2, 'pack:pause <slug> <reason...>');
      const [p] = await db.select({ id: schema.packs.id }).from(schema.packs).where(eq(schema.packs.slug, args[0]!));
      if (!p) throw new Error(`No pack ${args[0]}`);
      const pack = await pausePack(ctx, await adminActor(), p.id, args.slice(1).join(' '));
      io.out(`${pack.slug} is ${pack.status}.`);
    },

    async 'pack:activate'(args) {
      need(args, 1, 'pack:activate <slug>');
      const [p] = await db.select({ id: schema.packs.id }).from(schema.packs).where(eq(schema.packs.slug, args[0]!));
      if (!p) throw new Error(`No pack ${args[0]}`);
      const pack = await activatePack(ctx, await adminActor(), p.id);
      io.out(`${pack.slug} is ${pack.status}.`);
    },
  };
  return commands;
}
