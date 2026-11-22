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
 *   wd:pay <id> <reference>                   paid some other way: record the reference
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
 *   reprice --feed <csv> [--dry-run] [--accept-moves]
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
 * Every change writes an audit row with an admin actor (OPS_ACTOR_EMAIL, default admin@rip.local).
 */
import { and, desc, eq, gte, isNull, sql } from 'drizzle-orm';
import { createDb, schema } from '@rip/db';
import {
  assertNoHold,
  blockUser,
  cancelShipment,
  collectReceivable,
  consoleAlerts,
  holdLabel,
  holdUser,
  releaseHold,
  reverseDeposit,
  reversePaidWithdrawal,
  markShipmentDelivered,
  markShipmentShipped,
  markWithdrawalPaid,
  setKycStatus,
  parseSeedKey,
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
import { summarize } from '../jobs';
import { addInvites, listInvites, listInviteRequests, parseEmails, revokeInvite, type InviteResult } from '../invites';
import { setUsername } from '../community';
import { loadEnv } from '../env';
import { buildRegistry } from '../registry';

const env = loadEnv();
const { db, close } = createDb(env.DATABASE_URL, { max: 2 });
const ctx: CoreContext = {
  db,
  registry: buildRegistry(env),
  seedKey: parseSeedKey(env.SEED_ENCRYPTION_KEY),
  alerts: consoleAlerts,
  now: () => new Date(),
};

const usd = (c: bigint) => `$${(Number(c) / 100).toFixed(2)}`;
const day = (d: Date | null) => (d ? d.toISOString().slice(0, 16).replace('T', ' ') : '');

const opsActorEmail = () => (process.env.OPS_ACTOR_EMAIL ?? 'admin@rip.local').toLowerCase();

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
  console.log(`Invited ${r.added.length} new, ${r.restored.length} restored, ${r.existing.length} already invited.`);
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
      console.log(`${r.email.padEnd(40)} ${state.padEnd(24)} by ${r.invitedBy} ${day(r.createdAt)}`);
    }
    console.log(`${rows.length} invite(s).`);
  },

  async 'invite:requests'() {
    const rows = await listInviteRequests(db);
    for (const r of rows) console.log(`${r.email.padEnd(40)} ${r.source.padEnd(8)} ${day(r.requestedAt)}`);
    console.log(`${rows.length} waiting. Let them in with: invite:add <email...>`);
  },

  async 'invite:revoke'(args) {
    need(args, 1, 'invite:revoke <email>');
    console.log((await revokeInvite(ctx, await adminActor(), args[0]!)) ? 'Revoked.' : 'No live invite for that email.');
  },

  async reports([days = '30']) {
    const since = new Date(Date.now() - Number(days) * 86_400_000);
    const rows = await db
      .select()
      .from(schema.auditLog)
      .where(and(eq(schema.auditLog.action, 'user.reported'), gte(schema.auditLog.createdAt, since)))
      .orderBy(desc(schema.auditLog.createdAt));
    if (!rows.length) return console.log('No reports.');
    for (const r of rows) {
      const a = (r.after ?? {}) as { username?: string; reason?: string; note?: string };
      console.log(`${day(r.createdAt)}  @${a.username}  ${a.reason}${a.note ? `  "${a.note}"` : ''}  (target ${r.entityId}, by ${r.actorUserId})`);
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
    console.log(`@${u.username} -> @${updated.username}`);
  },

  async 'user:clear-username'(args) {
    need(args, 1, 'user:clear-username <username|email>');
    const u = await findUser(args[0]!);
    const actor = await adminActor();
    await db.transaction(async (tx) => {
      await tx.update(schema.users).set({ username: null, collectionPublic: false }).where(eq(schema.users.id, u.id));
      await writeAudit(tx, { actor, action: 'ops.username_cleared', entityType: 'user', entityId: u.id, before: { username: u.username } });
    });
    console.log(`Cleared @${u.username}; collection is private.`);
  },

  async 'user:identity'(args) {
    need(args, 1, 'user:identity <username|email>');
    const u = await findUser(args[0]!);
    const [addr] = await db.select().from(schema.addresses).where(eq(schema.addresses.userId, u.id));
    console.log(`${u.email}  ${u.legalFirstName ?? '?'} ${u.legalLastName ?? '?'}  born ${u.claimedDateOfBirth ?? '?'}  ID check: ${u.kycStatus}`);
    console.log(addr ? `${addr.line1}${addr.line2 ? `, ${addr.line2}` : ''}, ${addr.city}, ${addr.region} ${addr.postalCode}, ${addr.country}` : 'No address on file');
  },

  async 'user:kyc'(args) {
    need(args, 2, 'user:kyc <username|email> <verified|rejected|pending>');
    const status = args[1]!;
    if (status !== 'verified' && status !== 'rejected' && status !== 'pending') throw new Error('status must be verified, rejected or pending');
    const u = await findUser(args[0]!);
    const actor = await adminActor();
    const changed = await setKycStatus(ctx, u.id, status, `identity:manual:${actor.type === 'admin' ? actor.userId : 'ops'}`, { manual: true });
    if (!changed) throw new Error(`${u.email}: ID check is already ${u.kycStatus}. Nothing changed.`);
    console.log(`${u.email}: ID check ${u.kycStatus} -> ${status}.`);
  },

  async 'user:block'(args) {
    need(args, 2, 'user:block <username|email> <reason...>');
    const u = await findUser(args[0]!);
    const reason = args.slice(1).join(' ');
    const held = await blockUser(ctx, await adminActor(), u.id, reason);
    console.log(
      `Blocked ${u.email}. Sessions ended, payments on hold. ${held.heldWithdrawals} withdrawal(s) and ${held.heldShipments} shipment(s) stay queued, held (wd:reject / ship:cancel to close them).`,
    );
  },

  async 'user:unblock'(args) {
    need(args, 1, 'user:unblock <username|email>');
    const u = await findUser(args[0]!);
    const actor = await adminActor();
    await db.transaction(async (tx) => {
      await tx.update(schema.users).set({ blockedAt: null }).where(eq(schema.users.id, u.id));
      await writeAudit(tx, { actor, action: 'ops.user_unblocked', entityType: 'user', entityId: u.id });
    });
    console.log(`Unblocked ${u.email}.${u.paymentsHoldAt ? ' The payments hold stays; user:release lifts it.' : ''}`);
  },

  async 'ship:list'([status = 'requested']) {
    const rows = await db
      .select({ s: schema.shipments, email: schema.users.email, title: schema.items.title, blockedAt: schema.users.blockedAt, paymentsHoldAt: schema.users.paymentsHoldAt })
      .from(schema.shipments)
      .innerJoin(schema.users, eq(schema.users.id, schema.shipments.userId))
      .innerJoin(schema.items, eq(schema.items.id, schema.shipments.itemId))
      .where(status === 'all' ? undefined : eq(schema.shipments.status, status as 'requested'))
      .orderBy(schema.shipments.createdAt);
    if (!rows.length) return console.log(`No ${status} shipments.`);
    for (const { s, email, title, ...u } of rows) {
      console.log(`${s.id}  ${s.status}  ${day(s.createdAt)}  fee ${usd(s.feeCents)}  ${title}${marker(u)}`);
      console.log(`    ${s.recipientName}, ${s.line1}${s.line2 ? `, ${s.line2}` : ''}, ${s.city}, ${s.region} ${s.postalCode}  <${email}>`);
      if (s.trackingNumber) console.log(`    ${s.carrier} ${s.trackingNumber}`);
    }
  },

  async 'ship:mark'(args) {
    need(args, 3, 'ship:mark <id> <carrier> <tracking>');
    const s = await markShipmentShipped(ctx, await adminActor(), args[0]!, args[1]!, args[2]!);
    console.log(`Shipment ${s.id} shipped (${s.carrier} ${s.trackingNumber}).`);
  },

  async 'ship:delivered'(args) {
    need(args, 1, 'ship:delivered <id>');
    const s = await markShipmentDelivered(ctx, await adminActor(), args[0]!);
    console.log(`Shipment ${s.id} delivered.`);
  },

  async 'ship:cancel'(args) {
    need(args, 2, 'ship:cancel <id> <reason...>');
    const s = await cancelShipment(ctx, await adminActor(), args[0]!, args.slice(1).join(' '));
    const [owner] = await db.select({ deletedAt: schema.users.deletedAt }).from(schema.users).where(eq(schema.users.id, s.userId));
    console.log(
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
    if (!rows.length) return console.log(`No ${status} withdrawals.`);
    for (const { w, email, kyc, ...u } of rows) {
      console.log(`${w.id}  ${w.status}  ${day(w.createdAt)}  ${usd(w.amountCents)}  ${email}  kyc=${kyc}${w.reference ? `  ref ${w.reference}` : ''}${marker(u)}`);
    }
  },

  async 'wd:send'(args) {
    need(args, 1, 'wd:send <id>');
    const payouts =
      env.PAYOUTS_PROVIDER === 'coinflow'
        ? coinflowPayouts(coinflowConfigFromEnv(env)!)
        : env.PAYOUTS_PROVIDER === 'manual'
          ? manualPayouts({ alerts: consoleAlerts, supportEmail: env.SUPPORT_EMAIL ?? 'support@ripwildcard.com' })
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
    console.log(`Withdrawal ${paid.id}: ${usd(paid.amountCents)} sent to ${account.label} via ${payouts.name} (ref ${reference}).`);
  },

  async 'wd:pay'(args) {
    need(args, 2, 'wd:pay <id> <reference>');
    const w = await markWithdrawalPaid(ctx, await adminActor(), args[0]!, args[1]!);
    console.log(`Withdrawal ${w.id} paid (${usd(w.amountCents)}, ref ${w.reference}).`);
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
    console.log(`${items.length} items, all in the catalog (${new Set(items.map((i) => byTitle.get(i.title))).size} products). ${todo.length} need linking.`);
    if (dryRun || todo.length === 0) return;
    for (let i = 0; i < todo.length; i += 500) {
      const chunk = todo.slice(i, i + 500);
      await db.execute(sql`
        UPDATE items SET product_key = v.key
        FROM (VALUES ${sql.join(chunk.map((c) => sql`(${c.id}::uuid, ${byTitle.get(c.title)!})`), sql`, `)}) AS v(id, key)
        WHERE items.id = v.id`);
    }
    console.log(`Linked ${todo.length} items.`);
  },

  async reprice(args) {
    const at = args.indexOf('--feed');
    const file = at >= 0 ? args[at + 1] : undefined;
    if (!file) throw new Error('Usage: reprice --feed <csv> [--dry-run] [--accept-moves]');
    const rows = parseFeedCsv(await readFile(file, 'utf8'));
    const report = await repriceAndRebalance(ctx, await adminActor(), {
      feed: { name: basename(file).replace(/\.csv$/, ''), rows },
      dryRun: args.includes('--dry-run'),
      acceptMoves: args.includes('--accept-moves'),
    });
    console.log(summarize(report).text);
    if (report.aborted) process.exitCode = 1;
  },

  async rebalance(args) {
    const report = await repriceAndRebalance(ctx, await adminActor(), { feed: null, dryRun: args.includes('--dry-run') });
    console.log(summarize(report).text);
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
    console.log(`${units.length} units of ${key} priced at ${usd(cents)}. Run "rebalance" to put them back in their packs.`);
  },

  async 'wd:reject'(args) {
    need(args, 2, 'wd:reject <id> <reason...>');
    const w = await rejectWithdrawal(ctx, await adminActor(), args[0]!, args.slice(1).join(' '));
    console.log(`Withdrawal ${w.id} rejected; ${usd(w.amountCents)} back in the balance (forfeited to revenue if the account was deleted).`);
  },

  async 'wd:return'(args) {
    need(args, 2, 'wd:return <id> <reason...>');
    const w = await reversePaidWithdrawal(ctx, await adminActor(), args[0]!, args.slice(1).join(' '));
    console.log(`Withdrawal ${w.id} returned; ${usd(w.amountCents)} back in the balance (forfeited to revenue if the account was deleted).`);
  },

  async 'user:hold'(args) {
    need(args, 2, 'user:hold <username|email> <reason...>');
    const u = await findUser(args[0]!);
    const placed = await holdUser(ctx, await adminActor(), u.id, args.slice(1).join(' '));
    console.log(placed ? `${u.email} is on a payments hold.` : `${u.email} was already on hold (${u.holdReason ?? 'no reason'}).`);
  },

  async 'user:release'(args) {
    need(args, 1, 'user:release <username|email>');
    const u = await findUser(args[0]!);
    const released = await releaseHold(ctx, await adminActor(), u.id);
    console.log(released ? `Released ${u.email}.${u.blockedAt ? ' Still blocked; user:unblock to lift that.' : ''}` : `${u.email} had no payments hold.`);
  },

  async 'user:collect'(args) {
    need(args, 1, 'user:collect <username|email>');
    const u = await findUser(args[0]!);
    const amount = await collectReceivable(ctx, await adminActor(), u.id);
    console.log(`Collected ${usd(amount)} of what ${u.email} owed from their balance.`);
  },

  async 'deposit:reverse'(args) {
    need(args, 2, 'deposit:reverse <depositId> <reason...>');
    const r = await reverseDeposit(ctx, await adminActor(), args[0]!, args.slice(1).join(' '));
    if (r.replayed) return console.log(`Deposit ${r.depositId} was already reversed (${usd(r.amountCents)}).`);
    console.log(
      `Deposit ${r.depositId} reversed: ${usd(r.fromCashCents)} from the balance${r.owedCents > 0n ? `, ${usd(r.owedCents)} owed` : ''}. User on payments hold.`,
    );
  },

  async 'pools:restore'(args) {
    const report = await restorePools(ctx, await adminActor(), { dryRun: args.includes('--dry-run') });
    if (report.dryRun) console.log('DRY RUN: nothing was saved.');
    let reactivated = 0;
    let restocked = 0;
    let intake = 0n;
    for (const p of report.packs) {
      reactivated += p.reactivated;
      restocked += p.restocked;
      intake += p.intakeCents;
      if (p.reactivated + p.restocked + p.skipped.length === 0) continue;
      console.log(
        `${p.slug.padEnd(28)} ${p.status.padEnd(8)} pool ${p.activeBefore} -> ${p.activeAfter}: ${p.reactivated} reactivated, ${p.restocked} restocked (${usd(p.intakeCents)} intake)${p.skipped.length ? `, ${p.skipped.length} skipped` : ''}`,
      );
      for (const k of p.skipped) console.log(`    skipped entry ${k.entryId} (item ${k.itemId}): ${k.reason}`);
    }
    console.log(`${report.packs.length} packs: ${reactivated} entries reactivated, ${restocked} restocked, ${usd(intake)} booked into inventory.`);
    if (!report.dryRun && reactivated + restocked > 0) console.log('Now run "ops rebalance" to re-solve the odds and lift the automatic pauses.');
  },
};

const [cmd, ...rest] = process.argv.slice(2);
try {
  const run = cmd ? commands[cmd] : undefined;
  if (!run) {
    console.log(`Commands: ${Object.keys(commands).join(', ')}`);
    process.exitCode = cmd ? 1 : 0;
  } else {
    await run(rest);
  }
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  await close();
}
