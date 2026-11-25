import { generateKeyPairSync, randomBytes, randomUUID, sign as nodeSign } from 'node:crypto';
import { base58 } from '@scure/base';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { eq, sql } from 'drizzle-orm';
import { rawAll, schema } from '@rip/db';
import { createTestDb, truncateAll } from '@rip/db/testing';
import {
  ALTITUDE_USDC_ATA,
  ALTITUDE_USDC_OWNER,
  TOKEN_PROGRAM_ID,
  USDC_MATCH_WINDOW_MS,
  USDC_MINT_MAINNET,
  checkLedgerInvariants,
  ensureSystemAccounts,
  setKycStatus,
  type Alert,
  type CoreContext,
} from '@rip/core';
import { buildApp } from '../src/app';
import { headerGeoProvider, type AccountNotice } from '../src/providers';
import { manualPayouts } from '../src/manual-payouts';
import { manualKyc } from '../src/kyc';
import { buildRegistry } from '../src/registry';
import { usdcPayments, type UsdcConfig } from '../src/usdc';
import { usdcWatcher, type UsdcWatcher } from '../src/usdc-watcher';
import { payWithdrawalBySignature } from '../src/usdc-payouts';
import { creditUnmatched, ignoreUnmatched, markRefunded } from '../src/usdc-ops';
import { noPayments } from '../src/providers';
import { PUBLIC_SOLANA_RPCS, httpSolanaRpc, rpcHost } from '../src/solana-rpc';
import { testIdentity } from './identity-keys';
import { FakeCluster, makeTx, randomAddress, randomSignature } from './solana-fakes';

// USDC on Solana into the Altitude account: unique amounts, the watcher, ops by hand, USDC payouts.

const handle = createTestDb();
const alerts: Alert[] = [];
let now = new Date('2026-11-25T15:00:00.000Z');
const ctx: CoreContext = {
  db: handle.db,
  registry: buildRegistry({ FRAGRANCE_BATCH_VERIFIER: 'fixture' }),
  seedKey: randomBytes(32),
  alerts: { send: (a) => void alerts.push(a) },
  now: () => now,
};
const REGION = { 'x-dev-region': 'US-NC' };
const PASSWORD = 'correct horse battery';
const IGNORED_SENDER = randomAddress();
const cfg: UsdcConfig = {
  owner: ALTITUDE_USDC_OWNER,
  account: ALTITUDE_USDC_ATA,
  mint: USDC_MINT_MAINNET,
  display: 'owner',
  rpcUrl: 'https://rpc.test',
  ignoreSenders: new Set([IGNORED_SENDER]),
  deposits: true,
  payouts: true,
};
const ADMIN: { type: 'admin'; userId: string } = { type: 'admin', userId: '' };
const quietLog = { info() {}, warn() {}, error() {}, debug() {}, trace() {}, fatal() {}, child() { return quietLog; } } as never;

let chain: FakeCluster;
let watcher: UsdcWatcher;
let app: FastifyInstance;
const notices: Array<{ to: string; notice: AccountNotice }> = [];
const usdcDeps = { cfg, payments: usdcPayments(ctx, cfg), rpc: null as unknown as FakeCluster, watcher: null as UsdcWatcher | null };

async function signUp() {
  const email = `${randomUUID()}@test.local`;
  const start = await app.inject({ method: 'POST', url: '/auth/email/start', payload: { email, password: PASSWORD }, headers: REGION });
  const verify = await app.inject({ method: 'POST', url: '/auth/email/verify', payload: { email, code: start.json().devCode }, headers: REGION });
  const token = verify.json().token as string;
  const h = (extra: Record<string, string> = {}) => ({ authorization: `Bearer ${token}`, ...REGION, 'x-rip-client': 'web', ...extra });
  await app.inject({ method: 'PUT', url: '/me/profile', headers: h(), payload: { legalFirstName: 'Test', legalLastName: 'User', dateOfBirth: '1990-04-12' } });
  await app.inject({ method: 'PUT', url: '/me/address', headers: h(), payload: { line1: '1 Franklin St', city: 'Chapel Hill', region: 'NC', postalCode: '27514' } });
  await app.inject({ method: 'POST', url: '/me/terms', headers: h() });
  const id = (await app.inject({ method: 'GET', url: '/me', headers: h() })).json().user.id as string;
  return { id, email, h };
}
type Player = Awaited<ReturnType<typeof signUp>>;

const balance = async (p: Player) => BigInt((await app.inject({ method: 'GET', url: '/wallet', headers: p.h() })).json().balanceCents);
async function depositUsdc(p: Player, amountCents: string) {
  const res = await app.inject({ method: 'POST', url: '/wallet/deposit', headers: p.h({ 'idempotency-key': `dep-${randomUUID()}` }), payload: { amountCents, method: 'usdc' } });
  expect(res.statusCode, res.body).toBe(200);
  return res.json() as { deposit: { id: string; status: string; amountCents: string; method: string }; usdc: { address: string; amount: string; amountCents: string; mint: string; network: string; expiresAt: string } };
}
const micro = (cents: string | bigint) => BigInt(cents) * 10_000n;
const transfer = async (sig: string) => (await handle.db.select().from(schema.chainTransfers).where(eq(schema.chainTransfers.signature, sig)))[0];
const dep = async (id: string) => (await handle.db.select().from(schema.deposits).where(eq(schema.deposits.id, id)))[0]!;
/** Open USDC deposits (inserted directly, past the per-player cap) on every cent of `base`'s dollar except `skip`. */
async function fill(userId: string, base: bigint, skip: bigint[]) {
  const rows = [];
  for (let c = 1n; c <= 99n; c++) {
    if (!skip.includes(base + c)) rows.push({ userId, provider: 'usdc', amountCents: base + c, idempotencyKey: `fill-${randomUUID()}`, createdAt: now, updatedAt: now });
  }
  await handle.db.insert(schema.deposits).values(rows);
}
const invariantsOk = async () =>
  expect(await checkLedgerInvariants(handle.db)).toMatchObject({ totalSum: 0n, unbalancedTransactions: [], cacheMismatches: [], overdrawnUsers: [] });

beforeAll(async () => {
  await truncateAll();
  await ensureSystemAccounts(handle.db);
  chain = new FakeCluster({ account: cfg.account, owner: cfg.owner, mint: cfg.mint });
  chain.clock = () => now;
  usdcDeps.rpc = chain;
  watcher = usdcWatcher({ ctx, rpc: chain, payments: usdcDeps.payments, cfg, log: quietLog });
  usdcDeps.watcher = watcher;
  app = await buildApp({
    ctx,
    geo: headerGeoProvider,
    payments: noPayments,
    paymentProviders: [usdcDeps.payments],
    usdc: usdcDeps,
    withdrawalsEnabled: true,
    payouts: manualPayouts({ supportEmail: 'support@test.local' }),
    kyc: manualKyc({ alerts: ctx.alerts }),
    email: { name: 'test', async sendLoginCode() {}, async sendNotice(to, notice) { notices.push({ to, notice }); } },
    identity: (await testIdentity()).verifier,
    sessionSecret: 'x'.repeat(48),
    exposeDevCodes: true,
    web: { origins: ['http://localhost:5173'], secure: false },
    // Many sign-ups from one test IP.
    emailAuthPerIp: 1000,
    logger: false,
  });
  const [admin] = await handle.db.insert(schema.users).values({ email: 'admin@rip.local', role: 'admin' }).returning();
  ADMIN.userId = admin!.id;
});

afterAll(async () => {
  watcher.stop();
  await app.close();
  await handle.close();
});

beforeEach(() => {
  alerts.length = 0;
});

describe('USDC deposits: what the player is asked to send', () => {
  it('Add funds offers USDC and nothing else while there is no card processor', async () => {
    const p = await signUp();
    const w = (await app.inject({ method: 'GET', url: '/wallet', headers: p.h() })).json();
    expect(w).toMatchObject({ depositsEnabled: true, depositMethods: ['usdc'], payoutMethods: ['usdc_solana', 'bank'], payoutDestination: { method: 'bank', address: null } });
    // A client that only knows cards is told deposits are closed, as before.
    const card = await app.inject({ method: 'POST', url: '/wallet/deposit', headers: p.h({ 'idempotency-key': 'old-client' }), payload: { amountCents: '5000' } });
    expect(card.statusCode).toBe(451);
    expect(card.json().error.code).toBe('FEATURE_DISABLED');
  });

  it('each deposit asks for its own exact amount, never a round one, never less than asked', async () => {
    let p = await signUp();
    const seen = new Set<string>();
    for (let i = 0; i < 30; i++) {
      if (i > 0 && i % 5 === 0) p = await signUp(); // five open at a time per player
      const d = await depositUsdc(p, '5000');
      const cents = BigInt(d.deposit.amountCents);
      expect(cents > 5000n && cents < 5100n).toBe(true);
      expect(cents % 100n).not.toBe(0n);
      expect(seen.has(d.deposit.amountCents)).toBe(false);
      seen.add(d.deposit.amountCents);
      expect(d.usdc).toMatchObject({ network: 'solana', mint: USDC_MINT_MAINNET, address: ALTITUDE_USDC_OWNER, amountCents: d.deposit.amountCents });
      expect(d.usdc.amount).toBe(`${cents / 100n}.${(cents % 100n).toString().padStart(2, '0')}`);
      expect(new Date(d.usdc.expiresAt).getTime()).toBe(now.getTime() + 30 * 60_000);
    }
    // A request with cents is rounded up to the dollar first: always enough for what was asked.
    p = await signUp();
    const odd = await depositUsdc(p, '1347');
    expect(BigInt(odd.deposit.amountCents) > 1400n && BigInt(odd.deposit.amountCents) < 1500n).toBe(true);
    // The same request replayed gets the same deposit and amount.
    const key = `same-${randomUUID()}`;
    const a = await app.inject({ method: 'POST', url: '/wallet/deposit', headers: p.h({ 'idempotency-key': key }), payload: { amountCents: '2500', method: 'usdc' } });
    const b = await app.inject({ method: 'POST', url: '/wallet/deposit', headers: p.h({ 'idempotency-key': key }), payload: { amountCents: '2500', method: 'usdc' } });
    expect(b.json().deposit).toEqual(a.json().deposit);
    // A reopened screen gets the instructions back.
    const again = (await app.inject({ method: 'GET', url: `/wallet/deposits/${a.json().deposit.id}`, headers: p.h() })).json();
    expect(again.deposit.usdc).toMatchObject({ amount: a.json().usdc.amount, address: ALTITUDE_USDC_OWNER });
  });

  it('when every cent of a dollar is taken, the next deposit moves up a dollar', async () => {
    const filler = await signUp();
    await fill(filler.id, 77700n, []);
    const p = await signUp();
    const next = await depositUsdc(p, '77700');
    expect(BigInt(next.deposit.amountCents) > 77800n && BigInt(next.deposit.amountCents) < 77900n).toBe(true);
  });
});

describe('USDC deposits: the watcher', () => {
  it('credits the exact amount once it is on-chain, and only once', async () => {
    const p = await signUp();
    const before = await balance(p);
    const d = await depositUsdc(p, '2500');
    const sig = chain.send(micro(d.deposit.amountCents), { at: new Date(now.getTime() + 60_000) });
    const r = await watcher.pass();
    expect(r).toMatchObject({ credited: 1, unmatched: 0 });
    expect(await balance(p)).toBe(before + BigInt(d.deposit.amountCents));
    expect(await dep(d.deposit.id)).toMatchObject({ status: 'succeeded', providerRef: sig });
    expect(await transfer(sig)).toMatchObject({ status: 'credited', depositId: d.deposit.id, direction: 'in', amountMicro: micro(d.deposit.amountCents) });
    // Unplayed: it must be played before it can be withdrawn.
    const [u] = await handle.db.select({ unplayed: schema.users.unplayedDepositCents }).from(schema.users).where(eq(schema.users.id, p.id));
    expect(u!.unplayed).toBe(BigInt(d.deposit.amountCents));
    // Reading everything again from the start credits nothing more.
    await handle.db.update(schema.chainCursors).set({ lastSignature: null });
    await handle.db.update(schema.chainTransfers).set({ status: 'received' }).where(eq(schema.chainTransfers.signature, sig));
    await watcher.pass();
    expect(await balance(p)).toBe(before + BigInt(d.deposit.amountCents));
    expect(await transfer(sig)).toMatchObject({ status: 'credited' });
    // The client's poll sees it.
    const polled = (await app.inject({ method: 'GET', url: `/wallet/deposits/${d.deposit.id}`, headers: p.h() })).json();
    expect(polled.deposit).toMatchObject({ status: 'succeeded', usdc: null });
    await invariantsOk();
  });

  it("\"I've sent it\" reads the chain right away", async () => {
    const p = await signUp();
    const d = await depositUsdc(p, '1000');
    chain.send(micro(d.deposit.amountCents), { lookup: true });
    const res = await app.inject({ method: 'POST', url: `/wallet/deposits/${d.deposit.id}/check`, headers: p.h() });
    expect(res.statusCode).toBe(200);
    expect(res.json().deposit.status).toBe('succeeded');
  });

  it('never credits a different amount: it waits for ops, who credit it by hand once', async () => {
    const p = await signUp();
    const before = await balance(p);
    const d = await depositUsdc(p, '5300');
    const wrong = BigInt(d.deposit.amountCents) + 1n;
    const sig = chain.send(micro(wrong));
    await watcher.pass();
    expect(await dep(d.deposit.id)).toMatchObject({ status: 'pending', providerRef: null });
    expect(await transfer(sig)).toMatchObject({ status: 'unmatched' });
    expect(alerts.find((a) => a.code === 'USDC_UNMATCHED')?.severity).toBe('critical');
    expect(await balance(p)).toBe(before);

    const credited = await creditUnmatched(ctx, ADMIN, sig, p.id);
    expect(credited).toMatchObject({ status: 'succeeded', amountCents: wrong, providerRef: sig });
    expect(await balance(p)).toBe(before + wrong);
    expect(await transfer(sig)).toMatchObject({ status: 'manual_credit', depositId: credited.id });
    await expect(creditUnmatched(ctx, ADMIN, sig, p.id)).rejects.toThrow(/manual_credit, not unmatched/);
    // The watcher reading it again changes nothing.
    await handle.db.update(schema.chainCursors).set({ lastSignature: null });
    await watcher.pass();
    expect(await balance(p)).toBe(before + wrong);
    await invariantsOk();
  });

  it('round amounts, fractions of a cent, other tokens, failed transactions and ignored senders are never credited', async () => {
    const p = await signUp();
    const before = await balance(p);
    const d = await depositUsdc(p, '3000');
    const round = chain.send(3000n * 10_000n);
    const fraction = chain.send(micro(d.deposit.amountCents) + 1n);
    const fake = chain.send(micro(d.deposit.amountCents), { mint: randomAddress(), to: randomAddress() });
    const failed = chain.send(micro(d.deposit.amountCents), { err: { InstructionError: [0, 'Custom'] } });
    const ignored = chain.send(micro(d.deposit.amountCents), { from: IGNORED_SENDER });
    await watcher.pass();
    expect(await transfer(round)).toMatchObject({ status: 'unmatched' });
    expect(await transfer(fraction)).toMatchObject({ status: 'unmatched' });
    expect(await transfer(failed)).toMatchObject({ status: 'ignored', direction: 'none' });
    expect(await transfer(ignored)).toMatchObject({ status: 'ignored' });
    // A token sent to another account isn't ours to read at all (the fake one never touched our account).
    expect(await transfer(fake)).toBeUndefined();
    expect(await dep(d.deposit.id)).toMatchObject({ status: 'pending' });
    expect(await balance(p)).toBe(before);
    await ignoreUnmatched(ctx, ADMIN, round, 'our own top-up');
    expect(await transfer(round)).toMatchObject({ status: 'ignored', note: 'our own top-up' });
  });

  it('a fake token sent into our own account is flagged, not counted', async () => {
    const fakeMint = randomAddress();
    const sig = chain.add(
      (await import('./solana-fakes')).makeTx({
        signature: randomSignature(),
        slot: 99_999,
        blockTime: now,
        moves: [
          { account: randomAddress(), owner: randomAddress(), mint: fakeMint, pre: 10n ** 12n, post: 10n ** 12n - 5_000_000n },
          { account: randomAddress(), owner: ALTITUDE_USDC_OWNER, mint: fakeMint, pre: null, post: 5_000_000n },
          // touch our USDC account without changing it, so the watcher reads this transaction
          { account: ALTITUDE_USDC_ATA, owner: ALTITUDE_USDC_OWNER, mint: USDC_MINT_MAINNET, pre: chain.balance() || null, post: chain.balance() || null },
        ],
      }),
      [ALTITUDE_USDC_ATA],
    );
    await watcher.pass();
    expect(await transfer(sig)).toMatchObject({ status: 'ignored', direction: 'none', amountMicro: 0n });
    expect(alerts.some((a) => a.code === 'USDC_ACCOUNT_WARNING' && a.message.includes(fakeMint))).toBe(true);
  });

  it('a late transfer matches within 72 hours; after that the deposit closes and the transfer waits for ops', async () => {
    const p = await signUp();
    const late = await depositUsdc(p, '4000');
    chain.send(micro(late.deposit.amountCents), { at: new Date(now.getTime() + 70 * 3_600_000) });
    const tooLate = await depositUsdc(p, '4000');
    const start = now;
    now = new Date(start.getTime() + USDC_MATCH_WINDOW_MS + 60_000);
    try {
      const sig = chain.send(micro(tooLate.deposit.amountCents), { at: now });
      const r = await watcher.pass();
      expect(await dep(late.deposit.id)).toMatchObject({ status: 'succeeded' });
      expect(await dep(tooLate.deposit.id)).toMatchObject({ status: 'failed', failureReason: 'expired: no matching USDC transfer arrived' });
      expect(await transfer(sig)).toMatchObject({ status: 'unmatched' });
      expect(r.expired).toBeGreaterThan(0);
    } finally {
      now = start;
    }
  });

  it('an amount stays reserved for 72 hours even after its deposit closed: a second send can never pay someone else', async () => {
    const a = await signUp();
    const d = await depositUsdc(a, '6100');
    await handle.db.update(schema.deposits).set({ status: 'failed', failureReason: 'test' }).where(eq(schema.deposits.id, d.deposit.id));
    // Every other cent of $61 taken but one: the closed deposit's amount is still not handed out.
    const taken = BigInt(d.deposit.amountCents);
    const free = taken === 6199n ? 6198n : 6199n;
    const filler = await signUp();
    await fill(filler.id, 6100n, [taken, free]);
    const b = await signUp();
    expect((await depositUsdc(b, '6100')).deposit.amountCents).toBe(free.toString());
    expect(BigInt((await depositUsdc(b, '6100')).deposit.amountCents) > 6200n).toBe(true);
  });

  it('five open USDC deposits per player at a time (amounts are never limited)', async () => {
    const p = await signUp();
    for (let i = 0; i < 5; i++) await depositUsdc(p, '250000');
    const sixth = await app.inject({ method: 'POST', url: '/wallet/deposit', headers: p.h({ 'idempotency-key': `dep-${randomUUID()}` }), payload: { amountCents: '1000', method: 'usdc' } });
    expect(sixth.statusCode).toBe(429);
  });

  it('a deposit made after the transfer can never take it', async () => {
    const p = await signUp();
    const d = await depositUsdc(p, '7300');
    // The transfer landed a minute before this deposit was made: someone else's stray send.
    const sig = chain.send(micro(d.deposit.amountCents), { at: new Date(now.getTime() - 60_000) });
    await watcher.pass();
    expect(await transfer(sig)).toMatchObject({ status: 'unmatched' });
    expect(await dep(d.deposit.id)).toMatchObject({ status: 'pending', providerRef: null });
  });

  it('a credit interrupted after the claim is finished by the next pass, not left pending', async () => {
    const p = await signUp();
    const before = await balance(p);
    const d = await depositUsdc(p, '7400');
    const sig = chain.send(micro(d.deposit.amountCents));
    // As if the last pass claimed the deposit and recorded the transfer, then died before settling.
    await handle.db.update(schema.deposits).set({ providerRef: sig }).where(eq(schema.deposits.id, d.deposit.id));
    await watcher.pass();
    expect(await dep(d.deposit.id)).toMatchObject({ status: 'succeeded', providerRef: sig });
    expect(await transfer(sig)).toMatchObject({ status: 'credited', depositId: d.deposit.id });
    expect(await balance(p)).toBe(before + BigInt(d.deposit.amountCents));
    await invariantsOk();
  });

  it('reconciling from ops never credits anything', async () => {
    const p = await signUp();
    const d = await depositUsdc(p, '7500');
    const sig = chain.send(micro(d.deposit.amountCents));
    const r = await watcher.reconcile({ readOnly: true });
    expect(r.ok).toBe(false); // the chain is ahead of the records: it says so instead of reading on
    expect(await transfer(sig)).toBeUndefined();
    expect(await dep(d.deposit.id)).toMatchObject({ status: 'pending' });
    await watcher.pass();
    expect(await dep(d.deposit.id)).toMatchObject({ status: 'succeeded' });
  });

  it('a pass that lost its lease stops instead of working beside the new owner', async () => {
    const p = await signUp();
    const d = await depositUsdc(p, '7600');
    chain.send(micro(d.deposit.amountCents));
    const realTx = chain.transaction.bind(chain);
    chain.transaction = async (s) => {
      // Another process takes over while this pass is reading.
      await handle.db.update(schema.chainCursors).set({ leaseOwner: 'someone-else' });
      return realTx(s);
    };
    try {
      await expect(watcher.pass()).rejects.toThrow(/lost the watcher lease/);
    } finally {
      chain.transaction = realTx;
      await handle.db.update(schema.chainCursors).set({ leaseOwner: null, leaseUntil: null });
    }
    await watcher.pass();
    expect(await dep(d.deposit.id)).toMatchObject({ status: 'succeeded' });
  });

  it('money for a deleted account is not credited, and ops are told to send it back', async () => {
    const p = await signUp();
    const d = await depositUsdc(p, '2000');
    await handle.db.update(schema.users).set({ deletedAt: now }).where(eq(schema.users.id, p.id));
    const sig = chain.send(micro(d.deposit.amountCents));
    await watcher.pass();
    expect(await dep(d.deposit.id)).toMatchObject({ status: 'failed' });
    expect(await transfer(sig)).toMatchObject({ status: 'unmatched' });
    const alert = alerts.find((a) => a.code === 'DEPOSIT_REFUND_FAILED');
    expect(alert?.message).toMatch(/NOT REFUNDED: send it back by hand from Altitude/);
    // Ops send it back from Altitude, then record it (checked on-chain).
    const back = chain.pay(micro(d.deposit.amountCents), randomAddress());
    await watcher.pass();
    await expect(markRefunded(ctx, chain, cfg, ADMIN, sig, chain.pay(1n, randomAddress()))).rejects.toThrow(/refund sent 1 base units/);
    // It went to an address the player gave, not the sending wallet: that has to be said.
    await expect(markRefunded(ctx, chain, cfg, ADMIN, sig, back)).rejects.toThrow(/--to-other-address/);
    await markRefunded(ctx, chain, cfg, ADMIN, sig, back, { toOtherAddress: true });
    expect(await transfer(sig)).toMatchObject({ status: 'refunded' });
    // One refund closes one transfer.
    const second = chain.send(micro(d.deposit.amountCents) + 3n);
    await watcher.pass();
    await expect(markRefunded(ctx, chain, cfg, ADMIN, second, back, { toOtherAddress: true })).rejects.toThrow(/already closed transfer/);
    await invariantsOk();
  });

  it('a pass that crashes midway is finished by the next one, without paying twice', async () => {
    await watcher.pass(); // nothing left over from earlier tests
    const p = await signUp();
    const before = await balance(p);
    const d1 = await depositUsdc(p, '1500');
    const d2 = await depositUsdc(p, '1600');
    chain.send(micro(d1.deposit.amountCents));
    chain.send(micro(d2.deposit.amountCents));
    // The RPC dies on the second transaction.
    const realTx = chain.transaction.bind(chain);
    let n = 0;
    chain.transaction = async (s) => {
      if (++n === 2) throw new Error('rpc died');
      return realTx(s);
    };
    await expect(watcher.pass()).rejects.toThrow('rpc died');
    chain.transaction = realTx;
    expect(await balance(p)).toBe(before + BigInt(d1.deposit.amountCents));
    await watcher.pass();
    expect(await balance(p)).toBe(before + BigInt(d1.deposit.amountCents) + BigInt(d2.deposit.amountCents));
    await invariantsOk();
  });

  it('one pass at a time: a second process waits for the lease', async () => {
    const other = usdcWatcher({ ctx, rpc: chain, payments: usdcDeps.payments, cfg, log: quietLog });
    const [a, b] = await Promise.all([watcher.pass(), other.pass()]);
    expect([a.skipped, b.skipped].filter(Boolean)).toHaveLength(1);
  });

  it('a stalled watcher alerts, and reports itself unhealthy', async () => {
    const start = now;
    now = new Date(start.getTime() + 10 * 60_000);
    try {
      chain.failNext = 100;
      await expect(watcher.pass()).rejects.toThrow();
      chain.failNext = 0;
      expect(alerts.some((a) => a.code === 'USDC_WATCHER_STALLED')).toBe(true);
      const health = (await app.inject({ method: 'GET', url: '/health/usdc' })).json();
      expect(health).toMatchObject({ enabled: true, ok: false });
      await watcher.pass();
      expect((await app.inject({ method: 'GET', url: '/health/usdc' })).json()).toMatchObject({ ok: true, lagSeconds: 0 });
    } finally {
      chain.failNext = 0;
      now = start;
    }
  });

  it('reconciles: the chain, the recorded transfers and the credited deposits agree, and a gap alerts', async () => {
    await watcher.pass();
    // Leftovers from earlier tests must be settled first: credit or ignore every unmatched transfer.
    const open = await handle.db.select().from(schema.chainTransfers).where(eq(schema.chainTransfers.status, 'unmatched'));
    for (const t of open) await ignoreUnmatched(ctx, ADMIN, t.signature, 'test leftovers');
    const ok = await watcher.reconcile();
    expect(ok.problems).toEqual([]);
    expect(BigInt(ok.onChainMicro)).toBe(chain.balance());
    chain.balanceOverride = chain.balance() + 1n;
    try {
      const bad = await watcher.reconcile();
      expect(bad.ok).toBe(false);
      expect(alerts.some((a) => a.code === 'USDC_RECONCILE_MISMATCH')).toBe(true);
    } finally {
      chain.balanceOverride = null;
    }
    chain.extraTokenAccounts = [{ address: randomAddress(), amount: 5n }];
    try {
      expect((await watcher.reconcile()).problems.join()).toMatch(/another token account of ours/);
    } finally {
      chain.extraTokenAccounts = [];
    }
  });
});

describe('Withdrawals in USDC', () => {
  async function verifiedPlayerWithCash(cents: string) {
    const p = await signUp();
    const d = await depositUsdc(p, cents);
    chain.send(micro(d.deposit.amountCents));
    await watcher.pass();
    await setKycStatus(ctx, p.id, 'verified', 'test');
    // As if they had played it through.
    await handle.db.update(schema.users).set({ unplayedDepositCents: 0n }).where(eq(schema.users.id, p.id));
    return p;
  }

  it('the saved address is checked, needs a recent sign-in, and the player is emailed', async () => {
    const p = await verifiedPlayerWithCash('5000');
    const put = (address: string) => app.inject({ method: 'PUT', url: '/me/payout-destination', headers: p.h(), payload: { method: 'usdc_solana', address } });
    expect((await put('not-an-address-at-all-not-an-address')).json().error.code).toBe('VALIDATION');
    expect((await put(ALTITUDE_USDC_OWNER)).json().error.message).toMatch(/Wildcard's address/);
    expect((await put(USDC_MINT_MAINNET)).json().error.message).toMatch(/isn't a wallet/);
    const tokenAccount = randomAddress();
    chain.owners.set(tokenAccount, { owner: TOKEN_PROGRAM_ID, executable: false });
    expect((await put(tokenAccount)).json().error.message).toMatch(/token account/);
    const mine = randomAddress();
    const ok = await put(mine);
    expect(ok.statusCode, ok.body).toBe(200);
    expect(ok.json().payoutDestination).toEqual({ method: 'usdc_solana', address: mine });
    expect(notices.at(-1)).toMatchObject({ to: p.email, notice: { kind: 'payout_destination_changed', destination: `USDC on Solana to ${mine}` } });
    // An old session can't redirect withdrawals.
    const start = now;
    now = new Date(start.getTime() + 11 * 60_000);
    try {
      const stale = await put(randomAddress());
      expect(stale.json().error.code).toBe('REAUTH_REQUIRED');
    } finally {
      now = start;
    }
  });

  it('a withdrawal keeps the address it was requested with, and is marked paid only when the chain shows exactly that payment', async () => {
    const p = await verifiedPlayerWithCash('5000');
    const to = randomAddress();
    await app.inject({ method: 'PUT', url: '/me/payout-destination', headers: p.h(), payload: { method: 'usdc_solana', address: to } });
    const req = await app.inject({ method: 'POST', url: '/wallet/withdrawals', headers: p.h({ 'idempotency-key': `wd-${randomUUID()}` }), payload: { amountCents: '2000' } });
    expect(req.statusCode, req.body).toBe(200);
    const w = req.json().withdrawal;
    expect(w).toMatchObject({ payoutMethod: 'usdc_solana', payoutAddress: to, status: 'requested' });
    // Changing the saved address afterwards doesn't move this withdrawal.
    await app.inject({ method: 'PUT', url: '/me/payout-destination', headers: p.h(), payload: { method: 'usdc_solana', address: randomAddress() } });

    const wrongAmount = chain.pay(micro(1999n), to);
    const wrongPerson = chain.pay(micro(2000n), randomAddress());
    const failed = chain.pay(micro(2000n), to, { err: { InstructionError: [0, 'Custom'] } });
    const notFromUs = chain.add(
      (await import('./solana-fakes')).makeTx({
        signature: randomSignature(),
        slot: 123_456,
        blockTime: now,
        moves: [
          { account: randomAddress(), owner: randomAddress(), mint: USDC_MINT_MAINNET, pre: 10n ** 10n, post: 10n ** 10n - micro(2000n) },
          { account: randomAddress(), owner: to, mint: USDC_MINT_MAINNET, pre: null, post: micro(2000n) },
        ],
      }),
      [],
    );
    for (const [sig, why] of [
      [wrongAmount, /received 19990000 base units/],
      [wrongPerson, /no USDC went to/],
      [failed, /failed on-chain/],
      [notFromUs, /did not come from Wildcard's account/],
      [randomSignature(), /not found/],
    ] as const) {
      await expect(payWithdrawalBySignature(ctx, chain, cfg, ADMIN, w.id, sig)).rejects.toThrow(why);
    }
    const good = chain.pay(micro(2000n), to);
    await watcher.pass();
    const paid = await payWithdrawalBySignature(ctx, chain, cfg, ADMIN, w.id, good);
    expect(paid).toMatchObject({ status: 'paid', reference: good });
    expect(await transfer(good)).toMatchObject({ status: 'payout', withdrawalId: w.id });
    // One transaction pays one withdrawal.
    const req2 = await app.inject({ method: 'POST', url: '/wallet/withdrawals', headers: p.h({ 'idempotency-key': `wd-${randomUUID()}` }), payload: { amountCents: '1000' } });
    await expect(payWithdrawalBySignature(ctx, chain, cfg, ADMIN, req2.json().withdrawal.id, good)).rejects.toThrow(/already paid withdrawal/);
    const listed = (await app.inject({ method: 'GET', url: '/wallet', headers: p.h() })).json().withdrawals;
    expect(listed.find((x: { id: string }) => x.id === w.id)).toMatchObject({ status: 'paid', payoutSignature: good });
    await invariantsOk();
  });

  it('bank stays the default, and a bank withdrawal is never checked on-chain', async () => {
    const p = await verifiedPlayerWithCash('3000');
    const req = await app.inject({ method: 'POST', url: '/wallet/withdrawals', headers: p.h({ 'idempotency-key': `wd-${randomUUID()}` }), payload: { amountCents: '1000' } });
    expect(req.json().withdrawal).toMatchObject({ payoutMethod: 'bank', payoutAddress: null });
    await expect(payWithdrawalBySignature(ctx, chain, cfg, ADMIN, req.json().withdrawal.id, randomSignature())).rejects.toThrow(/bank transfer/);
  });
});

describe('the database backs the rules up', () => {
  it('two open USDC deposits can never ask for the same amount', async () => {
    const p = await signUp();
    const d = await depositUsdc(p, '8800');
    await expect(
      handle.db.insert(schema.deposits).values({ userId: p.id, provider: 'usdc', amountCents: BigInt(d.deposit.amountCents), idempotencyKey: 'x' }),
    ).rejects.toThrow();
    const n = await rawAll(handle.db, sql`select count(*) as n from deposits where provider = 'usdc' and amount_cents = ${BigInt(d.deposit.amountCents)}`);
    expect(n[0]).toMatchObject({ n: 1 });
  });
});

describe('USDC settings', () => {
  const prod = {
    DB_MODE: 'd1', D1_GATEWAY_SECRET: 'g'.repeat(40), DEPLOY_VERSION_TS: '1',
    SESSION_SECRET: 'x'.repeat(48),
    SEED_ENCRYPTION_KEY: 'k',
    NODE_ENV: 'production',
    APPLE_TEAM_ID: 'T',
    APPLE_KEY_ID: 'K',
    APPLE_PRIVATE_KEY: 'pem',
    GEOIP_PROVIDER: 'cloudflare',
    ORIGIN_SECRET: 's'.repeat(32),
    EMAIL_PROVIDER: 'resend',
    RESEND_API_KEY: 're',
    EMAIL_FROM: 'a@b.co',
    PAYMENTS_PROVIDER: 'none',
    PAYOUTS_PROVIDER: 'manual',
    SUPPORT_EMAIL: 's@b.co',
    WITHDRAWALS_ENABLED: 'true',
    KYC_PROVIDER: 'manual',
  };
  const on = { USDC_DEPOSITS: 'on', USDC_PAYOUTS: 'on', USDC_RECEIVE_ADDRESS: ALTITUDE_USDC_OWNER, SOLANA_RPC_URL: 'https://mainnet.helius-rpc.com/?api-key=k' };

  it('production runs only on the pinned Altitude address and Circle USDC', async () => {
    const { loadEnv } = await import('../src/env');
    const { usdcConfigFromEnv, isPinnedProductionConfig } = await import('../src/usdc');
    const env = loadEnv({ ...prod, ...on });
    const c = usdcConfigFromEnv(env)!;
    expect(c).toMatchObject({ owner: ALTITUDE_USDC_OWNER, account: ALTITUDE_USDC_ATA, mint: USDC_MINT_MAINNET, deposits: true, payouts: true });
    expect(isPinnedProductionConfig(c)).toBe(true);
    expect(() => loadEnv({ ...prod, ...on, USDC_RECEIVE_ADDRESS: randomAddress() })).toThrow(/USDC_RECEIVE_ADDRESS must be RCQn/);
    expect(() => loadEnv({ ...prod, ...on, USDC_MINT: randomAddress() })).toThrow(/USDC_MINT can only be changed outside production/);
    // No RPC URL set: the keyless public endpoints. Any http:// one is refused in production.
    expect(usdcConfigFromEnv(loadEnv({ ...prod, ...on, SOLANA_RPC_URL: undefined }))!.rpcUrl).toBe(PUBLIC_SOLANA_RPCS);
    expect(() => loadEnv({ ...prod, ...on, SOLANA_RPC_URL: 'http://insecure.example' })).toThrow(/https/);
    expect(() => loadEnv({ ...prod, ...on, SOLANA_RPC_URL: 'https://a.example,http://insecure.example' })).toThrow(/https/);
    expect(() => loadEnv({ ...prod, ...on, SOLANA_RPC_URL: 'https://a.example,not a url' })).toThrow(/SOLANA_RPC_URL/);
    expect(() => loadEnv({ ...prod, ...on, USDC_IGNORE_SENDERS: 'nope' })).toThrow(/USDC_IGNORE_SENDERS/);
    expect(() => loadEnv({ ...prod, ...on, USDC_IGNORE_SENDERS: ALTITUDE_USDC_OWNER })).toThrow(/must not include our own/);
    // Coinflow settles into the same account: its settlement wallet must be ignored first.
    const coinflow = { PAYMENTS_PROVIDER: 'coinflow', COINFLOW_API_KEY: 'cf-api-key', COINFLOW_MERCHANT_ID: 'wildcard', COINFLOW_WEBHOOK_KEY: 'cf-webhook-key', COINFLOW_RETURN_URL_WEB: 'https://app.ripwildcard.com/wallet/return' };
    expect(() => loadEnv({ ...prod, ...on, ...coinflow })).toThrow(/settlement wallet in USDC_IGNORE_SENDERS/);
    expect(usdcConfigFromEnv(loadEnv({ ...prod, ...on, ...coinflow, USDC_IGNORE_SENDERS: randomAddress() }))!.ignoreSenders.size).toBe(1);
    // Off: nothing is required, and nothing is offered.
    expect(usdcConfigFromEnv(loadEnv({ ...prod, USDC_RECEIVE_ADDRESS: ALTITUDE_USDC_OWNER }))).toBeNull();
    // Outside production a devnet mint and owner are allowed (end-to-end tests on devnet).
    const devOwner = randomAddress();
    const dev = usdcConfigFromEnv(loadEnv({ DB_MODE: 'd1', D1_GATEWAY_SECRET: 'g'.repeat(40), DEPLOY_VERSION_TS: '1', SESSION_SECRET: 'x'.repeat(48), SEED_ENCRYPTION_KEY: 'k', ...on, USDC_RECEIVE_ADDRESS: devOwner, USDC_MINT: randomAddress(), SOLANA_RPC_URL: 'http://localhost:8899' }))!;
    expect(isPinnedProductionConfig(dev)).toBe(false);
  });

  it('a failing RPC endpoint hands over to the next one, and "not found" is an answer, not a failure', async () => {
    const hits: string[] = [];
    const answer = (result: unknown) => new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result }), { status: 200 });
    const fakeFetch = (async (url: string) => {
      hits.push(new URL(url).host);
      if (url.includes('down')) return new Response('busy', { status: 429 });
      if (url.includes('refuses')) return new Response('no', { status: 403 });
      return answer(null);
    }) as unknown as typeof fetch;
    const rpc = httpSolanaRpc('https://down.example,https://refuses.example,https://up.example', { fetch: fakeFetch, attempts: 6 });
    expect(await rpc.transaction('sig')).toBeNull();
    expect(hits).toEqual(['down.example', 'refuses.example', 'up.example']);
    // The endpoint that answered stays in use.
    expect(await rpc.transaction('sig')).toBeNull();
    expect(hits.at(-1)).toBe('up.example');
    expect(hits.length).toBe(4);
    expect(rpcHost('https://mainnet.helius-rpc.com/?api-key=secret,https://solana-rpc.publicnode.com')).toBe('mainnet.helius-rpc.com,solana-rpc.publicnode.com');
  });
});

describe('Linked wallets: sign once, then any amount from that wallet is yours', () => {
  /** A real ed25519 wallet (node:crypto), like Phantom holds. */
  function wallet() {
    const { publicKey, privateKey } = generateKeyPairSync('ed25519');
    const raw = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32);
    return { address: base58.encode(raw), sign: (msg: string) => nodeSign(null, Buffer.from(msg, 'utf8'), privateKey).toString('base64') };
  }
  async function link(p: Player, w = wallet()) {
    const start = await app.inject({ method: 'POST', url: '/wallet/linked-wallets/start', headers: p.h() });
    expect(start.statusCode, start.body).toBe(200);
    const { token, url } = start.json() as { token: string; url: string };
    expect(url).toBe(`http://localhost:5173/link-wallet#t=${token}`);
    const ch = await app.inject({ method: 'POST', url: '/wallet/link/challenge', payload: { token, address: w.address } });
    expect(ch.statusCode, ch.body).toBe(200);
    const { message } = ch.json() as { message: string };
    expect(message).toContain(`Wallet: ${w.address}`);
    const done = await app.inject({ method: 'POST', url: '/wallet/link/complete', payload: { token, signature: w.sign(message) } });
    expect(done.statusCode, done.body).toBe(200);
    return { ...w, token };
  }

  it('links a wallet with a valid signature, and lists it on the wallet', async () => {
    const p = await signUp();
    const w = await link(p);
    const wal = (await app.inject({ method: 'GET', url: '/wallet', headers: p.h() })).json();
    expect(wal.walletLinking).toBe(true);
    expect(wal.linkedWallets.map((x: { address: string }) => x.address)).toEqual([w.address]);
    expect(wal.usdcReceive).toEqual({ network: 'solana', token: 'USDC', mint: USDC_MINT_MAINNET, address: ALTITUDE_USDC_OWNER });
    // The code is single-use.
    const again = await app.inject({ method: 'POST', url: '/wallet/link/challenge', payload: { token: w.token, address: w.address } });
    expect(again.statusCode).toBe(409);
  });

  it('refuses a wrong signature, a stale code, a vault address and a wallet linked elsewhere', async () => {
    const p = await signUp();
    const w = wallet();
    const other = wallet();
    const start = async () => (await app.inject({ method: 'POST', url: '/wallet/linked-wallets/start', headers: p.h() })).json().token as string;
    // Signed by a different key.
    let token = await start();
    let { message } = (await app.inject({ method: 'POST', url: '/wallet/link/challenge', payload: { token, address: w.address } })).json();
    let res = await app.inject({ method: 'POST', url: '/wallet/link/complete', payload: { token, signature: other.sign(message) } });
    expect(res.statusCode).toBe(400);
    // Right key, different message.
    res = await app.inject({ method: 'POST', url: '/wallet/link/complete', payload: { token, signature: w.sign(`${message}\nextra`) } });
    expect(res.statusCode).toBe(400);
    // Expired.
    token = await start();
    ({ message } = (await app.inject({ method: 'POST', url: '/wallet/link/challenge', payload: { token, address: w.address } })).json());
    now = new Date(now.getTime() + 16 * 60_000);
    res = await app.inject({ method: 'POST', url: '/wallet/link/complete', payload: { token, signature: w.sign(message) } });
    expect(res.statusCode).toBe(409);
    // Wildcard's own vault (off the curve: nobody holds a key) and garbage.
    token = await start();
    res = await app.inject({ method: 'POST', url: '/wallet/link/challenge', payload: { token, address: ALTITUDE_USDC_OWNER } });
    expect(res.statusCode).toBe(400);
    res = await app.inject({ method: 'POST', url: '/wallet/link/challenge', payload: { token, address: 'x'.repeat(40) } });
    expect(res.statusCode).toBe(400);
    // Someone else's wallet.
    const q = await signUp();
    await link(q, other);
    res = await app.inject({ method: 'POST', url: '/wallet/link/challenge', payload: { token, address: other.address } });
    expect(res.statusCode).toBe(409);
    expect((await app.inject({ method: 'GET', url: '/wallet', headers: p.h() })).json().linkedWallets).toEqual([]);
  });

  it('credits any amount sent from a linked wallet, once', async () => {
    const p = await signUp();
    const w = await link(p);
    const before = await balance(p);
    const sig = chain.send(3700n * 10_000n, { from: w.address });
    // "I've sent it" reads the chain now.
    const check = await app.inject({ method: 'POST', url: '/wallet/usdc/check', headers: p.h() });
    expect(BigInt(check.json().balanceCents)).toBe(before + 3700n);
    await watcher.pass();
    expect(await balance(p)).toBe(before + 3700n);
    const t = (await transfer(sig))!;
    expect(t.status).toBe('credited');
    const d = await dep(t.depositId!);
    expect(d).toMatchObject({ userId: p.id, provider: 'usdc', amountCents: 3700n, status: 'succeeded', providerRef: sig });
    expect(alerts.filter((a) => a.code === 'USDC_UNMATCHED')).toEqual([]);
    await invariantsOk();
  });

  it("a linked wallet paying its own player's exact amount credits that deposit", async () => {
    const p = await signUp();
    const w = await link(p);
    const d = await depositUsdc(p, '2500');
    const sig = chain.send(micro(d.deposit.amountCents), { from: w.address });
    await watcher.pass();
    expect((await transfer(sig))!.depositId).toBe(d.deposit.id);
    expect((await dep(d.deposit.id)).status).toBe('succeeded');
  });

  it("a linked wallet sending another player's exact amount, or a pooled transfer, goes to a person", async () => {
    const p = await signUp();
    const q = await signUp();
    const w = await link(p);
    const before = await balance(p);
    const d = await depositUsdc(q, '1500');
    const sig = chain.send(micro(d.deposit.amountCents), { from: w.address });
    await watcher.pass();
    expect((await transfer(sig))!.status).toBe('unmatched');
    expect((await dep(d.deposit.id)).status).toBe('pending');
    expect(alerts.some((a) => a.code === 'USDC_UNMATCHED' && /another player's open deposit/.test(a.message))).toBe(true);

    // Two senders in one transaction (the linked wallet and a stranger): not credited by sender.
    const before2 = chain.balance();
    const pooled = chain.add(
      makeTx({
        signature: randomSignature(),
        slot: 99_999,
        blockTime: now,
        moves: [
          { account: randomAddress(), owner: w.address, mint: cfg.mint, pre: 10_000_000_000n, post: 10_000_000_000n - 20_000_000n },
          { account: randomAddress(), owner: randomAddress(), mint: cfg.mint, pre: 10_000_000_000n, post: 10_000_000_000n - 30_000_000n },
          { account: cfg.account, owner: cfg.owner, mint: cfg.mint, pre: before2, post: before2 + 50_000_000n },
        ],
      }),
      [cfg.account],
    );
    await watcher.pass();
    expect((await transfer(pooled))!.status).toBe('unmatched');
    expect(await balance(p)).toBe(before);
  });

  it('over the per-deposit maximum goes to a person; after unlinking, the wallet is a stranger again', async () => {
    const p = await signUp();
    const w = await link(p);
    const big = chain.send(250_001n * 10_000n, { from: w.address });
    await watcher.pass();
    expect((await transfer(big))!.status).toBe('unmatched');
    const un = await app.inject({ method: 'DELETE', url: `/wallet/linked-wallets/${w.address}`, headers: p.h() });
    expect(un.statusCode, un.body).toBe(200);
    const before = await balance(p);
    const sig = chain.send(4200n * 10_000n, { from: w.address });
    await watcher.pass();
    expect((await transfer(sig))!.status).toBe('unmatched');
    expect(await balance(p)).toBe(before);
  });
});
