import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { eq, inArray } from 'drizzle-orm';
import { schema } from '@rip/db';
import { createTestDb, truncateAll } from '@rip/db/testing';
import { USDC_MINT_MAINNET, associatedTokenAddress, checkLedgerInvariants, decodeAddress, ensureSystemAccounts, isOnCurve, type CoreContext } from '@rip/core';
import { buildApp } from '../src/app';
import { headerGeoProvider, noPayments } from '../src/providers';
import { manualPayouts } from '../src/manual-payouts';
import { manualKyc } from '../src/kyc';
import { buildRegistry } from '../src/registry';
import { PUBLIC_SOLANA_RPCS, httpSolanaRpc } from '../src/solana-rpc';
import { parseTransfer, type ParsedTransfer } from '../src/usdc-chain';
import { usdcPayments, type UsdcConfig } from '../src/usdc';
import { usdcWatcher } from '../src/usdc-watcher';
import { creditUnmatched } from '../src/usdc-ops';
import { testIdentity } from './identity-keys';

/**
 * The real watcher on the real chain, with no money moved: it reads recent USDC transfers into a
 * Squads vault on mainnet (an off-curve owner, like Altitude's Account 1) as if that vault were
 * ours, with deposits set up for amounts those transfers actually had. Opt-in, it needs the network:
 *   USDC_MAINNET_REPLAY=1 pnpm --filter @rip/api exec vitest run test/usdc-mainnet.test.ts
 * SOLANA_RPC_URL picks the endpoint (default: the keyless public ones the API uses without it).
 */
const run = process.env.USDC_MAINNET_REPLAY === '1';

// Off-curve owners seen receiving USDC on mainnet in Squads transactions (2026-11-24).
const VAULTS = (process.env.USDC_REPLAY_VAULTS ?? [
  'ECJGrTZ6QYMEwiEAnL4oReWF126uc22e9Lojy9qyCjHT',
  '2RKzedrDSd2zFchETe9WJr8h15NovWuPM3gr5vgAhJ8k',
  'JDhRm6JrwBHCfFr3PaX99tHUWhXjy7vAqUiMLPcL9Bhy',
  '92p268XWJm3HxBVNUgYVRRTeUuebR9QMjYUYF6SJFFAu',
  'BTH8CeNTFsVdq4tDmGnZemVXv3rPFM741x2LssFFA22T',
  'CrMb7wU8uDcoHtwvPYXtLkpsM3AtEuLXGAoXGqLnRBqg',
  '8hotzuT21Lj9ekjHV7GBBxp8NaaCDk5MVx7d7GmKdc17',
  '91p9PFvgD2iq81xnrBYaDtTHzVBto9bxsTV6Uee8te6G',
].join(',')).split(',');
const WINDOW = 40;

type Seen = { signature: string; t: ParsedTransfer };
/**
 * Three transfers in to replay: an exact match, a near miss (the deposit asks one cent more) and one
 * from a sender on the ignore list. Each deposit's amount must be one no other transfer in the
 * window had, and the ignored sender must not have sent the other two.
 */
function choose(window: Seen[]): { exact: Seen; nearMiss: Seen; ignored: Seen } | null {
  const ins = window.filter((p) => p.t.direction === 'in' && p.t.amountMicro % 10_000n === 0n && p.t.amountMicro >= 10_000n && p.t.counterparty);
  const amounts = window.filter((p) => p.t.direction === 'in').map((p) => p.t.amountMicro);
  const unique = ins.filter((p) => amounts.filter((m) => m === p.t.amountMicro).length === 1);
  for (const ignored of unique) {
    const others = (p: Seen) => p !== ignored && p.t.counterparty !== ignored.t.counterparty;
    const exact = unique.find(others);
    const nearMiss = exact && ins.find((p) => p !== exact && others(p) && !amounts.includes(p.t.amountMicro + 10_000n));
    if (exact && nearMiss) return { exact, nearMiss, ignored };
  }
  return null;
}

describe.runIf(run)('USDC watcher on real mainnet transfers into a vault (no money moved)', () => {
  const handle = createTestDb();
  let now = new Date();
  const alerts: string[] = [];
  const ctx: CoreContext = { db: handle.db, registry: buildRegistry({ FRAGRANCE_BATCH_VERIFIER: 'fixture' }), seedKey: randomBytes(32), alerts: { send: (a) => void alerts.push(a.code) }, now: () => now };
  const rpc = httpSolanaRpc(process.env.SOLANA_RPC_URL ?? PUBLIC_SOLANA_RPCS);
  const quietLog = { info() {}, warn() {}, error() {}, debug() {}, trace() {}, fatal() {}, child() { return quietLog; } } as never;
  let app: FastifyInstance;
  let cfg: UsdcConfig;
  let window: Seen[] = [];
  let cursor = '';
  const REGION = { 'x-dev-region': 'US-NC' };

  async function signUp() {
    const email = `${randomUUID()}@test.local`;
    const start = await app.inject({ method: 'POST', url: '/auth/email/start', payload: { email, password: 'correct horse battery' }, headers: REGION });
    const token = (await app.inject({ method: 'POST', url: '/auth/email/verify', payload: { email, code: start.json().devCode }, headers: REGION })).json().token as string;
    const h = (extra: Record<string, string> = {}) => ({ authorization: `Bearer ${token}`, ...REGION, 'x-rip-client': 'web', ...extra });
    await app.inject({ method: 'PUT', url: '/me/profile', headers: h(), payload: { legalFirstName: 'Test', legalLastName: 'User', dateOfBirth: '1990-04-12' } });
    await app.inject({ method: 'PUT', url: '/me/address', headers: h(), payload: { line1: '1 Franklin St', city: 'Chapel Hill', region: 'NC', postalCode: '27514' } });
    await app.inject({ method: 'POST', url: '/me/terms', headers: h() });
    const id = (await app.inject({ method: 'GET', url: '/me', headers: h() })).json().user.id as string;
    return { id, h };
  }
  type Player = Awaited<ReturnType<typeof signUp>>;
  const balance = async (p: Player) => BigInt((await app.inject({ method: 'GET', url: '/wallet', headers: p.h() })).json().balanceCents);
  /** A deposit made through the API, then set to what a player would have been shown just before `t`. */
  async function depositFor(p: Player, t: ParsedTransfer, centsOff = 0n) {
    const res = await app.inject({ method: 'POST', url: '/wallet/deposit', headers: p.h({ 'idempotency-key': `dep-${randomUUID()}` }), payload: { amountCents: '1000', method: 'usdc' } });
    expect(res.statusCode, res.body).toBe(200);
    const id = res.json().deposit.id as string;
    const createdAt = new Date(t.blockTime!.getTime() - 10 * 60_000);
    await handle.db.update(schema.deposits).set({ amountCents: t.amountMicro / 10_000n + centsOff, createdAt, expiresAt: new Date(createdAt.getTime() + 30 * 60_000) }).where(eq(schema.deposits.id, id));
    return id;
  }
  const dep = async (id: string) => (await handle.db.select().from(schema.deposits).where(eq(schema.deposits.id, id)))[0]!;
  const transfer = async (sig: string) => (await handle.db.select().from(schema.chainTransfers).where(eq(schema.chainTransfers.signature, sig)))[0];

  beforeAll(async () => {
    // Find a vault whose recent history has at least three whole-cent USDC transfers in.
    for (const owner of VAULTS) {
      expect(isOnCurve(decodeAddress(owner)!)).toBe(false);
      const account = associatedTokenAddress(owner, USDC_MINT_MAINNET);
      const sigs = (await rpc.signaturesFor(account, { limit: WINDOW + 1 })).reverse(); // oldest first
      if (sigs.length < 5) continue;
      const parsed: typeof window = [];
      for (const s of sigs.slice(1)) {
        const tx = await rpc.transaction(s.signature);
        expect(tx, `finalized transaction ${s.signature}`).not.toBeNull();
        parsed.push({ signature: s.signature, t: parseTransfer(s.signature, tx!, { account, owner, mint: USDC_MINT_MAINNET }) });
      }
      if (!choose(parsed)) continue;
      cfg = { owner, account, mint: USDC_MINT_MAINNET, display: 'owner', rpcUrl: PUBLIC_SOLANA_RPCS, ignoreSenders: new Set(), deposits: true, payouts: true };
      window = parsed;
      cursor = sigs[0]!.signature;
      break;
    }
    expect(window.length, 'a vault with three whole-cent USDC transfers in').toBeGreaterThan(0);
    console.log(`replaying ${window.length} real transactions on ${cfg.account} (owner ${cfg.owner}, off-curve)`);

    await truncateAll();
    await ensureSystemAccounts(handle.db);
    const payments = usdcPayments(ctx, cfg);
    const watcher = usdcWatcher({ ctx, rpc, payments, cfg, log: quietLog });
    app = await buildApp({
      ctx,
      geo: headerGeoProvider,
      payments: noPayments,
      paymentProviders: [payments],
      usdc: { cfg, payments, rpc, watcher },
      withdrawalsEnabled: true,
      payouts: manualPayouts({ supportEmail: 'support@test.local' }),
      kyc: manualKyc({ alerts: ctx.alerts }),
      email: { name: 'test', async sendLoginCode() {}, async sendNotice() {} },
      identity: (await testIdentity()).verifier,
      sessionSecret: 'x'.repeat(48),
      exposeDevCodes: true,
      web: { origins: ['http://localhost:5173'], secure: false },
      logger: false,
    });
    (globalThis as { __watcher?: typeof watcher }).__watcher = watcher;
  }, 240_000);

  afterAll(async () => {
    await app?.close();
    await handle.close();
  });

  it('credits the exact match, holds the near miss for ops, skips an ignored sender, and is idempotent on a re-read', async () => {
    const watcher = (globalThis as { __watcher?: ReturnType<typeof usdcWatcher> }).__watcher!;
    const { exact, nearMiss, ignored } = choose(window)!;
    // A clock just after the window, as if the watcher were reading these live.
    now = new Date(window.at(-1)!.t.blockTime!.getTime() + 60_000);

    const a = await signUp();
    const b = await signUp();
    const c = await signUp();
    const aDep = await depositFor(a, exact.t);
    const bDep = await depositFor(b, nearMiss.t, 1n); // asked for one cent more than arrived
    const cDep = await depositFor(c, ignored.t);
    cfg.ignoreSenders.add(ignored.t.counterparty!);
    await handle.db.insert(schema.chainCursors).values({ account: cfg.account, lastSignature: cursor, updatedAt: now });
    const [aBefore, bBefore, cBefore] = [await balance(a), await balance(b), await balance(c)];

    let report = await watcher.pass();
    while (report.read > 0 && (await handle.db.select().from(schema.chainTransfers)).length < window.length) report = await watcher.pass();
    const rows = await handle.db.select().from(schema.chainTransfers).where(inArray(schema.chainTransfers.signature, window.map((w) => w.signature)));
    expect(rows.length).toBe(window.length);
    expect(rows.filter((r) => r.status === 'received')).toEqual([]);

    // The exact amount: credited once, to that player.
    expect(await transfer(exact.signature)).toMatchObject({ status: 'credited', depositId: aDep, amountMicro: exact.t.amountMicro, counterparty: exact.t.counterparty });
    expect(await dep(aDep)).toMatchObject({ status: 'succeeded', providerRef: exact.signature });
    expect(await balance(a)).toBe(aBefore + exact.t.amountMicro / 10_000n);
    // One cent off: not credited; ops credits it by hand, once.
    expect(await transfer(nearMiss.signature)).toMatchObject({ status: 'unmatched' });
    expect(await dep(bDep)).toMatchObject({ status: 'pending' });
    expect(await balance(b)).toBe(bBefore);
    await creditUnmatched(ctx, { type: 'admin', userId: b.id }, nearMiss.signature, b.id);
    expect(await balance(b)).toBe(bBefore + nearMiss.t.amountMicro / 10_000n);
    await expect(creditUnmatched(ctx, { type: 'admin', userId: b.id }, nearMiss.signature, b.id)).rejects.toThrow();
    // An ignored sender (Coinflow's settlement wallet, in production): never credited.
    expect(await transfer(ignored.signature)).toMatchObject({ status: 'ignored' });
    expect(await dep(cDep)).toMatchObject({ status: 'pending' });
    expect(await balance(c)).toBe(cBefore);
    // Every other transfer in the window: in = unmatched, out = outgoing, nothing for us = ignored.
    for (const w of window) {
      if ([exact, nearMiss, ignored].includes(w)) continue;
      // Anything else from the ignored sender is ignored too.
      const expected = w.t.direction === 'out' ? 'outgoing' : w.t.direction === 'in' ? (cfg.ignoreSenders.has(w.t.counterparty ?? '') ? 'ignored' : 'unmatched') : 'ignored';
      expect((await transfer(w.signature))?.status, w.signature).toBe(expected);
      expect((await transfer(w.signature))?.amountMicro).toBe(w.t.amountMicro);
    }
    expect(alerts).toContain('USDC_UNMATCHED');

    // Read the whole window again from the start: nothing changes, nothing is paid twice.
    const before = await handle.db.select().from(schema.chainTransfers).where(inArray(schema.chainTransfers.signature, window.map((w) => w.signature)));
    const snapshot = JSON.stringify(before.map((r) => [r.signature, r.status, r.depositId]).sort(), (_k, v) => (typeof v === 'bigint' ? v.toString() : v));
    await handle.db.update(schema.chainCursors).set({ lastSignature: cursor }).where(eq(schema.chainCursors.account, cfg.account));
    await watcher.pass();
    const again = await handle.db.select().from(schema.chainTransfers).where(inArray(schema.chainTransfers.signature, window.map((w) => w.signature)));
    expect(JSON.stringify(again.map((r) => [r.signature, r.status, r.depositId]).sort(), (_k, v) => (typeof v === 'bigint' ? v.toString() : v))).toBe(snapshot);
    expect(await balance(a)).toBe(aBefore + exact.t.amountMicro / 10_000n);
    expect(await checkLedgerInvariants(handle.db)).toMatchObject({ totalSum: 0n, unbalancedTransactions: [], cacheMismatches: [], overdrawnUsers: [] });
    console.log(`credited ${exact.signature} (${exact.t.amountMicro} base units from ${exact.t.counterparty}); near miss ${nearMiss.signature} held, then credited by ops; ${ignored.signature} ignored; ${window.length - 3} others recorded`);
  }, 300_000);
});
