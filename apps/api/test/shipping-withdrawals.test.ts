import { readFile, stat } from 'node:fs/promises';
import { basename } from 'node:path';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { and, eq, like, sql } from 'drizzle-orm';
import { inTransaction, schema } from '@rip/db';
import { createTestDb, truncateAll } from '@rip/db/testing';
import {
  activatePack,
  addToPool,
  cancelShipment,
  checkLedgerInvariants,
  createPack,
  ensureSystemAccounts,
  holdUser,
  openHold,
  releaseHold,
  intakeItem,
  lockUserCash,
  markShipmentShipped,
  markWithdrawalPaid,
  postDemoFunding,
  postWithdrawalRequested,
  setKycStatus,
  type CoreContext,
  type Tx,
} from '@rip/core';
import { buyFrom } from '../src/buy-from';
import { lookupCatalogs } from '../src/catalog';
import { buildApp } from '../src/app';
import { BANK_NAME_CHECK_FLAG, PayoutRefused, retryWithdrawalPayouts, validRoutingNumber, type BankDetails, type PayoutsProvider } from '../src/payouts';
import { resetPayoutWatch, watchSentPayouts } from '../src/payout-watch';
import { forgetReminders } from '../src/reminders';
import { watchShipments } from '../src/shipment-watch';
import { dbWhopKycStore, whopKyc, type IdentityInfo, type KycProvider } from '../src/kyc';
import { dbPayoutMethodStore, whopErrorAlerts, whopPayouts, type WhopConfig } from '../src/whop';
import { bankWarningRefusal } from './whop-contract';
import { whopSignedHeaders } from './whop-sign';
import { opsRunner } from '../src/ops/run';
import { makeOps } from '../src/ops/commands';
import type { Env } from '../src/env';
import { ALERT_EMAILS_PER_HOUR, emailAlerts, fakePayments, headerGeoProvider, noPayments, noticeEmail, type AccountNotice } from '../src/providers';
import { buildRegistry } from '../src/registry';
import { testIdentity } from './identity-keys';

const handle = createTestDb();
const ctx: CoreContext = {
  db: handle.db,
  registry: buildRegistry({}),
  seedKey: randomBytes(32),
  alerts: { send(a) { if (a.code === 'SHIPMENT_REQUESTED') orders.push(a.text ?? ''); } },
  buyFrom: async (item) => buyFrom(item, new Map()),
  now: () => new Date(),
};
const orders: string[] = [];
const REGION = { 'x-dev-region': 'US-NC' };
const PASSWORD = 'correct horse battery';
const admin = { type: 'system', name: 'test' } as const;

let closed: FastifyInstance; // withdrawals switched off (the default)
let open: FastifyInstance; // withdrawals switched on
let cheapPack: string; // $25, every bottle $15 to $30 (under $100): $9.99 shipping
let dearPack: string; // $200, every bottle over $100: still $9.99 to ship

async function makePack(slug: string, values: number[], priceCents = 2500n): Promise<string> {
  const ids: string[] = [];
  for (const [i, guide] of values.entries()) {
    const { item } = await intakeItem(ctx, admin, {
      categoryId: 'fragrances',
      title: `${slug} ${i}`,
      attributes: {
        brand: 'Test House', name: `${slug} ${i}`, concentration: 'edp', sizeMl: 100, condition: 'sealed', fillPercent: 100,
        family: 'woody', discontinued: false,
        guideValueCents: String(guide),
      },
      costBasisCents: BigInt(guide) / 2n,
    });
    ids.push(item.id);
  }
  const pack = await createPack(ctx, admin, {
    slug, name: slug, categoryId: 'fragrances', tier: 'starter', priceCents,
    targetEvBps: 9000, evBandLowBps: 0, evBandHighBps: 9_999,
  });
  await addToPool(ctx, admin, pack.id, ids.map((itemId) => ({ itemId, weight: 1 })));
  await activatePack(ctx, admin, pack.id);
  return pack.id;
}

// Verifies at once, and remembers what it was asked.
const kycCalls: IdentityInfo[] = [];
const testKyc: KycProvider = {
  name: 'fake',
  rejectionIsFinal: false,
  async start(info) {
    kycCalls.push(info);
    return { status: 'verified', url: null };
  },
};
/** Like Whop's recipient payouts: banks saved by user, a $2.50 fee, and payouts that can fail on demand. */
const banks = new Map<string, { bank: BankDetails; holder: string }>();
const sent: string[] = [];
const payoutMode: { next: 'ok' | 'down' | 'refused' } = { next: 'ok' };
const testPayouts: PayoutsProvider = {
  name: 'whop',
  auto: true,
  async payoutAccount(userId) {
    const b = banks.get(userId);
    return b ? { token: `potk_${userId.slice(0, 8)}`, label: `Test Bank ••${b.bank.accountNumber.slice(-4)}` } : null;
  },
  async saveBank({ userId, bank, recipient }) {
    const changedAt = banks.has(userId) ? new Date() : null;
    if (changedAt) await handle.db.update(schema.users).set({ payoutChangedAt: changedAt }).where(eq(schema.users.id, userId));
    banks.set(userId, { bank, holder: `${recipient.firstName} ${recipient.lastName}` });
    return { account: (await this.payoutAccount(userId))!, changedAt };
  },
  async quote({ amount }) {
    return { amountCents: amount, feeCents: 250n, receiveCents: amount - 250n };
  },
  async sendPayout({ withdrawalId }) {
    if (payoutMode.next === 'down') throw new Error('Whop error 503');
    if (payoutMode.next === 'refused') throw new PayoutRefused('account closed');
    sent.push(withdrawalId);
    return { reference: `wdrl_${withdrawalId.slice(0, 8)}` };
  },
};
const log = { error() {}, info() {}, warn() {} } as never;

beforeAll(async () => {
  await truncateAll();
  await ensureSystemAccounts(handle.db);
  const base = {
    ctx,
    geo: headerGeoProvider,
    payments: fakePayments,
    email: { name: 'test', async sendLoginCode() {} },
    identity: (await testIdentity()).verifier,
    sessionSecret: 'x'.repeat(48),
    exposeDevCodes: true,
    logger: false,
  };
  closed = await buildApp(base);
  open = await buildApp({ ...base, withdrawalsEnabled: true, payouts: testPayouts, kyc: testKyc });
  // No pack may pay 100% or more, so these pay 86% and 81%.
  cheapPack = await makePack('cheap', [1500, 1800, 2000, 2200, 2400, 3000]);
  dearPack = await makePack('dear', [12000, 15000, 18000, 20000], 20_000n);
});

afterAll(async () => {
  await closed.close();
  await open.close();
  await handle.close();
});

async function signIn(app: FastifyInstance, email = `${randomUUID()}@test.local`): Promise<string> {
  const start = await app.inject({ method: 'POST', url: '/auth/email/start', payload: { email, password: PASSWORD }, headers: REGION });
  const verify = await app.inject({ method: 'POST', url: '/auth/email/verify', payload: { email, code: start.json().devCode }, headers: REGION });
  expect(verify.statusCode).toBe(200);
  const token: string = verify.json().token;
  const res = await app.inject({ method: 'PUT', url: '/me/eligibility', headers: auth(token), payload: { region: 'NC', acceptTerms: true } });
  expect(res.statusCode).toBe(200);
  return token;
}

/** Legal name, birthday and address: what the ID check is run against. */
async function completeProfile(app: FastifyInstance, token: string) {
  expect((await app.inject({ method: 'PUT', url: '/me/profile', headers: auth(token), payload: { legalFirstName: 'Test', legalLastName: 'User', dateOfBirth: '1990-04-12' } })).statusCode).toBe(200);
  expect((await app.inject({ method: 'PUT', url: '/me/address', headers: auth(token), payload: { line1: '1 Franklin St', city: 'Chapel Hill', region: 'NC', postalCode: '27514' } })).statusCode).toBe(200);
}

const auth = (token: string, extra: Record<string, string> = {}) => ({ authorization: `Bearer ${token}`, ...REGION, ...extra });
const key = () => `k-${randomUUID()}`;

async function deposit(app: FastifyInstance, token: string, cents: number) {
  const res = await app.inject({ method: 'POST', url: '/wallet/deposit', headers: auth(token, { 'idempotency-key': key() }), payload: { amountCents: String(cents) } });
  expect(res.statusCode).toBe(200);
  return res.json().deposit.id as string;
}

async function buy(app: FastifyInstance, token: string, packId: string): Promise<string> {
  const res = await app.inject({ method: 'POST', url: `/packs/${packId}/purchase`, headers: auth(token, { 'idempotency-key': key() }), payload: {} });
  expect(res.statusCode).toBe(200);
  return res.json().pull.id;
}

async function setAddress(app: FastifyInstance, token: string, region: string, recipientName?: string) {
  const res = await app.inject({
    method: 'PUT',
    url: '/me/address',
    headers: auth(token),
    payload: { line1: '100 E Franklin St', city: 'Somewhere', region, postalCode: '27514', ...(recipientName ? { recipientName } : {}) },
  });
  expect(res.statusCode).toBe(200);
}

const ship = (app: FastifyInstance, token: string, pullId: string, idem = key(), body: Record<string, string> = {}) =>
  app.inject({ method: 'POST', url: `/pulls/${pullId}/ship`, headers: auth(token, { 'idempotency-key': idem }), payload: body });

it.each([
  ['tech', 'mac-studio', '36 GB memory · 512 GB storage'],
  ['makeup', '2637215', 'Denim Dimension · 9 shades'],
] as const)('adds missing %s facts once to stock and old wins, including the buying email', async (categoryId, sku, detail) => {
  const catalog = (await lookupCatalogs(ctx.registry)).find((c) => c.categoryId === categoryId)!;
  const product = Object.values(catalog.pools).flat().find((p) => (p.unitAttributes(0) as Record<string, unknown>).retailerSku === sku)!;
  const attributes = { ...(product.unitAttributes(0) as Record<string, unknown>), confirmed: undefined, valueCents: '2250' };
  const input = { categoryId, title: product.title, productKey: product.key, attributes, costBasisCents: 1800n };
  const { item } = await intakeItem(ctx, admin, input);
  const pack = await createPack(ctx, admin, {
    slug: `shipping-${categoryId}`, name: categoryId, categoryId, tier: 'starter', priceCents: 2500n,
    targetEvBps: 9000, evBandLowBps: 8500, evBandHighBps: 9500,
  });
  await addToPool(ctx, admin, pack.id, [{ itemId: item.id, weight: 1 }]);
  await activatePack(ctx, admin, pack.id);
  const token = await signIn(closed);
  await completeProfile(closed, token);
  await setAddress(closed, token, 'NC', 'Pat Doe');
  await deposit(closed, token, 5000);
  const pullId = await buy(closed, token, pack.id);
  const view = async () => (await closed.inject({ method: 'GET', url: `/pulls/${pullId}`, headers: auth(token) })).json();
  const snapshot = async () => ({
    pull: await handle.db.select().from(schema.pulls).where(eq(schema.pulls.id, pullId)),
    revisions: await handle.db.select().from(schema.packOddsRevisions).where(eq(schema.packOddsRevisions.packId, pack.id)),
  });
  const before = await snapshot();
  // An original fact and a previously confirmed fact both take precedence over a later catalog.
  const existing = categoryId === 'tech' ? { spec: 'Earlier configuration' } : { size: '8 shades', confirmed: { shade: 'Earlier shade' } };
  const { item: saved } = await intakeItem(ctx, admin, { ...input, attributes: { ...attributes, ...existing, serial: key() } });
  const out: string[] = [];
  const [operator] = await handle.db.insert(schema.users).values({ email: `${key()}@rip.local`, role: 'admin' }).returning();
  const env = { NODE_ENV: 'production' } as Env;
  const ops = makeOps(env, ctx, { out: (s) => void out.push(String(s)), err() {} }, operator!.email);
  const fill = ops['catalog:facts']!;
  await expect(fill(['--dryrun'])).rejects.toThrow('Usage');
  await expect(fill(['--dry-run', '--typo'])).rejects.toThrow('Usage');
  await fill(['--dry-run']);
  expect(out.at(-1)).toBe('2 items need confirmed details.');
  expect((await view()).item.display.fullLabel).not.toContain(detail);
  await fill([]);
  expect(out.at(-1)).toBe('Updated 2 items.');
  const file = out.at(-2)!.replace('Item ids saved to ', '');
  const ids = await readFile(file, 'utf8');
  expect((await stat(file)).mode & 0o777).toBe(0o600);
  const expectedIds = [item.id, before.pull[0]!.itemId].sort();
  expect(ids.trim().split('\n')).toEqual(expectedIds);
  const audit = () => handle.db.select().from(schema.auditLog).where(eq(schema.auditLog.reason, basename(file)));
  const records = await audit();
  expect(records.map((r) => r.entityId).sort()).toEqual(expectedIds);
  for (const row of records) expect(row).toMatchObject({
    actorType: 'admin', actorUserId: operator!.id, action: 'ops.catalog_facts', entityType: 'item', before: null,
    after: (product.unitAttributes(0) as Record<string, unknown>).confirmed,
  });
  const label = (await view()).item.display.fullLabel;
  expect(label).toContain(detail);
  expect(await snapshot()).toEqual(before);
  const [unchanged] = await handle.db.select().from(schema.items).where(eq(schema.items.id, saved.id));
  expect(unchanged).toEqual(saved);
  await fill([]);
  expect(out.at(-1)).toBe('Updated 0 items.');
  const res = await ship(closed, token, pullId);
  expect(res.json().shipment.item.title).toBe(label);
  expect(orders.at(-1)?.split('\n')[1]).toBe(label);
  expect(orders.at(-1)).toContain(`item ${sku}`);
  await ops['ship:list']!([]);
  expect(out.join('\n')).toContain(label);
  await cancelShipment(ctx, admin, res.json().shipment.id, 'test');

  const run = opsRunner(env, ctx, undefined, { actor: operator!.email });
  const uploaded = { [file]: ids };
  const undo = () => run('catalog:facts', ['--undo', file], uploaded);
  expect(await undo()).toMatchObject({ ok: true, output: 'Restored 2 items.' });
  expect(await undo()).toMatchObject({ ok: true, output: 'Restored 0 items.' });
  expect((await audit()).filter((r) => r.action === 'ops.catalog_facts_undone')).toHaveLength(2);
  expect((await view()).item.display.fullLabel).not.toContain(detail);
  expect(await run('catalog:facts', ['--dry-run', '--ids'], {})).toEqual({ ok: true, output: ids.trim() });
  const newFile = `catalog-facts-${randomUUID()}.txt`;
  expect(await run('catalog:facts', ['--apply', newFile], { [newFile]: ids })).toMatchObject({ ok: true, output: 'Updated 2 items.' });
  expect((await view()).item.display.fullLabel).toBe(label);
});

async function balance(app: FastifyInstance, token: string): Promise<string> {
  return (await app.inject({ method: 'GET', url: '/wallet', headers: auth(token) })).json().balanceCents;
}


/** 49 hours after the player last changed where withdrawals go: the new one can be used (routes.ts, 48 hours). */
async function destinationSettled(app: FastifyInstance, token: string) {
  const id: string = (await app.inject({ method: 'GET', url: '/me', headers: auth(token) })).json().user.id;
  await handle.db.update(schema.users).set({ payoutChangedAt: new Date(Date.now() - 49 * 3_600_000) }).where(eq(schema.users.id, id));
}

it('only the owner can read a deposit or read, sell, vault, quote or ship a pull', async () => {
  const owner = await signIn(closed);
  const other = await signIn(closed);
  await completeProfile(closed, owner);
  await completeProfile(closed, other);
  const depositId = await deposit(closed, owner, 5000);
  await deposit(closed, other, 5000);
  const pullId = await buy(closed, owner, cheapPack);
  const pull = `/pulls/${pullId}`;
  const snapshot = async () => ({
    pull: await handle.db.select().from(schema.pulls).where(eq(schema.pulls.id, pullId)),
    accounts: await handle.db.select().from(schema.ledgerAccounts).orderBy(schema.ledgerAccounts.id),
    transactions: await handle.db.select().from(schema.ledgerTransactions).orderBy(schema.ledgerTransactions.id),
    entries: await handle.db.select().from(schema.ledgerEntries).orderBy(schema.ledgerEntries.id),
  });
  const before = await snapshot();
  for (const url of [pull, `${pull}/ship-quote`, `/wallet/deposits/${depositId}`]) {
    expect((await closed.inject({ method: 'GET', url, headers: auth(owner) })).statusCode, url).toBe(200);
    expect((await closed.inject({ method: 'GET', url, headers: auth(other) })).statusCode, url).toBe(404);
  }
  for (const action of ['sell', 'vault', 'ship']) {
    const res = await closed.inject({ method: 'POST', url: `${pull}/${action}`, headers: auth(other, { 'idempotency-key': key() }), payload: {} });
    expect(res.statusCode, action).toBe(404);
  }
  expect(await snapshot()).toEqual(before);
});

describe('Shipping', () => {
  it('asks for an address and a name, refuses air-only states, charges $9.99 under $100', async () => {
    const token = await signIn(closed);
    await completeProfile(closed, token);
    await deposit(closed, token, 5000);
    const pullId = await buy(closed, token, cheapPack);

    // The first deposit saved the home address without a recipient: it goes to the legal name given
    // with it (2026-12-15; the ship sheet shows it, with Change, before Ship it).
    let quote = (await closed.inject({ method: 'GET', url: `/pulls/${pullId}/ship-quote`, headers: auth(token) })).json().quote;
    expect(quote).toMatchObject({ feeCents: '999', blockedReason: null, address: { recipientName: 'Test User', region: 'NC' } });

    // Fragrance is ground-only: no Alaska.
    await setAddress(closed, token, 'AK', 'Pat Doe');
    quote = (await closed.inject({ method: 'GET', url: `/pulls/${pullId}/ship-quote`, headers: auth(token) })).json().quote;
    expect(quote.blockedReason).toBe('SHIP_REGION_BLOCKED');
    const ak = await ship(closed, token, pullId);
    expect(ak.statusCode).toBe(451);
    expect(ak.json().error.code).toBe('SHIP_REGION_BLOCKED');

    // A later edit without a name keeps the saved one.
    await setAddress(closed, token, 'NC');
    quote = (await closed.inject({ method: 'GET', url: `/pulls/${pullId}/ship-quote`, headers: auth(token) })).json().quote;
    expect(quote).toMatchObject({ feeCents: '999', blockedReason: null, address: { recipientName: 'Pat Doe', region: 'NC' } });

    // The fee the user saw must still hold.
    expect((await ship(closed, token, pullId, key(), { expectedFeeCents: '0' })).json().error.code).toBe('PRICE_CHANGED');

    const idem = key();
    const res = await ship(closed, token, pullId, idem, { expectedFeeCents: '999' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ shipment: { status: 'requested', feeCents: '999', address: { recipientName: 'Pat Doe' } }, pull: { status: 'ship_requested' }, balanceCents: '1501' });
    const again = await ship(closed, token, pullId, idem, { expectedFeeCents: '999' });
    expect(again.json().shipment.id).toBe(res.json().shipment.id);
    expect(await balance(closed, token)).toBe('1501');

    // It has left the collection and can't be sold back.
    const vault = (await closed.inject({ method: 'GET', url: '/vault', headers: auth(token) })).json();
    expect(JSON.stringify(vault)).not.toContain(pullId);
    const sell = await closed.inject({ method: 'POST', url: `/pulls/${pullId}/sell`, headers: auth(token, { 'idempotency-key': key() }), payload: {} });
    expect(sell.statusCode).toBe(409);
    expect((await ship(closed, token, pullId)).statusCode).toBe(409);

    const list = (await closed.inject({ method: 'GET', url: '/shipments', headers: auth(token) })).json().shipments;
    expect(list).toHaveLength(1);
    // Each parcel says which bottle is in it.
    const shippedItem = (await closed.inject({ method: 'GET', url: `/pulls/${pullId}`, headers: auth(token) })).json().item;
    expect(list[0].item).toEqual({ title: shippedItem.display.fullLabel, imageUrl: shippedItem.imageUrl });
    expect(res.json().shipment.item).toEqual(list[0].item);

    // The fee's activity row names the bottle and links to it (12 Dec 2026 user test, new-player-13).
    const feeRow = (await closed.inject({ method: 'GET', url: '/wallet', headers: auth(token) })).json().transactions.find((t: { kind: string }) => t.kind === 'shipping_fee');
    expect(feeRow.detail).toMatchObject({ itemTitle: shippedItem.title, pullId, shipmentId: res.json().shipment.id });

    // Ops cancels before it leaves: fee back, bottle back.
    await cancelShipment(ctx, admin, res.json().shipment.id, 'test');
    expect(await balance(closed, token)).toBe('2500');
    const refundRow = (await closed.inject({ method: 'GET', url: '/wallet', headers: auth(token) })).json().transactions.find((t: { kind: string }) => t.kind === 'shipping_fee_refunded');
    expect(refundRow.detail.itemTitle).toBe(shippedItem.title);
    const pull = (await closed.inject({ method: 'GET', url: `/pulls/${pullId}`, headers: auth(token) })).json();
    expect(pull.status).toBe('vaulted');

    // Ship again, then ops marks it shipped.
    const second = await ship(closed, token, pullId);
    expect(second.statusCode).toBe(200);
    const shipped = await markShipmentShipped(ctx, admin, second.json().shipment.id, 'UPS', '1Z999');
    expect(shipped).toMatchObject({ status: 'shipped', carrier: 'UPS', trackingNumber: '1Z999' });
    const after = (await closed.inject({ method: 'GET', url: '/shipments', headers: auth(token) })).json().shipments;
    expect(after[0]).toMatchObject({ status: 'shipped', trackingNumber: '1Z999' });
  });

  it('a shipment nobody sent tells ops after a day, then daily, until it ships; the player is emailed the tracking', async () => {
    // The watch sees every parcel: other tests' go first.
    for (const s of await handle.db.select({ id: schema.shipments.id }).from(schema.shipments).where(eq(schema.shipments.status, 'requested'))) await cancelShipment(ctx, admin, s.id, 'test');
    const email = `${randomUUID()}@test.local`;
    const token = await signIn(closed, email);
    await completeProfile(closed, token);
    await deposit(closed, token, 5000);
    const pullId = await buy(closed, token, cheapPack);
    const { id, item } = (await ship(closed, token, pullId)).json().shipment;

    const told: { code: string; severity: string; text?: string; data?: unknown }[] = [];
    let emailDown = false;
    const at = (hours: number): CoreContext => ({
      ...ctx,
      now: () => new Date(Date.now() + hours * 3_600_000),
      alerts: { async send(a) { if (emailDown) throw new Error('Resend 500'); told.push(a); } },
    });
    const watch = (hours: number) => watchShipments(at(hours), log);
    expect(await watch(23)).toBe(0);
    // An email that didn't go out is due again at the next check, not in a day.
    emailDown = true;
    await expect(watch(25)).rejects.toThrow('Resend 500');
    emailDown = false;
    expect(await watch(25.1)).toBe(1);
    expect(told).toEqual([expect.objectContaining({ code: 'SHIPMENTS_WAITING', severity: 'warning', data: { shipmentIds: [id] } })]);
    expect(told[0]!.text).toContain(`A shipment has waited over a day: ${item.title}`);
    expect(told[0]!.text).toContain(`${item.title} (1 day)\n  ${id}`);
    await watch(26);
    expect(told).toHaveLength(1);
    await watch(50);
    expect(told).toHaveLength(2);

    // Ops mark it shipped: the player gets the tracking once, and again only if it's corrected.
    await handle.db.insert(schema.users).values({ email: 'admin@rip.local', role: 'admin' }).onConflictDoNothing();
    const sentTo: { to: string; notice: AccountNotice }[] = [];
    let noticeDown = false;
    const out: string[] = [];
    const ops = makeOps({ NODE_ENV: 'production' } as Env, ctx, { out: (...p) => void out.push(p.join(' ')), err: () => {} }, 'admin@rip.local', {
      name: 'test',
      async sendLoginCode() {},
      async sendNotice(to, notice) {
        if (noticeDown) throw new Error('Resend 500');
        sentTo.push({ to, notice });
      },
    });
    await ops['ship:mark']!([id, 'UPS', '1Z999']);
    expect(sentTo).toEqual([{ to: email, notice: { kind: 'shipped', title: item.title, carrier: 'UPS', trackingNumber: '1Z999' } }]);
    expect(noticeEmail(sentTo[0]!.notice)).toEqual({ subject: 'Your item shipped', text: `${item.title} is on its way.\n\nUPS 1Z999\nhttps://www.ups.com/track?tracknum=1Z999` });
    await ops['ship:mark']!([id, 'UPS', '1Z999']);
    expect(sentTo).toHaveLength(1);
    await ops['ship:mark']!([id, 'UPS', '1Z998']);
    expect(sentTo).toHaveLength(2);
    // The email failing doesn't undo the shipment, and ops are told to write themselves.
    noticeDown = true;
    await ops['ship:mark']!([id, 'USPS', '9400']);
    expect(out.at(-1)).toContain(`Tell them yourself: ${email}`);
    expect((await handle.db.select().from(schema.shipments).where(eq(schema.shipments.id, id)))[0]).toMatchObject({ status: 'shipped', trackingNumber: '9400' });

    // Shipped: no more reminders.
    expect(await watch(100)).toBe(0);
    expect(told).toHaveLength(2);
  });

  it('names the field it refuses, and refuses a ZIP of 00000 and a name that is not letters', async () => {
    const token = await signIn(closed);
    const put = (url: string, payload: object) => closed.inject({ method: 'PUT', url, headers: auth(token), payload });
    const base = { line1: '100 E Franklin St', city: 'Chapel Hill', region: 'NC', postalCode: '27514' };
    let res = await put('/me/address', { ...base, city: 'x'.repeat(300) });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.message).toBe('Check the city.');
    res = await put('/me/address', { ...base, postalCode: '00000' });
    expect(res.json().error.message).toBe('Check the ZIP code.');
    res = await put('/me/profile', { legalFirstName: '😀', legalLastName: 'Tester', dateOfBirth: '1990-04-12' });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.message).toBe('Check the first name.');
    // Any alphabet, hyphens, apostrophes and periods are names.
    res = await put('/me/profile', { legalFirstName: 'Zoë-Ann', legalLastName: "O'Brien Jr.", dateOfBirth: '1990-04-12' });
    expect(res.statusCode).toBe(200);
  });

  it('charges $9.99 to ship even a bottle worth over $100: nothing ships free', async () => {
    const token = await signIn(closed);
    await completeProfile(closed, token);
    await deposit(closed, token, 20_999);
    const pullId = await buy(closed, token, dearPack);
    await setAddress(closed, token, 'NC', 'Sam Doe');
    const res = await ship(closed, token, pullId);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ shipment: { feeCents: '999' }, balanceCents: '0' });
  });

  it('refuses when the balance can not cover the fee', async () => {
    const token = await signIn(closed);
    await completeProfile(closed, token);
    await deposit(closed, token, 2600);
    const pullId = await buy(closed, token, cheapPack);
    await setAddress(closed, token, 'NC', 'Lee Doe');
    const res = await ship(closed, token, pullId);
    expect(res.statusCode).toBe(402);
    expect(res.json().error).toMatchObject({ code: 'INSUFFICIENT_FUNDS', details: { priceCents: '999', availableCents: '100' } });
  });
});

describe('Withdrawals', () => {
  it('stay closed while the switch is off', async () => {
    const token = await signIn(closed);
    await completeProfile(closed, token);
    await deposit(closed, token, 2000);
    const wallet = (await closed.inject({ method: 'GET', url: '/wallet', headers: auth(token) })).json();
    expect(wallet).toMatchObject({ withdrawalsEnabled: false, withdrawableCents: '0', unplayedCents: '2000', kycStatus: 'none' });
    const res = await closed.inject({ method: 'POST', url: '/wallet/withdrawals', headers: auth(token, { 'idempotency-key': key() }), payload: { amountCents: '1000' } });
    expect(res.json().error.code).toBe('FEATURE_DISABLED');
    expect((await closed.inject({ method: 'POST', url: '/me/identity/session', headers: auth(token) })).json().error.code).toBe('FEATURE_DISABLED');
  });

  it('need an ID check and a saved bank, only pay out money that has been played, and go out at once', async () => {
    const token = await signIn(open);
    await completeProfile(open, token);
    await deposit(open, token, 5000);
    const withdraw = (cents: string, idem = key()) =>
      open.inject({ method: 'POST', url: '/wallet/withdrawals', headers: auth(token, { 'idempotency-key': idem }), payload: { amountCents: cents } });
    const saveBank = (body: Record<string, string>) => open.inject({ method: 'PUT', url: '/me/payout-account/bank', headers: auth(token), payload: body });
    const BANK = { routingNumber: '021000021', accountNumber: '000123456789', accountType: 'checking' };

    expect((await withdraw('1000')).json().error.code).toBe('KYC_REQUIRED');
    // No bank before the ID check.
    expect((await saveBank(BANK)).json().error.code).toBe('KYC_REQUIRED');
    const id = await open.inject({ method: 'POST', url: '/me/identity/session', headers: auth(token), payload: {} });
    expect(id.json()).toMatchObject({ status: 'verified', verificationUrl: null });
    // The check gets what sign-up collected.
    expect(kycCalls.at(-1)).toMatchObject({ firstName: 'Test', lastName: 'User', dateOfBirth: '1990-04-12', address: { region: 'NC', country: 'US' } });

    // Then the bank, typed in the app and saved at the processor in the legal name.
    const userId: string = (await open.inject({ method: 'GET', url: '/me', headers: auth(token) })).json().user.id;
    expect((await withdraw('1000')).json().error.code).toBe('PAYOUT_ACCOUNT_REQUIRED');
    expect((await open.inject({ method: 'GET', url: '/me/payout-account', headers: auth(token) })).json()).toEqual({ account: null, options: ['bank'], signInFirst: false });
    expect((await saveBank({ ...BANK, routingNumber: '021000022' })).json().error).toMatchObject({ code: 'VALIDATION', details: { field: 'routingNumber' } });
    expect((await saveBank({ ...BANK, accountNumber: '12ab' })).statusCode).toBe(400);
    expect((await saveBank(BANK)).json()).toEqual({ account: { label: 'Test Bank ••6789', kind: 'bank' } });
    expect(banks.get(userId)).toMatchObject({ holder: 'Test User', bank: BANK });
    expect((await open.inject({ method: 'GET', url: '/me/payout-account', headers: auth(token) })).json()).toEqual({ account: { label: 'Test Bank ••6789', kind: 'bank' }, options: ['bank'], signInFirst: false });

    // Deposited money hasn't been played yet.
    let w = (await open.inject({ method: 'GET', url: '/wallet', headers: auth(token) })).json();
    expect(w).toMatchObject({ withdrawalsEnabled: true, balanceCents: '5000', unplayedCents: '5000', withdrawableCents: '0', kycStatus: 'verified', payoutMode: 'whop', payoutAccount: { label: 'Test Bank ••6789' } });
    expect((await withdraw('1000')).json().error.code).toBe('INSUFFICIENT_FUNDS');

    // Playing $25 leaves $25 still to play; selling the pull back makes the sale withdrawable.
    const pullId = await buy(open, token, cheapPack);
    w = (await open.inject({ method: 'GET', url: '/wallet', headers: auth(token) })).json();
    expect(w).toMatchObject({ balanceCents: '2500', unplayedCents: '2500', withdrawableCents: '0' });
    const sold = await open.inject({ method: 'POST', url: `/pulls/${pullId}/sell`, headers: auth(token, { 'idempotency-key': key() }), payload: {} });
    expect(sold.statusCode).toBe(200);
    const soldFor = BigInt(sold.json().soldForCents);
    w = (await open.inject({ method: 'GET', url: '/wallet', headers: auth(token) })).json();
    expect(BigInt(w.withdrawableCents)).toBe(soldFor);

    // The fee comes out of the amount.
    const quote = await open.inject({ method: 'GET', url: '/wallet/withdrawals/quote?amountCents=1000', headers: auth(token) });
    expect(quote.json()).toEqual({ quote: { amountCents: '1000', feeCents: '250', receiveCents: '750' } });

    expect((await withdraw('999')).json().error.code).toBe('VALIDATION');
    expect((await withdraw((soldFor + 1n).toString())).json().error.code).toBe('INSUFFICIENT_FUNDS');

    const idem = key();
    const before = sent.length;
    const ok = await withdraw('1000', idem);
    expect(ok.statusCode).toBe(200);
    // Paid straight away, to the bank saved when it was asked for.
    expect(ok.json().withdrawal).toMatchObject({ status: 'paid', amountCents: '1000', payoutMethod: 'bank' });
    expect(sent.slice(before)).toEqual([ok.json().withdrawal.id]);
    const [row] = await handle.db.select().from(schema.withdrawals).where(eq(schema.withdrawals.id, ok.json().withdrawal.id));
    expect(row).toMatchObject({ payoutMethod: 'whop_bank', payoutAddress: `potk_${userId.slice(0, 8)}`, reference: `wdrl_${ok.json().withdrawal.id.slice(0, 8)}` });
    const replay = await withdraw('1000', idem);
    expect(replay.json().withdrawal.id).toBe(ok.json().withdrawal.id);
    expect(sent).toHaveLength(before + 1);
    expect(BigInt(ok.json().balanceCents)).toBe(2500n + soldFor - 1000n);

    const report = await checkLedgerInvariants(handle.db);
    expect(report).toMatchObject({ totalSum: 0n, unbalancedTransactions: [], cacheMismatches: [], overdrawnUsers: [] });
  });

  it('a payout the processor could not send stays requested until the jobs tick sends it; one it refuses is refunded', async () => {
    const token = await signIn(open);
    await completeProfile(open, token);
    await deposit(open, token, 5000);
    const userId: string = (await open.inject({ method: 'GET', url: '/me', headers: auth(token) })).json().user.id;
    await setKycStatus(ctx, userId, 'verified', 'test');
    await handle.db.update(schema.users).set({ unplayedDepositCents: 0n }).where(eq(schema.users.id, userId));
    await open.inject({ method: 'PUT', url: '/me/payout-account/bank', headers: auth(token), payload: { routingNumber: '011000015', accountNumber: '55554444', accountType: 'savings' } });
    const withdraw = (cents: string) =>
      open.inject({ method: 'POST', url: '/wallet/withdrawals', headers: auth(token, { 'idempotency-key': key() }), payload: { amountCents: cents } });
    const statusOf = async (id: string) => (await handle.db.select().from(schema.withdrawals).where(eq(schema.withdrawals.id, id)))[0]!.status;

    payoutMode.next = 'down';
    const down = (await withdraw('2000')).json().withdrawal;
    expect(down.status).toBe('requested');
    expect(await balance(open, token)).toBe('3000');
    payoutMode.next = 'ok';
    // The outcome of a failed send is unknown (Whop may have taken it), so nobody resends until the
    // send's claim expires (10 minutes); then the tick sends it.
    const soon = { ...ctx, now: () => new Date(Date.now() + 2 * 60_000) };
    expect(await retryWithdrawalPayouts(soon, testPayouts, log)).toBe(0);
    const later = { ...ctx, now: () => new Date(Date.now() + 11 * 60_000) };
    expect(await retryWithdrawalPayouts(later, testPayouts, log)).toBe(1);
    expect(await statusOf(down.id)).toBe('paid');

    payoutMode.next = 'refused';
    const refused = (await withdraw('1000')).json().withdrawal;
    expect(refused.status).toBe('rejected');
    expect(await balance(open, token)).toBe('3000');
    payoutMode.next = 'ok';
    expect(await retryWithdrawalPayouts(later, testPayouts, log)).toBe(0);
  });

  it('a waiting payout is not sent once the player is put on hold (refund, chargeback, ops hold)', async () => {
    const token = await signIn(open);
    await completeProfile(open, token);
    await deposit(open, token, 5000);
    const userId: string = (await open.inject({ method: 'GET', url: '/me', headers: auth(token) })).json().user.id;
    await setKycStatus(ctx, userId, 'verified', 'test');
    await handle.db.update(schema.users).set({ unplayedDepositCents: 0n }).where(eq(schema.users.id, userId));
    await open.inject({ method: 'PUT', url: '/me/payout-account/bank', headers: auth(token), payload: { routingNumber: '011000015', accountNumber: '55554444', accountType: 'savings' } });
    payoutMode.next = 'down';
    const waiting = (await open.inject({ method: 'POST', url: '/wallet/withdrawals', headers: auth(token, { 'idempotency-key': key() }), payload: { amountCents: '2000' } })).json().withdrawal;
    expect(waiting).toMatchObject({ status: 'requested', state: 'processing', updatedAt: waiting.createdAt });
    payoutMode.next = 'ok';
    await holdUser(ctx, { type: 'system', name: 'test' }, userId, 'chargeback');
    // The player sees it held, never why.
    const held = (await open.inject({ method: 'GET', url: '/wallet', headers: auth(token) })).json().withdrawals[0];
    expect(held).toMatchObject({ id: waiting.id, status: 'requested', state: 'held', feeCents: null, receiveCents: null });
    expect(JSON.stringify(held)).not.toContain('chargeback');
    expect(Date.parse(held.updatedAt)).toBeGreaterThanOrEqual(Date.parse(waiting.createdAt));
    // Released: "last update" never goes back.
    await releaseHold(ctx, { type: 'system', name: 'test' }, userId, await openHold(ctx.db, userId));
    const released = (await open.inject({ method: 'GET', url: '/wallet', headers: auth(token) })).json().withdrawals[0];
    expect(released.state).toBe('processing');
    expect(Date.parse(released.updatedAt)).toBeGreaterThanOrEqual(Date.parse(held.updatedAt));
    await holdUser(ctx, { type: 'system', name: 'test' }, userId, 'chargeback');
    const later = { ...ctx, now: () => new Date(Date.now() + 2 * 60_000) };
    const before = sent.length;
    expect(await retryWithdrawalPayouts(later, testPayouts, log)).toBe(0);
    expect(sent.length).toBe(before);
    expect((await handle.db.select().from(schema.withdrawals).where(eq(schema.withdrawals.id, waiting.id)))[0]!.status).toBe('requested');
  });

  it('check routing numbers by their check digit', () => {
    expect(validRoutingNumber('021000021')).toBe(true);
    expect(validRoutingNumber('011000015')).toBe(true);
    expect(validRoutingNumber('021000022')).toBe(false);
    expect(validRoutingNumber('000000000')).toBe(false);
    expect(validRoutingNumber('12345678')).toBe(false);
  });
});

describe('Blocked accounts', () => {
  it('lose their session and can not sign back in', async () => {
    const email = `${randomUUID()}@test.local`;
    const token = await signIn(closed, email);
    await handle.db.update(schema.users).set({ blockedAt: new Date() }).where(eq(schema.users.email, email));
    expect((await closed.inject({ method: 'GET', url: '/me', headers: auth(token) })).statusCode).toBe(401);
    const start = await closed.inject({ method: 'POST', url: '/auth/email/start', payload: { email, password: PASSWORD }, headers: REGION });
    const verify = await closed.inject({ method: 'POST', url: '/auth/email/verify', payload: { email, code: start.json().devCode }, headers: REGION });
    expect(verify.statusCode).toBe(403);
    expect(verify.json().error.code).toBe('ACCOUNT_BLOCKED');
  });
});

describe('No payment processor yet (PAYMENTS_PROVIDER=none)', () => {
  let noProcessor: FastifyInstance;
  beforeAll(async () => {
    noProcessor = await buildApp({
      ctx,
      geo: headerGeoProvider,
      payments: noPayments,
      email: { name: 'test', async sendLoginCode() {} },
      identity: (await testIdentity()).verifier,
      sessionSecret: 'x'.repeat(48),
      exposeDevCodes: true,
      logger: false,
    });
  });
  afterAll(async () => {
    await noProcessor.close();
  });

  it('signs people up, says deposits are closed, and makes no deposit', async () => {
    const token = await signIn(noProcessor);
    const wallet = (await noProcessor.inject({ method: 'GET', url: '/wallet', headers: auth(token) })).json();
    expect(wallet.depositsEnabled).toBe(false);
    const res = await noProcessor.inject({ method: 'POST', url: '/wallet/deposit', headers: auth(token, { 'idempotency-key': key() }), payload: { amountCents: '2500' } });
    expect(res.statusCode).toBeGreaterThanOrEqual(400);
    expect(res.json().error.code).toBe('FEATURE_DISABLED');
    expect(res.json().error.message).toBe('Adding funds is closed.');
    expect((await closed.inject({ method: 'GET', url: '/wallet', headers: auth(token) })).json().depositsEnabled).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// The whole chain on Whop (KYC_PROVIDER=whop, PAYOUTS_PROVIDER=whop), against a fake Whop:
// ID check on Whop's page → webhook → bank → withdrawal → payout.
// ---------------------------------------------------------------------------

describe("Withdrawals with Whop's ID check, end to end", () => {
  const SECRET = 'ws_test_whop_secret';
  const BANK = { routingNumber: '021000021', accountNumber: '000123456789', accountType: 'checking' };
  /** What the fake Whop says about each check, by `idpf_` id. */
  const checks = new Map<string, string>();
  const whopCalls: string[] = [];
  const notices: { to: string; kind: string }[] = [];
  let app: FastifyInstance;
  let nextCheck = 0;
  let nextBank = 0;
  /** Our settled Whop balance. Whop pays out of it only: a payout over it is a 400. */
  let available = '1000.00';
  /** Another payout spends the balance between our reading it and our payout (as the quote is made). */
  let spentBeforePayout = false;
  /** Whop's `instant_payout` capability for our business: inactive until Whop turns it on (as on 2026-12-13). */
  let instantCapability = 'inactive';
  /** Saved methods made under the instant bank method (they take instant payouts only). */
  const instantMethods = new Set<string>();
  /** Whop's payout endpoint is down (a 500): an error nobody planned for. */
  let payoutsDown = false;
  let whop: WhopConfig;
  /** A real payout quote token is this long (634 characters, 2026-12-11): longer than Whop lets an Idempotency-Key be. */
  const quoteToken = () => `qt_${randomBytes(8).toString('hex')}${'k'.repeat(615)}`;
  const quotes = new Set<string>();
  /** What Whop refused, by key: the same key gets the same 4xx again for 24 hours, whatever has changed. */
  const refusedKeys = new Map<string, string>();
  const payoutKeys: string[] = [];
  /** Whop won't show our balance (a 500). */
  let balanceUnreadable = false;
  /** Whop's 400 to the next payouts, whatever is asked. */
  let badAnswer: unknown = null;
  /**
   * Whop's record of every payout it took, as Whop shapes one (wdrl_ ids; status
   * processing, status_detail in_transit, estimated_arrival a few business days on, net after the
   * fee, our withdrawal id echoed in metadata). Created "requested" with no arrival date yet; tests
   * move them along as Whop would.
   */
  type FakePayout = { id: string; status: string; created_at: string; metadata: Record<string, unknown> } & Record<string, unknown>;
  const whopPayoutsById = new Map<string, FakePayout>();
  /** The name each bank is held in at the bank, when it isn't the one Whop is given: Whop can't confirm it. */
  let nameAtBank: string | null = null;
  const unconfirmed = new Set<string>();
  /** Every payout asked for, as Whop got it. */
  const payoutBodies: Record<string, unknown>[] = [];
  /** Runs as Whop saves a bank, before it answers. */
  let onBankSaved: (() => Promise<void>) | null = null;
  /** Runs as Whop accepts a payout, before it answers (a chargeback or an ops hold landing mid-send). */
  let onPayoutAccepted: (() => Promise<void>) | null = null;
  const payoutFor = (withdrawalId: string) => [...whopPayoutsById.values()].find((p) => p.metadata.withdrawal_id === withdrawalId)!;

  const fakeWhop = (async (url: string, init: RequestInit) => {
    const method = init.method ?? 'GET';
    const p = url.replace(/^https:\/\/sandbox-api\.whop\.com\/api\/v1/, '');
    const body = init.body ? JSON.parse(init.body as string) : undefined;
    whopCalls.push(`${method} ${p.split('?')[0]}`);
    if (method === 'POST' && p === '/payouts') payoutBodies.push(body);
    const json = (o: unknown) => new Response(JSON.stringify(o), { status: 200 });
    // As Whop does: a key over 255 bytes is a 400, before anything else is looked at.
    const idem = (init.headers as Record<string, string> | undefined)?.['idempotency-key'];
    if (idem !== undefined && (Buffer.byteLength(idem) < 1 || Buffer.byteLength(idem) > 255)) {
      return new Response(JSON.stringify({ error: { type: 'bad_request', message: 'Idempotency-Key must be 1-255 non-blank bytes' } }), { status: 400 });
    }
    if (method === 'POST' && p === '/accounts') return json({ id: `biz_${body.external_id.slice(-8)}` });
    if (method === 'POST' && p.startsWith('/verifications?account_id=')) {
      const id = `idpf_${++nextCheck}`;
      checks.set(id, 'pending');
      return json({ id, status: 'pending', session_url: `https://in.sumsub.com/websdk/p/${id}` });
    }
    const v = /^\/verifications\/(idpf_\d+)$/.exec(p);
    if (method === 'GET' && v) return json({ id: v[1], status: checks.get(v[1]!) });
    if (method === 'GET' && p.startsWith('/payouts/supported_methods')) {
      const fields = [
        { id: 'fld_routing_number', type: 'routing_number', required: true },
        { id: 'fld_bank_account_number', type: 'bank_account_number', required: true },
        { id: 'fld_account_type', type: 'account_type', required: true, options: ['Checking', 'Savings'] },
      ];
      // As Whop lists them (2026-12-13): the instant bank method is its own entry, instant only.
      const methods = [
        { id: 'podst_ach', name: 'Bank Transfer - Standard', delivery_type: 'bank_deposit', category: null, rail: null, supports_standard_delivery: true, supports_instant_delivery: false, required_fields: fields },
        { id: 'podst_rtp', name: 'Bank Transfer - Instant', delivery_type: 'bank_deposit', category: null, rail: null, supports_standard_delivery: false, supports_instant_delivery: true, required_fields: fields },
      ];
      const one = new URL(`https://x${p}`).searchParams.get('supported_payout_method_id');
      return json({ data: one ? methods.filter((m) => m.id === one) : methods });
    }
    if (method === 'POST' && p === '/payouts/methods') {
      if (body.supported_payout_method_id === 'podst_rtp') {
        const id = `potk_fast${randomBytes(4).toString('hex')}`;
        instantMethods.add(id);
        return json({ id, institution_name: 'JPMorgan Chase', account_reference: '****6789' });
      }
      const id = `potk_chain${nextBank++ || ''}`;
      if (nameAtBank && nameAtBank !== `${body.recipient.first_name} ${body.recipient.last_name}`) unconfirmed.add(id);
      if (onBankSaved) await onBankSaved();
      return json({ id, institution_name: 'JPMorgan Chase', account_reference: '****6789' });
    }
    // Whop's answer to a speed the method (or our business) can't do, as it gave it on 2026-12-13.
    const speedRefused = (b: { speed?: string; payout_method_id?: string }) =>
      (b.speed === 'instant') !== instantMethods.has(String(b.payout_method_id)) || (b.speed === 'instant' && instantCapability !== 'active')
        ? new Response(
            JSON.stringify({ error: { type: 'bad_request', code: 'payout_method_speed_unsupported', message: 'This payout method does not support the requested speed. Choose a supported speed or a different payout method.' } }),
            { status: 400 },
          )
        : null;
    if (method === 'POST' && p === '/payouts/quotes') {
      const refused = speedRefused(body);
      if (refused) return refused;
      if (spentBeforePayout) available = '0.00';
      // Instant: 4% + $2.50 (Whop's listed fee); standard: $2.50 here.
      const fee = body.speed === 'instant' ? Math.round((body.amount * 0.04 + 2.5) * 100) / 100 : 2.5;
      const quote_token = quoteToken();
      quotes.add(quote_token);
      return json({ quote_token, fee: { amount: fee.toFixed(2), currency: 'usd' }, net_amount: { amount: (body.amount - fee).toFixed(2), currency: 'usd' } });
    }
    if (method === 'GET' && p.startsWith('/payouts?')) {
      const after = new URL(`https://x${p}`).searchParams.get('created_after');
      return json({ data: [...whopPayoutsById.values()].filter((po) => !after || po.created_at >= after).reverse(), page_info: { has_next_page: false, end_cursor: null } });
    }
    const po = /^\/payouts\/(wdrl_[A-Za-z0-9]+)$/.exec(p);
    if (method === 'GET' && po) return whopPayoutsById.has(po[1]!) ? json(whopPayoutsById.get(po[1]!)) : new Response(JSON.stringify({ error: { type: 'not_found', message: 'Payout not found' } }), { status: 404 });
    if (method === 'GET' && p === '/accounts/biz_ours') {
      if (balanceUnreadable) return new Response(JSON.stringify({ error: { type: 'internal_server_error', message: 'Something went wrong' } }), { status: 500 });
      return json({
        id: 'biz_ours',
        balances: [{ symbol: 'USD', balance: '31.85', breakdown: { available, pending: '31.85' } }],
        capabilities: { standard_payout: 'active', instant_payout: instantCapability },
      });
    }
    if (method === 'POST' && p === '/payouts') {
      payoutKeys.push(idem!);
      if (refusedKeys.has(idem!)) return new Response(refusedKeys.get(idem!), { status: 400, headers: { 'idempotent-replayed': 'true' } });
    }
    // Whop pays from settled money only. Short of it: a 400 with this code, and a message that says
    // how much is available (docs.whop.com, common payout errors, 2026-12-30; its type and exact words aren't given).
    if (method === 'POST' && p === '/payouts' && Math.round(body.amount * 100) > Math.round(Number(available) * 100)) {
      const refusal = JSON.stringify({ error: { type: 'bad_request', code: 'withdrawal_amount_over_available', message: `The amount is over your available balance of $${available}` } });
      refusedKeys.set(idem!, refusal);
      return new Response(refusal, { status: 400 });
    }
    if (method === 'POST' && p === '/payouts' && badAnswer) return Response.json(badAnswer, { status: 400 });
    if (method === 'POST' && p === '/payouts' && payoutsDown) return new Response(JSON.stringify({ error: { type: 'api_error', message: 'Something went wrong' } }), { status: 500 });
    if (method === 'POST' && p === '/payouts' && speedRefused(body)) return speedRefused(body)!;
    if (method === 'POST' && p === '/payouts' && !quotes.has(body.quote_token)) return new Response(JSON.stringify({ error: { type: 'invalid_request', code: 'invalid_payout_quote', message: 'Invalid payout quote' } }), { status: 400 });
    if (method === 'POST' && p === '/payouts' && bankWarningRefusal(body, unconfirmed)) return bankWarningRefusal(body, unconfirmed)!;
    if (method === 'POST' && p === '/payouts') {
      const created: FakePayout = {
        id: `wdrl_${randomBytes(7).toString('hex')}`,
        status: 'requested',
        status_detail: 'awaiting_provider_acceptance',
        speed: body.speed,
        amount: body.amount,
        fee_amount: 2.5,
        net_amount: Math.round((body.amount - 2.5) * 100) / 100,
        currency: 'usd',
        estimated_arrival: null,
        estimated_arrival_end: null,
        delayed: false,
        trace_code: null,
        failure: null,
        created_at: new Date().toISOString(),
        metadata: body.metadata,
      };
      whopPayoutsById.set(created.id, created);
      // Paid out of the balance.
      available = ((Math.round(Number(available) * 100) - Math.round(body.amount * 100)) / 100).toFixed(2);
      if (onPayoutAccepted) await onPayoutAccepted();
      return json(created);
    }
    return new Response(JSON.stringify({ error: { message: `fake Whop has no ${method} ${p}` } }), { status: 404 });
  }) as unknown as typeof fetch;

  const identityWebhook = (idpf: string) => {
    const body = JSON.stringify({ id: `evt_${randomUUID()}`, type: 'identity_profile.updated', account_id: 'biz_x', data: { id: idpf } });
    return app.inject({ method: 'POST', url: '/webhooks/whop', headers: whopSignedHeaders(body, SECRET), payload: body });
  };
  const userRow = async (token: string) => {
    const id: string = (await app.inject({ method: 'GET', url: '/me', headers: auth(token) })).json().user.id;
    return (await handle.db.select().from(schema.users).where(eq(schema.users.id, id)))[0]!;
  };
  /** A player with money they can withdraw: $25 in, played and sold back. */
  async function playerWithWinnings(): Promise<{ token: string; email: string }> {
    const email = `${randomUUID()}@test.local`;
    const token = await signIn(app, email);
    await completeProfile(app, token);
    await deposit(app, token, 2500);
    const pullId = await buy(app, token, cheapPack);
    expect((await app.inject({ method: 'POST', url: `/pulls/${pullId}/sell`, headers: auth(token, { 'idempotency-key': key() }), payload: {} })).statusCode).toBe(200);
    return { token, email };
  }

  beforeAll(async () => {
    whop = { env: 'sandbox', apiKey: 'whop_test', accountId: 'biz_ours', returnUrls: { app: 'wildcardrips://wallet/return', web: 'https://app.test/wallet/return' }, fetch: fakeWhop };
    app = await buildApp({
      ctx,
      geo: headerGeoProvider,
      payments: fakePayments,
      email: { name: 'test', async sendLoginCode() {}, async sendNotice(to, n) { notices.push({ to, kind: n.kind }); } },
      identity: (await testIdentity()).verifier,
      sessionSecret: 'x'.repeat(48),
      exposeDevCodes: true,
      logger: false,
      withdrawalsEnabled: true,
      whopWebhookSecrets: [SECRET],
      whopAccountId: 'biz_ours',
      payouts: whopPayouts(whop, dbPayoutMethodStore(ctx)),
      kyc: whopKyc(whop, dbWhopKycStore(ctx), { alerts: ctx.alerts }),
    });
  });
  afterAll(async () => {
    await app.close();
  });

  /** A player with winnings, the ID check passed and a bank saved. */
  async function verifiedWithBank(): Promise<{ token: string; bank: { account: { label: string } } }> {
    const { token } = await playerWithWinnings();
    await app.inject({ method: 'POST', url: '/me/identity/session', headers: auth(token), payload: {} });
    const ref = (await userRow(token)).kycReference!;
    checks.set(ref, 'approved');
    await identityWebhook(ref);
    const bank = await app.inject({ method: 'PUT', url: '/me/payout-account/bank', headers: auth(token), payload: BANK });
    expect(bank.statusCode, bank.body).toBe(200);
    return { token, bank: bank.json() };
  }

  it('instant payouts are gone: only the standard bank is saved, and an app asking for instant is refused, never paid', async () => {
    // Even with Whop's instant payouts on for us and its instant bank method listed.
    instantCapability = 'active';
    try {
      const { token, bank } = await verifiedWithBank();
      expect(bank).toEqual({ account: { label: 'JPMorgan Chase ••6789', kind: 'bank' } });
      expect(instantMethods.size).toBe(0);
      const before = await userRow(token);
      expect(before.payoutInstantMethodId).toBeNull();
      expect((await app.inject({ method: 'GET', url: '/wallet', headers: auth(token) })).json()).not.toHaveProperty('instantPayouts');

      // An instant method left from before (2026-12-13/15) is cleared when the bank is saved again.
      await handle.db.update(schema.users).set({ payoutInstantMethodId: 'potk_fastold' }).where(eq(schema.users.id, before.id));
      await app.inject({ method: 'PUT', url: '/me/payout-account/bank', headers: auth(token), payload: BANK });
      expect((await userRow(token)).payoutInstantMethodId).toBeNull();

      await destinationSettled(app, token);
      // An old app asking for instant: refused before anything reaches Whop, and no money moves.
      whopCalls.length = 0;
      const balance = (await app.inject({ method: 'GET', url: '/wallet', headers: auth(token) })).json().balanceCents;
      const quote = await app.inject({ method: 'GET', url: '/wallet/withdrawals/quote?amountCents=2000&speed=instant', headers: auth(token) });
      expect(quote.json().error).toMatchObject({ code: 'VALIDATION', message: 'Instant payouts are off. Choose 1–5 days.' });
      const sent = await app.inject({ method: 'POST', url: '/wallet/withdrawals', headers: auth(token, { 'idempotency-key': key() }), payload: { amountCents: '1000', speed: 'instant' } });
      expect(sent.json().error).toMatchObject({ code: 'VALIDATION', message: 'Instant payouts are off. Choose 1–5 days.' });
      expect(whopCalls).toEqual([]);
      expect((await app.inject({ method: 'GET', url: '/wallet', headers: auth(token) })).json().balanceCents).toBe(balance);

      // Standard, asked for by name or not, goes out at standard speed to the standard method.
      const q = (url: string) => app.inject({ method: 'GET', url, headers: auth(token) }).then((r) => r.json().quote);
      expect(await q('/wallet/withdrawals/quote?amountCents=2000&speed=standard')).toEqual({ amountCents: '2000', feeCents: '250', receiveCents: '1750' });
      const ok = await app.inject({ method: 'POST', url: '/wallet/withdrawals', headers: auth(token, { 'idempotency-key': key() }), payload: { amountCents: '1000', speed: 'standard' } });
      expect(ok.statusCode, ok.body).toBe(200);
      expect(ok.json().withdrawal).toMatchObject({ status: 'paid', speed: 'standard' });
      expect(payoutFor(ok.json().withdrawal.id)).toMatchObject({ speed: 'standard' });
      const [row] = await handle.db.select().from(schema.withdrawals).where(eq(schema.withdrawals.id, ok.json().withdrawal.id));
      expect(row).toMatchObject({ payoutSpeed: 'standard', payoutAddress: expect.stringMatching(/^potk_chain/) });
    } finally {
      instantCapability = 'inactive';
    }
    expect(await checkLedgerInvariants(handle.db)).toMatchObject({ totalSum: 0n, unbalancedTransactions: [], cacheMismatches: [], overdrawnUsers: [] });
  });

  it('checks the ID on Whop, unlocks by webhook, then pays out to the bank', async () => {
    const { token, email } = await playerWithWinnings();
    const withdraw = (cents: string) =>
      app.inject({ method: 'POST', url: '/wallet/withdrawals', headers: auth(token, { 'idempotency-key': key() }), payload: { amountCents: cents } });
    expect((await withdraw('1000')).json().error.code).toBe('KYC_REQUIRED');

    // Tapping Withdraw: a sub-account and a check at Whop, and Whop's page to finish it on.
    const session = (await app.inject({ method: 'POST', url: '/me/identity/session', headers: auth(token), payload: {} })).json();
    expect(session).toEqual({ status: 'pending', verificationUrl: expect.stringMatching(/^https:\/\/in\.sumsub\.com\/websdk\/p\/idpf_\d+$/) });
    const before = await userRow(token);
    expect(before).toMatchObject({ kycStatus: 'pending', whopAccountId: expect.stringMatching(/^biz_/), kycReference: expect.stringMatching(/^idpf_/) });
    let wallet = (await app.inject({ method: 'GET', url: '/wallet', headers: auth(token) })).json();
    expect(wallet).toMatchObject({ kycStatus: 'pending', kycMode: 'whop', payoutAccount: null });

    // A forged webhook changes nothing; Whop's signed one records the result and emails the player.
    checks.set(before.kycReference!, 'approved');
    const forgedBody = JSON.stringify({ id: 'evt_forged', type: 'identity_profile.updated', data: { id: before.kycReference } });
    expect((await app.inject({ method: 'POST', url: '/webhooks/whop', headers: whopSignedHeaders(forgedBody, 'ws_not_whop'), payload: forgedBody })).statusCode).toBe(401);
    expect((await userRow(token)).kycStatus).toBe('pending');
    expect((await identityWebhook(before.kycReference!)).statusCode).toBe(200);
    expect((await userRow(token)).kycStatus).toBe('verified');
    expect(notices.filter((n) => n.to === email)).toEqual([{ to: email, kind: 'address_changed' }, { to: email, kind: 'identity_verified' }]);
    // Whop delivers again: nothing more happens.
    expect((await identityWebhook(before.kycReference!)).statusCode).toBe(200);
    expect(notices.filter((n) => n.to === email)).toHaveLength(2);

    // Then the bank, saved at Whop as a recipient payout method, and the withdrawal goes out at once.
    expect((await withdraw('1000')).json().error.code).toBe('PAYOUT_ACCOUNT_REQUIRED');
    const bank = await app.inject({ method: 'PUT', url: '/me/payout-account/bank', headers: auth(token), payload: BANK });
    expect(bank.json()).toEqual({ account: { label: 'JPMorgan Chase ••6789', kind: 'bank' } });
    // The first bank is emailed too (someone in the account adding a bank is news); it can be used at once.
    expect(notices.filter((n) => n.to === email).map((n) => n.kind)).toEqual(['address_changed', 'identity_verified', 'payout_destination_changed']);
    const quote = await app.inject({ method: 'GET', url: '/wallet/withdrawals/quote?amountCents=1000', headers: auth(token) });
    expect(quote.json()).toEqual({ quote: { amountCents: '1000', feeCents: '250', receiveCents: '750' } });
    whopCalls.length = 0;
    const ok = await withdraw('1000');
    expect(ok.statusCode, ok.body).toBe(200);
    expect(ok.json().withdrawal).toMatchObject({ status: 'paid', amountCents: '1000' });
    expect(whopCalls).toEqual(['GET /payouts', 'GET /accounts/biz_ours', 'POST /payouts/quotes', 'POST /payouts']);
    const [row] = await handle.db.select().from(schema.withdrawals).where(eq(schema.withdrawals.id, ok.json().withdrawal.id));
    expect(row).toMatchObject({ status: 'paid', payoutMethod: 'whop_bank', payoutAddress: expect.stringMatching(/^potk_chain\d*$/), reference: expect.stringMatching(/^wdrl_/), payoutStatus: 'requested (awaiting_provider_acceptance)' });
    wallet = (await app.inject({ method: 'GET', url: '/wallet', headers: auth(token) })).json();
    // Sent is not "in the bank": on its way, no day yet (Whop gives one minutes later).
    expect(wallet.withdrawals[0]).toMatchObject({ status: 'paid', amountCents: '1000', expectedAt: null, arrivedAt: null });
    expect(await checkLedgerInvariants(handle.db)).toMatchObject({ totalSum: 0n, unbalancedTransactions: [], cacheMismatches: [], overdrawnUsers: [] });
  });

  describe('a typed-in bank that can\'t confirm the player\'s name', () => {
    const told: { code: string; data?: Record<string, unknown> }[] = [];
    const send = ctx.alerts.send;
    const out: string[] = [];
    let ops: ReturnType<typeof makeOps>;
    beforeEach(async () => {
      nameAtBank = 'Tess User';
      told.length = 0;
      out.length = 0;
      payoutBodies.length = 0;
      ctx.alerts.send = (a) => void told.push(a);
      whop.onError = whopErrorAlerts(ctx.alerts);
      const operator = `${randomUUID()}@rip.local`;
      await handle.db.insert(schema.users).values({ email: operator, role: 'admin' });
      ops = makeOps({ NODE_ENV: 'test' } as Env, ctx, { out: (...p) => void out.push(p.join(' ')), err: () => {} }, operator);
      await ops['flag:set']!([BANK_NAME_CHECK_FLAG, '*', 'on']);
    });
    afterEach(async () => {
      nameAtBank = null;
      onBankSaved = null;
      ctx.alerts.send = send;
      whop.onError = undefined;
      await handle.db.delete(schema.featureFlags).where(eq(schema.featureFlags.flag, BANK_NAME_CHECK_FLAG));
    });
    /** As the website asks: it can show the question. `asksName: undefined` is the iPhone app or an older page. */
    const withdraw = (token: string, over: object = {}, k = key()) =>
      app.inject({ method: 'POST', url: '/wallet/withdrawals', headers: auth(token, { 'idempotency-key': k }), payload: { amountCents: '1000', asksName: true, ...over } });
    const balance = async (token: string) => (await app.inject({ method: 'GET', url: '/wallet', headers: auth(token) })).json().balanceCents as string;
    const row = async (id: string) => (await handle.db.select().from(schema.withdrawals).where(eq(schema.withdrawals.id, id)))[0]!;
    const saveBank = (token: string) => app.inject({ method: 'PUT', url: '/me/payout-account/bank', headers: auth(token), payload: BANK });
    const bankOf = async (token: string) => (await app.inject({ method: 'GET', url: '/me/payout-account', headers: auth(token) })).json().account;
    /** A second win: a pull can sell for as little as $13.50. */
    async function richer(token: string) {
      await deposit(app, token, 2500);
      const pullId = await buy(app, token, cheapPack);
      expect((await app.inject({ method: 'POST', url: `/pulls/${pullId}/sell`, headers: auth(token, { 'idempotency-key': key() }), payload: {} })).statusCode).toBe(200);
    }
    /** Refused, refunded, and ops told twice (Whop's refusal, and the withdrawal). */
    async function refused(token: string, over: object = {}) {
      const before = await balance(token);
      const res = await withdraw(token, over);
      expect(res.statusCode, res.body).toBe(200);
      expect(res.json()).toMatchObject({ withdrawal: { status: 'rejected', state: 'declined', nameUnconfirmed: true }, balanceCents: before });
      expect(payoutBodies.at(-1)!.acknowledge_bank_warning).toBe(false);
      expect(payoutFor(res.json().withdrawal.id)).toBeUndefined();
      expect(told.find((a) => a.code === 'WHOP_REFUSED')?.data).toMatchObject({ path: '/payouts', code: 'bank_warning_not_acknowledged' });
      expect(told.filter((a) => a.code === 'WITHDRAWAL_PAYOUT_REFUSED').map((a) => a.data?.withdrawalId)).toContain(res.json().withdrawal.id);
      return res.json().withdrawal.id as string;
    }
    /** The dry run now; the correction itself when called. */
    async function correction(email: string) {
      await ops['user:legal-name']!([email, 'Tess', 'User', '--dry-run']);
      const code = / ([0-9a-f]{8}) --checked/.exec(out.at(-1)!)![1]!;
      return () => ops['user:legal-name']!([email, 'Tess', 'User', code, '--checked', 'same as the ID']);
    }
    const correctName = async (email: string) => (await correction(email))();
    /** Until `n` queries in this database wait for a lock. */
    async function waitingForLock(n: number) {
      await expect
        .poll(async () => Number((await handle.db.execute<{ n: string }>(sql`SELECT count(*) AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`))[0]!.n), { timeout: 10_000, interval: 20 })
        .toBe(n);
    }
    /** Holds `lock` in a transaction of its own (what runs meanwhile isn't part of it). Returns how to let go. */
    async function holding(lock: (tx: Tx) => Promise<unknown>) {
      let letGo!: () => void;
      let locked!: () => void;
      const until = new Promise<void>((r) => (letGo = r));
      const ready = new Promise<void>((r) => (locked = r));
      const held = inTransaction(handle.db, async (tx) => {
        await lock(tx);
        locked();
        await until;
      });
      await Promise.race([ready, held]);
      return async () => {
        letGo();
        await held;
      };
    }
    /** Starts `second` once `first` waits for the player's row, then lets them go, in that order. No deadlock: a transaction is retried after one. */
    async function queuedOnUser(userId: string, first: () => Promise<unknown>, second: () => Promise<unknown>) {
      const { retries } = handle.runtime.peekStats();
      const release = await holding((tx) => tx.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.id, userId)).for('update'));
      const going = [Promise.allSettled([first()])];
      try {
        await waitingForLock(1);
        going.push(Promise.allSettled([second()]));
        await waitingForLock(2);
      } finally {
        await release();
      }
      const done = (await Promise.all(going)).flat();
      expect(handle.runtime.peekStats().retries).toBe(retries);
      return done;
    }

    it('off (the default): asked as before, without the field, even one already answered or waiting', async () => {
      const { token } = await verifiedWithBank();
      await richer(token);
      const id = await refused(token);
      const had = available;
      available = '0.00';
      try {
        const waiting = (await withdraw(token, { confirmsName: id })).json().withdrawal;
        expect(waiting).toMatchObject({ status: 'requested', waitingFor: 'funds' });
        await ops['flag:set']!([BANK_NAME_CHECK_FLAG, '*', 'clear']);
        expect(out.at(-1)).toContain('without the name check');
        available = '1000.00';
        await retryWithdrawalPayouts({ ...ctx, now: () => new Date(Date.now() + 5 * 60_000) }, whopPayouts(whop, dbPayoutMethodStore(ctx)), app.log);
        expect((await row(waiting.id)).status).toBe('paid');
        expect(payoutBodies.at(-1)).not.toHaveProperty('acknowledge_bank_warning');
        const ok = await withdraw(token);
        expect(ok.json().withdrawal.status).toBe('paid');
        expect(Object.keys(payoutBodies.at(-1)!).sort()).toEqual(['account_id', 'amount', 'currency', 'metadata', 'notes', 'payout_method_id', 'quote_token', 'speed']);
      } finally {
        available = had;
      }
    });

    it('is one switch for every payout', async () => {
      await expect(ops['flag:set']!([BANK_NAME_CHECK_FLAG, 'US', 'on'])).rejects.toThrow('for every payout at once');
    });

    it('a page or app that can\'t ask is paid without the check', async () => {
      const { token } = await verifiedWithBank();
      expect((await withdraw(token, { asksName: undefined })).json().withdrawal).toMatchObject({ status: 'paid', nameUnconfirmed: false });
      expect(payoutBodies.at(-1)).not.toHaveProperty('acknowledge_bank_warning');
    });

    it('under the corrected name: the bank is saved again, waits 48 hours, and goes with nothing confirmed', async () => {
      const { token } = await verifiedWithBank();
      await refused(token);
      const { email, payoutChangedAt } = await userRow(token);
      expect(payoutChangedAt).toBeNull();
      await correctName(email);
      expect(out.join('\n')).toContain('was saved under the old name, so it is removed');
      // The old one is no destination any more.
      expect(await bankOf(token)).toBeNull();
      expect((await withdraw(token)).json().error.code).toBe('PAYOUT_ACCOUNT_REQUIRED');
      expect((await saveBank(token)).statusCode).toBe(200);
      // It replaces one, so it waits.
      expect((await withdraw(token)).json().error).toMatchObject({ code: 'INVALID_STATE', details: { readyAt: expect.any(String) } });
      await destinationSettled(app, token);
      const ok = await withdraw(token);
      expect(ok.json().withdrawal).toMatchObject({ status: 'paid', nameUnconfirmed: false });
      expect((await row(ok.json().withdrawal.id)).payoutNameCheck).toBe('ask');
    });

    it('a correction and a withdrawal at once: correction first, nothing goes to the old bank', async () => {
      const { token } = await verifiedWithBank();
      const { id, email } = await userRow(token);
      const before = await balance(token);
      const correct = await correction(email);
      const [corrected, asked] = await queuedOnUser(id, correct, async () => (await withdraw(token)).json());
      expect(corrected!.status).toBe('fulfilled');
      expect(asked).toMatchObject({ status: 'fulfilled', value: { error: { code: 'PAYOUT_ACCOUNT_REQUIRED' } } });
      expect(payoutBodies).toHaveLength(0);
      expect(await handle.db.select().from(schema.withdrawals).where(eq(schema.withdrawals.userId, id))).toHaveLength(0);
      expect(await balance(token)).toBe(before);
    });

    it('a correction and a withdrawal at once: withdrawal first, the correction is refused', async () => {
      const { token } = await verifiedWithBank();
      const { id, email } = await userRow(token);
      const correct = await correction(email);
      const had = available;
      available = '0.00';
      try {
        const [asked, corrected] = await queuedOnUser(id, async () => (await withdraw(token)).json(), correct);
        expect(asked).toMatchObject({ status: 'fulfilled', value: { withdrawal: { status: 'requested' } } });
        expect(corrected).toMatchObject({ status: 'rejected', reason: { message: expect.stringContaining('is waiting to go to the bank saved under the old name') } });
        expect(await userRow(token)).toMatchObject({ legalFirstName: 'Test' });
      } finally {
        available = had;
      }
    });

    it.each(['typed in', 'linked'])('a bank replaced (%s) after the withdrawal read it isn\'t paid', async (how) => {
      const { token } = await verifiedWithBank();
      const { id } = await userRow(token);
      const release = await holding((tx) => lockUserCash(tx, id));
      const asked = Promise.allSettled([withdraw(token).then((r) => r.json())]);
      try {
        await waitingForLock(1);
        if (how === 'typed in') expect((await saveBank(token)).statusCode).toBe(200);
        else await dbPayoutMethodStore(ctx).setOwn(id, { token: `potk_own${id.slice(0, 8)}`, label: 'Other Bank', kind: 'bank' });
      } finally {
        await release();
      }
      expect((await asked)[0]).toMatchObject({ status: 'fulfilled', value: { error: { code: 'INVALID_STATE', message: 'Your bank changed. Check it and try again.', details: { bankChanged: true } } } });
      expect(payoutBodies).toHaveLength(0);
    });

    /** Asked again with the same key: the same withdrawal, nothing sent, nothing more taken. */
    async function repeats(token: string, k: string, id: string, status: string, over: object = {}) {
      const [calls, before] = [whopCalls.length, await balance(token)];
      const again = await withdraw(token, over, k);
      expect(again.statusCode, again.body).toBe(200);
      expect(again.json()).toMatchObject({ withdrawal: { id, status }, balanceCents: before });
      expect(whopCalls.slice(calls)).toEqual([]);
      expect(await handle.db.select().from(schema.withdrawals).where(eq(schema.withdrawals.idempotencyKey, k))).toHaveLength(1);
    }

    it.each(['replaced', 'linked', 'corrected'])('the answer was lost and the bank was %s: a repeat gets the withdrawal it made', async (how) => {
      const { token } = await verifiedWithBank();
      await richer(token);
      nameAtBank = null;
      const { id: userId, email } = await userRow(token);
      const k = key();
      const first = (await withdraw(token, { asksName: undefined }, k)).json().withdrawal;
      expect(first.status).toBe('paid');
      if (how === 'replaced') expect((await saveBank(token)).statusCode).toBe(200);
      else if (how === 'linked') await dbPayoutMethodStore(ctx).setOwn(userId, { token: `potk_own${userId.slice(0, 8)}`, label: 'Other Bank', kind: 'bank' });
      else await correctName(email);
      await repeats(token, k, first.id, 'paid');
      // It may have moved on: as it is now.
      await handle.db.update(schema.withdrawals).set({ status: 'returned' }).where(eq(schema.withdrawals.id, first.id));
      await repeats(token, k, first.id, 'returned');
      // A new one is still refused, and so is this key for something else.
      expect((await withdraw(token)).json().error.code).toBe(how === 'corrected' ? 'PAYOUT_ACCOUNT_REQUIRED' : 'INVALID_STATE');
      expect((await withdraw(token, { amountCents: '1001' }, k)).json().error.code).toBe('IDEMPOTENCY_CONFLICT');
      expect((await withdraw(token, { speed: 'instant' }, k)).json().error.code).toBe('VALIDATION');
      // Someone else with the same key: their own request, and nothing of this one.
      const other = await verifiedWithBank();
      const theirs = await withdraw(other.token, {}, k);
      expect(theirs.json().withdrawal).toMatchObject({ status: 'paid' });
      expect(theirs.json().withdrawal.id).not.toBe(first.id);
    });

    it('a repeat gets it whatever else changed: a hold, the ID, the profile, the balance, the switch, too many tries', async () => {
      const { token } = await verifiedWithBank();
      const { id: userId } = await userRow(token);
      const users = schema.users;
      const k = key();
      const all = { amountCents: await balance(token) };
      const first = (await withdraw(token, { asksName: undefined, ...all }, k)).json().withdrawal;
      expect(first.status).toBe('paid');
      expect((await withdraw(token)).json().error.code).toBe('INSUFFICIENT_FUNDS');
      await repeats(token, k, first.id, 'paid', all);

      await ops['flag:set']!(['withdrawals', '*', 'off']);
      try {
        expect((await withdraw(token)).json().error.code).toBe('FEATURE_DISABLED');
        await repeats(token, k, first.id, 'paid', all);
      } finally {
        await ops['flag:set']!(['withdrawals', '*', 'clear']);
      }
      const { homeRegion, onboardedAt } = await userRow(token);
      await handle.db.update(users).set({ onboardedAt: null, homeRegion: null }).where(eq(users.id, userId));
      await repeats(token, k, first.id, 'paid', all);
      await handle.db.update(users).set({ onboardedAt, homeRegion, kycStatus: 'rejected' }).where(eq(users.id, userId));
      expect((await withdraw(token)).json().error.code).toBe('KYC_REQUIRED');
      await repeats(token, k, first.id, 'paid', all);
      await handle.db.update(users).set({ kycStatus: 'verified' }).where(eq(users.id, userId));
      await holdUser(ctx, { type: 'system', name: 'test' }, userId, 'test');
      expect((await withdraw(token)).json().error.code).toBe('PAYMENTS_HOLD');
      await repeats(token, k, first.id, 'paid', all);
      let limited = '';
      for (let i = 0; i < 31 && limited !== 'RATE_LIMITED'; i++) limited = (await withdraw(token)).json().error.code;
      expect(limited).toBe('RATE_LIMITED');
      await repeats(token, k, first.id, 'paid', all);
    });

    it('a repeat of one still waiting sends nothing: the jobs tick does', async () => {
      const { token } = await verifiedWithBank();
      const had = available;
      available = '0.00';
      try {
        const k = key();
        const first = (await withdraw(token, { asksName: undefined }, k)).json().withdrawal;
        expect(first.status).toBe('requested');
        available = '1000.00';
        await repeats(token, k, first.id, 'requested');
        await retryWithdrawalPayouts({ ...ctx, now: () => new Date(Date.now() + 5 * 60_000) }, whopPayouts(whop, dbPayoutMethodStore(ctx)), app.log);
        await repeats(token, k, first.id, 'paid');
      } finally {
        available = had;
      }
    });

    it('a repeat refused while the first is still being made waits for it: one withdrawal, never a refusal', async () => {
      const { token } = await verifiedWithBank();
      const { id: userId } = await userRow(token);
      const k = key();
      const release = await holding((tx) => lockUserCash(tx, userId));
      const asked = [Promise.allSettled([withdraw(token, { asksName: undefined }, k)])];
      try {
        await waitingForLock(1);
        // Past its own checks, not saved yet. Now a new request would have to wait 48 hours.
        await handle.db.update(schema.users).set({ payoutChangedAt: new Date() }).where(eq(schema.users.id, userId));
        asked.push(Promise.allSettled([withdraw(token, { asksName: undefined }, k)]));
        await waitingForLock(2);
      } finally {
        await release();
      }
      const [first, again] = (await Promise.all(asked)).flat().map((r) => (r.status === 'fulfilled' ? r.value.json() : r.reason));
      expect(first.withdrawal.status).toBe('paid');
      expect(again.withdrawal?.id).toBe(first.withdrawal.id);
      expect(await handle.db.select().from(schema.withdrawals).where(eq(schema.withdrawals.userId, userId))).toHaveLength(1);
      expect(payoutBodies).toHaveLength(1);
      // The other way round: the first is refused too, so nothing was made and the refusal stands.
      expect((await withdraw(token)).json().error.code).toBe('INVALID_STATE');
    });

    it('a bank being saved under the old name as it is corrected isn\'t kept', async () => {
      const { token } = await verifiedWithBank();
      const { email } = await userRow(token);
      onBankSaved = () => correctName(email);
      expect((await saveBank(token)).json().error.code).toBe('INVALID_STATE');
      onBankSaved = null;
      expect(await bankOf(token)).toBeNull();
      expect((await saveBank(token)).statusCode).toBe(200);
      expect((await userRow(token)).payoutChangedAt).not.toBeNull();
    });

    it('a name isn\'t corrected while a withdrawal waits to go to the bank under the old one', async () => {
      const { token } = await verifiedWithBank();
      const had = available;
      available = '0.00';
      try {
        expect((await withdraw(token)).json().withdrawal.status).toBe('requested');
      } finally {
        available = had;
      }
      const { email } = await userRow(token);
      await expect(correctName(email)).rejects.toThrow('is waiting to go to the bank saved under the old name');
      expect(await userRow(token)).toMatchObject({ legalFirstName: 'Test' });
      expect(await bankOf(token)).not.toBeNull();
    });

    it('confirmed by the player it goes once, however often they tap, and the next one asks again', async () => {
      const { token } = await verifiedWithBank();
      await richer(token);
      const confirmsName = await refused(token);
      const before = BigInt(await balance(token));
      const k = key();
      const taps = await Promise.all([withdraw(token, { confirmsName }, k), withdraw(token, { confirmsName }, k)]);
      expect(taps.map((t) => t.statusCode)).toEqual([200, 200]);
      const id = taps[0]!.json().withdrawal.id;
      expect(taps[1]!.json().withdrawal.id).toBe(id);
      expect([...whopPayoutsById.values()].filter((p) => p.metadata.withdrawal_id === id)).toHaveLength(1);
      expect(payoutBodies.at(-1)!.acknowledge_bank_warning).toBe(true);
      expect(await row(id)).toMatchObject({ status: 'paid', payoutNameCheck: 'confirmed' });
      expect(await row(confirmsName)).toMatchObject({ status: 'rejected', payoutNameCheck: 'answered' });
      expect(BigInt(await balance(token))).toBe(before - 1000n);
      // A retry from a page that forgot the answer gets the same withdrawal, never another.
      expect((await withdraw(token, {}, k)).json().withdrawal).toMatchObject({ id, status: 'paid' });
      // One answer, one withdrawal.
      await refused(token, { confirmsName });
      // And a refused one's key can't be confirmed after the fact: its answer stands.
      const old = key();
      const again = (await withdraw(token, {}, old)).json().withdrawal;
      expect(again.status).toBe('rejected');
      expect((await withdraw(token, { confirmsName: again.id }, old)).json().withdrawal).toMatchObject({ id: again.id, status: 'rejected' });
      expect(await checkLedgerInvariants(handle.db)).toMatchObject({ totalSum: 0n, unbalancedTransactions: [], cacheMismatches: [], overdrawnUsers: [] });
    });

    it('two withdrawals at once can\'t both use one answer', async () => {
      const { token } = await verifiedWithBank();
      await richer(token);
      const confirmsName = await refused(token);
      const both = await Promise.all([withdraw(token, { confirmsName }), withdraw(token, { confirmsName })]);
      expect(both.map((r) => r.json().withdrawal.status).sort()).toEqual(['paid', 'rejected']);
    });

    it('an answer counts only for their own refused withdrawal, its bank and its amount', async () => {
      const { token } = await verifiedWithBank();
      await richer(token);
      const other = await verifiedWithBank();
      const theirs = await refused(other.token);
      const mine = await refused(token);
      await refused(token, { confirmsName: randomUUID() });
      // Theirs, even for the very same bank.
      await handle.db.update(schema.withdrawals).set({ payoutAddress: (await row(mine)).payoutAddress }).where(eq(schema.withdrawals.id, theirs));
      await refused(token, { confirmsName: theirs });
      await refused(token, { confirmsName: mine, amountCents: '1001' });
      // One that was paid was never asked about.
      const paid = (await withdraw(other.token, { asksName: undefined })).json().withdrawal;
      expect(paid.status).toBe('paid');
      await richer(other.token);
      await refused(other.token, { confirmsName: paid.id });
      // Another bank since.
      expect((await saveBank(token)).statusCode).toBe(200);
      await destinationSettled(app, token);
      await refused(token, { confirmsName: mine });
      // None of those used up an answer.
      expect((await row(mine)).payoutNameCheck).toBe('unconfirmed');
      expect((await row(theirs)).payoutNameCheck).toBe('unconfirmed');
    });

    it('a confirmation outlives a wait for funds', async () => {
      const { token } = await verifiedWithBank();
      const confirmsName = await refused(token);
      const had = available;
      available = '0.00';
      try {
        const res = await withdraw(token, { confirmsName });
        expect(res.json().withdrawal).toMatchObject({ status: 'requested', waitingFor: 'funds' });
        available = '1000.00';
        await retryWithdrawalPayouts({ ...ctx, now: () => new Date(Date.now() + 5 * 60_000) }, whopPayouts(whop, dbPayoutMethodStore(ctx)), app.log);
        expect(await row(res.json().withdrawal.id)).toMatchObject({ status: 'paid', payoutNameCheck: 'confirmed' });
        expect(payoutBodies.at(-1)!.acknowledge_bank_warning).toBe(true);
      } finally {
        available = had;
      }
    });
  });

  it('sees the result on return even before the webhook, and a rejection stands', async () => {
    const a = await playerWithWinnings();
    await app.inject({ method: 'POST', url: '/me/identity/session', headers: auth(a.token), payload: {} });
    const ref = (await userRow(a.token)).kycReference!;
    checks.set(ref, 'approved');
    // Back from Whop's page: the wallet reads the check (no webhook yet), without an identity email.
    const wallet = (await app.inject({ method: 'GET', url: '/wallet', headers: auth(a.token) })).json();
    expect(wallet.kycStatus).toBe('verified');
    expect(notices.filter((n) => n.to === a.email)).toEqual([{ to: a.email, kind: 'address_changed' }]);

    const b = await playerWithWinnings();
    await app.inject({ method: 'POST', url: '/me/identity/session', headers: auth(b.token), payload: {} });
    const refB = (await userRow(b.token)).kycReference!;
    checks.set(refB, 'rejected');
    expect((await identityWebhook(refB)).statusCode).toBe(200);
    expect((await userRow(b.token)).kycStatus).toBe('rejected');
    expect(notices.filter((n) => n.to === b.email)).toEqual([{ to: b.email, kind: 'address_changed' }, { to: b.email, kind: 'identity_rejected' }]);
    // Asking again doesn't reopen it, and money stays put.
    expect((await app.inject({ method: 'POST', url: '/me/identity/session', headers: auth(b.token), payload: {} })).json()).toEqual({ status: 'rejected', verificationUrl: null });
    const w = await app.inject({ method: 'POST', url: '/wallet/withdrawals', headers: auth(b.token, { 'idempotency-key': key() }), payload: { amountCents: '1000' } });
    expect(w.json().error.code).toBe('KYC_REQUIRED');
  });

  it("keeps a withdrawal in progress while Whop's balance settles, then pays it", async () => {
    const { token, email } = await playerWithWinnings();
    await app.inject({ method: 'POST', url: '/me/identity/session', headers: auth(token), payload: {} });
    const ref = (await userRow(token)).kycReference!;
    checks.set(ref, 'approved');
    await identityWebhook(ref);
    await app.inject({ method: 'PUT', url: '/me/payout-account/bank', headers: auth(token), payload: BANK });
    // Changing it is news: the player is told where withdrawals go now.
    await app.inject({ method: 'PUT', url: '/me/payout-account/bank', headers: auth(token), payload: BANK });
    await destinationSettled(app, token);
    expect(notices.filter((n) => n.to === email).map((n) => n.kind)).toEqual(['address_changed', 'identity_verified', 'payout_destination_changed', 'payout_destination_changed']);
    const withdraw = (cents: string) =>
      app.inject({ method: 'POST', url: '/wallet/withdrawals', headers: auth(token, { 'idempotency-key': key() }), payload: { amountCents: cents } });
    const statusOf = async (id: string) => (await handle.db.select().from(schema.withdrawals).where(eq(schema.withdrawals.id, id)))[0]!.status;
    const alerts: string[] = [];
    const said: string[] = [];
    const later = (minutes: number) => ({ ...ctx, alerts: { send: (a: { code: string; message: string }) => void (alerts.push(a.code), said.push(a.message)) }, now: () => new Date(Date.now() + minutes * 60_000) });
    const payouts = whopPayouts(whop, dbPayoutMethodStore(ctx));
    const quiet = { info() {}, error() {}, warn() {} } as never;

    // Nothing settled yet: in progress, no payout asked of Whop, not refused. The player is told
    // why it waits; ops are told once, not on every try.
    available = '0.0';
    whopCalls.length = 0;
    const res = await withdraw('1000');
    expect(res.statusCode, res.body).toBe(200);
    const first = res.json().withdrawal;
    expect(first).toMatchObject({ status: 'requested', waitingFor: 'funds', state: 'waiting', feeCents: null, receiveCents: null });
    expect(whopCalls).not.toContain('POST /payouts');

    // Settled enough by our reading, but another payout spends it before ours: Whop's 400
    // is a wait, told by its code, never by its words. Still in progress, not refused.
    available = '1000.00';
    spentBeforePayout = true;
    expect(await retryWithdrawalPayouts(later(2), payouts, quiet)).toBe(0);
    expect(whopCalls.filter((c) => c === 'POST /payouts')).toHaveLength(1);
    expect(await statusOf(first.id)).toBe('requested');
    expect((await app.inject({ method: 'GET', url: '/wallet', headers: auth(token) })).json().withdrawals.find((w: { id: string }) => w.id === first.id)).toMatchObject({ waitingFor: 'funds' });
    // A few minutes of waiting says nothing. Half an hour unpaid: ops hear once, with why (not again
    // on the next ticks), and again six hours on while it still hasn't gone out.
    await retryWithdrawalPayouts(later(20), payouts, quiet);
    expect(alerts).toEqual([]);
    await retryWithdrawalPayouts(later(31), payouts, quiet);
    await retryWithdrawalPayouts(later(36), payouts, quiet);
    await retryWithdrawalPayouts(later(5 * 60), payouts, quiet);
    expect(alerts).toEqual(['WITHDRAWALS_NOT_PAID']);
    expect(said[0]).toContain(first.id);
    expect(said[0]).toContain('$10.00');
    expect(said[0]).toMatch(/waiting on whop/i);
    await retryWithdrawalPayouts(later(6 * 60 + 40), payouts, quiet);
    await retryWithdrawalPayouts(later(6 * 60 + 45), payouts, quiet);
    expect(alerts).toEqual(['WITHDRAWALS_NOT_PAID', 'WITHDRAWALS_NOT_PAID']);

    // The money settles: the next tick pays it.
    spentBeforePayout = false;
    available = '1000.00';
    expect(await retryWithdrawalPayouts(later(25 * 60 + 10), payouts, quiet)).toBe(1);
    expect(await statusOf(first.id)).toBe('paid');
    expect((await app.inject({ method: 'GET', url: '/wallet', headers: auth(token) })).json().withdrawals.find((w: { id: string }) => w.id === first.id)).toMatchObject({ status: 'paid', waitingFor: null });
    expect(await checkLedgerInvariants(handle.db)).toMatchObject({ totalSum: 0n, unbalancedTransactions: [], cacheMismatches: [], overdrawnUsers: [] });
  });

  it("Whop's own code for a balance that doesn't cover the payout is a wait, even when Whop won't show the balance: not refunded, ops told, paid once funds arrive", async () => {
    const { token } = await playerWithWinnings();
    await app.inject({ method: 'POST', url: '/me/identity/session', headers: auth(token), payload: {} });
    const ref = (await userRow(token)).kycReference!;
    checks.set(ref, 'approved');
    await identityWebhook(ref);
    await app.inject({ method: 'PUT', url: '/me/payout-account/bank', headers: auth(token), payload: BANK });
    await destinationSettled(app, token);
    const payouts = whopPayouts(whop, dbPayoutMethodStore(ctx));
    const quiet = { info() {}, error() {}, warn() {} } as never;
    const alerts: { code: string; severity: string; message: string }[] = [];
    const later = (minutes: number) => ({ ...ctx, alerts: { send: (a: { code: string; severity: string; message: string }) => void alerts.push(a) }, now: () => new Date(Date.now() + minutes * 60_000) });
    const cash = async () => (await app.inject({ method: 'GET', url: '/wallet', headers: auth(token) })).json().balanceCents;
    // Earlier tests' withdrawals out of the way first.
    available = '100000.00';
    await retryWithdrawalPayouts(later(1), payouts, quiet);
    await forgetReminders(handle.db, ['payouts_short_of_funds']);
    alerts.length = 0;
    payoutKeys.length = 0;
    try {
      balanceUnreadable = true;
      available = '9.99';
      const before = BigInt(await cash());
      const id = (await app.inject({ method: 'POST', url: '/wallet/withdrawals', headers: auth(token, { 'idempotency-key': key() }), payload: { amountCents: '1000' } })).json().withdrawal.id;
      // The app told ops already (its alerts go nowhere in this test): told again to this test's.
      await forgetReminders(handle.db, ['payouts_short_of_funds']);
      for (const m of [2, 7]) {
        expect(await retryWithdrawalPayouts(later(m), payouts, quiet)).toBe(0);
        expect((await handle.db.select().from(schema.withdrawals).where(eq(schema.withdrawals.id, id)))[0]).toMatchObject({ status: 'requested', payoutWaitingFor: 'funds', reference: null });
      }
      expect(BigInt(await cash())).toBe(before - 1000n);
      expect(alerts.map((a) => `${a.severity} ${a.code}`)).toEqual(['critical PAYOUTS_SHORT_OF_FUNDS']);
      expect(alerts[0]!.message).toContain(id);

      // Topped up, and Whop still won't show the balance.
      available = '1000.00';
      expect(await retryWithdrawalPayouts(later(12), payouts, quiet)).toBe(1);
      expect((await handle.db.select().from(schema.withdrawals).where(eq(schema.withdrawals.id, id)))[0]).toMatchObject({ status: 'paid', payoutWaitingFor: null });
      expect([...whopPayoutsById.values()].filter((p) => p.metadata.withdrawal_id === id)).toHaveLength(1);
      expect(BigInt(await cash())).toBe(before - 1000n);
      // A new quote and so a new key each try: with the refused key Whop would only repeat its refusal.
      expect(payoutKeys).toHaveLength(4);
      expect(new Set(payoutKeys).size).toBe(4);
      expect(payoutKeys.every((k) => k.startsWith(`withdrawal:${id}:`))).toBe(true);
    } finally {
      balanceUnreadable = false;
      available = '1000.00';
    }
    expect(await checkLedgerInvariants(handle.db)).toMatchObject({ totalSum: 0n, unbalancedTransactions: [], cacheMismatches: [], overdrawnUsers: [] });
  });

  it("a 400 that doesn't say what is wrong is not a refusal: the withdrawal stays open, ops hear, and it is paid once Whop answers", async () => {
    await settleEarlierPayouts();
    const payouts = whopPayouts(whop, dbPayoutMethodStore(ctx));
    const quiet = { info() {}, error() {}, warn() {} } as never;
    try {
      for (const body of [{ error: {} }, { error: { type: 42 } }, { error: { code: null } }, { error: { code: '' } }]) {
        const alerts: string[] = [];
        const at = (minutes: number) => ({ ...ctx, alerts: { send: (a: { code: string }) => void alerts.push(a.code) }, now: () => new Date(Date.now() + minutes * 60_000) });
        const w = await waitingWithdrawal();
        const before = await balanceOf(w.token);
        badAnswer = body;
        await retryWithdrawalPayouts(at(1), payouts, quiet);
        expect(await rowOf(w.id), JSON.stringify(body)).toMatchObject({ status: 'requested', reference: null });
        expect(await balanceOf(w.token)).toBe(before);
        expect(alerts).toContain('WITHDRAWAL_PAYOUT_ERROR');
        badAnswer = null;
        await retryWithdrawalPayouts(at(15), payouts, quiet);
        expect(await rowOf(w.id)).toMatchObject({ status: 'paid' });
        expect(await balanceOf(w.token)).toBe(before);
      }
    } finally {
      badAnswer = null;
    }
    expect(await checkLedgerInvariants(handle.db)).toMatchObject({ totalSum: 0n, unbalancedTransactions: [], cacheMismatches: [], overdrawnUsers: [] });
  });

  it('while our Whop balance is short: the player sees it, ops hear once per shortfall, and a small withdrawal is not held up behind a large one', async () => {
    const payouts = whopPayouts(whop, dbPayoutMethodStore(ctx));
    const quiet = { info() {}, error() {}, warn() {} } as never;
    const alerts: { code: string; severity: string; message: string }[] = [];
    const later = (minutes: number) => ({ ...ctx, alerts: { send: (a: { code: string; severity: string; message: string }) => void alerts.push(a) }, now: () => new Date(Date.now() + minutes * 60_000) });
    // Earlier tests' withdrawals out of the way first (paid, or waiting on something else).
    available = '100000.00';
    await retryWithdrawalPayouts(later(0), payouts, quiet);
    const verified = async () => {
      const { token } = await playerWithWinnings();
      await app.inject({ method: 'POST', url: '/me/identity/session', headers: auth(token), payload: {} });
      const ref = (await userRow(token)).kycReference!;
      checks.set(ref, 'approved');
      await identityWebhook(ref);
      await app.inject({ method: 'PUT', url: '/me/payout-account/bank', headers: auth(token), payload: BANK });
      await destinationSettled(app, token);
      return token;
    };
    const a = await verified();
    const b = await verified();
    const withdraw = (token: string, cents: string) => app.inject({ method: 'POST', url: '/wallet/withdrawals', headers: auth(token, { 'idempotency-key': key() }), payload: { amountCents: cents } }).then((r) => r.json().withdrawal);
    const view = async (token: string, id: string) => (await app.inject({ method: 'GET', url: '/wallet', headers: auth(token) })).json().withdrawals.find((w: { id: string }) => w.id === id);

    // Winnings come from a random pull: A plays until it has more than $10.01 to withdraw.
    const withdrawable = async (token: string) => BigInt((await app.inject({ method: 'GET', url: '/wallet', headers: auth(token) })).json().withdrawableCents);
    for (let i = 0; i < 10 && (await withdrawable(a)) <= 1001n; i++) {
      await deposit(app, a, 2500);
      const pullId = await buy(app, a, cheapPack);
      expect((await app.inject({ method: 'POST', url: `/pulls/${pullId}/sell`, headers: auth(a, { 'idempotency-key': key() }), payload: {} })).statusCode).toBe(200);
    }
    const large = await withdrawable(a);
    expect(large).toBeGreaterThan(1001n);

    // $10.01 in the balance. A asks for all of theirs (can't go), then B for $10: B fits, so it goes now.
    available = '10.01';
    whopCalls.length = 0;
    const first = await withdraw(a, large.toString());
    expect(first).toMatchObject({ status: 'requested', waitingFor: 'funds', state: 'waiting', feeCents: null, receiveCents: null });
    expect(whopCalls).not.toContain('POST /payouts');
    const second = await withdraw(b, '1000');
    expect(second).toMatchObject({ status: 'paid', waitingFor: null, state: 'sent', feeCents: '250', receiveCents: '750' });
    expect(whopCalls.filter((c) => c === 'POST /payouts')).toHaveLength(1);
    expect(available).toBe('0.01');
    whopCalls.length = 0;
    // The app told ops already (its alerts go nowhere in this test): told again to this test's.
    await forgetReminders(handle.db, ['payouts_short_of_funds']);
    // Ticks while it lasts: one alert for the shortfall, not one per withdrawal or try.
    for (const m of [2, 7, 12, 40]) expect(await retryWithdrawalPayouts(later(m), payouts, quiet)).toBe(0);
    expect(whopCalls).not.toContain('POST /payouts');
    const short = alerts.filter((x) => x.code === 'PAYOUTS_SHORT_OF_FUNDS');
    expect(short.map((x) => x.severity)).toEqual(['critical']);
    expect(short[0]!.message).toContain('$0.01 available');
    expect(alerts.filter((x) => x.code === 'WITHDRAWAL_PAYOUT_ERROR')).toEqual([]);
    expect(await view(a, first.id)).toMatchObject({ status: 'requested', waitingFor: 'funds' });
    expect(alerts.filter((x) => x.code === 'PAYOUTS_SHORT_OF_FUNDS')).toHaveLength(1);

    // Topped up: A goes. The shortfall is over: the next one is told at once.
    available = '1000.00';
    expect(await retryWithdrawalPayouts(later(50), payouts, quiet)).toBe(1);
    expect(await view(a, first.id)).toMatchObject({ status: 'paid', waitingFor: null });
    expect(await handle.db.select().from(schema.alertReminders).where(eq(schema.alertReminders.key, 'payouts_short_of_funds'))).toEqual([]);
    available = '1000.00';
    expect(await checkLedgerInvariants(handle.db)).toMatchObject({ totalSum: 0n, unbalancedTransactions: [], cacheMismatches: [], overdrawnUsers: [] });
  });

  it('tells ops when a payout keeps erroring, and pays once Whop answers again', async () => {
    const { token } = await playerWithWinnings();
    await app.inject({ method: 'POST', url: '/me/identity/session', headers: auth(token), payload: {} });
    const ref = (await userRow(token)).kycReference!;
    checks.set(ref, 'approved');
    await identityWebhook(ref);
    await app.inject({ method: 'PUT', url: '/me/payout-account/bank', headers: auth(token), payload: BANK });
    const statusOf = async (id: string) => (await handle.db.select().from(schema.withdrawals).where(eq(schema.withdrawals.id, id)))[0]!.status;
    const alerts: { code: string; severity: string; message: string }[] = [];
    const later = (minutes: number) => ({ ...ctx, alerts: { send: (a: { code: string; severity: string; message: string }) => void alerts.push(a) }, now: () => new Date(Date.now() + minutes * 60_000) });
    const payouts = whopPayouts(whop, dbPayoutMethodStore(ctx));
    const quiet = { info() {}, error() {}, warn() {} } as never;

    // Asked for while nothing has settled: in progress, nothing wrong yet.
    available = '0.0';
    const res = await app.inject({ method: 'POST', url: '/wallet/withdrawals', headers: auth(token, { 'idempotency-key': key() }), payload: { amountCents: '1000' } });
    expect(res.statusCode, res.body).toBe(200);
    const id: string = res.json().withdrawal.id;
    available = '1000.00';

    // Whop's payouts break. Each try is ten minutes apart (the claim): ops hear of the first, the
    // third in the half-hour emails, with Whop's words, and nothing in between; the money never leaves the hold.
    payoutsDown = true;
    for (const minutes of [2, 13, 24, 35]) expect(await retryWithdrawalPayouts(later(minutes), payouts, quiet)).toBe(0);
    expect(whopPayoutsById.size === 0 || ![...whopPayoutsById.values()].some((p) => p.metadata.withdrawal_id === id)).toBe(true);
    expect(await statusOf(id)).toBe('requested');
    // Half an hour unpaid, whatever the cause: the late-withdrawals email says so too, with why.
    expect(alerts.map((a) => `${a.severity} ${a.code}`)).toEqual(['warning WITHDRAWAL_PAYOUT_ERROR', 'warning WITHDRAWALS_NOT_PAID', 'critical WITHDRAWAL_UNRESOLVED']);
    expect(alerts[0]!.message).toContain('Whop error 500: Something went wrong');
    expect(alerts[1]!.message).toContain(id);
    expect(alerts[1]!.message).toMatch(/whop is failing \(.*Whop error 500/);
    // It isn't known whether a payout was made: what to look for at Whop.
    expect(alerts[2]!.message).toContain(`"Wildcard withdrawal ${id}"`);

    // Whop is back: the next tick pays it, once.
    payoutsDown = false;
    expect(await retryWithdrawalPayouts(later(46), payouts, quiet)).toBe(1);
    expect(await statusOf(id)).toBe('paid');
    expect(await retryWithdrawalPayouts(later(57), payouts, quiet)).toBe(0);
    // Ops hear it went out (they used to hear only that it was asked for), and nothing else.
    expect(alerts.slice(3).map((a) => `${a.severity} ${a.code}`)).toEqual(['info WITHDRAWAL_SENT']);
    expect(alerts[3]!.message).toContain(id);
    expect(alerts[3]!.message).toContain('$7.50 to the bank');
    expect(await checkLedgerInvariants(handle.db)).toMatchObject({ totalSum: 0n, unbalancedTransactions: [], cacheMismatches: [], overdrawnUsers: [] });
  });

  /** A verified player with a saved bank and $25 of winnings, and a withdrawal of $10 asked for while Whop's balance hasn't settled (so it waits, requested). */
  async function waitingWithdrawal(): Promise<{ token: string; id: string; userId: string }> {
    const { token } = await playerWithWinnings();
    await app.inject({ method: 'POST', url: '/me/identity/session', headers: auth(token), payload: {} });
    const ref = (await userRow(token)).kycReference!;
    checks.set(ref, 'approved');
    await identityWebhook(ref);
    await app.inject({ method: 'PUT', url: '/me/payout-account/bank', headers: auth(token), payload: BANK });
    available = '0.0';
    const res = await app.inject({ method: 'POST', url: '/wallet/withdrawals', headers: auth(token, { 'idempotency-key': key() }), payload: { amountCents: '1000' } });
    available = '1000.00';
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().withdrawal.status).toBe('requested');
    return { token, id: res.json().withdrawal.id, userId: (await userRow(token)).id };
  }
  /** Earlier tests' sent withdrawals, out of the way: arrived long ago, so the watch leaves them be. */
  const settleEarlierPayouts = async () => {
    await resetPayoutWatch(handle.db);
    await handle.db.delete(schema.alertReminders).where(like(schema.alertReminders.key, 'withdrawal_payout_unread:%'));
    // Not asked about again ("untracked", as one paid by hand): arrived payouts are watched whatever their age.
    await handle.db.update(schema.withdrawals).set({ payoutArrivedAt: new Date(0), payoutStatus: 'untracked' }).where(eq(schema.withdrawals.status, 'paid'));
  };
  const DAY = 24 * 60 * 60_000;
  /** A sent withdrawal Whop finished `days` ago, last asked about `checkedDays` ago. */
  const arrivedLongAgo = async (payouts: ReturnType<typeof whopPayouts>, days: number, checkedDays: number) => {
    const w = await waitingWithdrawal();
    await retryWithdrawalPayouts({ ...ctx, alerts: { send: () => undefined }, now: () => new Date(Date.now() + 60_000) }, payouts, { info() {}, error() {}, warn() {} } as never);
    const payout = payoutFor(w.id);
    payout.status = 'completed';
    await handle.db.update(schema.withdrawals).set({ payoutStatus: 'completed', payoutArrivedAt: new Date(Date.now() - days * DAY), payoutCheckedAt: new Date(Date.now() - checkedDays * DAY) }).where(eq(schema.withdrawals.id, w.id));
    return { ...w, payout };
  };
  const reversed = { status: 'reversed', failure: { code: 'account_closed', message: 'Account closed' } };
  const rowOf = async (id: string) => (await handle.db.select().from(schema.withdrawals).where(eq(schema.withdrawals.id, id)))[0]!;
  const balanceOf = async (token: string) => BigInt((await app.inject({ method: 'GET', url: '/wallet', headers: auth(token) })).json().balanceCents);
  const walletWithdrawal = async (token: string, id: string) => (await app.inject({ method: 'GET', url: '/wallet', headers: auth(token) })).json().withdrawals.find((w: { id: string }) => w.id === id);
  const payoutWebhook = (type: string, data: unknown) => {
    const body = JSON.stringify({ id: `evt_${randomUUID()}`, type, account_id: 'biz_ours', data });
    return app.inject({ method: 'POST', url: '/webhooks/whop', headers: whopSignedHeaders(body, SECRET), payload: body });
  };

  it('follows a sent withdrawal to the bank: its day, late, arrived, and a bank sending it back', async () => {
    await settleEarlierPayouts();
    const { token, id } = await waitingWithdrawal();
    const alerts: { code: string; severity: string; message: string }[] = [];
    const at = (minutes: number) => ({ ...ctx, alerts: { send: (a: { code: string; severity: string; message: string }) => void alerts.push(a) }, now: () => new Date(Date.now() + minutes * 60_000) });
    const payouts = whopPayouts(whop, dbPayoutMethodStore(ctx));
    const quiet = { info() {}, error() {}, warn() {} } as never;

    // Sent: ops hear it went out, and that the day follows.
    expect(await retryWithdrawalPayouts(at(1), payouts, quiet)).toBe(1);
    expect(alerts.map((a) => a.code)).toEqual(['WITHDRAWAL_SENT']);
    expect(alerts[0]!.message).toMatch(/arrival date follows/);
    const payout = payoutFor(id);
    expect((await rowOf(id)).reference).toBe(payout.id);

    // Minutes later Whop has it in transit with a day: the next tick records it, and the app says it.
    const day = new Date(Date.now() + 3 * 86_400_000);
    Object.assign(payout, { status: 'processing', status_detail: 'in_transit', estimated_arrival: day.toISOString(), estimated_arrival_end: new Date(day.getTime() + 4 * 86_400_000).toISOString() });
    expect(await watchSentPayouts(at(6), payouts, quiet)).toMatchObject({ asked: 1, arrived: 0, bounced: 0, late: 0, failed: 0 });
    expect(await rowOf(id)).toMatchObject({ status: 'paid', payoutStatus: 'processing (in_transit)', payoutExpectedAt: day, payoutArrivedAt: null });
    expect(await walletWithdrawal(token, id)).toMatchObject({ status: 'paid', expectedAt: day.toISOString(), expectedBy: new Date(day.getTime() + 4 * 86_400_000).toISOString(), arrivedAt: null, state: 'sent', feeCents: '250', receiveCents: '750', updatedAt: (await rowOf(id)).payoutCheckedAt!.toISOString() });
    // Sent within the hour: asked every tick. Later: hourly, not every five minutes.
    expect((await watchSentPayouts(at(11), payouts, quiet)).asked).toBe(1);
    expect((await watchSentPayouts(at(90), payouts, quiet)).asked).toBe(1);
    expect((await watchSentPayouts(at(95), payouts, quiet)).asked).toBe(0);
    // Whop drops the estimate from an answer: the last one stays.
    Object.assign(payout, { estimated_arrival: null });
    await watchSentPayouts(at(160), payouts, quiet);
    expect((await rowOf(id)).payoutExpectedAt).toEqual(day);
    expect(alerts.map((a) => a.code)).toEqual(['WITHDRAWAL_SENT']);

    // Past its first day but inside Whop's window (day to day + 4): on time, nothing said (until
    // 2026-12-16 a day past the first day counted as late).
    const end = new Date(day.getTime() + 4 * 86_400_000);
    const inWindow = (hours: number) => (day.getTime() - Date.now()) / 60_000 + hours * 60;
    await watchSentPayouts(at(inWindow(25)), payouts, quiet);
    await watchSentPayouts(at(inWindow(90)), payouts, quiet);
    expect(alerts.map((a) => a.code)).toEqual(['WITHDRAWAL_SENT']);

    // Past the window's end and still not there: ops hear once, then daily, and a restart (a deploy)
    // doesn't say it again (until 2026-12-16 each one did).
    const past = (hours: number) => (end.getTime() - Date.now()) / 60_000 + hours * 60;
    await watchSentPayouts(at(past(1)), payouts, quiet);
    expect(alerts.map((a) => a.code)).toEqual(['WITHDRAWAL_SENT', 'WITHDRAWALS_LATE']);
    expect(alerts[1]!.message).toContain(id);
    expect(alerts[1]!.message).toContain(payout.id);
    expect(alerts[1]!.message).toContain(' to ');
    await resetPayoutWatch(handle.db);
    await watchSentPayouts(at(past(2.1)), payouts, quiet);
    expect(alerts.map((a) => a.code)).toEqual(['WITHDRAWAL_SENT', 'WITHDRAWALS_LATE']);
    await watchSentPayouts(at(past(25.2)), payouts, quiet);
    expect(alerts.map((a) => a.code)).toEqual(['WITHDRAWAL_SENT', 'WITHDRAWALS_LATE', 'WITHDRAWALS_LATE']);

    // Whop finishes it: arrived, said once, whether the tick or the webhook sees it first.
    Object.assign(payout, { status: 'completed', status_detail: null, trace_code: '021000020000123' });
    expect((await watchSentPayouts(at(past(26.3)), payouts, quiet)).arrived).toBe(1);
    const arrivedFirst = (await rowOf(id)).payoutArrivedAt;
    expect((await payoutWebhook('payout.updated', payout)).statusCode).toBe(200);
    expect((await watchSentPayouts(at(past(39)), payouts, quiet)).arrived).toBe(0);
    expect((await rowOf(id)).payoutArrivedAt).toEqual(arrivedFirst);
    expect(alerts.map((a) => a.code)).toEqual(['WITHDRAWAL_SENT', 'WITHDRAWALS_LATE', 'WITHDRAWALS_LATE', 'WITHDRAWAL_ARRIVED']);
    expect(alerts[3]!.message).toContain('021000020000123');
    const arrived = (await rowOf(id)).payoutArrivedAt;
    expect(arrived).toBeInstanceOf(Date);
    expect(await walletWithdrawal(token, id)).toMatchObject({ status: 'paid', expectedAt: day.toISOString(), arrivedAt: expect.any(String), state: 'arrived', receiveCents: '750' });

    // Days later the bank sends it back: the money returns to the balance once, tick and webhook both.
    const before = await balanceOf(token);
    Object.assign(payout, { status: 'reversed', failure: { code: 'account_closed', message: 'Account closed', funds_returned_at: new Date().toISOString() } });
    await Promise.all([watchSentPayouts(at(past(80)), payouts, quiet), payoutWebhook('payout.reversed', payout), payoutWebhook('payout.reversed', payout)]);
    await watchSentPayouts(at(past(100)), payouts, quiet);
    expect(await balanceOf(token)).toBe(before + 1000n);
    expect((await rowOf(id)).status).toBe('returned');
    // The whole amount came back: no fee was kept.
    expect(await walletWithdrawal(token, id)).toMatchObject({ status: 'returned', state: 'returned', expectedAt: null, arrivedAt: null, feeCents: null, receiveCents: null });
    expect(alerts.filter((a) => a.code === 'WITHDRAWAL_RETURNED').length).toBeLessThanOrEqual(1);
    expect(await checkLedgerInvariants(handle.db)).toMatchObject({ totalSum: 0n, unbalancedTransactions: [], cacheMismatches: [], overdrawnUsers: [] });
  });

  it('a new first day after the old last one replaces the window: never a range that runs backwards', async () => {
    await settleEarlierPayouts();
    const { token, id } = await waitingWithdrawal();
    const at = (minutes: number) => ({ ...ctx, alerts: { send: () => undefined }, now: () => new Date(Date.now() + minutes * 60_000) });
    const payouts = whopPayouts(whop, dbPayoutMethodStore(ctx));
    const quiet = { info() {}, error() {}, warn() {} } as never;
    await retryWithdrawalPayouts(at(1), payouts, quiet);
    const day = (n: number) => new Date(Date.now() + n * DAY).toISOString();
    const [first, last, moved, sooner] = [day(3), day(7), day(12), day(9)];
    Object.assign(payoutFor(id), { status: 'processing', estimated_arrival: first, estimated_arrival_end: last });
    await watchSentPayouts(at(6), payouts, quiet);
    expect(await walletWithdrawal(token, id)).toMatchObject({ expectedAt: first, expectedBy: last });
    Object.assign(payoutFor(id), { estimated_arrival: moved, estimated_arrival_end: null });
    await watchSentPayouts(at(11), payouts, quiet);
    expect(await walletWithdrawal(token, id)).toMatchObject({ expectedAt: moved, expectedBy: null });
    Object.assign(payoutFor(id), { estimated_arrival: null, estimated_arrival_end: sooner });
    await watchSentPayouts(at(16), payouts, quiet);
    expect(await walletWithdrawal(token, id)).toMatchObject({ expectedAt: null, expectedBy: sooner });
  });

  // Whop keeps moving the days: with a last day at first, and with only ever a first day.
  for (const [what, first, last, due] of [['a window', 3, 7, 7], ['a first day only', 3, null, 4]] as const) {
    it(`an arrival that slides a day every day is late from the day first promised (${what}), for ops and the player`, async () => {
      await settleEarlierPayouts();
      const { token, id } = await waitingWithdrawal();
      let clock = Date.now();
      const told: { day: number; message: string }[] = [];
      let day = 0;
      const moving = { ...ctx, now: () => new Date(clock), alerts: { send: (a: { code: string; message: string }) => void (a.code === 'WITHDRAWALS_LATE' && told.push({ day, message: a.message })) } };
      const payouts = whopPayouts(whop, dbPayoutMethodStore(ctx));
      const quiet = { info() {}, error() {}, warn() {} } as never;
      await retryWithdrawalPayouts({ ...moving, now: () => new Date(clock + 60_000) }, payouts, quiet);
      const start = clock;
      const on = (n: number) => new Date(start + n * DAY).toISOString();
      Object.assign(payoutFor(id), { status: 'processing', estimated_arrival: on(first), estimated_arrival_end: last && on(last) });
      await watchSentPayouts({ ...moving, now: () => new Date(start + 6 * 60_000) }, payouts, quiet);
      const late: number[] = [];
      const real = ctx.now;
      try {
        for (day = 1; day <= due + 4; day++) {
          clock = start + day * DAY + 3_600_000;
          // From here on Whop gives a first day only, always further off.
          if (day <= 8) Object.assign(payoutFor(id), { estimated_arrival: on(first + day), estimated_arrival_end: null });
          await watchSentPayouts(moving, payouts, quiet);
          ctx.now = () => new Date(clock);
          const shown = await walletWithdrawal(token, id);
          expect(shown.expectedAt).toBe(on(first + Math.min(day, 8)));
          if (shown.late) late.push(day);
        }
      } finally {
        ctx.now = real;
      }
      const days = [0, 1, 2, 3, 4].map((n) => due + n);
      expect(told.map((t) => t.day)).toEqual(days);
      expect(told[0]!.message).toContain('first due by');
      expect(late).toEqual(days);
    });
  }

  it('Whop saying a payout is delayed makes it late for the player too', async () => {
    await settleEarlierPayouts();
    const { token, id } = await waitingWithdrawal();
    const at = (minutes: number) => ({ ...ctx, alerts: { send: () => undefined }, now: () => new Date(Date.now() + minutes * 60_000) });
    const payouts = whopPayouts(whop, dbPayoutMethodStore(ctx));
    const quiet = { info() {}, error() {}, warn() {} } as never;
    await retryWithdrawalPayouts(at(1), payouts, quiet);
    expect((await walletWithdrawal(token, id)).late).toBe(false);
    Object.assign(payoutFor(id), { status: 'processing', delayed: true });
    expect((await watchSentPayouts(at(6), payouts, quiet)).late).toBe(1);
    expect((await walletWithdrawal(token, id)).late).toBe(true);
  });

  it('a payout sent before the first promise was kept is judged by the days it has', async () => {
    await settleEarlierPayouts();
    const { token, id } = await waitingWithdrawal();
    const at = (minutes: number) => ({ ...ctx, alerts: { send: () => undefined }, now: () => new Date(Date.now() + minutes * 60_000) });
    const payouts = whopPayouts(whop, dbPayoutMethodStore(ctx));
    const quiet = { info() {}, error() {}, warn() {} } as never;
    await retryWithdrawalPayouts(at(1), payouts, quiet);
    const ago = (n: number) => new Date(Date.now() - n * DAY);
    await handle.db.update(schema.withdrawals).set({ payoutExpectedAt: ago(5), payoutExpectedBy: ago(1), payoutPromisedAt: null, payoutPromisedBy: null, payoutDelayed: null }).where(eq(schema.withdrawals.id, id));
    expect((await walletWithdrawal(token, id)).late).toBe(true);
    // The first new estimate moves the days shown, not that.
    Object.assign(payoutFor(id), { status: 'processing', estimated_arrival: ago(-3).toISOString(), estimated_arrival_end: ago(-7).toISOString() });
    expect((await watchSentPayouts(at(6), payouts, quiet)).late).toBe(1);
    expect(await walletWithdrawal(token, id)).toMatchObject({ late: true, expectedAt: payoutFor(id).estimated_arrival, expectedBy: payoutFor(id).estimated_arrival_end });
    expect((await rowOf(id)).payoutPromisedBy!.getTime()).toBeLessThan(Date.now());
  });

  it('an answer without days leaves the ones a webhook wrote while it was on its way', async () => {
    await settleEarlierPayouts();
    const { token, id } = await waitingWithdrawal();
    const at = (minutes: number) => ({ ...ctx, alerts: { send: () => undefined }, now: () => new Date(Date.now() + minutes * 60_000) });
    const payouts = whopPayouts(whop, dbPayoutMethodStore(ctx));
    const quiet = { info() {}, error() {}, warn() {} } as never;
    await retryWithdrawalPayouts(at(1), payouts, quiet);
    const [first, last] = [3, 7].map((n) => new Date(Date.now() + n * DAY).toISOString());
    Object.assign(payoutFor(id), { status: 'processing' });
    const slow = {
      ...payouts,
      payoutState: async (reference: string) => {
        const answer = await payouts.payoutState!(reference);
        Object.assign(payoutFor(id), { estimated_arrival: first, estimated_arrival_end: last });
        expect((await payoutWebhook('payout.updated', payoutFor(id))).statusCode).toBe(200);
        return answer;
      },
    };
    expect((await watchSentPayouts(at(6), slow, quiet)).asked).toBe(1);
    expect(await walletWithdrawal(token, id)).toMatchObject({ expectedAt: first, expectedBy: last });
  });

  it('a withdrawal asked for on another account\'s page is refused, and nothing moves', async () => {
    const a = await playerWithWinnings();
    const b = await playerWithWinnings();
    const [aId, bId] = [(await userRow(a.token)).id, (await userRow(b.token)).id];
    expect((await app.inject({ method: 'GET', url: '/wallet', headers: auth(b.token) })).json().userId).toBe(bId);
    const before = await balanceOf(b.token);
    const res = await app.inject({ method: 'POST', url: '/wallet/withdrawals', headers: auth(b.token, { 'idempotency-key': key() }), payload: { amountCents: '1000', userId: aId } });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toMatchObject({ code: 'INVALID_STATE', details: { accountChanged: true } });
    // An earlier try may have gone: never "nothing was withdrawn".
    expect(res.json().error.message).toBe('Another account is signed in now. Sign back in and check your withdrawals.');
    expect(await balanceOf(b.token)).toBe(before);
    expect(await handle.db.select().from(schema.withdrawals).where(eq(schema.withdrawals.userId, bId))).toEqual([]);
  });

  it('a payout that fails in transit gives the money back; one in a status nobody knows tells ops and changes nothing', async () => {
    await settleEarlierPayouts();
    const alerts: { code: string; message: string }[] = [];
    const at = (minutes: number) => ({ ...ctx, alerts: { send: (a: { code: string; message: string }) => void alerts.push(a) }, now: () => new Date(Date.now() + minutes * 60_000) });
    const payouts = whopPayouts(whop, dbPayoutMethodStore(ctx));
    const quiet = { info() {}, error() {}, warn() {} } as never;

    const a = await waitingWithdrawal();
    await retryWithdrawalPayouts(at(1), payouts, quiet);
    const before = await balanceOf(a.token);
    Object.assign(payoutFor(a.id), { status: 'failed', failure: { code: 'invalid_account', message: 'The account number is invalid' } });
    expect(await watchSentPayouts(at(6), payouts, quiet)).toMatchObject({ bounced: 1 });
    expect(await balanceOf(a.token)).toBe(before + 1000n);
    expect(alerts.find((x) => x.code === 'WITHDRAWAL_RETURNED')!.message).toContain('invalid_account');
    expect((await rowOf(a.id)).status).toBe('returned');

    const b = await waitingWithdrawal();
    await retryWithdrawalPayouts(at(1), payouts, quiet);
    alerts.length = 0;
    Object.assign(payoutFor(b.id), { status: 'held_for_compliance', status_detail: null });
    await watchSentPayouts(at(6), payouts, quiet);
    await watchSentPayouts(at(11), payouts, quiet);
    expect(alerts.map((x) => x.code)).toEqual(['WITHDRAWAL_PAYOUT_STATUS_UNKNOWN']);
    expect(await rowOf(b.id)).toMatchObject({ status: 'paid', payoutStatus: 'unlisted', payoutArrivedAt: null });
    expect(await walletWithdrawal(b.token, b.id)).toMatchObject({ status: 'paid', state: 'unknown', arrivedAt: null });

    // Another one nobody knows, or another detail under it, is told too, once each, though the row
    // reads the same; a hash of it is kept (the same one after a restart), never its words.
    Object.assign(payoutFor(b.id), { status: 'held_for_ada', status_detail: null });
    await watchSentPayouts(at(16), payouts, quiet);
    await watchSentPayouts(at(21), whopPayouts(whop, dbPayoutMethodStore(ctx)), quiet);
    expect(alerts).toHaveLength(2);
    Object.assign(payoutFor(b.id), { status_detail: 'ada_to_call' });
    await payoutWebhook('payout.updated', payoutFor(b.id));
    await watchSentPayouts(at(26), payouts, quiet);
    expect(alerts.every((x) => x.code === 'WITHDRAWAL_PAYOUT_STATUS_UNKNOWN')).toBe(true);
    const kept = await handle.db.select({ key: schema.alertReminders.key }).from(schema.alertReminders).where(like(schema.alertReminders.key, `withdrawal_payout_status_unknown:${b.id}:%`));
    expect(kept.map((r) => r.key).sort()).toEqual([['held_for_compliance', null], ['held_for_ada', null], ['held_for_ada', 'ada_to_call']].map((s) => `withdrawal_payout_status_unknown:${b.id}:${createHash('sha256').update(JSON.stringify(s)).digest('hex')}`).sort());
    expect(JSON.stringify([alerts, kept, await rowOf(b.id)], (_k, v) => (typeof v === 'bigint' ? String(v) : v))).not.toMatch(/held_for|ada_/);

    // A payout of another withdrawal sent with this one's id is not taken for it.
    const c = await waitingWithdrawal();
    await retryWithdrawalPayouts(at(1), payouts, quiet);
    const wrong = { ...payoutFor(c.id), id: 'wdrl_notours', status: 'failed' };
    await payoutWebhook('payout.updated', wrong);
    expect((await rowOf(c.id)).status).toBe('paid');
    expect(await checkLedgerInvariants(handle.db)).toMatchObject({ totalSum: 0n, unbalancedTransactions: [], cacheMismatches: [], overdrawnUsers: [] });
  });

  it('payouts that can\'t be read three ticks running tell ops once, then not again until it recurs', async () => {
    await settleEarlierPayouts();
    const alerts: { code: string; severity: string }[] = [];
    const at = (minutes: number) => ({ ...ctx, alerts: { send: (a: { code: string; severity: string }) => void alerts.push(a) }, now: () => new Date(Date.now() + minutes * 60_000) });
    const payouts = whopPayouts(whop, dbPayoutMethodStore(ctx));
    const quiet = { info() {}, error() {}, warn() {} } as never;
    await waitingWithdrawal();
    await retryWithdrawalPayouts(at(1), payouts, quiet);
    alerts.length = 0;
    // An answer we can't read: not a Whop refusal, so whopClient says nothing about it.
    const unreadable = { ...payouts, payoutState: async () => { throw new Error('unexpected payout shape'); } };
    for (const m of [6, 11]) expect((await watchSentPayouts(at(m), unreadable, quiet, { all: true })).failed).toBe(1);
    expect(alerts).toEqual([]);
    await watchSentPayouts(at(16), unreadable, quiet, { all: true });
    expect(alerts.map((a) => `${a.severity} ${a.code}`)).toEqual(['warning WITHDRAWAL_WATCH_FAILING']);
    await watchSentPayouts(at(21), unreadable, quiet, { all: true });
    expect(alerts).toHaveLength(1);
    // A good tick starts the count again.
    await watchSentPayouts(at(26), payouts, quiet, { all: true });
    for (const m of [31, 36]) await watchSentPayouts(at(m), unreadable, quiet, { all: true });
    expect(alerts).toHaveLength(1);
  });

  it('a payout Whop took is recorded as paid even when a hold lands mid-send or our record of it was lost', async () => {
    await settleEarlierPayouts();
    const payouts = whopPayouts(whop, dbPayoutMethodStore(ctx));
    const quiet = { info() {}, error() {}, warn() {} } as never;
    const at = (minutes: number) => ({ ...ctx, now: () => new Date(Date.now() + minutes * 60_000) });

    // A chargeback's hold lands while Whop is accepting the payout. Before 2026-12-13 the record
    // failed, the withdrawal sat "requested" for good, and rejecting it would have paid twice.
    const a = await waitingWithdrawal();
    onPayoutAccepted = () => holdUser(ctx, admin, a.userId, 'chargeback on a deposit').then(() => undefined);
    try {
      expect(await retryWithdrawalPayouts(at(1), payouts, quiet)).toBe(1);
    } finally {
      onPayoutAccepted = null;
    }
    expect(await rowOf(a.id)).toMatchObject({ status: 'paid', reference: payoutFor(a.id).id });

    // Whop took a payout and we never recorded it (a crash between the two); then the account is
    // held. The sender finds Whop's payout and records it, sending nothing new.
    const b = await waitingWithdrawal();
    const lost: FakePayout = { id: 'wdrl_lostrecord1', status: 'processing', created_at: new Date().toISOString(), metadata: { withdrawal_id: b.id, user_id: b.userId }, amount: 10, net_amount: 7.5 };
    whopPayoutsById.set(lost.id, lost);
    await holdUser(ctx, admin, b.userId, 'ops hold');
    whopCalls.length = 0;
    expect(await retryWithdrawalPayouts(at(1), payouts, quiet)).toBe(1);
    expect(whopCalls).not.toContain('POST /payouts');
    expect(await rowOf(b.id)).toMatchObject({ status: 'paid', reference: 'wdrl_lostrecord1' });
    // A held account with no payout at Whop is still not paid.
    const c = await waitingWithdrawal();
    await holdUser(ctx, admin, c.userId, 'ops hold');
    expect(await retryWithdrawalPayouts(at(1), payouts, quiet)).toBe(0);
    expect((await rowOf(c.id)).status).toBe('requested');
    expect(await checkLedgerInvariants(handle.db)).toMatchObject({ totalSum: 0n, unbalancedTransactions: [], cacheMismatches: [], overdrawnUsers: [] });
  });

  it('a payout the bank sends back more than 7 days after it arrived, with no webhook: the tick finds it and the money returns once', async () => {
    await settleEarlierPayouts();
    const alerts: { code: string; severity: string }[] = [];
    const at = (minutes: number) => ({ ...ctx, alerts: { send: (a: { code: string; severity: string }) => void alerts.push(a) }, now: () => new Date(Date.now() + minutes * 60_000) });
    const payouts = whopPayouts(whop, dbPayoutMethodStore(ctx));
    const quiet = { info() {}, error() {}, warn() {} } as never;
    const a = await arrivedLongAgo(payouts, 9, 2);
    const old = await arrivedLongAgo(payouts, 200, 8); // past the daily watch: weekly
    const fresh = await arrivedLongAgo(payouts, 200, 2); // asked two days ago: not yet
    const before = await balanceOf(a.token);
    const beforeOld = await balanceOf(old.token);
    alerts.length = 0;

    // Still completed at Whop: asked, nothing changes.
    expect(await watchSentPayouts(at(1), payouts, quiet)).toMatchObject({ asked: 2, bounced: 0, failed: 0 });
    expect(await rowOf(a.id)).toMatchObject({ status: 'paid', payoutStatus: expect.stringMatching(/^completed/) });
    // Asked a moment ago: not again for a day.
    expect((await watchSentPayouts(at(60), payouts, quiet)).asked).toBe(0);

    // The bank sends all three back. No webhook reaches us.
    for (const w of [a, old, fresh]) Object.assign(w.payout, reversed);
    // A status nobody can act on yet (Whop unreadable): nothing is put back.
    const unreadable = { ...payouts, payoutState: async () => { throw new Error('Whop error 503'); } };
    expect(await watchSentPayouts(at(DAY / 60_000 + 5), unreadable, quiet)).toMatchObject({ asked: 0, bounced: 0, failed: 1 });
    expect(await rowOf(a.id)).toMatchObject({ status: 'paid', payoutStatus: expect.stringMatching(/^completed/) });
    expect(await balanceOf(a.token)).toBe(before);

    // Readable again: two ticks at once (two containers) and a third after put it back once.
    const t = DAY / 60_000 + 30;
    const both = await Promise.all([watchSentPayouts(at(t), payouts, quiet), watchSentPayouts(at(t), payouts, quiet)]);
    expect(both[0].failed + both[1].failed).toBe(0);
    expect(both[0].bounced + both[1].bounced).toBe(1);
    await watchSentPayouts(at(t + 30), payouts, quiet, { all: true });
    expect(await rowOf(a.id)).toMatchObject({ status: 'returned', payoutStatus: expect.stringMatching(/^reversed/) });
    expect(await balanceOf(a.token)).toBe(before + 1000n);
    // { all: true } (ops wd:check) reached the other two as well; each once.
    expect(await balanceOf(old.token)).toBe(beforeOld + 1000n);
    expect((await rowOf(fresh.id)).status).toBe('returned');
    expect(alerts.filter((x) => x.code === 'WITHDRAWAL_RETURNED')).toHaveLength(3);
    expect(await checkLedgerInvariants(handle.db)).toMatchObject({ totalSum: 0n, unbalancedTransactions: [], cacheMismatches: [], overdrawnUsers: [] });
  });

  it('a late return on a payout past 90 days is found within a week, and one for a deleted account goes to revenue, not to the player', async () => {
    await settleEarlierPayouts();
    const alerts: { code: string; severity: string }[] = [];
    const at = (minutes: number) => ({ ...ctx, alerts: { send: (a: { code: string; severity: string }) => void alerts.push(a) }, now: () => new Date(Date.now() + minutes * 60_000) });
    const payouts = whopPayouts(whop, dbPayoutMethodStore(ctx));
    const quiet = { info() {}, error() {}, warn() {} } as never;
    const old = await arrivedLongAgo(payouts, 200, 6);
    const gone = await arrivedLongAgo(payouts, 30, 2);
    const cash = async (userId: string) => (await handle.db.select({ b: schema.ledgerAccounts.balance }).from(schema.ledgerAccounts).where(and(eq(schema.ledgerAccounts.userId, userId), eq(schema.ledgerAccounts.kind, 'user_cash'))))[0]!.b;
    const goneBefore = await cash(gone.userId);
    await handle.db.update(schema.users).set({ deletedAt: new Date() }).where(eq(schema.users.id, gone.userId));
    const before = await balanceOf(old.token);
    for (const w of [old, gone]) Object.assign(w.payout, reversed);
    alerts.length = 0;

    // Asked six days ago: the weekly one is not due yet; the deleted account's (daily) is.
    expect(await watchSentPayouts(at(1), payouts, quiet)).toMatchObject({ asked: 1, bounced: 1 });
    expect((await rowOf(gone.id)).status).toBe('returned');
    expect(await cash(gone.userId)).toBe(goneBefore);
    expect(alerts.map((x) => `${x.severity} ${x.code}`)).toEqual(['critical WITHDRAWAL_RETURNED_TO_REVENUE']);
    expect(await balanceOf(old.token)).toBe(before);

    expect(await watchSentPayouts(at((1.1 * DAY) / 60_000), payouts, quiet)).toMatchObject({ asked: 1, bounced: 1 });
    expect(await balanceOf(old.token)).toBe(before + 1000n);
    // Again, and from ops: nothing more moves.
    await watchSentPayouts(at((9 * DAY) / 60_000), payouts, quiet, { all: true });
    expect(await balanceOf(old.token)).toBe(before + 1000n);
    expect(await cash(gone.userId)).toBe(goneBefore);
    expect(alerts).toHaveLength(2);
    expect(await checkLedgerInvariants(handle.db)).toMatchObject({ totalSum: 0n, unbalancedTransactions: [], cacheMismatches: [], overdrawnUsers: [] });
  });

  it('long-arrived payouts take a bounded share of each tick, and ones Whop can\'t answer for never hold up the rest', async () => {
    await settleEarlierPayouts();
    const at = (minutes: number) => ({ ...ctx, alerts: { send: () => undefined }, now: () => new Date(Date.now() + minutes * 60_000) });
    const payouts = whopPayouts(whop, dbPayoutMethodStore(ctx));
    const quiet = { info() {}, error() {}, warn() {} } as never;
    // 27 that arrived weeks ago; the 25 asked longest ago can't be read at Whop.
    const all: Awaited<ReturnType<typeof arrivedLongAgo>>[] = [];
    for (let i = 0; i < 27; i++) all.push(await arrivedLongAgo(payouts, 20, 5 - i / 100));
    const stuck = new Set(all.slice(0, 25).map((w) => w.payout.id));
    const last = all[26]!;
    const before = await balanceOf(last.token);
    Object.assign(last.payout, reversed);
    // One on its way keeps its place whatever the backlog.
    const onItsWay = await waitingWithdrawal();
    await retryWithdrawalPayouts(at(1), payouts, quiet);
    const asked: string[] = [];
    const flaky = { ...payouts, payoutState: async (ref: string) => { asked.push(ref); if (stuck.has(ref)) throw new Error('Whop error 500'); return payouts.payoutState!(ref); } };

    // Tick 1: the on-its-way one and 25 of the long-arrived, no more.
    expect(await watchSentPayouts(at(6), flaky, quiet)).toMatchObject({ asked: 1, failed: 25, bounced: 0 });
    expect(asked).toHaveLength(26);
    expect(asked).toContain(payoutFor(onItsWay.id).id);
    // Tick 2: the 25 that failed wait their turn; the two behind them are asked (with the one on its way), and the return is found.
    asked.length = 0;
    expect(await watchSentPayouts(at(11), flaky, quiet)).toMatchObject({ asked: 3, failed: 0, bounced: 1 });
    expect(asked.sort()).toEqual([all[25]!.payout.id, last.payout.id, payoutFor(onItsWay.id).id].sort());
    expect(await balanceOf(last.token)).toBe(before + 1000n);
    // Tick 3: nothing due.
    asked.length = 0;
    await watchSentPayouts(at(13), flaky, quiet);
    expect(asked.filter((ref) => ref !== payoutFor(onItsWay.id).id)).toEqual([]);
    // Later the 25 are tried again; readable now, each is asked once and none again that day.
    stuck.clear();
    asked.length = 0;
    expect(await watchSentPayouts(at(30), flaky, quiet)).toMatchObject({ failed: 0 });
    await watchSentPayouts(at(35), flaky, quiet);
    const late = asked.filter((ref) => ref !== payoutFor(onItsWay.id).id);
    expect(late).toHaveLength(25);
    expect(new Set(late).size).toBe(25);
    expect(await checkLedgerInvariants(handle.db)).toMatchObject({ totalSum: 0n, unbalancedTransactions: [], cacheMismatches: [], overdrawnUsers: [] });
  });

  it('25 returns that can\'t be settled (the database fails) wait their turn, and the returns behind them are still found', async () => {
    await settleEarlierPayouts();
    const at = (minutes: number) => ({ ...ctx, alerts: { send: () => undefined }, now: () => new Date(Date.now() + minutes * 60_000) });
    const payouts = whopPayouts(whop, dbPayoutMethodStore(ctx));
    const quiet = { info() {}, error() {}, warn() {} } as never;
    // 27 that arrived weeks ago; the 25 asked longest ago were sent back, and so was the last.
    const all: Awaited<ReturnType<typeof arrivedLongAgo>>[] = [];
    for (let i = 0; i < 27; i++) all.push(await arrivedLongAgo(payouts, 20, 5 - i / 100));
    const first = all.slice(0, 25);
    const last = all[26]!;
    for (const w of [...first, last]) Object.assign(w.payout, reversed);
    const balances = await Promise.all([...first, last].map((w) => balanceOf(w.token)));
    const asked: string[] = [];
    const listening = { ...payouts, payoutState: async (ref: string) => { asked.push(ref); return payouts.payoutState!(ref); } };
    let failing = true;
    const brokenDb = new Proxy(ctx.db, {
      get(target, prop, receiver) {
        if (failing && prop === 'transaction') return () => Promise.reject(new Error('connection lost'));
        const v = Reflect.get(target, prop, receiver) as unknown;
        return typeof v === 'function' ? v.bind(target) : v;
      },
    });

    // Tick 1: Whop answers for all 25, and none can be settled. Nobody is credited.
    expect(await watchSentPayouts({ ...at(6), db: brokenDb }, listening, quiet)).toMatchObject({ asked: 25, failed: 25, bounced: 0 });
    expect(asked.sort()).toEqual(first.map((w) => w.payout.id).sort());
    expect(await Promise.all([...first, last].map((w) => balanceOf(w.token)))).toEqual(balances);
    // Tick 2, the database still failing for them: the 25 wait their turn and the two behind them are asked.
    asked.length = 0;
    expect(await watchSentPayouts({ ...at(11), db: brokenDb }, listening, quiet)).toMatchObject({ asked: 2, failed: 1 });
    expect(asked.sort()).toEqual([all[25]!.payout.id, last.payout.id].sort());
    // The database is back. All 26 are still waiting their turn; once it comes, each is settled, once.
    failing = false;
    asked.length = 0;
    expect(await watchSentPayouts(at(16), listening, quiet)).toMatchObject({ asked: 0, failed: 0, bounced: 0 });
    const both = await Promise.all([watchSentPayouts(at(30), listening, quiet), watchSentPayouts(at(30), listening, quiet)]);
    expect(both[0].failed + both[1].failed).toBe(0);
    await watchSentPayouts(at(50), listening, quiet);
    expect(await Promise.all([...first, last].map((w) => balanceOf(w.token)))).toEqual(balances.map((b) => b + 1000n));
    for (const w of [...first, last]) expect((await handle.db.select().from(schema.withdrawals).where(eq(schema.withdrawals.id, w.id)))[0]).toMatchObject({ status: 'returned' });
    expect(await checkLedgerInvariants(handle.db)).toMatchObject({ totalSum: 0n, unbalancedTransactions: [], cacheMismatches: [], overdrawnUsers: [] });
  });

  it('a long-arrived payout whose answer names another withdrawal takes its turn again instead of being asked every tick', async () => {
    await settleEarlierPayouts();
    const at = (minutes: number) => ({ ...ctx, alerts: { send: () => undefined }, now: () => new Date(Date.now() + minutes * 60_000) });
    const payouts = whopPayouts(whop, dbPayoutMethodStore(ctx));
    const quiet = { info() {}, error() {}, warn() {} } as never;
    const w = await arrivedLongAgo(payouts, 20, 5);
    const before = await balanceOf(w.token);
    Object.assign(w.payout, reversed);
    const asked: string[] = [];
    const wrong = { ...payouts, payoutState: async (ref: string) => { asked.push(ref); const s = await payouts.payoutState!(ref); return s && { ...s, withdrawalId: 'wd_someone_elses' }; } };
    expect(await watchSentPayouts(at(6), wrong, quiet)).toMatchObject({ asked: 1, failed: 0, bounced: 0 });
    await watchSentPayouts(at(11), wrong, quiet);
    expect(asked).toEqual([w.payout.id]);
    expect(await balanceOf(w.token)).toBe(before);
    // The next day it is asked again; answered properly now, the return is put back once.
    expect(await watchSentPayouts(at(DAY / 60_000 + 10), payouts, quiet)).toMatchObject({ bounced: 1 });
    expect(await balanceOf(w.token)).toBe(before + 1000n);
  });

  it('a transfer recorded by hand is not asked about at Whop, and reads as paid', async () => {
    await settleEarlierPayouts();
    const payouts = whopPayouts(whop, dbPayoutMethodStore(ctx));
    const quiet = { info() {}, error() {}, warn() {} } as never;
    const { token, id } = await waitingWithdrawal();
    // Ops paid it by hand while Whop couldn't (wd:pay).
    await markWithdrawalPaid(ctx, admin, id, 'ACH-778899');
    whopCalls.length = 0;
    await watchSentPayouts({ ...ctx, now: () => new Date(Date.now() + 6 * 60_000) }, payouts, quiet);
    expect((await rowOf(id)).payoutStatus).toBe('untracked');
    await watchSentPayouts({ ...ctx, now: () => new Date(Date.now() + 120 * 60_000) }, payouts, quiet);
    expect(whopCalls).toEqual([]);
    expect(await walletWithdrawal(token, id)).toMatchObject({ status: 'paid', arrivedAt: expect.any(String) });
  });

  it('ignores an identity webhook for a check it does not know', async () => {
    expect((await identityWebhook('idpf_unknown')).statusCode).toBe(200);
  });

  it('retries failed ops alerts under real emailAlerts without double-sending or breaking payout settlement', async () => {
    await settleEarlierPayouts();
    const payouts = whopPayouts(whop, dbPayoutMethodStore(ctx));
    const quiet = { info() {}, error() {}, warn() {} } as never;
    const [origErr, origWarn] = [console.error, console.warn];
    console.error = () => {};
    console.warn = () => {};
    try {
      // 1. watchShipments: Resend 500 does NOT mark SHIPMENTS_WAITING sent; retries until 200, then deduplicates across concurrent ticks.
      const shipTok = await signIn(closed, 'ship-retry@example.com');
      await completeProfile(closed, shipTok);
      await deposit(closed, shipTok, 5000);
      const pullId = await buy(closed, shipTok, cheapPack);
      await ship(closed, shipTok, pullId);

      let resendFail = true;
      const delivered: string[] = [];
      let clockMs = Date.now() + 25 * 3_600_000;
      const makeSink = () =>
        emailAlerts(
          'key',
          'from@x',
          'ops@x',
          (async (_url: string, init: RequestInit) => {
            if (resendFail) return new Response('resend down', { status: 500 });
            delivered.push(JSON.parse(String(init.body)).subject);
            return new Response('{}', { status: 200 });
          }) as typeof fetch,
          () => clockMs,
        );
      const shipSink = makeSink();
      const shipCtx = (): CoreContext => ({ ...ctx, alerts: shipSink, now: () => new Date(clockMs) });

      await watchShipments(shipCtx(), quiet);
      expect(delivered).toEqual([]);

      resendFail = false;
      // Concurrent/duplicate ticks once Resend recovers: only ONE email goes out.
      await Promise.all([watchShipments(shipCtx(), quiet), watchShipments(shipCtx(), quiet), watchShipments(shipCtx(), quiet)]);
      expect(delivered.filter((s) => s.includes('SHIPMENTS_WAITING'))).toHaveLength(1);

      // Throttled SHIPMENTS_WAITING (after 40 routine warnings hit hourly cap) is NOT counted as failure (reminder stays set).
      clockMs += 25 * 3_600_000;
      for (let i = 0; i < ALERT_EMAILS_PER_HOUR; i++) await shipSink.send({ severity: 'warning', code: 'PRICE_FEED', message: `r ${i}` });
      const beforeThrottle = delivered.length;
      await watchShipments(shipCtx(), quiet);
      // Only ALERTS_SUPPRESSED goes out; reminder stays set so next tick inside the same hour does not re-attempt.
      expect(delivered.slice(beforeThrottle).every((s) => s.includes('ALERTS_SUPPRESSED'))).toBe(true);
      const afterThrottle = delivered.length;
      await watchShipments(shipCtx(), quiet);
      expect(delivered).toHaveLength(afterThrottle);

      // 2. watchSentPayouts: WITHDRAWALS_LATE and WITHDRAWAL_PAYOUT_STATUS_UNKNOWN retry after Resend 500 until delivered.
      delivered.length = 0;
      resendFail = true;
      const wLate = await waitingWithdrawal();
      clockMs = Date.now() + 120_000;
      await retryWithdrawalPayouts({ ...ctx, alerts: { send: () => undefined }, now: () => new Date(clockMs) }, payouts, quiet);
      const latePayout = payoutFor(wLate.id);
      Object.assign(latePayout, { status: 'in_transit', estimated_arrival_start: new Date(clockMs - 3 * 24 * 3_600_000).toISOString(), estimated_arrival_end: new Date(clockMs - 2 * 24 * 3_600_000).toISOString() });
      const payoutSink = makeSink();
      const payoutCtx = (offsetMin = 0): CoreContext => ({ ...ctx, alerts: payoutSink, now: () => new Date(clockMs + offsetMin * 60_000) });

      await watchSentPayouts(payoutCtx(6), payouts, quiet, { all: true });
      expect(delivered).toEqual([]);
      resendFail = false;
      await Promise.all([watchSentPayouts(payoutCtx(11), payouts, quiet, { all: true }), watchSentPayouts(payoutCtx(11), payouts, quiet, { all: true })]);
      expect(delivered.filter((s) => s.includes('WITHDRAWALS_LATE'))).toHaveLength(1);

      // Unknown payout status also retries after Resend 500 until delivered, then deduplicates.
      delivered.length = 0;
      resendFail = true;
      Object.assign(latePayout, { status: 'held_for_review', status_detail: null });
      await watchSentPayouts(payoutCtx(16), payouts, quiet, { all: true });
      expect(delivered).toEqual([]);
      resendFail = false;
      await watchSentPayouts(payoutCtx(21), payouts, quiet, { all: true });
      await watchSentPayouts(payoutCtx(26), payouts, quiet, { all: true });
      expect(delivered.filter((s) => s.includes('WITHDRAWAL_PAYOUT_STATUS_UNKNOWN'))).toHaveLength(1);

      // 3. Bounced payout money/ledger settlement is unaffected when alerting fails (both Resend 500 and throwing sink).
      const wBounce = await waitingWithdrawal();
      await retryWithdrawalPayouts({ ...ctx, now: () => new Date(clockMs + 30 * 60_000) }, payouts, quiet);
      const balBefore = await balanceOf(wBounce.token);
      Object.assign(payoutFor(wBounce.id), { status: 'failed', failure: { code: 'account_closed', message: 'Account closed' } });
      const throwingCtx: CoreContext = {
        ...ctx,
        alerts: { async send() { throw new Error('alert provider crashed'); } },
        now: () => new Date(clockMs + 36 * 60_000),
      };
      const bounceReport = await watchSentPayouts(throwingCtx, payouts, quiet, { all: true });
      expect(bounceReport).toMatchObject({ bounced: 1, failed: 0 });
      expect(await balanceOf(wBounce.token)).toBe(balBefore + 1000n);
      expect((await rowOf(wBounce.id)).status).toBe('returned');
      expect(await checkLedgerInvariants(handle.db)).toMatchObject({ totalSum: 0n, unbalancedTransactions: [], cacheMismatches: [], overdrawnUsers: [] });

      // The failed WITHDRAWAL_RETURNED alert is retried on the next watchSentPayouts tick even though the withdrawal is already closed, and only sent once.
      delivered.length = 0;
      resendFail = false;
      await Promise.all([watchSentPayouts(payoutCtx(41), payouts, quiet, { all: true }), watchSentPayouts(payoutCtx(41), payouts, quiet, { all: true })]);
      expect(delivered.filter((s) => s.includes('WITHDRAWAL_RETURNED'))).toHaveLength(1);
      await watchSentPayouts(payoutCtx(46), payouts, quiet, { all: true });
      expect(delivered.filter((s) => s.includes('WITHDRAWAL_RETURNED'))).toHaveLength(1);

      // 4. payouts.ts: PAYOUTS_SHORT_OF_FUNDS, WITHDRAWAL_PAYOUT_ERROR, and WITHDRAWALS_NOT_PAID retry after Resend 500 until delivered.
      delivered.length = 0;
      resendFail = true;
      const wShort = await waitingWithdrawal();
      available = '0.0';
      const shortSink = makeSink();
      const shortCtx = (min: number): CoreContext => ({ ...ctx, alerts: shortSink, now: () => new Date(Date.now() + min * 60_000) });
      // Tick 1 (25h later, past waitingWithdrawal()'s own initial alert): Resend 500 must NOT mark either reminder sent.
      await retryWithdrawalPayouts(shortCtx(25 * 60), payouts, quiet);
      expect(delivered).toEqual([]);
      // Tick 2 (5 min later): Resend recovers -> BOTH PAYOUTS_SHORT_OF_FUNDS and WITHDRAWALS_NOT_PAID are delivered once.
      resendFail = false;
      await retryWithdrawalPayouts(shortCtx(25 * 60 + 5), payouts, quiet);
      expect(delivered.filter((s) => s.includes('PAYOUTS_SHORT_OF_FUNDS'))).toHaveLength(1);
      expect(delivered.filter((s) => s.includes('WITHDRAWALS_NOT_PAID'))).toHaveLength(1);
      // Tick 3 (5 min later): reminders stay set, neither duplicates.
      await retryWithdrawalPayouts(shortCtx(25 * 60 + 10), payouts, quiet);
      expect(delivered.filter((s) => s.includes('PAYOUTS_SHORT_OF_FUNDS'))).toHaveLength(1);
      expect(delivered.filter((s) => s.includes('WITHDRAWALS_NOT_PAID'))).toHaveLength(1);

      // WITHDRAWAL_PAYOUT_ERROR also retries after Resend 500 until delivered, then deduplicates.
      delivered.length = 0;
      available = '1000.00';
      resendFail = true;
      const failingPayouts: PayoutsProvider = Object.assign(Object.create(payouts), {
        sendPayout: async () => { throw new Error('whop 503'); },
      });
      await retryWithdrawalPayouts(shortCtx(25 * 60 + 12), failingPayouts, quiet);
      expect(delivered).toEqual([]);
      resendFail = false;
      await retryWithdrawalPayouts(shortCtx(25 * 60 + 23), failingPayouts, quiet);
      expect(delivered.filter((s) => s.includes('WITHDRAWAL_PAYOUT_ERROR'))).toHaveLength(1);
      // 22 min after first failure it escalates to critical once, then deduplicates on the next tick.
      await retryWithdrawalPayouts(shortCtx(25 * 60 + 34), failingPayouts, quiet);
      expect(delivered.filter((s) => s.includes('WITHDRAWAL_PAYOUT_ERROR'))).toHaveLength(2);
      await retryWithdrawalPayouts(shortCtx(25 * 60 + 45), failingPayouts, quiet);
      expect(delivered.filter((s) => s.includes('WITHDRAWAL_PAYOUT_ERROR'))).toHaveLength(2);
      // Clean up wShort so later tests see a clean state.
      available = '1000.00';
      await retryWithdrawalPayouts(shortCtx(25 * 60 + 56), payouts, quiet);
      expect((await rowOf(wShort.id)).status).toBe('paid');
    } finally {
      console.error = origErr;
      console.warn = origWarn;
    }
  });
});

describe('History paging', () => {
  type Row = { id: string; createdAt: string; detail: { withdrawalId?: string } };
  const get = (token: string, url: string) => open.inject({ method: 'GET', url, headers: auth(token) });
  const me = async (token: string): Promise<string> => (await get(token, '/me')).json().user.id;

  /** Every id, following nextCursor to the end. */
  async function walk(token: string, path: string, field: string, limit: number, cursor: string | null = null) {
    const ids: string[] = [];
    const sizes: number[] = [];
    do {
      const res = await get(token, `${path}?limit=${limit}${cursor ? `&cursor=${cursor}` : ''}`);
      expect(res.statusCode).toBe(200);
      const page = res.json();
      ids.push(...page[field].map((r: Row) => r.id));
      sizes.push(page[field].length);
      cursor = page.nextCursor;
    } while (cursor && sizes.length < 50);
    return { ids, sizes };
  }

  // What the parcels below are said to hold, whichever tests ran before.
  beforeAll(async () => {
    const token = await signIn(closed);
    await completeProfile(closed, token);
    await deposit(closed, token, 2500);
    await buy(closed, token, cheapPack);
  });

  async function addShipments(userId: string, count: number, at: (i: number) => string) {
    const item = (await handle.db.select().from(schema.items).limit(1))[0]!;
    const pull = (await handle.db.select().from(schema.pulls).limit(1))[0]!;
    const ids = Array.from({ length: count }, () => randomUUID());
    await handle.db.insert(schema.shipments).values(
      ids.map((id, i) => ({
        id, userId, pullId: pull.id, itemId: item.id, status: 'canceled' as const, feeCents: 999n,
        recipientName: 'Pat Doe', line1: '1 Franklin St', city: 'Chapel Hill', region: 'NC', postalCode: '27514',
        createdAt: sql`${at(i)}::timestamptz`,
      })),
    );
    return ids;
  }

  it('wallet: an app that asks for no page gets the newest 50; the rest follow, each row once', async () => {
    const token = await signIn(open);
    await completeProfile(open, token);
    const userId = await me(token);
    await inTransaction(handle.db, async (tx) => {
      for (let i = 0; i < 125; i++) await postDemoFunding(tx, { userId, amount: 100n, seq: key() });
    });

    const wallet = (await get(token, '/wallet')).json();
    expect(wallet.transactions).toHaveLength(50);
    expect(wallet.nextCursor).toBe(wallet.transactions[49].id);

    const all = await walk(token, '/wallet/transactions', 'transactions', 100);
    expect(all.sizes).toEqual([100, 25]);
    expect(new Set(all.ids).size).toBe(125);
    const rest = await walk(token, '/wallet/transactions', 'transactions', 25, wallet.nextCursor);
    expect(rest.sizes).toEqual([25, 25, 25]);
    expect([...wallet.transactions.map((t: Row) => t.id), ...rest.ids]).toEqual(all.ids);

    // Money that moves while the player is paging neither repeats nor hides a row.
    await inTransaction(handle.db, (tx) => postDemoFunding(tx, { userId, amount: 100n, seq: key() }));
    expect((await walk(token, '/wallet/transactions', 'transactions', 25, wallet.nextCursor)).ids).toEqual(rest.ids);
  });

  it('wallet: the withdrawals list is the latest 20 plus those the rows point at, and an older page brings its own', async () => {
    const token = await signIn(open);
    await completeProfile(open, token);
    const userId = await me(token);
    const ids = Array.from({ length: 60 }, () => randomUUID());
    await handle.db.insert(schema.withdrawals).values(
      ids.map((id, i) => ({ id, userId, amountCents: 1000n, status: 'paid' as const, idempotencyKey: key(), createdAt: new Date(Date.UTC(2026, 0, 1, 0, i)) })),
    );
    await inTransaction(handle.db, async (tx) => {
      await postDemoFunding(tx, { userId, amount: 100_000n, seq: key() });
      for (const withdrawalId of ids) await postWithdrawalRequested(tx, { userId, amount: 1000n, withdrawalId });
    });
    const newestFirst = [...ids].reverse();

    const wallet = (await get(token, '/wallet')).json();
    expect(wallet.withdrawals.map((w: Row) => w.id)).toEqual(newestFirst.slice(0, 50));
    const older = (await get(token, `/wallet/transactions?cursor=${wallet.nextCursor}`)).json();
    expect(older.transactions).toHaveLength(11);
    expect(older.withdrawals.map((w: Row) => w.id)).toEqual(newestFirst.slice(50));
    expect(older.nextCursor).toBeNull();
  });

  it('shipments: pages hold every row once when several share a moment or differ by microseconds', async () => {
    const token = await signIn(open);
    const userId = await me(token);
    await addShipments(userId, 4, () => '2026-01-01T00:00:00.123456Z');
    await addShipments(userId, 5, (i) => `2026-01-01T00:00:00.12345${i}Z`);

    const whole = (await get(token, '/shipments')).json();
    expect(whole.shipments).toHaveLength(9);
    expect(whole.nextCursor).toBeNull();
    for (const limit of [1, 2, 3, 9]) {
      const paged = await walk(token, '/shipments', 'shipments', limit);
      expect(paged.ids).toEqual(whole.shipments.map((s: Row) => s.id));
    }
  });

  it('shipments: an app that asks for no page gets at most the newest 1,000', async () => {
    const token = await signIn(open);
    const userId = await me(token);
    const ids = await addShipments(userId, 1001, (i) => new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString());
    const res = (await get(token, '/shipments')).json();
    expect(res.shipments.map((s: Row) => s.id)).toEqual([...ids].reverse().slice(0, 1000));
    expect((await get(token, `/shipments?cursor=${res.nextCursor}`)).json().shipments.map((s: Row) => s.id)).toEqual([ids[0]]);
  });

  it("refuses limits out of range, malformed cursors and another player's", async () => {
    const [mine, theirs] = [await signIn(open), await signIn(open)];
    const theirId = await me(theirs);
    const [shipment] = await addShipments(theirId, 1, () => '2026-01-01T00:00:00Z');
    await inTransaction(handle.db, (tx) => postDemoFunding(tx, { userId: theirId, amount: 100n, seq: key() }));
    const transaction = (await get(theirs, '/wallet')).json().transactions[0].id;
    for (const [path, foreign] of [['/shipments', shipment], ['/wallet/transactions', transaction]]) {
      for (const query of ['limit=0', 'limit=101', 'limit=x', 'cursor=nope', `cursor=${foreign}`]) {
        const res = await get(mine, `${path}?${query}`);
        expect([query, res.statusCode, res.json().error.code]).toEqual([query, 400, 'VALIDATION']);
      }
      expect((await open.inject({ method: 'GET', url: path!, headers: REGION })).statusCode).toBe(401);
    }
  });
});
