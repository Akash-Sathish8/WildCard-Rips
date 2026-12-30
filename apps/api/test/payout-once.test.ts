/**
 * A withdrawal is paid at most once, and never both paid and refunded, whatever Whop answers or fails
 * to answer: each fault at each step, two tries at once, webhooks in any order, and random runs of all
 * of it. The fake keeps balances and holds Whop's rules (whop-contract.ts): keys, quotes that run out,
 * lists that show a payout only some time after it is made.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { schema } from '@rip/db';
import { createTestDb, truncateAll } from '@rip/db/testing';
import { checkLedgerInvariants, ensureSystemAccounts, getUserCashBalance, holdUser, markWithdrawalPaid, rejectWithdrawal, requestWithdrawal, setKycStatus, settleDeposit, type CoreContext } from '@rip/core';
import * as payoutsModule from '../src/payouts';
import type { Env } from '../src/env';
import { makeOps } from '../src/ops/commands';
import { BANK_NAME_CHECK_FLAG, payWithdrawal, retryWithdrawalPayouts, type PayoutsProvider } from '../src/payouts';
import { watchSentPayouts } from '../src/payout-watch';
import { fakePayments } from '../src/providers';
import { buildRegistry } from '../src/registry';
import { handleWhopEvent } from '../src/whop-webhook';
import { whopErrorAlerts, whopPayments, whopPayouts, type PayoutMethodStore, type WhopConfig } from '../src/whop';
import { withWhopContract, type WhopFault } from './whop-contract';

const OURS = 'biz_ours';
const MIN = 60_000;
const HOUR = 60 * MIN;
const AMOUNT = 2_000n;
const OPS = { type: 'system', name: 'test' } as const;
const quiet = { info() {}, error() {}, warn() {}, debug() {} } as never;

const handle = createTestDb();
const alerts: { code: string; severity: string; message: string }[] = [];
const ctx: CoreContext = {
  db: handle.db,
  registry: buildRegistry({}),
  seedKey: randomBytes(32),
  alerts: { send: (a) => void alerts.push(a as never) },
  now: () => new Date(),
};

// ---------------------------------------------------------------------------
// The fake Whop
// ---------------------------------------------------------------------------

type Payout = { id: string; account: string; status: string; amount: string; metadata: Record<string, unknown>; notes: string | null; source: string; created_at: string; failure: null };
type Transfer = { id: string; status: string; amount: { amount: string; currency: string }; origin: { id: string }; destination: { id: string }; metadata: Record<string, unknown>; created_at: string; idem: string };
const whop = {
  balances: new Map<string, number>(),
  payouts: [] as Payout[],
  transfers: [] as Transfer[],
  /** A payout is on Whop's list only this long after it is made. */
  listLagMs: 0,
  quoteLifeMs: 15 * MIN,
  /** Refuses the next payouts for good. */
  refusals: 0,
  down: false,
  /** Every page says there is another, with the first page's rows again. */
  stuckPages: false,
  /** What the next payout answers with instead of its own fields. */
  answerWith: null as null | Record<string, unknown>,
  /** Runs as each payout is made. */
  onPayout: null as null | (() => Promise<void>),
};
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status });
const refusal = (message: string, code?: string) => json({ error: { type: 'bad_request', message, ...(code ? { code } : {}) } }, 400);
const add = (acct: string, c: number) => whop.balances.set(acct, (whop.balances.get(acct) ?? 0) + c);
const toCents = (d: unknown) => Math.round(Number(d) * 100);
const page = (rows: { created_at: string }[], lag: number) => json({ data: rows.filter((r) => Date.now() - Date.parse(r.created_at) >= lag).reverse(), page_info: { has_next_page: false, has_previous_page: false, start_cursor: null, end_cursor: null, ...(whop.stuckPages ? { has_next_page: true, end_cursor: `c${randomUUID()}` } : {}) } });

interface Body {
  account_id: string;
  origin_id: string;
  destination_id: string;
  amount: unknown;
  notes?: string;
  metadata?: Record<string, unknown>;
  idempotence_key: string;
}

const contract = withWhopContract(
  async (url, init) => {
    const method = init.method ?? 'GET';
    const u = new URL(url);
    const path = u.pathname.replace('/api/v1', '');
    const body = init.body ? (JSON.parse(String(init.body)) as Body) : ({} as Body);
    const acct = /^\/accounts\/(\w+)$/.exec(path)?.[1];
    if (acct) return json({ id: acct, balances: [{ symbol: 'USD', breakdown: { available: ((whop.balances.get(acct) ?? 0) / 100).toFixed(2) } }] });
    if (path === '/payouts/quotes') {
      if (whop.down) return json({ error: { type: 'api_error', message: 'down' } }, 500);
      return json({ quote_token: `qt_${randomBytes(316).toString('hex')}`.slice(0, 634), expires_at: new Date(Date.now() + whop.quoteLifeMs).toISOString(), server_time: new Date().toISOString() });
    }
    if (method === 'POST' && path === '/payouts') {
      if (whop.refusals > 0) {
        whop.refusals--;
        return refusal('This payout method is no longer valid', 'payout_method_invalid');
      }
      const c = toCents(body.amount);
      if ((whop.balances.get(body.account_id) ?? 0) < c) return refusal('Insufficient balance', 'withdrawal_amount_over_available');
      add(body.account_id, -c);
      const po: Payout = { id: `wdrl_${randomBytes(7).toString('hex')}`, account: body.account_id, status: 'requested', amount: (c / 100).toFixed(1), metadata: body.metadata ?? {}, notes: body.notes ?? null, source: 'api', created_at: new Date().toISOString(), failure: null };
      whop.payouts.push(po);
      await whop.onPayout?.();
      const over = whop.answerWith;
      whop.answerWith = null;
      return json({ ...po, ...over }, 201);
    }
    if (method === 'POST' && path === '/transfers') {
      const same = whop.transfers.find((t) => t.idem === body.idempotence_key);
      if (same) return json(same);
      const c = toCents(body.amount);
      if ((whop.balances.get(body.origin_id) ?? 0) < c) return refusal('Insufficient balance');
      add(body.origin_id, -c);
      add(body.destination_id, c);
      const t: Transfer = { id: `ctt_${randomBytes(7).toString('hex')}`, status: 'succeeded', amount: { amount: (c / 100).toFixed(2), currency: 'usd' }, origin: { id: body.origin_id }, destination: { id: body.destination_id }, metadata: body.metadata ?? {}, created_at: new Date().toISOString(), idem: body.idempotence_key };
      whop.transfers.push(t);
      return json(t, 201);
    }
    if (path === '/payouts') return page(whop.payouts.filter((p) => p.account === u.searchParams.get('account_id')), whop.listLagMs);
    if (path === '/transfers') return page(whop.transfers.filter((t) => t.origin.id === u.searchParams.get('origin_id') && t.destination.id === u.searchParams.get('destination_id')), whop.listLagMs);
    const one = [...whop.payouts, ...whop.transfers].find((x) => path === `/payouts/${x.id}` || path === `/transfers/${x.id}`);
    return one ? json(one) : json({ error: { type: 'not_found', message: 'Not found' } }, 404);
  },
  { apiKey: 'k', primaryAccountId: OURS },
);

const store: PayoutMethodStore = { get: async () => null, set: async () => null, setOwn: async () => null };
const cfg: WhopConfig = { env: 'sandbox', apiKey: 'k', accountId: OURS, returnUrls: { app: 'x', web: 'x' }, fetch: contract.fetch };
let payouts: PayoutsProvider;

// ---------------------------------------------------------------------------
// One withdrawal
// ---------------------------------------------------------------------------

const KINDS = ['typed-in bank', 'linked bank'] as const;
type Kind = (typeof KINDS)[number];
interface Wd {
  id: string;
  userId: string;
  account: string;
}

async function requested(kind: Kind): Promise<Wd> {
  const userId = randomUUID();
  await handle.db.insert(schema.users).values({ id: userId, email: `${userId}@example.com` });
  const [d] = await handle.db.insert(schema.deposits).values({ userId, provider: 'fake', amountCents: 5_000n, idempotencyKey: randomUUID() }).returning();
  await settleDeposit(ctx, d!.id);
  await setKycStatus(ctx, userId, 'verified', 'test');
  await handle.db.update(schema.users).set({ unplayedDepositCents: 0n }).where(eq(schema.users.id, userId));
  const sub = `biz_${randomBytes(6).toString('hex')}`;
  whop.balances.set(sub, 0);
  const own = kind === 'linked bank';
  const { withdrawal } = await requestWithdrawal(ctx, {
    userId,
    amountCents: AMOUNT,
    idempotencyKey: randomUUID(),
    geo: { ipRegion: 'US-NC', addressRegion: null },
    payout: own ? { method: 'whop_own', payoutMethodId: 'potk_own', source: sub, label: 'Bank' } : { method: 'whop_bank', payoutMethodId: 'potk_bank', label: 'Bank' },
  });
  return { id: withdrawal.id, userId, account: own ? sub : OURS };
}

const rowOf = async (w: Wd) => (await handle.db.select().from(schema.withdrawals).where(eq(schema.withdrawals.id, w.id)))[0]!;
const payoutsOf = (w: Wd) => whop.payouts.filter((p) => p.notes === `Wildcard withdrawal ${w.id}`);
const standing = (w: Wd) => payoutsOf(w).filter((p) => !['failed', 'reversed', 'denied', 'canceled'].includes(p.status));
const transfersOf = (w: Wd, leg: string) => whop.transfers.filter((t) => t.metadata.withdrawal_id === w.id && t.metadata.leg === leg);
const pass = (ms: number) => vi.setSystemTime(Date.now() + ms);
/** The first try. */
const retryNow = (w: Wd) => payWithdrawal(ctx, payouts, w.id, quiet);
/** Another try, once the claim of the last one has run out. */
const nextTry = async (w: Wd) => {
  pass(11 * MIN);
  return payWithdrawal(ctx, payouts, w.id, quiet);
};
const webhook = (w: Wd, p: Payout, over: { type?: string; account_id?: string; data?: Record<string, unknown> } = {}) =>
  handleWhopEvent(ctx, fakePayments, { id: 'evt', type: over.type ?? 'payout.updated', account_id: over.account_id ?? w.account, data: { ...p, ...over.data } } as never, quiet, { accountId: OURS });
/** The bank (or Whop) sends it back: the money is in the account it was paid from again. */
const comeBack = (p: Payout, status = 'failed') => {
  p.status = status;
  add(p.account, toCents(p.amount));
};

/** The ops commands as ops run them, against the fake Whop (or with another provider set). */
const ADMIN = 'payout-once-admin@example.com';
const ops = (command: string, args: string[], provider = 'whop') =>
  makeOps({ NODE_ENV: 'test', PAYOUTS_PROVIDER: provider, WHOP_API_KEY: 'k', WHOP_ACCOUNT_ID: OURS, WHOP_ENV: 'sandbox', WHOP_RETURN_URL: 'x' } as unknown as Env, ctx, { out: () => {}, err: () => {} }, ADMIN)[command]!(args);
const notMade = (w: Wd, amount = '20.00') => ops('wd:unresolved', [w.id, '--not-made', '--confirm', amount]);
/** Whatever a person might try while it isn't known: each refuses, and nothing changes. */
async function peopleRefused(w: Wd): Promise<void> {
  for (const provider of ['whop', 'manual']) {
    await expect(ops('wd:reject', [w.id, 'by hand'], provider)).rejects.toThrow();
    await expect(ops('wd:pay', [w.id, 'ACH-1'], provider)).rejects.toThrow();
    await expect(ops('wd:reclaim', [w.id, 'by hand'], provider)).rejects.toThrow();
  }
  await expect(rejectWithdrawal(ctx, OPS, w.id, 'by hand')).rejects.toThrow();
  await expect(markWithdrawalPaid(ctx, OPS, w.id, 'ACH-1')).rejects.toThrow();
  expect((await rowOf(w)).status).toBe('requested');
}
const codes = () => alerts.map((a) => `${a.severity} ${a.code}`);

/** What must hold at every moment. */
async function sound(w: Wd, at = ''): Promise<void> {
  const row = await rowOf(w);
  const out = standing(w).reduce((n, p) => n + BigInt(toCents(p.amount)), 0n);
  expect(out <= AMOUNT, `${at}: paid out ${out} of ${AMOUNT}`).toBe(true);
  const refunded = row.status === 'rejected' || row.status === 'returned';
  if (refunded || row.reference === 'ACH-1') expect(standing(w), `${at}: refunded, or paid by hand, with a payout out`).toEqual([]);
  // What is certain keeps neither the quote nor the payout method.
  if (row.status !== 'requested') expect(row.payoutSend?.body ?? null, at).toBeNull();
  if (refunded) expect(row.payoutTransferSend?.body ?? null, at).toBeNull();
  expect(await getUserCashBalance(handle.db, w.userId), `${at}: balance`).toBe(refunded ? 5_000n : 5_000n - AMOUNT);
  expect(transfersOf(w, 'out').length - transfersOf(w, 'back').length, `${at}: transfers`).toBeLessThanOrEqual(1);
  expect(await checkLedgerInvariants(handle.db)).toMatchObject({ totalSum: 0n, unbalancedTransactions: [], cacheMismatches: [], overdrawnUsers: [] });
}

/** Nothing left for the next one's tick to pick up: a tick asks about only so many. */
async function setAside(): Promise<void> {
  await handle.db.delete(schema.alertReminders);
  await handle.db.update(schema.withdrawals).set({ payoutMethod: 'bank' });
}

beforeAll(async () => {
  await truncateAll();
  await ensureSystemAccounts(handle.db);
  await handle.db.insert(schema.users).values({ email: ADMIN, role: 'admin' });
  vi.stubGlobal('fetch', contract.fetch);
});
afterAll(() => handle.close());
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: Date.now() });
  contract.reset();
  Object.assign(whop, { payouts: [], transfers: [], listLagMs: 0, quoteLifeMs: 15 * MIN, refusals: 0, down: false, stuckPages: false, answerWith: null, onPayout: null });
  whop.balances.clear();
  whop.balances.set(OURS, 1_000_000);
  alerts.length = 0;
  payouts = whopPayouts({ ...cfg, onError: whopErrorAlerts(ctx.alerts) }, store);
});
afterEach(async () => {
  // The quote token and the payout method never leave the withdrawal.
  expect(JSON.stringify(alerts, (_k, v: unknown) => (typeof v === 'bigint' ? String(v) : v))).not.toMatch(/qt_|potk_/);
  await setAside();
  vi.useRealTimers();
});

const SEND_FAULTS: WhopFault[] = ['lost_before', 'lost_after', 'late', 'down', 'crash_after', 'page', 'no_id', 'page_4xx', 'empty_error'];
const LIST_FAULTS: WhopFault[] = ['lost_before', 'down', 'page', 'no_data', 'no_page_info', 'no_fields', 'page_4xx', 'empty_error'];

for (const kind of KINDS) {
  describe(`A withdrawal to a ${kind}`, () => {
    const steps: [string, WhopFault[]][] = [
      ['GET /payouts', LIST_FAULTS],
      ['POST /payouts/quotes', ['lost_before', 'down', 'page', 'page_4xx', 'empty_error']],
      ['POST /payouts', SEND_FAULTS],
      ...(kind === 'linked bank' ? ([['GET /transfers', LIST_FAULTS], ['POST /transfers', SEND_FAULTS]] as [string, WhopFault[]][]) : []),
    ];
    for (const [call, kinds] of steps) {
      for (const fault of kinds) {
        it(`${call} ${fault}: ops hear, and it is paid once when Whop is well`, async () => {
          const w = await requested(kind);
          alerts.length = 0;
          contract.fail(call, fault);
          expect(await payWithdrawal(ctx, payouts, w.id, quiet)).toBe('retry');
          expect((await rowOf(w)).status).toBe('requested');
          expect(alerts.map((a) => a.code)).toContain('WITHDRAWAL_PAYOUT_ERROR');
          await sound(w);
          await contract.arriveLate();
          contract.heal();
          expect(await nextTry(w)).toBe('paid');
          expect(standing(w)).toHaveLength(1);
          expect((await rowOf(w)).reference).toBe(standing(w)[0]!.id);
          await sound(w);
        });
      }
    }

    for (const fault of ['page', 'no_data', 'no_page_info', 'no_fields'] as WhopFault[]) {
      it(`paid, the answer lost, and the list then ${fault}: no second payout and no refund, even when a new one would be refused`, async () => {
        const w = await requested(kind);
        contract.fail('POST /payouts', 'lost_after');
        await payWithdrawal(ctx, payouts, w.id, quiet);
        whop.refusals = 1;
        for (let i = 0; i < 3; i++) {
          contract.fail('GET /payouts', fault);
          expect(await nextTry(w)).toBe('retry');
          await sound(w);
        }
        contract.heal();
        expect(await nextTry(w)).toBe('paid');
        expect(payoutsOf(w)).toHaveLength(1);
        await sound(w);
      });
    }

    it('an unclear send is repeated as it was, key and quote, until Whop answers', async () => {
      const w = await requested(kind);
      const sent: string[] = [];
      const listening = whopPayouts({ ...cfg, fetch: (async (url: string, init: RequestInit) => {
        if (init.method === 'POST' && url.endsWith('/payouts')) sent.push(`${(init.headers as Record<string, string>)['idempotency-key']} ${String(init.body)}`);
        return contract.fetch(url, init);
      }) as typeof fetch }, store);
      whop.quoteLifeMs = 24 * HOUR;
      contract.fail('POST /payouts', 'lost_before', 'down', 'page_4xx', 'empty_error');
      for (let i = 0; i < 5; i++) {
        await payWithdrawal(ctx, listening, w.id, quiet);
        pass(11 * MIN);
      }
      expect(sent).toHaveLength(5);
      expect(new Set(sent)).toEqual(new Set([sent[0]]));
      expect((await rowOf(w)).status).toBe('paid');
      await sound(w);
    });

    it('never answered: however long it takes, no new quote and no refund; a person is told daily what to look for, and only they can close it', async () => {
      const w = await requested(kind);
      contract.fail('POST /payouts', 'lost_before', ...Array<WhopFault>(500).fill('down'));
      await retryNow(w);
      const { key, firstSentAt } = (await rowOf(w)).payoutSend!;
      for (const hours of [0.3, 0.3, 1, 20, 3, 6, 40, 200]) {
        pass(hours * HOUR);
        await retryWithdrawalPayouts(ctx, payouts, quiet);
        expect(await rowOf(w)).toMatchObject({ status: 'requested', payoutSend: { key, firstSentAt, resolvedAt: null } });
        await peopleRefused(w);
        await sound(w);
      }
      const told = alerts.filter((a) => a.code === 'WITHDRAWAL_UNRESOLVED');
      expect(told).toHaveLength(4); // at half an hour, then no more than daily
      expect(told[0]).toMatchObject({ severity: 'critical' });
      expect(told[0]!.message).toContain(`one of $20.00 to Bank with the note "Wildcard withdrawal ${w.id}"`);
      expect(told[0]!.message).toContain(kind === 'linked bank' ? w.account : 'our account');

      // A person looked: none there.
      contract.heal();
      await expect(notMade(w, '20.01')).rejects.toThrow(/\$20\.00/);
      contract.fail('GET /payouts', 'page');
      await expect(notMade(w)).rejects.toThrow(/can't be read/);
      await expect(ops('wd:unresolved', [w.id, '--not-made', '--confirm', '20.00'], 'manual')).rejects.toThrow(/can't be asked/);
      pass(11 * MIN);
      await notMade(w);
      expect((await rowOf(w)).payoutSend).toMatchObject({ key, body: null, resolvedAt: expect.any(String) });
      expect(await handle.db.select().from(schema.auditLog).where(eq(schema.auditLog.entityId, w.id))).toContainEqual(expect.objectContaining({ action: 'withdrawal.send_not_made', actorType: 'admin' }));
      await expect(notMade(w)).rejects.toThrow(/Nothing is unresolved/);
      expect(await nextTry(w)).toBe('paid');
      expect(payoutsOf(w)).toHaveLength(1);
      await sound(w);
    });

    it('wd:unresolved: not within 24 hours of the last send, not while it is being tried, not when Whop has it', async () => {
      const w = await requested(kind);
      whop.listLagMs = 30 * HOUR;
      contract.fail('POST /payouts', 'lost_after', ...Array<WhopFault>(500).fill('down'));
      await retryNow(w);
      pass(20 * HOUR);
      await payWithdrawal(ctx, payouts, w.id, quiet); // sent again
      pass(6 * HOUR);
      await expect(notMade(w)).rejects.toThrow(/24 hours/);
      pass(19 * HOUR);
      await expect(notMade(w)).rejects.toThrow(/has it/);
      expect(payoutsOf(w)).toHaveLength(1);
      expect(await payWithdrawal(ctx, payouts, w.id, quiet)).toBe('paid');
      await sound(w);
    });

    for (const [what, fault] of [['our key refused (403)', 'forbidden'], ['our key refused (401)', 'unauthorized'], ['the name not confirmed', 'bank_warning'], ['its quote used or over', null]] as [string, WhopFault | null][]) {
      for (const lag of [26, 48]) {
        it(`a repeat refused, ${what}, and the list ${lag} hours behind: never paid again, never refunded, recorded once listed`, async () => {
          const w = await requested(kind);
          if (kind === 'linked bank') add(w.account, 3 * Number(AMOUNT)); // so a second one could go out
          whop.listLagMs = lag * HOUR;
          contract.fail('POST /payouts', 'lost_after');
          await retryNow(w);
          if (fault) {
            contract.fail('POST /payouts', fault, fault, fault);
            for (const m of [20, 11, 11]) {
              pass(m * MIN);
              expect(await payWithdrawal(ctx, payouts, w.id, quiet)).toBe('retry');
              await peopleRefused(w);
              await sound(w);
            }
          }
          contract.fail('POST /payouts', ...Array<WhopFault>(500).fill(fault ?? 'down'));
          for (let h = 0; h + 5 < lag; h += 5) {
            pass(5 * HOUR);
            expect(await payWithdrawal(ctx, payouts, w.id, quiet)).toBe('retry');
            expect(payoutsOf(w)).toHaveLength(1);
            await sound(w);
          }
          pass(6 * HOUR);
          expect(await payWithdrawal(ctx, payouts, w.id, quiet)).toBe('paid');
          expect(payoutsOf(w)).toHaveLength(1);
          await sound(w);
        });
      }
    }

    it('refused for its quote or its name the first time it is sent: that is the answer, and a new quote or a refund follows', async () => {
      const w = await requested(kind);
      contract.fail('POST /payouts', 'forbidden');
      expect(await payWithdrawal(ctx, payouts, w.id, quiet)).toBe('retry');
      expect((await rowOf(w)).payoutSend).toMatchObject({ body: null, resolvedAt: expect.any(String) });
      whop.refusals = 1;
      expect(await nextTry(w)).toBe('rejected');
      expect(whop.payouts).toEqual([]);
      await sound(w);
    });

    it('pages that do not move on (the same rows again) are not the end of the list: nothing sent, and people refused', async () => {
      const w = await requested(kind);
      // Another payout of the same account, which every page shows.
      whop.payouts.push({ id: 'wdrl_else', account: w.account, status: 'completed', amount: '50.0', metadata: {}, notes: 'Wildcard withdrawal 00000000-0000-4000-8000-000000000000', source: 'dashboard', created_at: new Date().toISOString(), failure: null });
      whop.stuckPages = true;
      expect(await payWithdrawal(ctx, payouts, w.id, quiet)).toBe('retry');
      expect(alerts.some((a) => a.message.includes('unreadable_list') || a.message.includes("can't be read"))).toBe(true);
      expect(payoutsOf(w)).toEqual([]);
      await expect(ops('wd:reject', [w.id, 'x'])).rejects.toThrow(/can't be read/);
      whop.stuckPages = false;
      expect(await nextTry(w)).toBe('paid');
      await sound(w);
    });

    it('a webhook between the lookup and the next send: its payout is kept, and nothing is sent', async () => {
      const w = await requested(kind);
      whop.listLagMs = 48 * HOUR;
      contract.fail('POST /payouts', 'lost_after');
      await retryNow(w);
      pass(11 * MIN);
      const [p] = payoutsOf(w) as [Payout];
      let posts = 0;
      const during = whopPayouts({ ...cfg, fetch: (async (url: string, init: RequestInit) => {
        if (init.method === 'POST' && url.endsWith('/payouts')) posts++;
        const res = await contract.fetch(url, init);
        if (url.includes('/payouts?')) await webhook(w, p);
        return res;
      }) as typeof fetch }, store);
      expect(await payWithdrawal(ctx, during, w.id, quiet)).toBe('retry');
      expect(posts).toBe(0);
      expect((await rowOf(w)).reference).toBe(p.id);
      expect(await nextTry(w)).toBe('paid');
      await sound(w);
    });

    it('settling never writes over another payout on record: ops hear at once', async () => {
      const w = await requested(kind);
      whop.onPayout = async () => {
        await handle.db.update(schema.withdrawals).set({ reference: 'wdrl_first' }).where(eq(schema.withdrawals.id, w.id));
      };
      await payWithdrawal(ctx, payouts, w.id, quiet);
      expect(await rowOf(w)).toMatchObject({ status: 'requested', reference: 'wdrl_first' });
      expect(codes()).toContain('critical WITHDRAWAL_PAYOUT_MISMATCH');
    });

    it('a payout with another amount, in the answer or on the list, is not taken for this one: nothing is sent or refunded', async () => {
      const w = await requested(kind);
      whop.answerWith = { amount: '19.99' };
      expect(await payWithdrawal(ctx, payouts, w.id, quiet)).toBe('retry');
      expect((await rowOf(w)).status).toBe('requested');
      const [p] = payoutsOf(w) as [Payout];
      p.amount = '19.99';
      expect(await nextTry(w)).toBe('retry');
      expect(alerts.some((a) => a.message.includes('$19.99'))).toBe(true);
      await peopleRefused(w);
      p.amount = '20.0';
      expect(await nextTry(w)).toBe('paid');
      expect(payoutsOf(w)).toHaveLength(1);
      await sound(w);
    });

    it('paid: an event or an answer about its payout with another amount, account or withdrawal changes nothing and tells ops', async () => {
      const w = await requested(kind);
      expect(await payWithdrawal(ctx, payouts, w.id, quiet)).toBe('paid');
      const [p] = payoutsOf(w) as [Payout];
      for (const over of [{ data: { amount: '19.99' } }, { account_id: 'biz_someone' }]) {
        await handle.db.delete(schema.alertReminders);
        alerts.length = 0;
        await webhook(w, p, { type: 'payout.reversed', ...over });
        expect((await rowOf(w)).status).toBe('paid');
        expect(codes()).toEqual(['warning WITHDRAWAL_PAYOUT_MISMATCH']);
      }
      for (const wrong of [{ amount: '19.99' }, { notes: null, metadata: {} }]) {
        const was = { ...p };
        Object.assign(p, { status: 'failed', ...wrong });
        await handle.db.delete(schema.alertReminders);
        alerts.length = 0;
        await watchSentPayouts(ctx, payouts, quiet, { all: true });
        expect((await rowOf(w)).status).toBe('paid');
        expect(codes()).toEqual(['warning WITHDRAWAL_PAYOUT_MISMATCH']);
        Object.assign(p, was);
      }
      await sound(w);
    });

    it('tried by the version before (nothing saved): not known, so only looked for, until Whop lists it or a person says there is none', async () => {
      for (const made of [true, false]) {
        const w = await requested(kind);
        if (kind === 'linked bank') {
          add(w.account, 3 * Number(AMOUNT));
          whop.transfers.push({ id: 'ctt_old1', status: 'succeeded', amount: { amount: '20.00', currency: 'usd' }, origin: { id: OURS }, destination: { id: w.account }, metadata: { withdrawal_id: w.id, leg: 'out' }, created_at: new Date().toISOString(), idem: 'old' });
        }
        await handle.db.update(schema.withdrawals).set({ payoutClaimedUntil: new Date(Date.now() + 10 * MIN), ...(kind === 'linked bank' ? { payoutTransferId: 'ctt_old1' } : {}) }).where(eq(schema.withdrawals.id, w.id));
        pass(11 * MIN);
        await peopleRefused(w);
        expect(await payWithdrawal(ctx, payouts, w.id, quiet)).toBe('retry');
        pass(30 * HOUR);
        expect(await payWithdrawal(ctx, payouts, w.id, quiet)).toBe('retry');
        expect(payoutsOf(w)).toEqual([]);
        await peopleRefused(w);
        pass(11 * MIN);
        if (made) whop.payouts.push({ id: `wdrl_old${kind.length}`, account: w.account, status: 'processing', amount: '20.0', metadata: {}, notes: `Wildcard withdrawal ${w.id}`, source: 'api', created_at: new Date(Date.now() - 30 * HOUR).toISOString(), failure: null });
        else await notMade(w);
        expect(await payWithdrawal(ctx, payouts, w.id, quiet)).toBe('paid');
        expect(payoutsOf(w)).toHaveLength(1);
        await sound(w);
        whop.transfers = [];
      }
    });

    it('a payout Whop is slow to list is not sent again', async () => {
      const w = await requested(kind);
      whop.listLagMs = 3 * HOUR;
      whop.quoteLifeMs = 24 * HOUR;
      contract.fail('POST /payouts', 'lost_after');
      await payWithdrawal(ctx, payouts, w.id, quiet);
      // Not on the list yet: the same key gets the first answer.
      if (kind === 'linked bank') add(w.account, Number(AMOUNT)); // else it waits: the account it was paid from is empty
      expect(await nextTry(w)).toBe('paid');
      expect(payoutsOf(w)).toHaveLength(1);
      await sound(w);
    });

    it('a webhook for a payout whose answer was lost: its id is kept, and the next try records it without the list', async () => {
      const w = await requested(kind);
      contract.fail('POST /payouts', 'lost_after');
      await payWithdrawal(ctx, payouts, w.id, quiet);
      const [p] = payoutsOf(w) as [Payout];
      p.status = 'completed';
      await webhook(w, p);
      await webhook(w, p);
      expect(await rowOf(w)).toMatchObject({ status: 'requested', reference: p.id });
      // A refund by hand is refused now, whatever the list says.
      pass(11 * MIN);
      await expect(rejectWithdrawal(ctx, OPS, w.id, 'by hand')).rejects.toThrow();
      contract.fail('GET /payouts', 'page');
      expect(await payWithdrawal(ctx, payouts, w.id, quiet)).toBe('paid');
      // Late and repeated events change nothing.
      await webhook(w, { ...p, status: 'processing' });
      await webhook(w, p);
      expect(await rowOf(w)).toMatchObject({ status: 'paid', reference: p.id });
      expect(payoutsOf(w)).toHaveLength(1);
      await sound(w);
    });

    it('a webhook that names the withdrawal but not its amount or account tells ops and changes nothing', async () => {
      const w = await requested(kind);
      const p: Payout = { id: 'wdrl_other', account: w.account, status: 'processing', amount: '20.0', metadata: {}, notes: `Wildcard withdrawal ${w.id}`, source: 'api', created_at: new Date().toISOString(), failure: null };
      const told = () => alerts.filter((a) => a.code === 'WITHDRAWAL_PAYOUT_MISMATCH').length;
      await webhook(w, { ...p, id: 'wdrl_a' }, { data: { amount: '19.99' } });
      await webhook(w, { ...p, id: 'wdrl_b' }, { data: { amount: undefined } });
      await webhook(w, { ...p, id: 'wdrl_c' }, { account_id: 'biz_someone' });
      await webhook(w, { ...p, id: 'wdrl_c' }, { account_id: 'biz_someone' });
      // One that "failed" is no reason to refund either.
      await webhook(w, { ...p, id: 'wdrl_d', status: 'failed' }, { account_id: 'biz_someone' });
      expect(told()).toBe(4);
      expect(await rowOf(w)).toMatchObject({ status: 'requested', reference: null });
      await sound(w);
    });

    it('a payout that failed after its answer was lost is refunded once, by webhook or by the list', async () => {
      for (const told of [true, false]) {
        const w = await requested(kind);
        contract.fail('POST /payouts', 'lost_after');
        await payWithdrawal(ctx, payouts, w.id, quiet);
        const [p] = payoutsOf(w) as [Payout];
        comeBack(p);
        if (told) await webhook(w, p);
        await sound(w);
        expect(await nextTry(w)).toBe('rejected');
        // Out of order: what Whop said earlier arrives after the refund. No false alarm.
        alerts.length = 0;
        await webhook(w, { ...p, status: 'processing' });
        expect(alerts).toEqual([]);
        expect(payoutsOf(w)).toHaveLength(1);
        await sound(w);
      }
    });

    it('a payout that turns up for a withdrawal already refunded tells ops at once (critical)', async () => {
      const w = await requested(kind);
      whop.refusals = 1;
      expect(await payWithdrawal(ctx, payouts, w.id, quiet)).toBe('rejected');
      alerts.length = 0;
      await webhook(w, { id: 'wdrl_ghost', account: w.account, status: 'processing', amount: '20.0', metadata: {}, notes: `Wildcard withdrawal ${w.id}`, source: 'api', created_at: new Date().toISOString(), failure: null });
      expect(alerts.map((a) => `${a.severity} ${a.code}`)).toEqual(['critical WITHDRAWAL_PAYOUT_MISMATCH']);
    });

    it('two tries at once, and one that outlives its claim: one payout', async () => {
      const w = await requested(kind);
      await Promise.all([payWithdrawal(ctx, payouts, w.id, quiet), payWithdrawal(ctx, payouts, w.id, quiet)]);
      expect(payoutsOf(w)).toHaveLength(1);

      // The first try hangs with its quote in hand past its claim. The second, in another process, sends its own.
      const slow = await requested(kind);
      let go!: () => void;
      const held = new Promise<void>((r) => (go = r));
      let quoted!: () => void;
      const atQuote = new Promise<void>((r) => (quoted = r));
      const stalling = whopPayouts({ ...cfg, fetch: (async (url: string, init: RequestInit) => {
        const res = await contract.fetch(url, init);
        if (url.endsWith('/payouts/quotes')) {
          quoted();
          await held;
        }
        return res;
      }) as typeof fetch }, store);
      const first = payWithdrawal(ctx, stalling, slow.id, quiet);
      await atQuote;
      pass(11 * MIN);
      contract.fail('POST /payouts', 'lost_after');
      vi.resetModules();
      const elsewhere = await import('../src/payouts');
      await elsewhere.payWithdrawal(ctx, payouts, slow.id, quiet);
      expect(payoutsOf(slow)).toHaveLength(1);
      go();
      await first;
      expect(payoutsOf(slow)).toHaveLength(1);
      await sound(slow);
      expect(await nextTry(slow)).toBe('paid');
      expect(payoutsOf(slow)).toHaveLength(1);
      await sound(slow);
    });
  });
}

describe('The transfer to a linked bank\'s account', () => {
  for (const fault of ['page_4xx', 'empty_error', 'page', 'no_id', 'crash_after', 'down'] as WhopFault[]) {
    it(`${fault}: not read as "nothing made": marker and key stay, ops hear, and the same transfer is asked for again`, async () => {
      const w = await requested('linked bank');
      contract.fail('POST /transfers', fault);
      await payWithdrawal(ctx, payouts, w.id, quiet);
      const before = await rowOf(w);
      expect(before.payoutTransferId).toBe(payoutsModule.TRANSFER_STARTED);
      expect(before.payoutTransferSend).toMatchObject({ key: `withdrawal:${w.id}:transfer:out`, sentAt: expect.any(String) });
      expect(alerts.map((a) => a.code)).toContain('WITHDRAWAL_PAYOUT_ERROR');
      pass(11 * MIN);
      await expect(ops('wd:reject', [w.id, 'by hand'])).rejects.toThrow();
      await expect(ops('wd:pay', [w.id, 'ACH-1'], 'manual')).rejects.toThrow();
      expect(await payWithdrawal(ctx, payouts, w.id, quiet)).toBe('paid');
      expect(transfersOf(w, 'out').map((t) => t.idem)).toEqual([`withdrawal:${w.id}:transfer:out`]);
      await sound(w);
    });
  }

  it('a refusal in Whop\'s own words made nothing: the marker goes, and the next try has a new key', async () => {
    const w = await requested('linked bank');
    whop.balances.set(OURS, 0);
    // The balance reads as enough and is spent before the transfer.
    const lying = whopPayouts({ ...cfg, fetch: (async (url: string, init: RequestInit) => (url.endsWith(`/accounts/${OURS}`) ? json({ balances: [{ symbol: 'USD', breakdown: { available: '999.00' } }] }) : contract.fetch(url, init))) as typeof fetch }, store);
    await payWithdrawal(ctx, lying, w.id, quiet);
    const row = await rowOf(w);
    expect(row).toMatchObject({ status: 'requested', payoutTransferId: null, payoutTransferSend: { key: `withdrawal:${w.id}:transfer:out`, body: null, resolvedAt: expect.any(String) } });
    whop.balances.set(OURS, 1_000_000);
    expect(await nextTry(w)).toBe('paid');
    expect(transfersOf(w, 'out')).toHaveLength(1);
    expect(transfersOf(w, 'out')[0]!.idem).not.toBe(`withdrawal:${w.id}:transfer:out`);
    await sound(w);
  });

  for (const fault of ['lost_after', 'late'] as WhopFault[]) {
    it(`${fault}, then refused when repeated (403), and the list 30 hours behind: one transfer, and no refund before it is known`, async () => {
      const w = await requested('linked bank');
      whop.listLagMs = 30 * HOUR;
      contract.fail('POST /transfers', fault, ...Array<WhopFault>(500).fill('forbidden'));
      await retryNow(w);
      for (const h of [0.2, 0.2, 5, 10, 10]) {
        pass(h * HOUR);
        expect(await payWithdrawal(ctx, payouts, w.id, quiet)).toBe('retry');
        await peopleRefused(w);
      }
      expect(alerts.find((a) => a.code === 'WITHDRAWAL_WATCH_FAILING')).toBeUndefined();
      await retryWithdrawalPayouts(ctx, payouts, quiet);
      expect(alerts.find((a) => a.code === 'WITHDRAWAL_UNRESOLVED')!.message).toContain(`the transfers from our account to the player's sub-account ${w.account}`);
      await contract.arriveLate();
      pass(31 * HOUR);
      await expect(notMade(w)).rejects.toThrow(/has it/);
      expect(await payWithdrawal(ctx, payouts, w.id, quiet)).toBe('paid');
      expect(transfersOf(w, 'out')).toHaveLength(1);
      await sound(w);
    });
  }

  it('never made, and a person says so: then a new transfer, with a new key', async () => {
    const w = await requested('linked bank');
    contract.fail('POST /transfers', ...Array<WhopFault>(500).fill('lost_before'));
    await retryNow(w);
    pass(25 * HOUR);
    expect(await payWithdrawal(ctx, payouts, w.id, quiet)).toBe('retry');
    contract.heal();
    pass(11 * MIN);
    await notMade(w);
    expect(await rowOf(w)).toMatchObject({ payoutTransferId: null });
    expect(await payWithdrawal(ctx, payouts, w.id, quiet)).toBe('paid');
    expect(transfersOf(w, 'out')).toHaveLength(1);
    await sound(w);
  });

  it('the transfer back answered with nothing, then a 403, and the list behind: one transfer back, and the refund waits for it', async () => {
    const w = await requested('linked bank');
    add(w.account, 3 * Number(AMOUNT));
    whop.refusals = 1;
    whop.listLagMs = 26 * HOUR;
    let transfers = 0;
    const faulty = whopPayouts({ ...cfg, fetch: (async (url: string, init: RequestInit) => {
      if (init.method === 'POST' && url.endsWith('/transfers') && ++transfers > 1) contract.fail('POST /transfers', transfers === 2 ? 'lost_after' : 'forbidden');
      return contract.fetch(url, init);
    }) as typeof fetch }, store);
    for (const h of [0, 0.2, 0.2, 5, 10]) {
      pass(h * HOUR);
      expect(await payWithdrawal(ctx, faulty, w.id, quiet)).toBe('retry');
      expect(transfersOf(w, 'back')).toHaveLength(1);
      expect(payoutsOf(w)).toEqual([]);
      await sound(w);
    }
    pass(20 * HOUR);
    expect(await payWithdrawal(ctx, faulty, w.id, quiet)).toBe('rejected');
    expect(transfersOf(w, 'back')).toHaveLength(1);
    await sound(w);
  });

  it('paid, came back, and the transfer back never made: refunded once a person says so, after one transfer back', async () => {
    const w = await requested('linked bank');
    expect(await payWithdrawal(ctx, payouts, w.id, quiet)).toBe('paid');
    comeBack(payoutsOf(w)[0]!, 'reversed');
    const watch = () => watchSentPayouts(ctx, payouts, quiet, { all: true });
    contract.fail('POST /transfers', 'lost_before');
    await watch();
    for (let i = 0; i < 3; i++) {
      pass(25 * HOUR);
      await watch();
      await expect(ops('wd:return', [w.id, 'by hand'])).rejects.toThrow();
      expect((await rowOf(w)).status).toBe('paid');
      expect(transfersOf(w, 'back')).toEqual([]);
    }
    await retryWithdrawalPayouts(ctx, payouts, quiet);
    expect(alerts.find((a) => a.code === 'WITHDRAWAL_UNRESOLVED')!.message).toContain(`from the player's sub-account ${w.account} to our account`);
    await notMade(w);
    await watch();
    expect((await rowOf(w)).status).toBe('returned');
    expect(transfersOf(w, 'back')).toHaveLength(1);
    expect(whop.balances.get(w.account)).toBe(0);
    await sound(w);
  });

  for (const fault of ['page_4xx', 'empty_error', 'lost_after', 'crash_after', 'page'] as WhopFault[]) {
    it(`the transfer back ${fault}: refunded once, after one transfer back`, async () => {
      const w = await requested('linked bank');
      whop.refusals = 1;
      contract.fail('POST /transfers', 'lost_before');
      await payWithdrawal(ctx, payouts, w.id, quiet);
      pass(11 * MIN);
      // Out goes through this time; the payout is refused; the transfer back meets the fault.
      let transfers = 0;
      const faulty = whopPayouts({ ...cfg, fetch: (async (url: string, init: RequestInit) => {
        if (init.method === 'POST' && url.endsWith('/transfers') && ++transfers === 2) contract.fail('POST /transfers', fault);
        return contract.fetch(url, init);
      }) as typeof fetch }, store);
      expect(await payWithdrawal(ctx, faulty, w.id, quiet)).toBe('retry');
      await sound(w);
      whop.refusals = 1;
      expect(await nextTry(w)).toBe('rejected');
      expect(transfersOf(w, 'back')).toHaveLength(1);
      expect(whop.balances.get(w.account)).toBe(0);
      await sound(w);
    });
  }
});

it('a dispute that does not say which payment it is about is not passed over: an error ops hear of', async () => {
  for (const payment of [{}, { id: '' }, 'pay_1', undefined]) {
    const failures: string[] = [];
    const p = whopPayments({ ...cfg, onError: (f) => void failures.push(`${f.path} ${f.code}`), fetch: (async (url: string) => json({ data: url.includes('/disputes') ? [{ id: 'dspt_1', status: 'needs_response', amount: 25, payment }] : [], page_info: { has_next_page: false, end_cursor: null } })) as unknown as typeof fetch });
    await expect(p.reversals!(new Date())).rejects.toThrow(/can't be read/);
    expect(failures).toEqual(['/disputes unreadable_list']);
  }
});

it('payments, refunds and disputes: a list that is not a whole page is an error ops hear of, never an empty list', async () => {
  const reads: [string, () => Promise<unknown>][] = [];
  const answers: unknown[] = ['<html>', {}, { data: [] }, { data: {}, page_info: { has_next_page: false } }, { data: [], page_info: { has_next_page: 'no' } }, { data: [{ object: 'x' }], page_info: { has_next_page: false } }, { data: [], page_info: { has_next_page: true, end_cursor: null } }];
  for (const answer of answers) {
    const failures: string[] = [];
    const p = whopPayments({ ...cfg, onError: (f) => void failures.push(`${f.method} ${f.path}`), fetch: (async (url: string) => (/\/payments\/pay_1$/.test(url) ? json({ id: 'pay_1', status: 'paid', created_at: new Date().toISOString() }) : new Response(typeof answer === 'string' ? answer : JSON.stringify(answer)))) as unknown as typeof fetch });
    reads.length = 0;
    reads.push(['GET /payments', () => p.paidPayments!(new Date())], ['GET /refunds', () => p.reversals!(new Date())], ['GET /refunds', () => p.paymentRefunds!('pay_1')]);
    for (const [path, read] of reads) {
      failures.length = 0;
      await expect(read()).rejects.toThrow(/can't be read/);
      expect(failures).toEqual([path]);
    }
  }
});

// ---------------------------------------------------------------------------
// Random runs
// ---------------------------------------------------------------------------

/** What a person sees in Whop's dashboard, which shows everything at once: none of what is unresolved was made. */
async function noneMade(w: Wd): Promise<boolean> {
  const send = (await rowOf(w)).payoutTransferSend;
  if (send && !send.resolvedAt) return !transfersOf(w, send.key.includes(':back') ? 'back' : 'out').length;
  return !standing(w).length;
}

/** mulberry32: the same seed is the same run. */
const random = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** What our key, or the bank's name check, can answer to a send and to its repeats. */
const REFUSED_AGAIN: WhopFault[] = ['unauthorized', 'forbidden', 'bank_warning'];
const FAULTS: [string, WhopFault[]][] = [
  ['GET /payouts', LIST_FAULTS],
  ['POST /payouts', [...SEND_FAULTS, ...REFUSED_AGAIN]],
  ['POST /payouts/quotes', ['down', 'page', 'page_4xx']],
  ['GET /transfers', LIST_FAULTS],
  ['POST /transfers', [...SEND_FAULTS, 'unauthorized', 'forbidden']],
];
const RUNS = Number(process.env.PAYOUT_RUNS ?? 120);
const FIRST_SEED = Number(process.env.PAYOUT_SEED ?? 1);

describe('Any run of faults', () => {
  beforeAll(() => handle.db.insert(schema.featureFlags).values({ flag: BANK_NAME_CHECK_FLAG, region: '*', enabled: true }));
  for (const kind of KINDS) {
    it(`a ${kind}: never over the withdrawal, never paid and refunded, the books balance, and a stuck one reaches ops (${RUNS} runs)`, async () => {
      const ended: Record<string, number> = {};
      for (let seed = FIRST_SEED; seed < FIRST_SEED + RUNS; seed++) {
        const rnd = random(seed * 7919);
        const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)]!;
        contract.reset();
        Object.assign(whop, { payouts: [], transfers: [], refusals: 0, listLagMs: pick([0, 0, 2 * MIN, 3 * HOUR, 26 * HOUR, 48 * HOUR]), quoteLifeMs: pick([MIN, 15 * MIN, 30 * HOUR]) });
        whop.balances.set(OURS, 1_000_000);
        const w = await requested(kind);
        // Other money in the player's own account: an empty one hides a second payout or transfer.
        if (kind === 'linked bank' && seed % 2) add(w.account, 3 * Number(AMOUNT));
        // Typed-in banks: half ask for the name check, and some players confirmed theirs.
        if (kind === 'typed-in bank') await handle.db.update(schema.withdrawals).set({ payoutNameCheck: pick([null, 'ask', 'ask', 'confirmed']) }).where(eq(schema.withdrawals.id, w.id));
        const events: Payout[] = [];
        const log: string[] = [];
        const noteEvents = () => {
          for (const p of payoutsOf(w)) if (!events.some((e) => e.id === p.id && e.status === p.status)) events.push({ ...p });
        };
        // At any point: also between two of a try's own calls to Whop.
        let busy = false;
        const provider = whopPayouts({ ...cfg, onError: whopErrorAlerts(ctx.alerts), fetch: (async (url: string, init: RequestInit) => {
          const send = async () => contract.fetch(url, init);
          const res = await send().catch((err: unknown) => err as Error);
          noteEvents();
          if (!busy && events.length && rnd() < 0.06) {
            busy = true;
            const e = pick(events);
            log.push(`webhook mid-call ${e.status}`);
            await webhook(w, e).catch(() => undefined);
            busy = false;
          }
          if (res instanceof Error) throw res;
          return res;
        }) as typeof fetch }, store);
        const at = () => `seed ${seed} [${log.join(', ')}]`;
        let held = false;
        const tick = async () => {
          await retryWithdrawalPayouts(ctx, provider, quiet);
          await watchSentPayouts(ctx, provider, quiet, { all: true });
        };
        const openedAt = Date.now();
        alerts.length = 0;
        for (let step = 0; step < 10; step++) {
          // Each step has faults of its own, and often one on more than one call.
          contract.heal();
          for (const [call, kinds] of FAULTS) {
            if (rnd() >= 0.35) continue;
            const fault = pick(kinds);
            contract.fail(call, fault);
            log.push(`${call} ${fault}`);
          }
          if (rnd() < 0.15) {
            whop.refusals = 1;
            log.push('refuses next');
          }
          const act = rnd();
          if (act < 0.55) {
            log.push('tick');
            await tick();
          } else if (act < 0.65) {
            log.push('two tries');
            await Promise.all([payWithdrawal(ctx, provider, w.id, quiet), payWithdrawal(ctx, provider, w.id, quiet)]);
          } else if (act < 0.75 && events.length) {
            const e = pick(events);
            log.push(`webhook ${e.status}`);
            await webhook(w, e).catch(() => undefined); // Whop sends it again
          } else if (act < 0.83) {
            const [p] = standing(w);
            if (p) {
              if (rnd() < 0.5) comeBack(p, pick(['failed', 'reversed']));
              else p.status = 'completed';
              log.push(`payout ${p.status}`);
            }
          } else if (act < 0.92) {
            const command = pick(['wd:reject', 'wd:pay', 'wd:reclaim', 'wd:unresolved'] as const);
            const provider = rnd() < 0.2 ? 'manual' : 'whop';
            log.push(`${command} ${provider}`);
            // Of the person, only this is asked: that they looked, and there is none.
            if (command !== 'wd:unresolved') await ops(command, [w.id, command === 'wd:pay' ? 'ACH-1' : 'by hand'], provider).catch(() => undefined);
            else if (await noneMade(w)) await notMade(w).catch(() => undefined);
          } else if (!held && rnd() < 0.5) {
            held = true;
            log.push('hold');
            await holdUser(ctx, OPS, w.userId, 'test');
          }
          noteEvents();
          await sound(w, at());
          pass(pick([MIN, 6 * MIN, 11 * MIN, 40 * MIN, 5 * HOUR, 25 * HOUR]));
          // Within minutes of being sent, or never.
          await contract.arriveLate();
          await sound(w, at());
        }
        // Open for half an hour and a tick: a person knows, whatever is wrong.
        if ((await rowOf(w)).status === 'requested' && Date.now() - openedAt > 30 * MIN) {
          await tick();
          const codes = alerts.map((a) => a.code);
          if ((await rowOf(w)).status === 'requested') expect(codes, at()).toEqual(expect.arrayContaining(['WITHDRAWALS_NOT_PAID']));
        }
        // Whop is well again and the hold is lifted: it ends, one way, and the late webhooks change nothing.
        contract.heal();
        whop.refusals = 0;
        if (held) await handle.db.update(schema.users).set({ paymentsHoldAt: null, holdReason: null }).where(eq(schema.users.id, w.userId));
        for (let i = 0; i < 10; i++) {
          pass(25 * HOUR);
          await tick();
          await sound(w, at());
          const row = await rowOf(w);
          if (!payoutsModule.isUnresolved(row)) continue; // a paid one too: its transfer back
          // Told what to look for; and a person who looks and finds none is the only way on.
          expect(alerts.map((a) => a.code), at()).toContain('WITHDRAWAL_UNRESOLVED');
          pass(11 * MIN);
          if (await noneMade(w)) await notMade(w).catch(() => undefined);
        }
        for (const e of events) await webhook(w, e).catch(() => undefined);
        await sound(w, at());
        const row = await rowOf(w);
        expect(row.status, at()).not.toBe('requested');
        if (row.status === 'paid' && row.reference !== 'ACH-1') expect(standing(w).map((p) => p.id), at()).toEqual([row.reference]);
        ended[row.status] = (ended[row.status] ?? 0) + 1;
        await setAside();
      }
      // The runs really end every way there is.
      if (RUNS >= 100) expect(Object.keys(ended).sort()).toEqual(['paid', 'rejected', 'returned']);
    }, 300_000);
  }
});
