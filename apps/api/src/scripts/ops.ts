/**
 * Ops CLI: the team's admin tools until there's an admin screen.
 *
 *   pnpm --filter @rip/api ops <command> [args]   (prod: railway run pnpm --filter @rip/api ops ...)
 *
 *   reports [days=30]                         recent user reports
 *   user:rename <username|email> <new>        rename a username (e.g. after a report)
 *   user:clear-username <username|email>      remove a username and make the collection private
 *   user:block <username|email> <reason...>   block sign-in and hide the collection; ends sessions
 *   user:unblock <username|email>
 *   ship:list [status=requested]              shipments to pack (requested|shipped|delivered|canceled|all)
 *   ship:mark <id> <carrier> <tracking>       parcel left: record carrier + tracking
 *   ship:delivered <id>
 *   ship:cancel <id> <reason...>              before it leaves: refund the fee, bottle back to the collection
 *   wd:list [status=requested]                withdrawal requests
 *   wd:pay <id> <reference>                   payout sent: record the reference
 *   wd:reject <id> <reason...>                refuse: money returns to the balance
 *
 * Every change writes an audit row with an admin actor (OPS_ACTOR_EMAIL, default admin@rip.local).
 */
import { and, desc, eq, gte, isNull, sql } from 'drizzle-orm';
import { createDb, schema } from '@rip/db';
import {
  cancelShipment,
  consoleAlerts,
  markShipmentDelivered,
  markShipmentShipped,
  markWithdrawalPaid,
  parseSeedKey,
  rejectWithdrawal,
  writeAudit,
  type Actor,
  type CoreContext,
} from '@rip/core';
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

async function adminActor(): Promise<Actor> {
  const email = (process.env.OPS_ACTOR_EMAIL ?? 'admin@rip.local').toLowerCase();
  const [u] = await db.select({ id: schema.users.id, role: schema.users.role }).from(schema.users).where(eq(schema.users.email, email));
  if (!u || u.role !== 'admin') throw new Error(`OPS_ACTOR_EMAIL ${email} is not an admin user (set users.role = 'admin')`);
  return { type: 'admin', userId: u.id };
}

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

const commands: Record<string, (args: string[]) => Promise<void>> = {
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

  async 'user:block'(args) {
    need(args, 2, 'user:block <username|email> <reason...>');
    const u = await findUser(args[0]!);
    const reason = args.slice(1).join(' ');
    const actor = await adminActor();
    await db.transaction(async (tx) => {
      const now = new Date();
      await tx.update(schema.users).set({ blockedAt: now, collectionPublic: false }).where(eq(schema.users.id, u.id));
      await tx
        .update(schema.sessions)
        .set({ revokedAt: now })
        .where(and(eq(schema.sessions.userId, u.id), isNull(schema.sessions.revokedAt)));
      await writeAudit(tx, { actor, action: 'ops.user_blocked', entityType: 'user', entityId: u.id, reason });
    });
    console.log(`Blocked ${u.email}. Sessions ended. Balance and bottles are untouched.`);
  },

  async 'user:unblock'(args) {
    need(args, 1, 'user:unblock <username|email>');
    const u = await findUser(args[0]!);
    const actor = await adminActor();
    await db.transaction(async (tx) => {
      await tx.update(schema.users).set({ blockedAt: null }).where(eq(schema.users.id, u.id));
      await writeAudit(tx, { actor, action: 'ops.user_unblocked', entityType: 'user', entityId: u.id });
    });
    console.log(`Unblocked ${u.email}.`);
  },

  async 'ship:list'([status = 'requested']) {
    const rows = await db
      .select({ s: schema.shipments, email: schema.users.email, attrs: schema.items.attributes })
      .from(schema.shipments)
      .innerJoin(schema.users, eq(schema.users.id, schema.shipments.userId))
      .innerJoin(schema.items, eq(schema.items.id, schema.shipments.itemId))
      .where(status === 'all' ? undefined : eq(schema.shipments.status, status as 'requested'))
      .orderBy(schema.shipments.createdAt);
    if (!rows.length) return console.log(`No ${status} shipments.`);
    for (const { s, email, attrs } of rows) {
      const a = (attrs ?? {}) as { brand?: string; name?: string; sizeMl?: number };
      console.log(`${s.id}  ${s.status}  ${day(s.createdAt)}  fee ${usd(s.feeCents)}  ${a.brand ?? ''} ${a.name ?? ''} ${a.sizeMl ? `${a.sizeMl} ml` : ''}`);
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
    console.log(`Shipment ${s.id} canceled; ${usd(s.feeCents)} refunded, bottle back in the collection.`);
  },

  async 'wd:list'([status = 'requested']) {
    const rows = await db
      .select({ w: schema.withdrawals, email: schema.users.email, kyc: schema.users.kycStatus })
      .from(schema.withdrawals)
      .innerJoin(schema.users, eq(schema.users.id, schema.withdrawals.userId))
      .where(status === 'all' ? undefined : eq(schema.withdrawals.status, status as 'requested'))
      .orderBy(schema.withdrawals.createdAt);
    if (!rows.length) return console.log(`No ${status} withdrawals.`);
    for (const { w, email, kyc } of rows) {
      console.log(`${w.id}  ${w.status}  ${day(w.createdAt)}  ${usd(w.amountCents)}  ${email}  kyc=${kyc}${w.reference ? `  ref ${w.reference}` : ''}`);
    }
  },

  async 'wd:pay'(args) {
    need(args, 2, 'wd:pay <id> <reference>');
    const w = await markWithdrawalPaid(ctx, await adminActor(), args[0]!, args[1]!);
    console.log(`Withdrawal ${w.id} paid (${usd(w.amountCents)}, ref ${w.reference}).`);
  },

  async 'wd:reject'(args) {
    need(args, 2, 'wd:reject <id> <reason...>');
    const w = await rejectWithdrawal(ctx, await adminActor(), args[0]!, args.slice(1).join(' '));
    console.log(`Withdrawal ${w.id} rejected; ${usd(w.amountCents)} back in the balance.`);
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
