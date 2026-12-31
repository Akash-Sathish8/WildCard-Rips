/** The ops commands support uses: user:close, ship:credit, ship:replaced, user:move-email and user:legal-name. */
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { and, eq } from 'drizzle-orm';
import { inTransaction, schema } from '@rip/db';
import { createTestDb, truncateAll } from '@rip/db/testing';
import {
  activatePack,
  addToPool,
  buyOutPull,
  confirmationCode,
  createPack,
  ensureSystemAccounts,
  getUserCashBalance,
  holdUser,
  intakeItem,
  markShipmentDelivered,
  markShipmentShipped,
  openHold,
  placeHold,
  postWithdrawalRequested,
  releaseHold,
  requestShipment,
  type Alert,
  type CoreContext,
  type Tx,
} from '@rip/core';
import { buildApp } from '../src/app';
import { removeSignIns } from '../src/auth';
import { verifyLedger } from '../src/database';
import type { Env } from '../src/env';
import { fakeKyc, recordKycResult } from '../src/kyc';
import { makeOps } from '../src/ops/commands';
import { fakePayments, headerGeoProvider, noticeEmail, type AccountNotice, type EmailSender } from '../src/providers';
import { buildRegistry } from '../src/registry';
import { shellWord } from '../src/shell';
import { fakeAppleTokens, testIdentity } from './identity-keys';

const handle = createTestDb();
const db = handle.db;
const alerts: Alert[] = [];
const ctx: CoreContext = { db, registry: buildRegistry({}), seedKey: randomBytes(32), alerts: { send: (a) => void alerts.push(a) }, now: () => new Date() };
const REGION = { 'x-dev-region': 'US-NC' };
const PASSWORD = 'correct horse battery';
const ADMIN = 'admin@rip.local';
const REVIEW = 'review@example.com';
const system = { type: 'system', name: 'test' } as const;
const GEO = { ipRegion: 'US-NC', addressRegion: 'US-NC' };

let app: FastifyInstance;
let ids: Awaited<ReturnType<typeof testIdentity>>;
const apple = fakeAppleTokens();
let packId: string;
let out: string[] = [];
let emails: { to: string; notice: AccountNotice }[] = [];
let mailDown = false;

const ops = makeOps(
  { NODE_ENV: 'test', WITHDRAWALS_ENABLED: true, REVIEW_ACCOUNT_EMAIL: REVIEW } as Env,
  ctx,
  { out: (...p) => void out.push(p.join(' ')), err: () => {} },
  ADMIN,
  {
    name: 'test',
    async sendLoginCode() {},
    async sendNotice(to, notice) {
      if (mailDown) throw new Error('Resend 500');
      emails.push({ to, notice });
    },
  },
  { appleTokens: apple.client },
);
const run = (command: string, ...args: string[]) => ops[command]!(args);
/** The code the command's dry run prints. */
async function codeOf(command: string, ...args: string[]): Promise<string> {
  const from = out.length;
  await run(command, ...args, '--dry-run');
  return /ops .* ([0-9a-f]{8}) (?:"|--checked)/m.exec(out.splice(from).join('\n'))![1]!;
}
/** Well formed, and nothing's. */
const NO_CODE = '00000000';
/** Runs `change` in a transaction that stays open a moment, with `command` started inside that moment. */
async function during(change: (tx: Tx) => Promise<unknown>, command: () => Promise<unknown>): Promise<unknown> {
  let changed!: () => void;
  const waiting = new Promise<void>((resolve) => (changed = resolve));
  const changing = inTransaction(db, async (tx) => {
    await change(tx);
    changed();
    await new Promise((resolve) => setTimeout(resolve, 400));
  });
  await waiting;
  const result = command().then(() => 'done', (err: unknown) => String(err));
  await changing;
  return result;
}

beforeAll(async () => {
  await truncateAll();
  await ensureSystemAccounts(db);
  await db.insert(schema.users).values({ email: ADMIN, role: 'admin' });
  ids = await testIdentity();
  app = await buildApp({
    ctx, geo: headerGeoProvider, payments: fakePayments, email: { name: 'test', async sendLoginCode() {} }, identity: ids.verifier, appleTokens: apple.client,
    sessionSecret: 'x'.repeat(48), exposeDevCodes: true, emailAuthPerIp: 1000, withdrawalsEnabled: true, logger: false,
  });
  const itemIds: string[] = [];
  for (const [i, guide] of [1500, 1800, 2000, 2200, 2400, 3000].entries()) {
    const { item } = await intakeItem(ctx, system, {
      categoryId: 'fragrances', title: `Bottle ${i}`, costBasisCents: BigInt(guide) / 2n,
      attributes: { brand: 'House', name: `Bottle ${i}`, concentration: 'edp', sizeMl: 100, condition: 'sealed', fillPercent: 100, family: 'woody', discontinued: false, guideValueCents: String(guide) },
    });
    itemIds.push(item.id);
  }
  const pack = await createPack(ctx, system, { slug: 'support', name: 'Support', categoryId: 'fragrances', tier: 'starter', priceCents: 2500n, targetEvBps: 9000, evBandLowBps: 0, evBandHighBps: 9_999 });
  await addToPool(ctx, system, pack.id, itemIds.map((itemId) => ({ itemId, weight: 1 })));
  await activatePack(ctx, system, pack.id);
  packId = pack.id;
});
beforeEach(() => {
  out = [];
  emails = [];
  alerts.length = 0;
  mailDown = false;
});
// Whatever a test did, the books balance.
afterEach(async () => expect((await verifyLedger(db)).problems).toEqual([]));
afterAll(async () => {
  await app.close();
  await handle.close();
});

const auth = (token: string) => ({ authorization: `Bearer ${token}`, ...REGION, 'idempotency-key': `k-${randomUUID()}` });
const newEmail = () => `${randomUUID()}@test.local`;
const userRow = async (id: string) => (await db.select().from(schema.users).where(eq(schema.users.id, id)))[0]!;
const audits = (entityId: string, action: string) => db.select().from(schema.auditLog).where(and(eq(schema.auditLog.entityId, entityId), eq(schema.auditLog.action, action)));
const balance = (id: string) => getUserCashBalance(db, id);
const adminId = async () => (await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, ADMIN)))[0]!.id;

async function signIn(email = newEmail(), password = PASSWORD) {
  const start = await app.inject({ method: 'POST', url: '/auth/email/start', payload: { email, password }, headers: REGION });
  const res = await app.inject({ method: 'POST', url: '/auth/email/verify', payload: { email, password, code: start.json().devCode }, headers: REGION });
  expect(res.statusCode).toBe(200);
  const { token, user } = res.json() as { token: string; user: { id: string } };
  if (!(await userRow(user.id)).termsVersion) await app.inject({ method: 'PUT', url: '/me/eligibility', headers: auth(token), payload: { region: 'NC', acceptTerms: true } });
  return { email, token, id: user.id };
}
type Player = Awaited<ReturnType<typeof signIn>>;
const signedIn = async (token: string) => (await app.inject({ method: 'GET', url: '/me', headers: auth(token) })).statusCode === 200;

async function deposit(p: Player, cents: number) {
  await app.inject({ method: 'PUT', url: '/me/profile', headers: auth(p.token), payload: { legalFirstName: 'Test', legalLastName: 'User', dateOfBirth: '1990-04-12' } });
  await app.inject({ method: 'PUT', url: '/me/address', headers: auth(p.token), payload: { line1: '1 Franklin St', city: 'Chapel Hill', region: 'NC', postalCode: '27514', recipientName: 'Test User' } });
  const res = await app.inject({ method: 'POST', url: '/wallet/deposit', headers: auth(p.token), payload: { amountCents: String(cents) } });
  expect(res.statusCode).toBe(200);
}
async function pull(p: Player): Promise<string> {
  const res = await app.inject({ method: 'POST', url: `/packs/${packId}/purchase`, headers: auth(p.token), payload: {} });
  expect(res.statusCode).toBe(200);
  return res.json().pull.id;
}
/** A player with $15.01 left and one parcel, sent. */
async function parcel(state: 'requested' | 'shipped' | 'delivered' = 'shipped', cents = 5000) {
  const p = await signIn();
  await deposit(p, cents);
  const pullId = await pull(p);
  const { shipment } = await requestShipment(ctx, { userId: p.id, pullId, idempotencyKey: randomUUID(), geo: GEO });
  if (state !== 'requested') await markShipmentShipped(ctx, system, shipment.id, 'UPS', '1Z999');
  if (state === 'delivered') await markShipmentDelivered(ctx, system, shipment.id);
  const [row] = await db.select().from(schema.pulls).where(eq(schema.pulls.id, pullId));
  const total = row!.fmvAtRevealCents + 999n;
  return { p, pullId, id: shipment.id, value: row!.fmvAtRevealCents, total };
}

describe('user:close', () => {
  it('shows what they give up, then closes as the app does, in the operator\'s name', async () => {
    const p = await signIn();
    await deposit(p, 5000);
    await pull(p);
    const second = await pull(p);
    expect(await balance(p.id)).toBe(0n);

    await run('user:close', p.email, '--dry-run');
    expect(out.join('\n')).toContain('would give up $0.00 and 2 item(s)');
    const code = await codeOf('user:close', p.email);
    expect(out.join('\n')).toContain(`ops user:close ${p.email} ${code} "HOW THEY ASKED"`);
    expect((await userRow(p.id)).deletedAt).toBeNull();
    expect(await signedIn(p.token)).toBe(true);
    expect(await audits(p.id, 'account.deleted')).toHaveLength(0);

    await run('user:close', p.email, code, 'asked', 'by', 'email');
    const row = await userRow(p.id);
    expect(row).toMatchObject({ email: `deleted+${p.id}@deleted.invalid`, passwordHash: null, legalFirstName: null });
    expect(row.deletedAt).not.toBeNull();
    expect(await signedIn(p.token)).toBe(false);
    expect((await db.select().from(schema.pulls).where(eq(schema.pulls.id, second)))[0]).toMatchObject({ status: 'sold', soldForCents: 0n });
    expect(await audits(p.id, 'account.deleted')).toEqual([expect.objectContaining({ actorType: 'admin', actorUserId: await adminId(), reason: 'asked by email' })]);

    await expect(run('user:close', p.email, code, 'again')).rejects.toThrow('No user');
  });

  it('cancels a waiting parcel and tells the team, but not in a dry run; revokes the Apple token', async () => {
    const { p, id } = await parcel('requested', 4000);
    // What is left was played, and is under the withdrawal minimum.
    await db.update(schema.users).set({ unplayedDepositCents: 0n }).where(eq(schema.users.id, p.id));
    const sub = `apple-${randomUUID()}`;
    const { identityToken, rawNonce } = await ids.apple({ sub, email: `${sub}@privaterelay.appleid.com`, email_verified: 'true' });
    const viaApple = await app.inject({ method: 'POST', url: '/auth/apple', headers: REGION, payload: { identityToken, rawNonce, authorizationCode: `code-${sub}` } });
    await db.update(schema.authIdentities).set({ userId: p.id }).where(eq(schema.authIdentities.subject, sub));
    expect(viaApple.statusCode).toBe(200);

    alerts.length = 0;
    await run('user:close', p.email, '--dry-run');
    expect(out[1]).toContain('$5.01 and 1 item(s), 1 of them waiting to ship');
    expect(alerts).toEqual([]);
    expect(apple.calls.revoked).not.toContain(`refresh-for-code-${sub}`);
    const code = await codeOf('user:close', p.email);
    await run('user:close', p.email, code, 'asked by email');
    expect((await db.select().from(schema.shipments).where(eq(schema.shipments.id, id)))[0]!.status).toBe('canceled');
    expect(alerts.map((a) => a.code)).toEqual(['SHIPMENT_CANCELLED_BY_DELETION']);
    expect(apple.calls.revoked).toContain(`refresh-for-code-${sub}`);
    expect(await balance(p.id)).toBe(0n);
  });

  it('refuses for the same reasons as the app, and says what is in the way', async () => {
    const p = await signIn();
    const close = async (why: string) => {
      for (const args of [['--dry-run'], [NO_CODE, 'asked by email']]) await expect(run('user:close', p.email, ...args)).rejects.toThrow(why);
      expect((await userRow(p.id)).deletedAt).toBeNull();
    };
    await deposit(p, 5000);
    await close('$50.00 in added funds is unused');
    expect(out).toContain('Unused added funds: $50.00. Refund it or let them play it first: ask Akash.');
    // Too little for any pack, and no pack on sale at all: still theirs until a person has looked.
    await db.update(schema.users).set({ unplayedDepositCents: 1n }).where(eq(schema.users.id, p.id));
    await close('$0.01 in added funds is unused');
    await db.update(schema.packs).set({ status: 'paused' });
    await close('$0.01 in added funds is unused');
    await db.update(schema.packs).set({ status: 'active' });
    // Played through: theirs to withdraw first.
    await db.update(schema.users).set({ unplayedDepositCents: 0n }).where(eq(schema.users.id, p.id));
    await close('$50.00 can be withdrawn');
    const [w] = await db.insert(schema.withdrawals).values({ userId: p.id, amountCents: 1000n, idempotencyKey: randomUUID() }).returning();
    await close('1 withdrawal(s) still on the way');
    await db.update(schema.withdrawals).set({ status: 'rejected' }).where(eq(schema.withdrawals.id, w!.id));
    await holdUser(ctx, system, p.id, 'chargeback');
    await close('on hold (chargeback');
    await releaseHold(ctx, system, p.id, await openHold(db, p.id));
  });

  it('refuses a blocked account, holdings the player was not told of, and a run without a preview', async () => {
    const p = await signIn();
    await expect(run('user:close', p.email, 'asked by email')).rejects.toThrow('usage:');
    await expect(run('user:close', p.email, NO_CODE)).rejects.toThrow('usage:');
    await expect(run('user:close', p.email, NO_CODE, 'asked by email')).rejects.toThrow('is not for this account as it is now');
    await deposit(p, 2500);
    const empty = await codeOf('user:close', (await signIn()).email);
    await expect(run('user:close', p.email, empty, 'asked by email')).rejects.toThrow('unused');
    const first = await pull(p);
    const code = await codeOf('user:close', p.email);
    // The same count, but not the same items.
    await deposit(p, 2500);
    await pull(p);
    await db.update(schema.pulls).set({ status: 'sold' }).where(eq(schema.pulls.id, first));
    await expect(run('user:close', p.email, code, 'asked by email')).rejects.toThrow('is not for this account as it is now');
    await db.update(schema.users).set({ blockedAt: new Date() }).where(eq(schema.users.id, p.id));
    await expect(run('user:close', p.email, '--dry-run')).rejects.toThrow('blocked');
    await expect(run('user:close', p.email, NO_CODE, 'asked by email')).rejects.toThrow('blocked');
    expect((await userRow(p.id)).deletedAt).toBeNull();
  });

  it('refuses staff and the App Review account', async () => {
    const staff = await signIn();
    // The right code, so only who they are stops it.
    const codeFor = (p: Player) => confirmationCode('close', p.id, p.email, 0n, []);
    const code = await codeOf('user:close', staff.email);
    expect(codeFor(staff)).toBe(code);
    await db.update(schema.users).set({ role: 'admin' }).where(eq(schema.users.id, staff.id));
    const review = await signIn(REVIEW);
    for (const [p, why] of [[staff, 'staff account'], [review, "App Review's account"]] as const) {
      for (const args of [['--dry-run'], [codeFor(p), 'asked by email']]) await expect(run('user:close', p.email, ...args)).rejects.toThrow(why);
      expect((await userRow(p.id)).deletedAt).toBeNull();
    }
    await db.update(schema.users).set({ role: 'user' }).where(eq(schema.users.id, staff.id));
    // Made staff while it runs.
    expect(await during((tx) => tx.update(schema.users).set({ role: 'admin' }).where(eq(schema.users.id, staff.id)), () => run('user:close', staff.email, code, 'asked by email'))).toContain('staff account');
  });

  it('the placeholder the dry run printed is not an answer', async () => {
    const p = await signIn();
    await expect(run('user:close', p.email, await codeOf('user:close', p.email), 'HOW THEY ASKED')).rejects.toThrow('your own words');
    const to = newEmail();
    await expect(run('user:move-email', p.email, to, await codeOf('user:move-email', p.email, to), '--checked', 'HOW YOU CHECKED WHO THEY ARE')).rejects.toThrow('your own words');
    expect(await userRow(p.id)).toMatchObject({ email: p.email, deletedAt: null });
  });

  it('two operators at once close it once', async () => {
    const p = await signIn();
    const code = await codeOf('user:close', p.email);
    await Promise.allSettled([1, 2].map(() => run('user:close', p.email, code, 'asked by email')));
    expect((await userRow(p.id)).deletedAt).not.toBeNull();
    expect(await audits(p.id, 'account.deleted')).toHaveLength(1);
    expect(out.filter((l) => l.startsWith('Closed'))).toHaveLength(1);
  });

  it('a code checked for one account never closes another that has its address now', async () => {
    const p = await signIn();
    const code = await codeOf('user:close', p.email);
    await db.update(schema.users).set({ email: newEmail() }).where(eq(schema.users.id, p.id));
    const next = await signIn(p.email);
    expect(next.id).not.toBe(p.id);
    // Both are empty: only the account itself tells them apart.
    await expect(run('user:close', p.email, code, 'asked by email')).rejects.toThrow('is not for this account as it is now');
    expect((await userRow(next.id)).deletedAt).toBeNull();
    expect((await userRow(p.id)).deletedAt).toBeNull();
  });

  it('a hold or a block placed while it runs stops it', async () => {
    const p = await signIn();
    const code = await codeOf('user:close', p.email);
    const close = () => run('user:close', p.email, code, 'asked by email');
    expect(await during((tx) => placeHold(tx, system, p.id, 'chargeback', new Date()), close)).toContain('on hold (chargeback');
    await releaseHold(ctx, system, p.id, await openHold(db, p.id));
    expect(await during((tx) => tx.update(schema.users).set({ blockedAt: new Date() }).where(eq(schema.users.id, p.id)), close)).toContain('blocked');
    expect((await userRow(p.id)).deletedAt).toBeNull();
  });

  it('a move to a new email that gets there first stops it', async () => {
    const p = await signIn();
    const to = newEmail();
    const [closeCode, moveCode] = [await codeOf('user:close', p.email), await codeOf('user:move-email', p.email, to)];
    let moving!: Promise<void>;
    // Both commands wait for the account, the move in front.
    const closing = await during(
      (tx) => tx.select().from(schema.users).where(eq(schema.users.id, p.id)).for('update'),
      async () => {
        moving = run('user:move-email', p.email, to, moveCode, '--checked', 'the private checklist matched');
        await new Promise((resolve) => setTimeout(resolve, 150));
        await run('user:close', p.email, closeCode, 'asked by email');
      },
    );
    await moving;
    expect(closing).toContain('the account is blocked');
    expect(await userRow(p.id)).toMatchObject({ email: to, deletedAt: null });
  });
});

describe('ship:credit and ship:replaced', () => {
  it('shows the credit, then pays the value at the pull and the fee as withdrawable cash, once', async () => {
    for (const state of ['shipped', 'delivered'] as const) {
      out = [];
      emails = [];
      const { p, id, value, total, pullId } = await parcel(state);
      const before = await userRow(p.id);
      await run('ship:credit', id, 'damaged', '--dry-run');
      const code = await codeOf('ship:credit', id, 'damaged');
      expect(out.join('\n')).toContain(`ops ship:credit ${id} damaged ${code} "WHY"`);
      expect(await balance(p.id)).toBe(1501n);
      expect(emails).toEqual([]);
      expect(await audits(id, 'shipment.credited')).toHaveLength(0);

      await run('ship:credit', id, 'damaged', code, 'photo', 'seen');
      expect(await balance(p.id)).toBe(1501n + total);
      // Like a sold-out buyout: not added funds that have to be played first.
      expect((await userRow(p.id)).unplayedDepositCents).toBe(before.unplayedDepositCents);
      expect(await audits(id, 'shipment.credited')).toEqual([
        expect.objectContaining({ actorUserId: await adminId(), reason: 'photo seen', after: { problem: 'damaged', pullId, valueCents: value.toString(), feeCents: '999' } }),
      ]);
      expect(emails).toEqual([{ to: p.email, notice: expect.objectContaining({ kind: 'parcel_credited', valueCents: value, feeCents: 999n }) }]);
      expect(noticeEmail(emails[0]!.notice).text).toContain('to your Wildcard balance');
      const rows = (await app.inject({ method: 'GET', url: '/wallet', headers: auth(p.token) })).json().transactions;
      expect(rows.find((t: { kind: string }) => t.kind === 'parcel_credit')).toMatchObject({ description: 'Parcel credit', amountCents: value.toString(), detail: { pullId, shipmentId: id } });

      await expect(run('ship:credit', id, 'damaged', code, 'again')).rejects.toThrow('Already paid back');
      await expect(run('ship:replaced', id, 'damaged', code, 'sent another')).rejects.toThrow('Already paid back');
      // Correcting the tracking or marking it delivered doesn't open it again.
      if (state === 'shipped') {
        await markShipmentShipped(ctx, system, id, 'UPS', '1Z998');
        await markShipmentDelivered(ctx, system, id);
      }
      await expect(run('ship:credit', id, 'lost', code, 'again')).rejects.toThrow('Already paid back');
      expect(await balance(p.id)).toBe(1501n + total);
      expect(emails).toHaveLength(1);
    }
  });

  it('two operators at once pay once; a credit and a replacement at once: one of them', async () => {
    const a = await parcel();
    const code = await codeOf('ship:credit', a.id, 'lost');
    const both = await Promise.allSettled([1, 2].map(() => run('ship:credit', a.id, 'lost', code, 'carrier lost it')));
    expect(both.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(await balance(a.p.id)).toBe(1501n + a.total);
    expect(emails).toHaveLength(1);

    const b = await parcel();
    const [credit, replace] = [await codeOf('ship:credit', b.id, 'lost'), await codeOf('ship:replaced', b.id, 'lost')];
    const mixed = await Promise.allSettled([run('ship:credit', b.id, 'lost', credit, 'lost'), run('ship:replaced', b.id, 'lost', replace, 'sent another')]);
    expect(mixed.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(await balance(b.p.id)).toBe(mixed[0]!.status === 'fulfilled' ? 1501n + b.total : 1501n);
  });

  it('a replaced parcel is recorded once and can never be credited', async () => {
    const { p, id } = await parcel('delivered');
    const code = await codeOf('ship:replaced', id, 'wrong');
    expect(await audits(id, 'shipment.replaced')).toHaveLength(0);
    await run('ship:replaced', id, 'wrong', code, 'sent the right one');
    await expect(run('ship:replaced', id, 'wrong', code, 'again')).rejects.toThrow('Already replaced');
    await expect(run('ship:credit', id, 'wrong', code, 'and money')).rejects.toThrow('Already replaced');
    expect(await audits(id, 'shipment.replaced')).toHaveLength(1);
    expect(await balance(p.id)).toBe(1501n);
  });

  it('a replacement for a closed account is answered in the support thread', async () => {
    const { p, id } = await parcel();
    await db.update(schema.users).set({ deletedAt: new Date(), email: `deleted+${p.id}@deleted.invalid` }).where(eq(schema.users.id, p.id));
    await run('ship:replaced', id, 'lost', '--dry-run');
    await run('ship:replaced', id, 'lost', await codeOf('ship:replaced', id, 'lost'), 'sent another');
    expect(out.filter((l) => /account is closed.*support thread/.test(l))).toHaveLength(2);
    expect(out.join('\n')).not.toContain('deleted.invalid');
  });

  it('refuses what it should', async () => {
    const waiting = await parcel('requested');
    await expect(run('ship:credit', waiting.id, 'lost', NO_CODE, 'x')).rejects.toThrow('Shipment is requested');
    // Canceled (fee refunded), then bought out: paid already.
    await run('ship:cancel', waiting.id, 'sold out');
    await buyOutPull(ctx, system, waiting.pullId, 'sold out');
    const paid = await balance(waiting.p.id);
    await expect(run('ship:credit', waiting.id, 'lost', NO_CODE, 'x')).rejects.toThrow('Shipment is canceled');
    // Even if the statuses said otherwise, the ledger remembers.
    await db.update(schema.shipments).set({ status: 'shipped' }).where(eq(schema.shipments.id, waiting.id));
    await expect(run('ship:credit', waiting.id, 'lost', NO_CODE, 'x')).rejects.toThrow('The pull is sold');
    await db.update(schema.pulls).set({ status: 'shipped' }).where(eq(schema.pulls.id, waiting.pullId));
    await expect(run('ship:credit', waiting.id, 'lost', NO_CODE, 'x')).rejects.toThrow('Already paid back');
    expect(await balance(waiting.p.id)).toBe(paid);

    const sent = await parcel();
    await expect(run('ship:credit', sent.id, 'lost', NO_CODE, 'x')).rejects.toThrow('is not for this parcel as it is now');
    await expect(run('ship:credit', sent.id, 'lost', 'carrier lost it')).rejects.toThrow('usage:');
    await expect(run('ship:credit', sent.id, 'late', NO_CODE, 'x')).rejects.toThrow('usage:');
    await expect(run('ship:credit', randomUUID(), 'lost', NO_CODE, 'x')).rejects.toThrow('Shipment not found');
    await holdUser(ctx, system, sent.p.id, 'chargeback');
    await expect(run('ship:credit', sent.id, 'lost', NO_CODE, 'x')).rejects.toThrow('on hold (chargeback');
    await releaseHold(ctx, system, sent.p.id, await openHold(db, sent.p.id));
    await db.update(schema.users).set({ deletedAt: new Date() }).where(eq(schema.users.id, sent.p.id));
    await expect(run('ship:credit', sent.id, 'lost', NO_CODE, 'x')).rejects.toThrow('closed');
    await db.update(schema.users).set({ deletedAt: null }).where(eq(schema.users.id, sent.p.id));
    await db.insert(schema.featureFlagUsers).values({ flag: 'demo_account', userId: sent.p.id, enabled: true });
    await expect(run('ship:credit', sent.id, 'lost', NO_CODE, 'x')).rejects.toThrow('demo');
    expect(await balance(sent.p.id)).toBe(1501n);
    expect(await audits(sent.id, 'shipment.credited')).toHaveLength(0);
    expect(emails).toEqual([]);
  });

  it('pays and records only what the dry run showed', async () => {
    const [a, b] = [await parcel(), await parcel()];
    for (const command of ['ship:credit', 'ship:replaced']) {
      const code = await codeOf(command, a.id, 'lost');
      const refused = async (id: string, problem: string) => expect(run(command, id, problem, code, 'x')).rejects.toThrow('is not for this parcel as it is now');
      await refused(b.id, 'lost');
      await refused(a.id, 'damaged');
      // The value, and who it goes to.
      await db.update(schema.pulls).set({ fmvAtRevealCents: a.value + 1n }).where(eq(schema.pulls.id, a.pullId));
      await refused(a.id, 'lost');
      await db.update(schema.pulls).set({ fmvAtRevealCents: a.value }).where(eq(schema.pulls.id, a.pullId));
      await db.update(schema.users).set({ email: newEmail() }).where(eq(schema.users.id, a.p.id));
      await refused(a.id, 'lost');
      await db.update(schema.users).set({ email: a.p.email }).where(eq(schema.users.id, a.p.id));
      expect(await codeOf(command, a.id, 'lost')).toBe(code);
    }
    // Lost, it said; then the carrier delivered it.
    const code = await codeOf('ship:credit', a.id, 'lost');
    await markShipmentDelivered(ctx, system, a.id);
    await expect(run('ship:credit', a.id, 'lost', code, 'x')).rejects.toThrow('is not for this parcel as it is now');
    expect([await balance(a.p.id), await balance(b.p.id)]).toEqual([1501n, 1501n]);
    for (const { id } of [a, b]) expect([...(await audits(id, 'shipment.credited')), ...(await audits(id, 'shipment.replaced'))]).toEqual([]);
  });

  it('a hold or a block placed while it runs stops a credit and a replacement', async () => {
    const { p, id } = await parcel();
    for (const command of ['ship:credit', 'ship:replaced']) {
      const code = await codeOf(command, id, 'lost');
      const go = () => run(command, id, 'lost', code, 'carrier lost it');
      expect(await during((tx) => placeHold(tx, system, p.id, 'chargeback', new Date()), go)).toContain('on hold (chargeback');
      await expect(go()).rejects.toThrow('on hold (chargeback');
      await releaseHold(ctx, system, p.id, await openHold(db, p.id));
      expect(await during((tx) => tx.update(schema.users).set({ blockedAt: new Date() }).where(eq(schema.users.id, p.id)), go)).toContain('blocked');
      await db.update(schema.users).set({ blockedAt: null }).where(eq(schema.users.id, p.id));
    }
    expect(await balance(p.id)).toBe(1501n);
    expect([...(await audits(id, 'shipment.credited')), ...(await audits(id, 'shipment.replaced'))]).toEqual([]);
  });

  it('an email that fails leaves the credit in place and tells the operator to write', async () => {
    const { p, id, total } = await parcel();
    const code = await codeOf('ship:credit', id, 'lost');
    mailDown = true;
    await run('ship:credit', id, 'lost', code, 'carrier lost it');
    expect(out.at(-1)).toContain(`the email to ${p.email} didn't send`);
    expect(await balance(p.id)).toBe(1501n + total);
  });

  it('ops stats takes the credit off what the house kept', async () => {
    const line = (name: string) => Number(/\$(-?[\d.]+)|-\$([\d.]+)/.exec(out.filter((l) => l.startsWith(`  ${name}`)).at(-1)!)![1]);
    const { id, value } = await parcel();
    const code = await codeOf('ship:credit', id, 'lost');
    await run('stats');
    const [credited, kept] = [line('Credited parcels'), line('House kept')];
    await run('ship:credit', id, 'lost', code, 'lost');
    await run('stats');
    expect(line('Credited parcels') - credited).toBeCloseTo(Number(value) / 100);
    expect(kept - line('House kept')).toBeCloseTo(Number(value) / 100);
  });
});

describe('who may act on an account or its money', () => {
  it('only an admin: anyone else is refused every command that closes, refunds, pays or holds, and nothing changes', async () => {
    const { p, pullId, id: parcelId } = await parcel('requested');
    const [dep] = await db.select().from(schema.deposits).where(eq(schema.deposits.userId, p.id));
    const withdrawalId = randomUUID();
    await inTransaction(db, async (tx) => {
      const { transactionId } = await postWithdrawalRequested(tx, { withdrawalId, userId: p.id, amount: 1000n });
      await tx.insert(schema.withdrawals).values({ id: withdrawalId, userId: p.id, amountCents: 1000n, idempotencyKey: randomUUID(), requestTransactionId: transactionId });
    });
    const state = async () => ({
      user: await userRow(p.id),
      balance: await balance(p.id),
      deposits: await db.select().from(schema.deposits).where(eq(schema.deposits.userId, p.id)),
      withdrawals: await db.select().from(schema.withdrawals).where(eq(schema.withdrawals.userId, p.id)),
      shipments: await db.select().from(schema.shipments).where(eq(schema.shipments.userId, p.id)),
      audits: await db.select({ id: schema.auditLog.id }).from(schema.auditLog),
    });
    const before = await state();
    const commands: [string, ...string[]][] = [
      ['user:close', p.email, NO_CODE, 'they', 'wrote'],
      ['user:move-email', p.email, newEmail(), '--dry-run'],
      ['user:legal-name', p.email, 'Someone', 'Else', '--dry-run'],
      ['user:block', p.email, 'why'], ['user:unblock', p.email], ['user:hold', p.email, 'why'], ['user:release', p.email, NO_CODE], ['user:kyc', p.email, 'verified'], ['user:role', p.email, 'admin'],
      ['deposit:reverse', dep!.id, 'why'], ['deposit:restore', dep!.id, 'rf_1', 'why'], ['dispute:round-back', dep!.id, 'dp_1', 'why'],
      ['wd:send', withdrawalId], ['wd:pay', withdrawalId, 'by-hand'], ['wd:reject', withdrawalId, 'why'], ['wd:return', withdrawalId, 'why'], ['wd:returned', withdrawalId, 'ctt_1'], ['wd:reclaim', withdrawalId, 'why'], ['wd:unresolved', withdrawalId, '--not-made', '--confirm', '10.00'],
      ['ship:cancel', parcelId, 'why'], ['ship:credit', parcelId, 'lost', '--dry-run'], ['pull:buyout', pullId, 'why'],
    ];
    // A player, and an address nobody has: neither is an admin, whoever runs the command.
    for (const actor of [(await signIn()).email, newEmail()]) {
      const theirs = makeOps({ NODE_ENV: 'test', WITHDRAWALS_ENABLED: true } as Env, ctx, { out: () => {}, err: () => {} }, actor);
      for (const [command, ...args] of commands) await expect(theirs[command]!(args), command).rejects.toThrow('is not an admin user');
    }
    expect({ ...(await state()), audits: null }).toEqual({ ...before, audits: null });
    expect((await state()).audits.length).toBe(before.audits.length + 1); // the second player accepting the Terms
    // Put right, so the books and the lists the other tests read are as they were.
    await run('wd:reject', withdrawalId, 'test over');
    await run('ship:cancel', parcelId, 'test over');
  });

  it('an admin signed in to the site gets no more there than any player: nobody else\'s pull, and no ops route without its secret', async () => {
    const { pullId } = await parcel('requested');
    const admin = await signIn();
    await db.update(schema.users).set({ role: 'admin' }).where(eq(schema.users.id, admin.id));
    for (const [method, url] of [['GET', `/pulls/${pullId}`], ['GET', `/pulls/${pullId}/ship-quote`], ['POST', `/pulls/${pullId}/sell`]] as const) {
      expect((await app.inject({ method, url, headers: auth(admin.token), ...(method === 'POST' ? { payload: {} } : {}) })).statusCode, url).toBe(404);
    }
    const guarded = await buildApp({
      ctx, geo: headerGeoProvider, payments: fakePayments, email: { name: 'test', async sendLoginCode() {} }, identity: ids.verifier, sessionSecret: 'x'.repeat(48), exposeDevCodes: true, logger: false,
      ops: { secret: 's'.repeat(32), actor: ADMIN, run: async () => ({ ok: true, output: 'ran' }) },
    });
    try {
      const res = await guarded.inject({ method: 'POST', url: '/ops/run', headers: auth(admin.token), payload: { command: 'stats', args: [] } });
      expect(res.statusCode).toBe(404);
      expect(res.body).not.toContain('ran');
    } finally {
      await guarded.close();
    }
  });
});

describe('what is waiting on an account, and printed addresses', () => {
  it('a move and a release list the waiting withdrawals and shipments with where they go', async () => {
    const { p, id } = await parcel('requested');
    const to = newEmail();
    const none = await codeOf('user:move-email', p.email, to);
    const [w] = await db.insert(schema.withdrawals).values({ userId: p.id, amountCents: 1200n, payoutLabel: 'Test Bank ••4242', idempotencyKey: randomUUID() }).returning();
    await inTransaction(db, (tx) => postWithdrawalRequested(tx, { withdrawalId: w!.id, userId: p.id, amount: 1200n }));
    const listed = () => {
      const text = out.splice(0).join('\n');
      expect(text).toContain('1 withdrawal(s) and 1 shipment(s)');
      expect(text).toMatch(new RegExp(`withdrawal ${w!.id} .*\\$12\\.00  to Test Bank ••4242`));
      expect(text).toMatch(new RegExp(`shipment ${id} .*fee \\$9\\.99  .*Bottle[^]*to Test User, 1 Franklin St, Chapel Hill, NC 27514`));
    };
    out = [];
    await run('user:move-email', p.email, to, '--dry-run');
    listed();
    // One that came after the dry run hasn't been seen.
    await expect(run('user:move-email', p.email, to, none, '--checked', 'the private checklist matched')).rejects.toThrow('is not for this account as it is now');
    const code = await codeOf('user:move-email', p.email, to);
    out = [];
    await run('user:move-email', p.email, to, code, '--checked', 'the private checklist matched');
    listed();
    await expect(run('user:release', to)).rejects.toThrow('every reason');
    listed();
    await run('ship:cancel', id, 'not theirs');
    await run('wd:reject', w!.id, 'not theirs');
    out = [];
    await run('user:release', to, (await openHold(db, p.id)).code!);
    expect(out.join('\n')).toContain('No withdrawals or shipments waiting.');
  });

  it('an address with a quote in it is printed so the line can be pasted', async () => {
    const from = `o'brien+${randomUUID()}@test.local`;
    const to = `o'neil+${randomUUID()}@test.local`;
    await signIn(from);
    await run('user:close', from, '--dry-run');
    await run('user:move-email', from, to, '--dry-run');
    // The shell itself splits each line back into its words.
    const words = out.filter((l) => l.trim().startsWith('ops ')).map((l) => execFileSync('/bin/sh', ['-c', `ops() { printf '%s\\n' "$@"; }\n${l}`], { encoding: 'utf8' }).trim().split('\n'));
    expect(words).toEqual([
      ['user:close', from, expect.stringMatching(/^[0-9a-f]{8}$/), 'HOW THEY ASKED'],
      ['user:move-email', from, to, expect.stringMatching(/^[0-9a-f]{8}$/), '--checked', 'HOW YOU CHECKED WHO THEY ARE'],
    ]);
    expect(shellWord('a.b+c@x.co')).toBe('a.b+c@x.co');
    expect(shellWord('a$(id)`b`@x.co')).toBe("'a$(id)`b`@x.co'");
  });

  it('a blocked account is not emailed a corrected tracking number or a finished ID check; others are', async () => {
    const { p, id } = await parcel();
    const sender: EmailSender = { name: 'test', async sendLoginCode() {}, async sendNotice(to, notice) { emails.push({ to, notice }); } };
    const check = async (status: 'verified' | 'rejected') => {
      await recordKycResult(ctx, fakeKyc, p.id, { status, url: null }, sender);
      expect((await userRow(p.id)).kycStatus).toBe(status);
    };
    await run('user:block', p.email, 'taken over');
    await run('ship:mark', id, 'UPS', '1Z998');
    expect(out.at(-1)).toBe('The account is blocked: the player was not emailed the tracking.');
    expect((await db.select().from(schema.shipments).where(eq(schema.shipments.id, id)))[0]!.trackingNumber).toBe('1Z998');
    await check('rejected');
    expect(emails).toEqual([]);

    // On hold only: told as before.
    await run('user:unblock', p.email);
    await run('ship:mark', id, 'UPS', '1Z997');
    await check('verified');
    expect(emails.map((e) => [e.to, e.notice.kind])).toEqual([[p.email, 'shipped'], [p.email, 'identity_verified']]);
  });
});

describe('user:move-email', () => {
  const CHECKED = ['--checked', 'the private checklist matched'];
  /** The dry run, then the real one with its code. */
  const moveNow = async (from: string, to: string) => run('user:move-email', from, to, await codeOf('user:move-email', from, to), ...CHECKED);
  const google = async (sub: string, email: string) => {
    const { idToken, rawNonce } = await ids.google({ sub, email, email_verified: true });
    return app.inject({ method: 'POST', url: '/auth/google', headers: REGION, payload: { idToken, rawNonce } });
  };

  it('shows it first, then moves the account, shuts every old way in, holds it, records it and tells both addresses', async () => {
    const oldEmail = `${randomUUID()}@gmail.com`;
    const to = `${randomUUID()}@gmail.com`;
    const p = await signIn(oldEmail);
    const sub = `google-${randomUUID()}`;
    const linked = await google(sub, oldEmail);
    expect(linked.json().user.id).toBe(p.id);
    const other = (await app.inject({ method: 'POST', url: '/auth/email/start', payload: { email: oldEmail, password: PASSWORD }, headers: REGION })).json().devCode as string;
    const resetCode = (await app.inject({ method: 'POST', url: '/auth/password/reset/start', payload: { email: oldEmail }, headers: REGION })).json().devCode as string;

    await run('user:move-email', oldEmail, to, '--dry-run');
    expect(out.join('\n')).toContain(`Would move ${oldEmail} to ${to}`);
    expect(await userRow(p.id)).toMatchObject({ email: oldEmail, paymentsHoldAt: null });
    expect(await signedIn(p.token)).toBe(true);
    expect(emails).toEqual([]);
    expect(alerts).toEqual([]);

    const code = await codeOf('user:move-email', oldEmail, to);
    expect(out.join('\n')).toContain(`ops user:move-email ${oldEmail} ${to} ${code} --checked "HOW`);
    await run('user:move-email', oldEmail, to.toUpperCase(), code, ...CHECKED);
    expect(await userRow(p.id)).toMatchObject({ email: to, passwordHash: null, holdReason: 'moved to a new email' });
    expect(await signedIn(p.token)).toBe(false);
    expect(await signedIn(linked.json().token)).toBe(false);
    expect(await audits(p.id, 'ops.email_moved')).toEqual([
      expect.objectContaining({ actorUserId: await adminId(), before: { email: oldEmail }, after: { email: to, unlinked: ['google'] }, reason: CHECKED[1] }),
    ]);
    expect(emails.map((e) => [e.to, e.notice.kind])).toEqual([[oldEmail, 'email_moved_from'], [to, 'email_moved_to']]);
    // The old address may be a stranger's now: it isn't told the new one.
    expect(noticeEmail(emails[0]!.notice).text).not.toContain(to);
    expect(alerts.map((a) => a.code)).toEqual(['ACCOUNT_EMAIL_MOVED']);

    // Codes already in the old inbox are dead, and the old address (or its Google account) is a stranger.
    expect((await app.inject({ method: 'POST', url: '/auth/email/verify', payload: { email: oldEmail, password: PASSWORD, code: other }, headers: REGION })).statusCode).toBe(401);
    expect(resetCode).toMatch(/^\d{8}$/);
    expect((await app.inject({ method: 'POST', url: '/auth/password/reset/finish', payload: { email: oldEmail, code: resetCode, newPassword: 'another password' }, headers: REGION })).statusCode).toBe(401);
    const stranger = await google(sub, oldEmail);
    expect(stranger.json().user.id).not.toBe(p.id);

    // Nobody plays with it during the wait, whoever reads the new address.
    expect((await userRow(p.id)).blockedAt).not.toBeNull();
    const early = await app.inject({ method: 'POST', url: '/auth/email/start', payload: { email: to, password: 'a brand new password' }, headers: REGION });
    expect((await app.inject({ method: 'POST', url: '/auth/email/verify', payload: { email: to, password: 'a brand new password', code: early.json().devCode ?? '00000000' }, headers: REGION })).statusCode).not.toBe(200);
    expect((await google(`google-${randomUUID()}`, to)).statusCode).toBe(403);
    expect(await db.select().from(schema.sessions).where(eq(schema.sessions.userId, p.id))).toHaveLength(0);
    // After it, the two ordinary commands open it again.
    await run('user:release', to, (await openHold(db, p.id)).code!);
    await run('user:unblock', to);
    expect(await userRow(p.id)).toMatchObject({ blockedAt: null, paymentsHoldAt: null });
    // The player gets in with the new address and a password of their choice, or its own Google account.
    expect((await signIn(to, 'a brand new password')).id).toBe(p.id);
    expect((await google(`google-${randomUUID()}`, to)).json().user.id).toBe(p.id);
    await expect(run('user:move-email', oldEmail, to, code, ...CHECKED)).rejects.toThrow('already belongs');
  });

  it('unlinks and revokes Sign in with Apple', async () => {
    const sub = `apple-${randomUUID()}`;
    const claims = { sub, email: `${sub}@privaterelay.appleid.com`, email_verified: 'true' };
    const viaApple = async (extra: object = {}) => {
      const { identityToken, rawNonce } = await ids.apple(claims);
      return app.inject({ method: 'POST', url: '/auth/apple', headers: REGION, payload: { identityToken, rawNonce, ...extra } });
    };
    const first = await viaApple({ authorizationCode: `code-${sub}` });
    await moveNow(claims.email, newEmail());
    expect(apple.calls.revoked).toContain(`refresh-for-code-${sub}`);
    expect((await viaApple()).json().user.id).not.toBe(first.json().user.id);
  });

  it('a Google sign-in caught halfway by the move does not get into the account', async () => {
    const oldEmail = `${randomUUID()}@gmail.com`;
    const sub = `google-${randomUUID()}`;
    const { user } = (await google(sub, oldEmail)).json() as { user: { id: string } };
    let locked!: () => void;
    const held = new Promise<void>((r) => (locked = r));
    const moving = inTransaction(db, async (tx) => {
      const [row] = await tx.select().from(schema.users).where(eq(schema.users.id, user.id)).for('update');
      locked();
      await new Promise((r) => setTimeout(r, 400)); // the sign-in reads the link, then waits for the row
      await removeSignIns(tx, row!);
      await tx.update(schema.users).set({ email: newEmail() }).where(eq(schema.users.id, user.id));
    });
    await held;
    const racing = google(sub, oldEmail);
    await moving;
    const res = await racing;
    expect(res.statusCode).toBe(200);
    expect(res.json().user.id).not.toBe(user.id);
    expect(await db.select().from(schema.sessions).where(eq(schema.sessions.userId, user.id))).toHaveLength(0);
  });

  it('an account at Whop is mentioned without its id', async () => {
    const p = await signIn();
    await db.update(schema.users).set({ whopAccountId: 'biz_private1' }).where(eq(schema.users.id, p.id));
    await run('user:move-email', p.email, newEmail(), '--dry-run');
    expect(out.join('\n')).toContain(`Whop still has ${p.email} on their sub-account`);
    expect(out.join('\n')).not.toContain('biz_private1');
  });

  it('is undone by closing the empty account the old address opened since, then moving back', async () => {
    const oldEmail = `${randomUUID()}@gmail.com`;
    const to = newEmail();
    const sub = `google-${randomUUID()}`;
    const { user } = (await google(sub, oldEmail)).json() as { user: { id: string } };
    await moveNow(oldEmail, to);
    const since = (await google(sub, oldEmail)).json().user.id as string;
    expect(since).not.toBe(user.id);
    await expect(run('user:move-email', to, oldEmail, '--dry-run')).rejects.toThrow('already belongs');
    await run('user:close', oldEmail, await codeOf('user:close', oldEmail), 'opened since the move, empty');
    await moveNow(to, oldEmail);
    await run('user:release', oldEmail, (await openHold(db, user.id)).code!);
    await run('user:unblock', oldEmail);
    expect((await google(sub, oldEmail)).json().user.id).toBe(user.id);
  });

  it('keeps every other reason for a hold in sight', async () => {
    const p = await signIn();
    const to = newEmail();
    await holdUser(ctx, system, p.id, 'chargeback');
    await moveNow(p.email, to);
    expect(out.join('\n')).toContain('2 reasons, to settle one by one: chargeback; moved to a new email.');
    await expect(run('user:release', to)).rejects.toThrow(/every reason, 2 now:[^]*chargeback[^]*moved to a new email/);
  });

  it('moves a taken-over account while it is blocked: only the new address gets in once it is unblocked', async () => {
    const p = await signIn();
    const to = newEmail();
    await run('user:block', p.email, 'taken over');
    await moveNow(p.email, to);
    expect(out.join('\n')).toContain('It was blocked before this too');
    expect((await userRow(p.id)).blockedAt).not.toBeNull();
    await run('user:unblock', to);
    expect(await signedIn(p.token)).toBe(false);
    expect((await signIn(p.email)).id).not.toBe(p.id);
    expect((await signIn(to, 'a brand new password')).id).toBe(p.id);
    expect((await userRow(p.id)).paymentsHoldAt).not.toBeNull();
  });

  it('moves only the account the dry run showed, as it showed it', async () => {
    const p = await signIn();
    const to = newEmail();
    const code = await codeOf('user:move-email', p.email, to);
    const refused = async (target = to) => expect(run('user:move-email', p.email, target, code, ...CHECKED)).rejects.toThrow('is not for this account as it is now');
    await refused(newEmail());
    // A hold or a block that came since, also while it runs: the operator hasn't seen it.
    const go = () => run('user:move-email', p.email, to, code, ...CHECKED);
    expect(await during((tx) => placeHold(tx, system, p.id, 'chargeback', new Date()), go)).toContain('is not for this account as it is now');
    await releaseHold(ctx, system, p.id, await openHold(db, p.id));
    expect(await during((tx) => tx.update(schema.users).set({ blockedAt: new Date() }).where(eq(schema.users.id, p.id)), go)).toContain('is not for this account as it is now');
    await db.update(schema.users).set({ blockedAt: null }).where(eq(schema.users.id, p.id));
    await db.insert(schema.authIdentities).values({ userId: p.id, provider: 'google', subject: randomUUID(), email: p.email });
    await refused();
    await db.delete(schema.authIdentities).where(eq(schema.authIdentities.userId, p.id));
    expect(await codeOf('user:move-email', p.email, to)).toBe(code);
    // Another account with the old address now.
    await db.update(schema.users).set({ email: newEmail() }).where(eq(schema.users.id, p.id));
    const next = await signIn(p.email);
    await refused();
    expect(await userRow(next.id)).toMatchObject({ email: p.email, paymentsHoldAt: null });
    expect(emails).toEqual([]);
  });

  it('refuses what it should, and changes nothing', async () => {
    const p = await signIn();
    const taken = await signIn();
    const move = (from: string, to: string, ...checked: string[]) => run('user:move-email', from, to, NO_CODE, ...(checked.length ? checked : CHECKED));
    await expect(run('user:move-email', p.email, newEmail(), NO_CODE)).rejects.toThrow('Say how you checked');
    await expect(run('user:move-email', p.email, newEmail(), ...CHECKED)).rejects.toThrow('usage:');
    await expect(move(p.email, newEmail(), '--checked', 'yes')).rejects.toThrow('Say how you checked');
    await expect(move(p.email, taken.email)).rejects.toThrow('already belongs to an account');
    await expect(move(p.email, p.email)).rejects.toThrow('already uses');
    await expect(move(p.email, 'not-an-email')).rejects.toThrow('not an email address');
    // App Review's address signs in with a fixed code, and demo logins with none.
    for (const ours of [REVIEW, 'x@demo.ripwildcard.com', `deleted+${p.id}@deleted.invalid`]) await expect(move(p.email, ours)).rejects.toThrow('one of our own');
    await expect(move(ADMIN, newEmail())).rejects.toThrow('staff account');
    await expect(move((await signIn(REVIEW)).email, newEmail())).rejects.toThrow("App Review's account");
    // Someone else's account signs in with a Google account at that address.
    const gmail = `${randomUUID()}@gmail.com`;
    await db.insert(schema.authIdentities).values({ userId: taken.id, provider: 'google', subject: randomUUID(), email: gmail });
    await expect(move(p.email, gmail)).rejects.toThrow('already belongs to an account');
    expect(await userRow(p.id)).toMatchObject({ email: p.email, paymentsHoldAt: null });
    expect(await signedIn(p.token)).toBe(true);
    expect(emails).toEqual([]);
  });

  it('two at once: one moves it, and two accounts never share an address', async () => {
    const p = await signIn();
    const q = await signIn();
    const [same, elsewhere] = [newEmail(), newEmail()];
    const [a, b, c] = [await codeOf('user:move-email', p.email, same), await codeOf('user:move-email', q.email, same), await codeOf('user:move-email', p.email, elsewhere)];
    const results = await Promise.allSettled([
      run('user:move-email', p.email, same, a, ...CHECKED),
      run('user:move-email', q.email, same, b, ...CHECKED),
      run('user:move-email', p.email, elsewhere, c, ...CHECKED),
    ]);
    const failed = results.filter((r) => r.status === 'rejected').map((r) => String(r.reason));
    expect(failed.every((m) => /already belongs|just became|No user/.test(m)), failed.join('\n')).toBe(true);
    expect(await audits(p.id, 'ops.email_moved')).toHaveLength(1);
    expect(await db.select().from(schema.users).where(eq(schema.users.email, same))).toHaveLength((await audits(q.id, 'ops.email_moved')).length || Number((await userRow(p.id)).email === same));
  });
});

describe('user:legal-name', () => {
  const verified = async () => {
    const p = await signIn();
    await deposit(p, 2000);
    await db.update(schema.users).set({ kycStatus: 'verified' }).where(eq(schema.users.id, p.id));
    return p;
  };
  const CHECKED = ['--checked', 'same as the ID at Whop'];

  it('shows it first, then corrects a verified name the player can not change, recorded without the names', async () => {
    const p = await verified();
    const inApp = await app.inject({ method: 'PUT', url: '/me/profile', headers: auth(p.token), payload: { legalFirstName: 'Tess', legalLastName: 'User', dateOfBirth: '1990-04-12' } });
    expect(inApp.json().error.code).toBe('INVALID_STATE');

    await run('user:legal-name', p.email, 'Tess', "O'Neil Smith", '--dry-run');
    expect(out.join('\n')).toContain("from Test User to Tess O'Neil Smith");
    const code = await codeOf('user:legal-name', p.email, 'Tess', "O'Neil Smith");
    expect(out.at(-1)).toBe(`  ops user:legal-name ${p.email} Tess ${shellWord("O'Neil Smith")} ${code} --checked "HOW YOU CHECKED THE ID, NO NAMES"`);
    expect(await userRow(p.id)).toMatchObject({ legalFirstName: 'Test', legalLastName: 'User' });
    expect(await audits(p.id, 'ops.legal_name_corrected')).toHaveLength(0);
    expect(alerts.filter((a) => a.code === 'ACCOUNT_NAME_CORRECTED')).toHaveLength(0);

    await run('user:legal-name', p.email, 'Tess', "O'Neil Smith", code, ...CHECKED);
    expect(await userRow(p.id)).toMatchObject({ legalFirstName: 'Tess', legalLastName: "O'Neil Smith", kycStatus: 'verified' });
    expect(await audits(p.id, 'ops.legal_name_corrected')).toEqual([expect.objectContaining({ actorType: 'admin', actorUserId: await adminId(), reason: 'same as the ID at Whop' })]);
    const told = alerts.filter((a) => a.code === 'ACCOUNT_NAME_CORRECTED');
    expect(told).toHaveLength(1);
    expect(JSON.stringify([told, (await audits(p.id, 'ops.legal_name_corrected')).map((r) => [r.before, r.after, r.reason])])).not.toMatch(/Tess|O'Neil/);
  });

  it('refuses any part of either name in how it was checked, and keeps none of it', async () => {
    const p = await verified();
    const code = await codeOf('user:legal-name', p.email, 'Zoë', "O'Neil Smith");
    for (const said of ['ID says ZOE as typed', "the ID has o'neil on it", 'matched Smith, on the ID', 'was test on ours before', 'read zoeoneilsmith on the ID', "Smith's ID at Whop"]) {
      await expect(run('user:legal-name', p.email, 'Zoë', "O'Neil Smith", code, '--checked', said), said).rejects.toThrow('Leave names out');
    }
    expect(await userRow(p.id)).toMatchObject({ legalFirstName: 'Test' });
    expect(await audits(p.id, 'ops.legal_name_corrected')).toHaveLength(0);
    expect(alerts.filter((a) => a.code === 'ACCOUNT_NAME_CORRECTED')).toHaveLength(0);
    // Words that only contain a part are fine.
    await run('user:legal-name', p.email, 'Zoë', "O'Neil Smith", code, '--checked', 'the latest ID at Whop, a blacksmith by trade');
    expect(await userRow(p.id)).toMatchObject({ legalFirstName: 'Zoë' });
  });

  it('refuses another name, a changed account, no check, an unverified name, a hold, and staff', async () => {
    const p = await verified();
    const code = await codeOf('user:legal-name', p.email, 'Tess', 'User');
    await expect(run('user:legal-name', p.email, 'Tom', 'User', code, ...CHECKED)).rejects.toThrow('is not for this account');
    await expect(run('user:legal-name', p.email, 'Tess', 'User', code)).rejects.toThrow('Say how you checked');
    await expect(run('user:legal-name', p.email, 'Tess', 'User', code, '--checked', 'HOW YOU CHECKED THE ID')).rejects.toThrow('Replace');
    await expect(run('user:legal-name', p.email, 'Tess', '<b>', '--dry-run')).rejects.toThrow('letters only');
    await holdUser(ctx, system, p.id, 'test');
    await expect(run('user:legal-name', p.email, 'Tess', 'User', code, ...CHECKED)).rejects.toThrow('on hold');
    await expect(run('user:legal-name', ADMIN, 'Tess', 'User', '--dry-run')).rejects.toThrow('staff account');
    await expect(run('user:legal-name', (await signIn()).email, 'Tess', 'User', '--dry-run')).rejects.toThrow("isn't verified");
    expect(await userRow(p.id)).toMatchObject({ legalFirstName: 'Test' });
  });
});
