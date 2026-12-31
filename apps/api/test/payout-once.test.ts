/**
 * A withdrawal is paid at most once, and never both paid and refunded, whatever Whop answers or fails
 * to answer: each fault at each step, two tries at once, webhooks in any order, and random runs of all
 * of it. The fake keeps balances and holds Whop's rules (whop-contract.ts): keys, quotes that run out,
 * lists that show a payout only some time after it is made.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import * as dbModule from '@rip/db';
import { schema } from '@rip/db';
import { createTestDb, truncateAll } from '@rip/db/testing';
import { checkLedgerInvariants, ensureSystemAccounts, getUserCashBalance, holdUser, markWithdrawalPaid, openSend, rejectWithdrawal, requestWithdrawal, setKycStatus, settleDeposit, type CoreContext } from '@rip/core';
import * as coreModule from '@rip/core';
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

type Payout = { id: string; account: string; status: string; amount: string; metadata: Record<string, unknown>; notes: string | null; source: string; created_at: string; failure: null; currency?: string };
type Transfer = { id: string; status: string; amount: { amount: string; currency: string } | null; origin: { id: string }; destination: { id: string }; metadata: Record<string, unknown>; created_at: string; idem: string; cents: number };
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
  /** Transfers are `processing`, their money not there yet, until `settleTransfers`; till then Whop takes none back. */
  slowTransfers: false,
  /** Runs as each payout is made. */
  onPayout: null as null | (() => Promise<void>),
};
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status });
const refusal = (message: string, code?: string) => json({ error: { type: 'bad_request', message, ...(code ? { code } : {}) } }, 400);
const add = (acct: string, c: number) => whop.balances.set(acct, (whop.balances.get(acct) ?? 0) + c);
const toCents = (d: unknown) => Math.round(Number(d) * 100);
const page = (rows: { created_at: string }[], lag: number) => json({ data: rows.filter((r) => Date.now() - Date.parse(r.created_at) >= lag).reverse(), page_info: { has_next_page: false, has_previous_page: false, start_cursor: null, end_cursor: null, ...(whop.stuckPages ? { has_next_page: true, end_cursor: `c${randomUUID()}` } : {}) } });

function settleTransfers(): void {
  for (const t of whop.transfers.filter((x) => x.status === 'processing')) {
    Object.assign(t, { status: 'succeeded', amount: { amount: (t.cents / 100).toFixed(2), currency: 'usd' } });
    add(t.destination.id, t.cents);
  }
}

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
      const po: Payout = { id: `wdrl_${randomBytes(7).toString('hex')}`, account: body.account_id, status: 'requested', amount: (c / 100).toFixed(1), metadata: body.metadata ?? {}, notes: body.notes ?? null, source: 'api', created_at: new Date().toISOString(), failure: null, currency: 'usd' };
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
      if (whop.transfers.some((t) => t.status === 'processing' && t.destination.id === body.origin_id)) return refusal('Try later', 'transfer_unavailable');
      if ((whop.balances.get(body.origin_id) ?? 0) < c) return refusal('Insufficient balance');
      add(body.origin_id, -c);
      const t: Transfer = { id: `ctt_${randomBytes(7).toString('hex')}`, status: 'processing', amount: null, origin: { id: body.origin_id }, destination: { id: body.destination_id }, metadata: body.metadata ?? {}, created_at: new Date().toISOString(), idem: body.idempotence_key, cents: c };
      whop.transfers.push(t);
      if (!whop.slowTransfers) settleTransfers();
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
const ops = (command: string, args: string[], provider = 'whop', out: (...said: unknown[]) => void = () => {}) =>
  makeOps({ NODE_ENV: 'test', PAYOUTS_PROVIDER: provider, WHOP_API_KEY: 'k', WHOP_ACCOUNT_ID: OURS, WHOP_ENV: 'sandbox', WHOP_RETURN_URL: 'x' } as unknown as Env, ctx, { out, err: () => {} }, ADMIN)[command]!(args);
/** A person moves the withdrawal's money from the player's account to ours in Whop's dashboard. */
function movedBack(w: Wd): Transfer {
  const t: Transfer = { id: `ctt_${randomBytes(7).toString('hex')}`, status: 'succeeded', amount: { amount: '20.00', currency: 'usd' }, origin: { id: w.account }, destination: { id: OURS }, metadata: {}, created_at: new Date().toISOString(), idem: randomUUID(), cents: Number(AMOUNT) };
  add(w.account, -t.cents);
  add(OURS, t.cents);
  whop.transfers.push(t);
  return t;
}
/** A person pays someone in Whop's dashboard: nothing on it says for which withdrawal. */
function inDashboard(over: Partial<Payout> = {}): Payout {
  const p: Payout = { id: `wdrl_${randomBytes(7).toString('hex')}`, account: OURS, status: 'requested', amount: '20.0', metadata: {}, notes: null, source: 'dashboard', created_at: new Date().toISOString(), failure: null, currency: 'usd', ...over };
  whop.payouts.push(p);
  return p;
}
/** A provider that writes down each POST that asks Whop for money, or for a quote. */
function listening(then: (path: string, res: Response) => Response | Promise<Response> = (_, res) => res) {
  const posts: string[] = [];
  const provider = whopPayouts({ ...cfg, onError: whopErrorAlerts(ctx.alerts), fetch: (async (url: string, init: RequestInit) => {
    const path = new URL(url).pathname.replace('/api/v1', '');
    if (init.method !== 'POST') return contract.fetch(url, init);
    posts.push(`${path} ${(init.headers as Record<string, string>)['idempotency-key']}`);
    return then(path, await contract.fetch(url, init));
  }) as typeof fetch }, store);
  return { posts, provider };
}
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
/** The database takes no refund while `during` runs. */
async function withoutRefunds(during: () => Promise<unknown>): Promise<void> {
  await handle.db.execute(sql`CREATE OR REPLACE FUNCTION no_refund() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.status = 'rejected' THEN RAISE EXCEPTION 'no refund now'; END IF; RETURN NEW; END $$`);
  await handle.db.execute(sql`CREATE TRIGGER no_refund BEFORE UPDATE ON withdrawals FOR EACH ROW EXECUTE FUNCTION no_refund()`);
  await during().finally(() => handle.db.execute(sql`DROP TRIGGER no_refund ON withdrawals`));
}
const codes = () => alerts.map((a) => `${a.severity} ${a.code}`);

/** Another process: its own memory, the same database. */
async function elsewhere() {
  vi.resetModules();
  vi.doMock('@rip/db', () => dbModule);
  vi.doMock('@rip/core', () => coreModule);
  const [pay, wh] = [await import('../src/payouts'), await import('../src/whop')];
  vi.doUnmock('@rip/db');
  vi.doUnmock('@rip/core');
  return { payWithdrawal: pay.payWithdrawal, whopPayouts: wh.whopPayouts };
}
let other: Awaited<ReturnType<typeof elsewhere>>;

/** Sees each request before it goes (throws when it must not), and its answer as the sender got it. */
type Watch = (url: string, init: RequestInit, late: boolean) => Promise<((res: Response | Error) => Promise<void>) | undefined>;

/** A try in another process that stops at one of its calls to Whop (before it goes, or with its answer in hand) until `go`. */
async function pausedAt(w: Wd, at: (call: string, n: number) => boolean, when: 'before' | 'after', watch?: Watch) {
  let go!: () => void;
  const held = new Promise<void>((r) => (go = r));
  let reached!: () => void;
  const stopped = new Promise<void>((r) => (reached = r));
  let n = 0;
  const stop = async () => {
    reached();
    await held;
  };
  const provider = other.whopPayouts({ ...cfg, fetch: (async (url: string, init: RequestInit) => {
    const here = at(`${init.method} ${new URL(url).pathname.replace('/api/v1', '')}`, ++n);
    // Held before a call it had already saved: that one still goes. So does a quote, which moves nothing.
    const done = await watch?.(url, init, (here && when === 'before') || url.endsWith('/quotes'));
    if (here && when === 'before') await stop();
    const res = await contract.fetch(url, init).catch((err: unknown) => err as Error);
    if (here && when === 'after') await stop();
    await done?.(res);
    if (res instanceof Error) throw res;
    return res;
  }) as typeof fetch }, store);
  const done = other.payWithdrawal(ctx, provider, w.id, quiet);
  await Promise.race([stopped, done]);
  return async () => {
    go();
    return done;
  };
}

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
  other = await elsewhere();
});
afterAll(() => handle.close());
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: Date.now() });
  contract.reset();
  Object.assign(whop, { payouts: [], transfers: [], listLagMs: 0, quoteLifeMs: 15 * MIN, refusals: 0, down: false, stuckPages: false, answerWith: null, slowTransfers: false, onPayout: null });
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

const SEND_FAULTS: WhopFault[] = ['odd_code', 'swapped', 'lost_before', 'lost_after', 'late', 'down', 'crash_after', 'page', 'no_id', 'page_4xx', 'empty_error', 'forbidden_after'];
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
      // While it may still be repeated: the latest it can be. After that: when it will be.
      const at = (from: string, hours: number) => new Date(Date.parse(from) + hours * HOUR).toISOString();
      expect(told[0]!.message).toContain(`by ${at(firstSentAt!, 47)} at the latest`);
      expect(told.at(-1)!.message).toContain(`from ${at((await rowOf(w)).payoutSend!.sentAt!, 24)}:`);
      // As it can be pasted into a shell.
      expect(told[0]!.message).toMatch(new RegExp(`ops wd:unresolved ${w.id} --not-made --confirm 20\\.00$`));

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

    for (const fault of ['forbidden_after', 'forbidden', 'unauthorized'] as WhopFault[]) {
      it(`the first answer to a payout is ${fault}: only the same request, with the same key, is sent again, and ops hear it looks like our key`, async () => {
        const w = await requested(kind);
        if (kind === 'linked bank') add(w.account, 3 * Number(AMOUNT)); // so a second one could go out
        whop.listLagMs = HOUR;
        whop.quoteLifeMs = 24 * HOUR;
        const { posts, provider } = listening();
        contract.fail('POST /payouts', fault, 'forbidden', 'forbidden', 'forbidden');
        for (const m of [0, 11, 11, 11]) {
          pass(m * MIN);
          await retryWithdrawalPayouts(ctx, provider, quiet);
          if (!m) await payWithdrawal(ctx, provider, w.id, quiet);
          expect(await rowOf(w)).toMatchObject({ status: 'requested', payoutSend: { resolvedAt: null } });
          expect((await rowOf(w)).payoutSend!.refused ?? null).toBeNull();
          await peopleRefused(w);
        }
        for (const code of ['WITHDRAWAL_PAYOUT_ERROR', 'WITHDRAWAL_UNRESOLVED']) expect(alerts.find((a) => a.code === code)!.message).toMatch(/looks like our Whop API key's access/);
        pass(11 * MIN);
        expect(await payWithdrawal(ctx, provider, w.id, quiet)).toBe('paid');
        expect(payoutsOf(w)).toHaveLength(1);
        expect(new Set(posts.filter((p) => p.startsWith('/payouts ')))).toHaveLength(1);
        expect(posts.filter((p) => p.startsWith('/payouts/quotes'))).toHaveLength(1);
        await sound(w);
      });
    }

    for (const [what, answer] of [['the bank refused', 'payout_method_invalid'], ['the name not confirmed', 'bank_warning_not_acknowledged'], ['no code', undefined]] as const) {
      it(`refused, ${what}, and the answer comes after the quote ran out: it is saved first and stands, and nothing is sent again`, async () => {
        const w = await requested(kind);
        if (kind === 'linked bank') add(w.account, 3 * Number(AMOUNT));
        whop.quoteLifeMs = MIN;
        if (answer === 'bank_warning_not_acknowledged') contract.fail('POST /payouts', 'bank_warning');
        const { posts, provider } = listening(async (path, res) => {
          if (path !== '/payouts') return res;
          pass(2 * MIN);
          contract.fail('GET /payouts', 'down'); // the look that follows fails: the refusal is on record by then
          return answer === 'bank_warning_not_acknowledged' ? res : refusal('Refused by the fake', answer);
        });
        // Whop refuses it: the fake makes nothing.
        if (answer !== 'bank_warning_not_acknowledged') whop.refusals = 1;
        expect(await payWithdrawal(ctx, provider, w.id, quiet)).toBe('retry');
        expect((await rowOf(w)).payoutSend!.refused).toMatchObject({ why: expect.any(String), nameUnconfirmed: answer === 'bank_warning_not_acknowledged' });
        pass(11 * MIN);
        expect(await payWithdrawal(ctx, provider, w.id, quiet)).toBe('rejected');
        expect(posts.filter((p) => p.startsWith('/payouts '))).toHaveLength(1);
        expect(payoutsOf(w)).toEqual([]);
        if (answer === 'bank_warning_not_acknowledged' && kind === 'typed-in bank') expect((await rowOf(w)).payoutNameCheck).toBe('unconfirmed');
        await sound(w);
      });
    }

    for (const before of [false, true]) {
      it(`a payout made in Whop's dashboard, recorded with wd:pay${before ? ' before Whop was asked about it' : ''}: no warning while it is fine; sent back, ops are told the command and only that refunds it`, async () => {
        const w = await requested(kind);
        const p = inDashboard();
        const said: string[] = [];
        if (before) await markWithdrawalPaid(ctx, { type: 'admin', userId: (await handle.db.select().from(schema.users).where(eq(schema.users.email, ADMIN)))[0]!.id }, w.id, p.id);
        else await ops('wd:pay', [w.id, p.id], 'whop', (...x) => void said.push(x.join(' ')));
        expect(await rowOf(w)).toMatchObject({ status: 'paid', reference: p.id });
        if (!before) expect(said.join(' ')).toMatch(/names no withdrawal/);
        const back = (...args: string[]) => ops('wd:return', [w.id, ...args, 'came back']);
        const sentBack = ['--bank-sent-back', '--confirm', '20.00'];
        const watch = () => watchSentPayouts(ctx, payouts, quiet, { all: true });
        alerts.length = 0;
        await watch();
        await expect(back(...sentBack)).rejects.toThrow(/may still arrive/);
        p.status = 'completed';
        await watch();
        expect(codes()).toEqual(['info WITHDRAWAL_ARRIVED']);
        await expect(back()).rejects.toThrow(/--bank-sent-back/);

        p.status = 'reversed';
        alerts.length = 0;
        for (const h of [1, 1, 23]) {
          pass(h * HOUR);
          await watch();
        }
        expect(codes()).toEqual(['critical WITHDRAWAL_PAID_BY_HAND_CAME_BACK', 'critical WITHDRAWAL_PAID_BY_HAND_CAME_BACK']); // daily
        expect(alerts[0]!.message).toContain(`ops wd:return ${w.id} --bank-sent-back --confirm 20.00`);
        expect((await rowOf(w)).status).toBe('paid');
        await expect(back()).rejects.toThrow(/--bank-sent-back/);
        for (const wrong of [{ amount: '19.99' }, { currency: 'eur' }, { notes: `Wildcard withdrawal ${randomUUID()}` }]) {
          const as = { ...p };
          Object.assign(p, wrong);
          await expect(back(...sentBack)).rejects.toThrow(/can't be taken for this withdrawal's/);
          Object.assign(p, as);
        }
        await back(...sentBack);
        expect((await rowOf(w)).status).toBe('returned');
        alerts.length = 0;
        await watch();
        expect(alerts).toEqual([]);
        await sound(w);
      });
    }

    it("wd:pay with a payout of Whop's: refused when it names another withdrawal, is for something else, came back, is recorded already or can't be read", async () => {
      const w = await requested(kind);
      const pay = (ref: string, provider = 'whop') => ops('wd:pay', [w.id, ref], provider);
      const other = await requested(kind);
      const taken = inDashboard();
      await ops('wd:pay', [other.id, taken.id]);
      for (const [ref, why] of [
        [inDashboard({ notes: `Wildcard withdrawal ${other.id}` }).id, /names/],
        [inDashboard({ amount: '19.99' }).id, /\$19\.99/],
        [inDashboard({ currency: 'eur' }).id, /eur/],
        [inDashboard({ status: 'failed' }).id, /failed/],
        [taken.id, new RegExp(`withdrawal ${other.id}'s`)],
        ['wdrl_none', /404/],
        ['wdrl_not-one', /can't be read/],
      ] as [string, RegExp][]) await expect(pay(ref), ref).rejects.toThrow(why);
      await expect(pay(inDashboard().id, 'manual')).rejects.toThrow(/can't be asked/);
      expect((await rowOf(w)).status).toBe('requested');
      await sound(w);
    });

    it("one payout of Whop's recorded for two withdrawals at once: only one takes it", async () => {
      for (let i = 0; i < 5; i++) {
        const [a, b] = [await requested(kind), await requested(kind)];
        const p = inDashboard();
        const done = await Promise.allSettled([a, b].map((w) => ops('wd:pay', [w.id, p.id])));
        expect(done.map((d) => d.status).sort()).toEqual(['fulfilled', 'rejected']);
        expect(String((done.find((d) => d.status === 'rejected') as PromiseRejectedResult).reason)).toMatch(/is already withdrawal/);
        expect([await rowOf(a), await rowOf(b)].map((r) => r.status).sort()).toEqual(['paid', 'requested']);
        await setAside();
      }
    });

    it("paid from our account in Whop's dashboard, with our note, and sent back while Whop says completed: a person's word refunds it", async () => {
      const w = await requested(kind);
      const p = inDashboard({ notes: `Wildcard withdrawal ${w.id}`, status: 'completed' });
      // On our own list Whop would name it, and the tick records it; on a linked bank's nobody looks there.
      if (kind === 'linked bank') await ops('wd:pay', [w.id, p.id]);
      else await payWithdrawal(ctx, payouts, w.id, quiet);
      expect(await rowOf(w)).toMatchObject({ status: 'paid', reference: p.id, payoutTransferId: null });
      await expect(ops('wd:return', [w.id, 'came back'])).rejects.toThrow(/--bank-sent-back/);
      comeBack(p, 'completed');
      await ops('wd:return', [w.id, '--bank-sent-back', '--confirm', '20.00', 'came back']);
      expect((await rowOf(w)).status).toBe('returned');
      expect(await getUserCashBalance(handle.db, w.userId)).toBe(5_000n);
    });

    it("sent back while Whop says completed, paid from the player's own account: refused until the money is back with us", async () => {
      if (kind !== 'linked bank') return;
      const w = await requested(kind);
      await payWithdrawal(ctx, payouts, w.id, quiet);
      comeBack(payoutsOf(w)[0]!, 'completed');
      const back = () => ops('wd:return', [w.id, '--bank-sent-back', '--confirm', '20.00', 'came back']);
      await expect(back()).rejects.toThrow(/wd:returned/);
      expect((await rowOf(w)).status).toBe('paid');
      await ops('wd:returned', [w.id, movedBack(w).id]);
      await back();
      expect((await rowOf(w)).status).toBe('returned');
    });

    it('a payout we sent ourselves that lost its note is not one recorded by hand: warned about, and never refunded', async () => {
      const w = await requested(kind);
      await payWithdrawal(ctx, payouts, w.id, quiet);
      Object.assign(payoutsOf(w)[0]!, { notes: null, metadata: {}, status: 'reversed' });
      alerts.length = 0;
      await watchSentPayouts(ctx, payouts, quiet, { all: true });
      expect(codes()).toEqual(['warning WITHDRAWAL_PAYOUT_MISMATCH']);
      await expect(ops('wd:return', [w.id, '--bank-sent-back', '--confirm', '20.00', 'x'])).rejects.toThrow();
      expect((await rowOf(w)).status).toBe('paid');
    });

    it('wd:return: refunds only what Whop says came back; one it finished, only with a person who says so', async () => {
      const own = kind === 'linked bank';
      const said: string[] = [];
      const back = (w: Wd, args: string[] = [], provider = 'whop') => ops('wd:return', [w.id, ...args, 'came back'], provider, (line) => void said.push(String(line)));
      const sentBack = ['--bank-sent-back', '--confirm', '20.00'];
      const w = await requested(kind);
      expect(await payWithdrawal(ctx, payouts, w.id, quiet)).toBe('paid');
      const [p] = payoutsOf(w) as [Payout];
      // As if its money were already back: only Whop's word on the payout is in the way.
      const alreadyBack = async (x: Wd) => {
        if (own) await handle.db.update(schema.withdrawals).set({ payoutReturnTransferId: `ctt_${randomBytes(7).toString('hex')}` }).where(eq(schema.withdrawals.id, x.id));
      };
      await alreadyBack(w);
      const refused = async (why: RegExp, args: string[] = [], provider = 'whop') => {
        await expect(back(w, args, provider)).rejects.toThrow(why);
        expect((await rowOf(w)).status).toBe('paid');
        await sound(w);
      };
      for (const args of [[], sentBack]) {
        for (const status of ['requested', 'processing', 'in_review_somewhere']) {
          p.status = status;
          await refused(/may still arrive/, args);
        }
        p.status = 'completed';
        contract.fail('GET /payouts/:id', 'down');
        await refused(/500/, args);
        contract.fail('GET /payouts/:id', 'page');
        await refused(/./, args);
        contract.fail('GET /payouts/:id', 'swapped');
        await refused(/can't be taken for this withdrawal's/, args);
        await refused(/can't be asked/, args, 'manual');
      }
      await refused(new RegExp(`payout ${p.id} is completed.*--bank-sent-back --confirm 20\\.00`));
      await refused(/is it the right one/, ['--bank-sent-back', '--confirm', '2.00']);
      await refused(/Usage/, ['--bank-sent-back', '20.00', 'x']);
      await refused(/Usage/, ['--confirm', '20.00']);

      comeBack(p, 'completed'); // the bank sent it back, and Whop's status doesn't say so
      said.length = 0;
      await back(w, sentBack);
      expect((await rowOf(w)).status).toBe('returned');
      expect(said[0]).toContain(`payout ${p.id} is completed`);
      expect(said).toHaveLength(2);
      expect(await handle.db.select().from(schema.auditLog).where(eq(schema.auditLog.entityId, w.id))).toContainEqual(expect.objectContaining({ action: 'withdrawal.bank_sent_back', actorType: 'admin', after: expect.objectContaining({ reference: p.id }) }));
      await back(w); // again changes nothing
      expect(await getUserCashBalance(handle.db, w.userId)).toBe(5_000n);
      await setAside();

      const failed = await requested(kind);
      await payWithdrawal(ctx, payouts, failed.id, quiet);
      comeBack(payoutsOf(failed)[0]!, 'reversed');
      await alreadyBack(failed);
      await back(failed);
      expect((await rowOf(failed)).status).toBe('returned');
      await sound(failed);

      // Paid by hand: nobody to ask.
      const byHand = await requested(kind);
      await ops('wd:pay', [byHand.id, 'ACH-1']);
      await expect(back(byHand)).rejects.toThrow(/paid by hand \(ACH-1\).*--bank-sent-back/);
      expect((await rowOf(byHand)).status).toBe('paid');
      await back(byHand, sentBack, 'manual');
      expect((await rowOf(byHand)).status).toBe('returned');
      await sound(byHand);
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
          whop.transfers.push({ id: 'ctt_old1', status: 'succeeded', amount: { amount: '20.00', currency: 'usd' }, origin: { id: OURS }, destination: { id: w.account }, metadata: { withdrawal_id: w.id, leg: 'out' }, created_at: new Date().toISOString(), idem: 'old', cents: 2_000 });
        }
        await handle.db.update(schema.withdrawals).set({ payoutClaimedUntil: new Date(Date.now() + 10 * MIN), ...(kind === 'linked bank' ? { payoutTransferId: 'ctt_old1' } : {}) }).where(eq(schema.withdrawals.id, w.id));
        pass(11 * MIN);
        await peopleRefused(w);
        expect(await payWithdrawal(ctx, payouts, w.id, quiet)).toBe('retry');
        pass(30 * HOUR);
        expect(await payWithdrawal(ctx, payouts, w.id, quiet)).toBe('retry');
        expect(payoutsOf(w)).toEqual([]);
        await peopleRefused(w);
        await retryWithdrawalPayouts(ctx, payouts, quiet);
        expect(alerts.find((a) => a.code === 'WITHDRAWAL_UNRESOLVED' && a.message.includes(w.id))!.message).toContain(`since ${(await rowOf(w)).createdAt.toISOString()}`);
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

    for (const next of ['the list', 'the return', 'our refund'] as const) {
      if (next === 'the return' && kind === 'typed-in bank') continue;
      for (const at of ['quote', 'payout'] as const) {
        it(`refused at the ${at}, and ${next} fails right after: the refusal stands, and nothing is sent again`, async () => {
          const w = await requested(kind);
          let refused = false;
          let posts = 0;
          const failing = whopPayouts({ ...cfg, fetch: (async (url: string, init: RequestInit) => {
            const call = `${init.method} ${new URL(url).pathname.replace('/api/v1', '')}`;
            if (!refused && call === (at === 'quote' ? 'POST /payouts/quotes' : 'POST /payouts')) {
              refused = true;
              contract.fail(next === 'the return' ? 'POST /transfers' : next === 'the list' ? 'GET /payouts' : 'none', 'down', 'down');
              return refusal('No such bank', 'payout_method_invalid');
            }
            if (call === 'POST /payouts') posts++;
            return contract.fetch(url, init);
          }) as typeof fetch }, store);
          const first = () => payWithdrawal(ctx, failing, w.id, quiet);
          await (next === 'our refund' ? withoutRefunds(first) : first());
          if (next !== 'the list' || at === 'payout') expect((await rowOf(w)).status).toBe('requested');
          for (let i = 0; i < 4 && (await rowOf(w)).status === 'requested'; i++) {
            pass(11 * MIN);
            await payWithdrawal(ctx, failing, w.id, quiet);
            await sound(w);
          }
          expect(await rowOf(w)).toMatchObject({ status: 'rejected', payoutSend: { refused: { why: expect.stringContaining('payout_method_invalid') } } });
          expect(posts).toBe(0);
          expect(payoutsOf(w)).toEqual([]);
          expect(transfersOf(w, 'back')).toHaveLength(kind === 'linked bank' ? 1 : 0);
          await sound(w);
        });
      }
    }

    it('the first answer to a send: only a listed code, or a bad request with none, says nothing was made', async () => {
      const e = (error: Record<string, unknown>) => ({ error: { message: 'x', ...error } });
      const cases: [number, unknown, 'refused' | 'unknown'][] = [
        [400, e({ type: 'bad_request', code: 'payout_method_speed_unsupported' }), 'refused'],
        [404, e({ type: 'not_found' }), 'refused'],
        [401, e({ type: 'unauthorized', code: 'invalid_api_key' }), 'unknown'],
        [403, e({ type: 'forbidden' }), 'unknown'],
        [400, e({ type: 'bad_request', code: 'upstream_timeout' }), 'unknown'],
        [400, e({ type: 'bad_request', code: 'service_unavailable' }), 'unknown'],
        [400, e({ type: 'bad_request', code: 'transfer_balance_unverified' }), 'unknown'],
        [400, e({ type: 'api_error' }), 'unknown'],
        [403, e({ type: 'forbidden', code: 'upstream_timeout' }), 'unknown'],
        [403, e({ type: 'bad_request', code: 'payout_method_invalid' }), 'unknown'],
        [401, '<html>', 'unknown'],
      ];
      for (const [status, body, means] of cases) {
        const w = await requested(kind);
        alerts.length = 0;
        const answering = whopPayouts({ ...cfg, fetch: (async (url: string, init: RequestInit) => (init.method === 'POST' && url.endsWith('/payouts') ? json(body, status) : contract.fetch(url, init))) as typeof fetch }, store);
        expect(await payWithdrawal(ctx, answering, w.id, quiet), JSON.stringify(body)).toBe(means === 'refused' ? 'rejected' : 'retry');
        const { payoutSend } = await rowOf(w);
        expect(!payoutSend!.resolvedAt, JSON.stringify(body)).toBe(means === 'unknown');
        expect(!!payoutSend!.refused, JSON.stringify(body)).toBe(means === 'refused');
        expect(alerts.map((a) => a.code)).toContain(means === 'refused' ? 'WITHDRAWAL_PAYOUT_REFUSED' : 'WITHDRAWAL_PAYOUT_ERROR');
      }
    });

    it("an answer whose id is not a payout's: unresolved, never paid", async () => {
      const w = await requested(kind);
      whop.answerWith = { id: 'pay_abc123' };
      expect(await payWithdrawal(ctx, payouts, w.id, quiet)).toBe('retry');
      expect(await rowOf(w)).toMatchObject({ status: 'requested', reference: null, payoutSend: { resolvedAt: null } });
      expect(await nextTry(w)).toBe('paid');
      expect(payoutsOf(w)).toHaveLength(1);
      await sound(w);
    });

    it('two tries at once, and one that outlives its claim: one payout', async () => {
      const w = await requested(kind);
      await Promise.all([payWithdrawal(ctx, payouts, w.id, quiet), payWithdrawal(ctx, payouts, w.id, quiet)]);
      expect(payoutsOf(w)).toHaveLength(1);

      // The first try hangs with its quote in hand past its claim. The second, in another process, sends its own.
      const slow = await requested(kind);
      const resume = await pausedAt(slow, (call) => call === 'POST /payouts/quotes', 'after');
      pass(11 * MIN);
      contract.fail('POST /payouts', 'lost_after');
      await payWithdrawal(ctx, payouts, slow.id, quiet);
      expect(payoutsOf(slow)).toHaveLength(1);
      await resume();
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

  it('a sender paused with its transfer made, then wd:reclaim, whose own answer is lost: the first one stops when it wakes, and writes nothing', async () => {
    const w = await requested('linked bank');
    const resume = await pausedAt(w, (call) => call === 'POST /transfers', 'after');
    pass(11 * MIN);
    contract.fail('POST /transfers', 'lost_after');
    await expect(ops('wd:reclaim', [w.id, 'by hand'])).rejects.toThrow();
    const before = await rowOf(w);
    expect(before.payoutTransferSend).toMatchObject({ key: `withdrawal:${w.id}:transfer:back`, resolvedAt: null });
    expect(await resume()).toBe('retry');
    expect(await rowOf(w)).toEqual(before);
    expect(payoutsOf(w)).toEqual([]);
    expect(await nextTry(w)).toBe('rejected');
    expect(transfersOf(w, 'back')).toHaveLength(1);
    await sound(w);
  });

  for (const n of [1, 2, 3, 4, 5, 6, 7, 8]) {
    it(`paused at its call ${n} while another sender finishes, or loses its answer: it wakes to nothing left to do`, async () => {
      for (const when of ['before', 'after'] as const) {
        for (const lost of [true, false]) {
          const w = await requested('linked bank');
          add(w.account, 3 * Number(AMOUNT));
          const resume = await pausedAt(w, (_, i) => i === n, when);
          pass(11 * MIN);
          if (lost) contract.fail('POST /payouts', 'lost_after');
          await payWithdrawal(ctx, payouts, w.id, quiet);
          await resume();
          await sound(w);
          if ((await rowOf(w)).status === 'requested') expect(await nextTry(w)).toBe('paid');
          expect(payoutsOf(w)).toHaveLength(1);
          expect(transfersOf(w, 'out')).toHaveLength(1);
          await sound(w);
        }
      }
    });
  }

  it("an answer that is another withdrawal's, or has the wrong amount or accounts, is not believed, failed or not", async () => {
    const wrongs: Record<string, unknown>[] = [
      { status: 'failed', metadata: { withdrawal_id: randomUUID(), leg: 'out' } },
      { status: 'failed', origin: { id: 'biz_x' } },
      { status: 'failed', destination: null },
      { status: 'failed', metadata: null },
      { status: 'failed', amount: { amount: '19.99', currency: 'usd' } },
      { status: 'succeeded', amount: null },
    ];
    for (const wrong of wrongs) {
      for (const call of ['POST', 'GET']) {
        const w = await requested('linked bank');
        whop.slowTransfers = call === 'GET';
        const swapping = whopPayouts({ ...cfg, fetch: (async (url: string, init: RequestInit) => {
          const res = await contract.fetch(url, init);
          return init.method === call && /\/transfers(\/ctt_\w+)?$/.test(url) ? json({ ...((await res.json()) as object), ...wrong }) : res;
        }) as typeof fetch }, store);
        alerts.length = 0;
        expect(await payWithdrawal(ctx, swapping, w.id, quiet), JSON.stringify(wrong)).toBe('retry');
        expect(alerts.map((a) => a.code)).toContain('WITHDRAWAL_PAYOUT_ERROR');
        const row = await rowOf(w);
        expect(row.status).toBe('requested');
        expect(row.payoutTransferId).not.toBeNull();
        await sound(w);
        settleTransfers();
        expect(await nextTry(w)).toBe('paid');
        expect(transfersOf(w, 'out')).toHaveLength(1);
        await sound(w);
      }
    }
    // Another id than the one asked for.
    const w = await requested('linked bank');
    whop.slowTransfers = true;
    const odd = whopPayouts({ ...cfg, fetch: (async (url: string, init: RequestInit) => {
      const res = await contract.fetch(url, init);
      return /\/transfers\/ctt_\w+$/.test(url) ? json({ ...((await res.json()) as object), id: 'ctt_else', status: 'failed' }) : res;
    }) as typeof fetch }, store);
    expect(await payWithdrawal(ctx, odd, w.id, quiet)).toBe('retry');
    expect((await rowOf(w)).status).toBe('requested');
    // It keeps failing, with nothing unanswered to be told of daily: critical.
    pass(25 * MIN);
    await payWithdrawal(ctx, odd, w.id, quiet);
    expect(codes()).toContain('critical WITHDRAWAL_PAYOUT_ERROR');
  });

  for (const spare of [0, 3 * Number(AMOUNT)]) {
    it(`brought back while the transfer in is still processing (${spare ? 'refused by Whop' : 'no money there yet'}): waits, asks again, then refunded once`, async () => {
      const w = await requested('linked bank');
      whop.slowTransfers = true;
      expect(await payWithdrawal(ctx, payouts, w.id, quiet)).toBe('retry');
      add(w.account, spare);
      await expect(ops('wd:reclaim', [w.id, 'by hand'])).rejects.toThrow(/still processing/);
      expect(await rowOf(w)).toMatchObject({ status: 'requested', payoutClaimedUntil: null });
      await sound(w);
      settleTransfers();
      whop.slowTransfers = false;
      await ops('wd:reclaim', [w.id, 'by hand']);
      expect((await rowOf(w)).status).toBe('rejected');
      expect(transfersOf(w, 'back')).toHaveLength(1);
      await sound(w);
    });
  }

  for (const [what, call, fault] of [['the quote never answered', 'POST /payouts/quotes', 'lost_before'], ['the payout never answered', 'POST /payouts', 'lost_before']] as [string, string, WhopFault][]) {
    it(`${what}, then the money moved back by hand: nothing is quoted, sent or repeated from then on, ops are told until it is refunded`, async () => {
      const w = await requested('linked bank');
      add(w.account, 3 * Number(AMOUNT));
      const { posts, provider } = listening();
      contract.fail(call, fault);
      expect(await payWithdrawal(ctx, provider, w.id, quiet)).toBe('retry');
      await ops('wd:returned', [w.id, movedBack(w).id]);
      posts.length = 0;
      alerts.length = 0;
      for (const m of [11, 11, 11, 300, 24 * 60]) {
        pass(m * MIN);
        await retryWithdrawalPayouts(ctx, provider, quiet);
        await expect(ops('wd:pay', [w.id, 'ACH-1'])).rejects.toThrow();
        expect(await rowOf(w)).toMatchObject({ status: 'requested', payoutClaimedUntil: null });
      }
      expect(posts).toEqual([]);
      expect(payoutsOf(w)).toEqual([]);
      expect(alerts.filter((a) => a.code === 'WITHDRAWAL_PAYOUT_ERROR').map((a) => a.message).join()).not.toMatch(/keeps retrying|is retried/);
      const lost = call === 'POST /payouts';
      expect(alerts.filter((a) => a.code === (lost ? 'WITHDRAWAL_UNRESOLVED' : 'WITHDRAWAL_PAYOUT_ERROR') && a.severity === 'critical' && a.message.includes(`wd:reject ${w.id}`)).length).toBeGreaterThan(1);
      if (lost) {
        await expect(ops('wd:reject', [w.id, 'by hand'])).rejects.toThrow();
        await notMade(w);
        await retryWithdrawalPayouts(ctx, provider, quiet);
        expect(posts).toEqual([]);
      }
      await ops('wd:reject', [w.id, 'by hand']);
      expect((await rowOf(w)).status).toBe('rejected');
      expect(whop.balances.get(w.account)).toBe(3 * Number(AMOUNT));
      await sound(w);
    });
  }

  for (const [code, sent] of [['payout_method_invalid', 'the bank refused'], ['withdrawal_amount_over_available', 'short of it']] as const) {
    it(`refused (${sent}) while the money was being moved back by hand: the refusal is kept, no payout or second transfer, and it is refunded`, async () => {
      const w = await requested('linked bank');
      add(w.account, 3 * Number(AMOUNT));
      const { posts, provider } = listening(async (path, res) => {
        if (path !== '/payouts') return res;
        await ops('wd:returned', [w.id, movedBack(w).id]);
        return refusal('Refused by the fake', code);
      });
      whop.refusals = 1; // the fake makes nothing
      expect(await payWithdrawal(ctx, provider, w.id, quiet)).toBe('retry');
      expect((await rowOf(w)).payoutSend).toMatchObject({ body: null, resolvedAt: expect.any(String) });
      expect(await nextTry(w)).toBe(code === 'payout_method_invalid' ? 'rejected' : 'retry');
      if (code !== 'payout_method_invalid') await ops('wd:reject', [w.id, 'by hand']);
      expect((await rowOf(w)).status).toBe('rejected');
      expect(posts.filter((p) => p.startsWith('/payouts '))).toHaveLength(1);
      expect(transfersOf(w, 'back')).toEqual([]);
      expect(whop.balances.get(w.account)).toBe(3 * Number(AMOUNT));
      await sound(w);
    });
  }

  it('moved back by hand while a payout of it was out all along: recorded as paid, never refunded, and ops hear at once', async () => {
    const w = await requested('linked bank');
    add(w.account, 3 * Number(AMOUNT));
    contract.fail('POST /payouts', 'lost_after');
    await payWithdrawal(ctx, payouts, w.id, quiet);
    const t = movedBack(w);
    await ops('wd:returned', [w.id, t.id]);
    alerts.length = 0;
    expect(await nextTry(w)).toBe('paid');
    expect(alerts.find((a) => a.code === 'WITHDRAWAL_PAYOUT_MISMATCH')).toMatchObject({ severity: 'critical', message: expect.stringContaining(t.id) });
    expect(payoutsOf(w)).toHaveLength(1);
    await sound(w);
  });

  it('a transfer made and answered with a 403, not listed for an hour: never a second one, in or back', async () => {
    const w = await requested('linked bank');
    add(w.account, 3 * Number(AMOUNT));
    whop.listLagMs = HOUR;
    contract.fail('POST /transfers', 'forbidden_after');
    expect(await payWithdrawal(ctx, payouts, w.id, quiet)).toBe('retry');
    whop.refusals = 1;
    const { provider } = listening((path, res) => {
      if (path === '/payouts') contract.fail('POST /transfers', 'forbidden_after');
      return res;
    });
    pass(11 * MIN);
    expect(await payWithdrawal(ctx, provider, w.id, quiet)).toBe('retry');
    expect(await nextTry(w)).toBe('rejected');
    expect([transfersOf(w, 'out').length, transfersOf(w, 'back').length]).toEqual([1, 1]);
    await sound(w);
  });

  it("wd:returned: only a transfer that can be this withdrawal's and no other's", async () => {
    const w = await requested('linked bank');
    whop.refusals = 1;
    contract.fail('none');
    const stuck = whopPayouts({ ...cfg, fetch: (async (url: string, init: RequestInit) => {
      if (init.method === 'POST' && url.endsWith('/transfers') && String(init.body).includes('"leg":"back"')) return refusal('Refused by the fake', 'invalid_request');
      return contract.fetch(url, init);
    }) as typeof fetch }, store);
    await payWithdrawal(ctx, stuck, w.id, quiet);
    pass(11 * MIN);
    const byHand = (over: Partial<Transfer> = {}): Transfer => {
      const t: Transfer = { id: `ctt_${randomBytes(7).toString('hex')}`, status: 'succeeded', amount: { amount: '20.00', currency: 'usd' }, origin: { id: w.account }, destination: { id: OURS }, metadata: {}, created_at: new Date().toISOString(), idem: randomUUID(), cents: 2_000, ...over };
      whop.transfers.push(t);
      return t;
    };
    const taken = byHand();
    const [another] = await handle.db.insert(schema.withdrawals).values({ userId: w.userId, amountCents: AMOUNT, idempotencyKey: randomUUID(), status: 'rejected', payoutReturnTransferId: taken.id } as never).returning();
    for (const [t, why] of [
      [taken, new RegExp(`already withdrawal ${another!.id}'s`)],
      [byHand({ metadata: { withdrawal_id: another!.id, leg: 'back' } }), /is for withdrawal/],
      [byHand({ metadata: {}, notes: `Wildcard withdrawal ${another!.id}: returned` } as never), /is for withdrawal/],
      [byHand({ created_at: new Date(Date.now() - 5 * HOUR).toISOString() }), /before this withdrawal/],
      [byHand({ created_at: undefined } as never), /does not say/],
      [byHand({ origin: { id: OURS }, destination: { id: w.account } }), /came from/],
      [byHand({ status: 'processing' }), /not succeeded/],
    ] as [Transfer, RegExp][]) {
      await expect(ops('wd:returned', [w.id, t.id])).rejects.toThrow(why);
      expect((await rowOf(w)).payoutReturnTransferId).toBeNull();
    }
    await expect(ops('wd:reject', [w.id, 'by hand'])).rejects.toThrow();
    await ops('wd:returned', [w.id, byHand().id]);
    await ops('wd:reject', [w.id, 'by hand']);
    expect((await rowOf(w)).status).toBe('rejected');
    await handle.db.delete(schema.withdrawals).where(eq(schema.withdrawals.id, another!.id));
  });

  it('wd:returned does not close a transfer in that is unanswered: that one must be found first', async () => {
    const w = await requested('linked bank');
    whop.listLagMs = 30 * HOUR;
    contract.fail('POST /transfers', 'lost_after');
    await retryNow(w);
    pass(11 * MIN);
    const t: Transfer = { id: 'ctt_byhand1', status: 'succeeded', amount: { amount: '20.00', currency: 'usd' }, origin: { id: w.account }, destination: { id: OURS }, metadata: {}, created_at: new Date().toISOString(), idem: 'x', cents: 2_000 };
    whop.transfers.push(t);
    await expect(ops('wd:returned', [w.id, t.id])).rejects.toThrow(/isn't known whether/);
    expect(await rowOf(w)).toMatchObject({ payoutReturnTransferId: null, payoutTransferSend: { resolvedAt: null } });
    await expect(ops('wd:reject', [w.id, 'by hand'])).rejects.toThrow();
    whop.transfers.pop();
    await sound(w);
  });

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

it('refused with a code that is not about funds, our balance spent meanwhile: the refusal stands, not sent again once there is money', async () => {
  const w = await requested('typed-in bank');
  whop.refusals = 1;
  const { posts, provider } = listening((path, res) => {
    if (path === '/payouts') whop.balances.set(OURS, 0);
    return res;
  });
  expect(await payWithdrawal(ctx, provider, w.id, quiet)).toBe('rejected');
  whop.balances.set(OURS, 1_000_000);
  expect(await nextTry(w)).toBe('skipped');
  expect(posts.filter((p) => p.startsWith('/payouts '))).toHaveLength(1);
  await sound(w);
});

it('the amount confirmed for wd:unresolved: as the alert writes it, or as people do', async () => {
  const w = await requested('typed-in bank');
  await handle.db.update(schema.withdrawals).set({ amountCents: 102_000n }).where(eq(schema.withdrawals.id, w.id));
  for (const said of ['1020.00', '$1,020.00', '1,020.00']) await expect(notMade(w, said)).rejects.toThrow(/Nothing is unresolved/);
  for (const said of ['1020', '1020.01', '$20.00']) await expect(notMade(w, said)).rejects.toThrow(/is it the right one/);
});

it('paid payments: a cursor or a payment seen before in one window is an error ops hear of; windows may overlap', async () => {
  const at = (n: number) => new Date(Date.UTC(2026, 11, 30) - n * MIN).toISOString();
  const row = (n: number) => ({ id: `pay_${n}`, status: 'paid', created_at: at(n) });
  const read = async (answer: (after: string | null, before: string | null) => unknown) => {
    const failures: string[] = [];
    const p = whopPayments({ ...cfg, onError: (f) => void failures.push(`${f.path} ${f.code}`), fetch: (async (url: string) => {
      const q = new URL(url).searchParams;
      return json(answer(q.get('after'), q.get('created_before')));
    }) as unknown as typeof fetch });
    return { result: await p.paidPayments!(new Date(0)).then(() => 'read', (e: Error) => e.message), failures };
  };
  const more = (rows: unknown[], cursor: string) => ({ data: rows, page_info: { has_next_page: true, end_cursor: cursor } });
  let n = 0;
  const stuck = [
    await read((after) => (after ? { data: [row(1)], page_info: { has_next_page: false, end_cursor: null } } : more([row(1)], 'a'))),
    await read(() => {
      if (n > 200) throw new Error('it never stops');
      return more([row(++n)], 'a');
    }),
    await read(() => more([], `c${++n}`)),
  ];
  for (const r of stuck) expect(r).toEqual({ result: expect.stringMatching(/can't be read/), failures: ['/payments unreadable_list'] });
  // Twenty pages, then the next window begins with the last one's oldest.
  expect(await read((after, before) => (before ? { data: [row(20)], page_info: { has_next_page: false, end_cursor: null } } : more([row(Number(after ?? 0) + 1)], String(Number(after ?? 0) + 1))))).toEqual({ result: 'read', failures: [] });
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

/** Whop's own no, as its docs have it: a bad request with a code of theirs, or none. */
const NO_CODES = [undefined, 'payout_method_invalid', 'withdrawal_amount_over_available', 'bank_warning_not_acknowledged', 'transfer_unavailable'];
async function saidNo(res: Response | Error): Promise<boolean> {
  if (res instanceof Error || res.status !== 400) return false;
  const { error } = (await res.clone().json().catch(() => ({}))) as { error?: { type?: string; code?: string } };
  return error?.type === 'bad_request' && NO_CODES.includes(error.code);
}

/** What our key, or the bank's name check, can answer to a send and to its repeats. */
const REFUSED_AGAIN: WhopFault[] = ['unauthorized', 'forbidden', 'bank_warning'];
const FAULTS: [string, WhopFault[]][] = [
  ['GET /payouts', LIST_FAULTS],
  ['POST /payouts', [...SEND_FAULTS, ...REFUSED_AGAIN]],
  ['POST /payouts/quotes', ['down', 'page', 'page_4xx']],
  ['GET /transfers', LIST_FAULTS],
  ['GET /transfers/:id', ['swapped', 'down', 'page', 'empty_error']],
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
        Object.assign(whop, { payouts: [], transfers: [], refusals: 0, listLagMs: pick([0, 0, 2 * MIN, 3 * HOUR, 26 * HOUR, 48 * HOUR]), quoteLifeMs: pick([MIN, 15 * MIN, 30 * HOUR]), slowTransfers: rnd() < 0.3 });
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
        const at = () => `seed ${seed} [${log.join(', ')}]`;
        const broken: string[] = [];
        // A request with another key goes only once every earlier one was refused outright the first time it
        // was sent, or a person closed it. And none goes once the money is recorded as back with us.
        const asked = new Map<string, { key: string; closed: boolean }[]>();
        const watch: Watch = async (url, init, late) => {
          const path = new URL(url).pathname.replace('/api/v1', '');
          if (init.method !== 'POST' || !/^\/(payouts|payouts\/quotes|transfers)$/.test(path)) return undefined;
          const leg = path === '/transfers' ? (JSON.parse(String(init.body)) as Body).metadata!.leg : path;
          if (!late && (await rowOf(w)).payoutReturnTransferId) broken.push(`${path} after the money was back`);
          if (path === '/payouts/quotes') return undefined;
          const key = (init.headers as Record<string, string>)['idempotency-key']!;
          const sent = asked.get(String(leg)) ?? asked.set(String(leg), []).get(String(leg))!;
          if (sent.some((s) => s.key !== key && !s.closed)) broken.push(`${path} (${String(leg)}) with a new key while an earlier one is open`);
          if (sent.some((s) => s.key === key)) return undefined;
          const send = { key, closed: false };
          sent.push(send);
          return async (res) => void (send.closed ||= await saidNo(res));
        };
        // At any point: also between two of a try's own calls to Whop.
        let busy = false;
        const provider = whopPayouts({ ...cfg, onError: whopErrorAlerts(ctx.alerts), fetch: (async (url: string, init: RequestInit) => {
          const answered = await watch(url, init, false);
          const send = async () => contract.fetch(url, init);
          const res = await send().catch((err: unknown) => err as Error);
          await answered?.(res);
          noteEvents();
          // Refused, and the very next call goes wrong.
          if (init.method === 'POST' && url.includes('/payouts') && res instanceof Response && res.status === 400 && rnd() < 0.5) {
            const next = pick(['GET /payouts', 'GET /transfers', 'POST /transfers']);
            contract.fail(next, pick(FAULTS.find(([c]) => c === next)![1]));
            log.push(`then ${next} fails`);
          }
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
        let held = false;
        // One sender at a time stops mid-call, and wakes at any later moment: its claim long over, or not.
        let wake: null | (() => Promise<unknown>) = null;
        const resume = async () => {
          log.push('wakes');
          const w8 = wake!;
          wake = null;
          await w8();
        };
        // Once a refusal is decided, with no sender in the middle of it, no payout is ever made again.
        let decided: number | null = null;
        const closes = async () => {
          if (!(await noneMade(w))) return;
          const transfer = openSend((await rowOf(w)).payoutTransferSend);
          const leg = !transfer ? '/payouts' : transfer.key.includes(':back') ? 'back' : 'out';
          await notMade(w).then(() => asked.get(leg)?.forEach((s) => (s.closed = true)), () => undefined);
        };
        // A person moves the money back in the dashboard, and records it (then, or on a later try).
        let moved: Transfer | null = null;
        const byHand = async () => {
          if (!payoutsModule.moneyInSubAccount(await rowOf(w)) || (!moved && ((whop.balances.get(w.account) ?? 0) < Number(AMOUNT) || transfersOf(w, 'back').length))) return;
          moved ??= movedBack(w);
          log.push('back by hand');
          await ops('wd:returned', [w.id, moved.id]).then(() => log.push('recorded'), () => undefined);
        };
        const stands = async () => {
          expect(broken, at()).toEqual([]);
          if (decided !== null) expect(payoutsOf(w).length, `${at()}: paid after a refusal was decided`).toBe(decided);
          else if (!wake && (await rowOf(w)).payoutSend?.refused) decided = payoutsOf(w).length;
        };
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
          if (wake && rnd() < 0.4) await resume();
          else if (!wake && rnd() < 0.2) {
            const [n, when] = [1 + Math.floor(rnd() * 10), pick(['before', 'after'] as const)];
            log.push(`pauses ${when} call ${n}`);
            wake = await pausedAt(w, (_, i) => i === n, when, watch);
          }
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
            const command = pick(['wd:reject', 'wd:pay', 'wd:reclaim', 'wd:unresolved', 'wd:return', 'wd:returned'] as const);
            const provider = rnd() < 0.2 ? 'manual' : 'whop';
            log.push(`${command} ${provider}`);
            // Of the person, only this is asked: that they looked, and there is none.
            if (command === 'wd:returned') await byHand();
            else if (command !== 'wd:unresolved') await ops(command, [w.id, command === 'wd:pay' ? 'ACH-1' : 'by hand'], provider).catch(() => undefined);
            else await closes();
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
          if (rnd() < 0.7) settleTransfers();
          await sound(w, at());
          await stands();
        }
        if (wake) await resume();
        await sound(w, at());
        // Open for half an hour and a tick: a person knows, whatever is wrong.
        if ((await rowOf(w)).status === 'requested' && Date.now() - openedAt > 30 * MIN) {
          await tick();
          const codes = alerts.map((a) => a.code);
          if ((await rowOf(w)).status === 'requested') expect(codes, at()).toEqual(expect.arrayContaining(['WITHDRAWALS_NOT_PAID']));
        }
        // Whop is well again and the hold is lifted: it ends, one way, and the late webhooks change nothing.
        contract.heal();
        whop.refusals = 0;
        whop.slowTransfers = false;
        settleTransfers();
        if (held) await handle.db.update(schema.users).set({ paymentsHoldAt: null, holdReason: null }).where(eq(schema.users.id, w.userId));
        for (let i = 0; i < 10; i++) {
          pass(25 * HOUR);
          if (moved) await byHand(); // moved, and not recorded yet: the person tries again
          await tick();
          await sound(w, at());
          await stands();
          const row = await rowOf(w);
          if (!payoutsModule.isUnresolved(row)) {
            // Its money is back: a person was told, and only the refund is left.
            if (row.status === 'requested' && row.payoutReturnTransferId) {
              expect(alerts.map((a) => a.code), at()).toEqual(expect.arrayContaining(['WITHDRAWALS_NOT_PAID']));
              await ops('wd:reject', [w.id, 'by hand']).catch(() => undefined);
            }
            continue; // a paid one too: its transfer back
          }
          // Told what to look for; and a person who looks and finds none is the only way on.
          expect(alerts.map((a) => a.code), at()).toContain('WITHDRAWAL_UNRESOLVED');
          pass(11 * MIN);
          await closes();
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
