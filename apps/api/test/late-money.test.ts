/**
 * Money that hasn't moved, from the 5-minute jobs to the email a person reads: the real watches, the
 * real email sink, and a fake Whop that holds Whop's own limits (whop-contract.ts).
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq, like } from 'drizzle-orm';
import { schema } from '@rip/db';
import { createTestDb, truncateAll } from '@rip/db/testing';
import { ensureSystemAccounts, getUserCashBalance, requestWithdrawal, setKycStatus, settleDeposit, type CoreContext } from '@rip/core';
import { creditMissedDeposits, creditPaymentByHand } from '../src/deposit-watch';
import { retryWithdrawalPayouts } from '../src/payouts';
import { emailAlerts } from '../src/providers';
import { buildRegistry } from '../src/registry';
import { handleWhopEvent } from '../src/whop-webhook';
import { whopClient, whopErrorAlerts, whopPayments, whopPayouts, type WhopConfig } from '../src/whop';
import { whopUsd, withWhopContract, type WhopFault } from './whop-contract';

const MIN = 60_000;
const OURS = 'biz_ours';
const quiet = { info() {}, error() {}, warn() {}, debug() {} } as never;
const handle = createTestDb();

/** What Resend took (nothing while `emailDown`). */
const inbox: { to: string; subject: string; text: string }[] = [];
let emailDown = false;
const resend = (async (_url: string, init: RequestInit) => {
  if (emailDown) return new Response('{"name":"internal_server_error"}', { status: 500 });
  const m = JSON.parse(String(init.body)) as { to: string[]; subject: string; text: string };
  inbox.push({ to: m.to[0]!, subject: m.subject, text: m.text });
  return new Response('{}');
}) as unknown as typeof fetch;

const ctx: CoreContext = { db: handle.db, registry: buildRegistry({}), seedKey: randomBytes(32), alerts: { send() {} }, now: () => new Date() };

let paid: Record<string, unknown>[] = [];
let available = 1_000;
const payouts: Record<string, unknown>[] = [];
const refunds: string[] = [];
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status });
const page = (data: unknown[]) => json({ data, page_info: { has_next_page: false, end_cursor: null } });
const contract = withWhopContract(
  async (url, init) => {
    const path = new URL(url).pathname.replace('/api/v1', '');
    if (path === '/payments') return page(paid);
    const refund = /^\/payments\/(\w+)\/refund$/.exec(path)?.[1];
    if (refund) {
      refunds.push(refund);
      const p = paid.find((x) => x.id === refund)!;
      p.refunded_amount = p.subtotal;
      return json(p);
    }
    if (path.startsWith('/payments/')) return json(paid.find((p) => path === `/payments/${String(p.id)}`) ?? {}, 200);
    if (path === `/accounts/${OURS}`) return json({ id: OURS, balances: [{ symbol: 'USD', breakdown: { available: available.toFixed(2) } }] });
    if (path === '/payouts/quotes') return json({ quote_token: randomBytes(317).toString('hex'), expires_at: new Date(Date.now() + 15 * MIN).toISOString(), server_time: new Date().toISOString() });
    if (path === '/payouts' && init.method === 'POST') {
      const b = JSON.parse(String(init.body)) as Record<string, unknown>;
      const po = { id: `wdrl_${randomBytes(7).toString('hex')}`, status: 'requested', amount: Number(b.amount).toFixed(2), currency: 'usd', metadata: b.metadata ?? null, notes: b.notes ?? null, created_at: new Date().toISOString(), failure: null };
      payouts.push(po);
      return json(po, 201);
    }
    return path === '/payouts' ? page(payouts) : json({ error: { type: 'not_found', message: 'Not found' } }, 404);
  },
  { apiKey: 'k', primaryAccountId: OURS },
);
const cfg: WhopConfig = { env: 'sandbox', apiKey: 'k', accountId: OURS, returnUrls: { app: 'x', web: 'x' }, fetch: contract.fetch };

async function player() {
  const id = randomUUID();
  await handle.db.insert(schema.users).values({ id, email: `${id}@example.com` });
  return id;
}
async function deposit(userId: string, amountCents = 2_000n) {
  const [d] = await handle.db.insert(schema.deposits).values({ userId, provider: 'whop', amountCents, idempotencyKey: randomUUID() }).returning();
  return d!.id;
}
async function withdrawal() {
  const userId = await player();
  const [d] = await handle.db.insert(schema.deposits).values({ userId, provider: 'fake', amountCents: 5_000n, idempotencyKey: randomUUID() }).returning();
  await settleDeposit(ctx, d!.id);
  await setKycStatus(ctx, userId, 'verified', 'test');
  await handle.db.update(schema.users).set({ unplayedDepositCents: 0n }).where(eq(schema.users.id, userId));
  const { withdrawal: w } = await requestWithdrawal(ctx, { userId, amountCents: 2_000n, idempotencyKey: randomUUID(), geo: { ipRegion: 'US-NC', addressRegion: null }, payout: { method: 'whop_bank', payoutMethodId: 'potk_bank', label: 'Bank' } });
  return w.id;
}
const whopPaid = (depositId: string, amount: string) => {
  const at = new Date().toISOString();
  const p = {
    id: `pay_${randomBytes(6).toString('hex')}`, account_id: OURS, status: 'paid', currency: 'usd', paid_at: at, created_at: at,
    metadata: { deposit_id: depositId }, subtotal: whopUsd(amount), total: whopUsd(amount),
    amount_after_fees: whopUsd((Number(amount) - 0.85).toFixed(2)), tax_amount: whopUsd('0.00'),
    refunded_amount: whopUsd('0.00'), tax_behavior: 'exclusive', payment_method_type: 'card',
  };
  paid.push(p);
  return p.id;
};
const depositTick = () => creditMissedDeposits(ctx, whopPayments(cfg), quiet);
const payoutTick = () => retryWithdrawalPayouts(ctx, whopPayouts(cfg, { get: async () => null, set: async () => null, setOwn: async () => null }), quiet);
const pass = (minutes: number) => vi.setSystemTime(Date.now() + minutes * MIN);
const told = (code: string) => inbox.filter((m) => m.subject.includes(`] ${code}:`));

beforeAll(async () => {
  await truncateAll();
  await ensureSystemAccounts(handle.db);
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: Date.now() });
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  contract.reset();
  inbox.length = payouts.length = refunds.length = 0;
  paid = [];
  available = 1_000;
  emailDown = false;
  ctx.alerts = emailAlerts('key', 'from@x', 'ops@example.com', resend, Date.now, { smsTo: 'phone@example.com', sleep: async () => {} });
  cfg.onError = whopErrorAlerts(ctx.alerts);
});
afterEach(async () => {
  await handle.db.update(schema.withdrawals).set({ payoutMethod: 'bank' });
  vi.restoreAllMocks();
  vi.useRealTimers();
});
afterAll(() => handle.close());

/** The one email of a code: to ops, naming `id`, with a next step. */
function email(code: string, id: string): string {
  const mine = told(code);
  expect(mine, code).toHaveLength(1);
  expect(mine[0]!.to).toBe('ops@example.com');
  expect(mine[0]!.text).toContain(id);
  return mine[0]!.text;
}

describe('a payment Whop took and we have not credited', () => {
  it('is credited after ten minutes; ops are told once, by email and text, with the payment and what to check', async () => {
    const user = await player();
    const id = whopPaid(await deposit(user), '20.00');
    pass(9);
    await depositTick();
    expect(inbox).toEqual([]);
    pass(2);
    for (let tick = 0; tick < 4; tick++, pass(5)) await depositTick();
    pass(7 * 60);
    await depositTick();
    expect(await getUserCashBalance(handle.db, user)).toBe(2_000n);
    expect(email('DEPOSIT_CREDITED_WITHOUT_WEBHOOK', id)).toContain('check its deliveries and signing key in the whop dashboard');
    expect(inbox.filter((m) => m.to === 'phone@example.com')).toHaveLength(1);
  });

  it('credited while alert email is down: said in the log, and told once when email is back', async () => {
    const user = await player();
    const id = whopPaid(await deposit(user), '20.00');
    pass(11);
    emailDown = true;
    await depositTick();
    expect(vi.mocked(console.error).mock.calls.flat().join('\n')).toContain('ALERT EMAIL NOT SENT (DEPOSIT_CREDITED_WITHOUT_WEBHOOK)');
    pass(5);
    await depositTick();
    emailDown = false;
    pass(5);
    await creditMissedDeposits(ctx, whopPayments(cfg), quiet, { dryRun: true });
    expect(inbox).toEqual([]);
    await Promise.all([depositTick(), depositTick()]);
    for (let tick = 0; tick < 3; tick++, pass(11)) await depositTick();
    email('DEPOSIT_CREDITED_WITHOUT_WEBHOOK', id);
    expect(await getUserCashBalance(handle.db, user)).toBe(2_000n);
    expect(await handle.db.select().from(schema.alertReminders).where(like(schema.alertReminders.key, 'deposit_credited_untold:%'))).toEqual([]);
  });

  it('for another amount: ops are told to refund it, not to credit it, and again only after six hours', async () => {
    const id = whopPaid(await deposit(await player()), '5.00');
    pass(11);
    for (let tick = 0; tick < 4; tick++, pass(5)) await depositTick();
    const text = email('DEPOSIT_PAID_NOT_CREDITED', id);
    expect(text).toContain(`Refund it in the whop dashboard (payment ${id}) and tell the player.`);
    expect(text).not.toContain('deposit:credit');
    pass(6 * 60);
    await depositTick();
    expect(told('DEPOSIT_PAID_NOT_CREDITED')).toHaveLength(2);
  });

  it('with no amount from Whop yet: ops are told it is checked again, not to refund it, and it is credited once the amount is there', async () => {
    const user = await player();
    const id = whopPaid(await deposit(user), '20.00');
    const { subtotal } = paid[0]!;
    paid[0]!.subtotal = null;
    pass(11);
    for (let tick = 0; tick < 3; tick++, pass(5)) await depositTick();
    expect(email('DEPOSIT_PAID_NOT_CREDITED', id)).toContain(`whop gave no amount for it yet. It is checked again every 5 minutes. \`ops deposit:credit ${id}\` credits it now or says why not; if it can't, refund it`);
    await expect(creditPaymentByHand(ctx, whopPayments(cfg), quiet, { type: 'system', name: 'test' }, id)).rejects.toThrow(/gives no amount for .* yet: not credited\. Run this again/);
    expect(await getUserCashBalance(handle.db, user)).toBe(0n);
    paid[0]!.subtotal = subtotal;
    for (let tick = 0; tick < 3; tick++, pass(5)) await depositTick();
    expect(await getUserCashBalance(handle.db, user)).toBe(2_000n);
    email('DEPOSIT_CREDITED_WITHOUT_WEBHOOK', id);
    expect(told('DEPOSIT_AMOUNT_MISMATCH')).toEqual([]);
    for (const m of inbox) expect(m.text).not.toMatch(/never will be|Refund it/);
  });

  for (const missing of ['amount', 'currency'] as const) {
    it(`a webhook with no ${missing}: no mismatch alert and nothing credited, but logged; the watch credits it once when it is there`, async () => {
      const user = await player();
      const depositId = await deposit(user);
      const id = whopPaid(depositId, '20.00');
      const whole = { ...paid[0]! };
      Object.assign(paid[0]!, missing === 'amount' ? { subtotal: null } : { currency: null, subtotal: { amount: '20.00' } });
      const warn = vi.fn();
      const event = { id: 'evt_1', type: 'payment.succeeded', account_id: OURS, data: { ...paid[0]! } };
      // It ends without a throw: Whop is answered 200, as before.
      await handleWhopEvent(ctx, whopPayments(cfg), event as never, { ...(quiet as object), warn } as never, { accountId: OURS });
      expect(warn).toHaveBeenCalledWith(expect.objectContaining({ depositId, paymentId: id }), expect.stringContaining('without its amount or currency'));
      expect(inbox).toEqual([]);
      await expect(creditPaymentByHand(ctx, whopPayments(cfg), quiet, { type: 'system', name: 'test' }, id)).rejects.toThrow(`gives no ${missing} for ${id} yet: not credited. Run this again`);
      expect(await getUserCashBalance(handle.db, user)).toBe(0n);
      paid[0] = whole;
      pass(11);
      for (let tick = 0; tick < 3; tick++, pass(5)) await depositTick();
      expect(await getUserCashBalance(handle.db, user)).toBe(2_000n);
      email('DEPOSIT_CREDITED_WITHOUT_WEBHOOK', id);
      expect(told('DEPOSIT_AMOUNT_MISMATCH')).toEqual([]);
    });
  }

  it('a second payment with no amount yet: ops are told once, and it is refunded once when the amount is there', async () => {
    const user = await player();
    const depositId = await deposit(user);
    whopPaid(depositId, '20.00');
    pass(11);
    await depositTick();
    const second = whopPaid(depositId, '20.00');
    const { subtotal } = paid[1]!;
    paid[1]!.subtotal = null;
    pass(11);
    for (let tick = 0; tick < 3; tick++, pass(5)) await depositTick();
    expect(email('DEPOSIT_PAID_TWICE', second)).toContain('gave no amount for the second yet. It is checked again every 5 minutes');
    expect(refunds).toEqual([]);
    paid[1]!.subtotal = subtotal;
    for (let tick = 0; tick < 3; tick++, pass(5)) await depositTick();
    expect(refunds).toEqual([second]);
    expect(told('DEPOSIT_PAID_TWICE')).toHaveLength(2);
    expect(told('DEPOSIT_AMOUNT_MISMATCH')).toEqual([]);
    expect(await getUserCashBalance(handle.db, user)).toBe(2_000n);
  });

  it('when Whop fails as it is credited: ops get the payment and the command, and it is credited once Whop answers', async () => {
    const user = await player();
    const id = whopPaid(await deposit(user), '20.00');
    pass(11);
    contract.fail(`GET /payments/${id}`, 'down', 'down');
    for (let tick = 0; tick < 3; tick++, pass(5)) await depositTick();
    expect(email('DEPOSIT_PAID_NOT_CREDITED', id)).toContain(`It is tried again every 5 minutes. \`ops deposit:credit ${id}\``);
    expect(email('WHOP_ERROR', `First for payment ${id}.`)).toContain('ops deposit:check --dry-run');
    expect(await getUserCashBalance(handle.db, user)).toBe(2_000n);
  });
});

describe('a withdrawal unpaid after 30 minutes', () => {
  /** Ticks every five minutes. */
  const ticks = async (minutes: number) => {
    for (let m = 0; m < minutes; m += 5) {
      pass(5);
      await payoutTick();
    }
  };

  it('while Whop fails: ops are told once with the id and what to do, every six hours, and not once it is paid', async () => {
    const id = await withdrawal();
    contract.fail('POST /payouts/quotes', ...Array<WhopFault>(500).fill('down'));
    await ticks(25);
    expect(told('WITHDRAWALS_NOT_PAID')).toEqual([]);
    await ticks(60);
    expect(email('WITHDRAWALS_NOT_PAID', id)).toContain(`Next: check whop's status and our key; \`ops wd:send ${id}\` tries it again now and can't pay twice (runbook 4.5).`);
    expect(told('WITHDRAWAL_PAYOUT_ERROR').at(-1)!.text).toContain(`\`ops wd:send ${id}\``);
    await ticks(6 * 60);
    expect(told('WITHDRAWALS_NOT_PAID')).toHaveLength(2);
    contract.heal();
    await ticks(15);
    expect(payouts).toHaveLength(1);
    inbox.length = 0;
    await ticks(7 * 60);
    expect(inbox).toEqual([]);
  });

  it('when our balance is short: the email says to top it up', async () => {
    available = 0;
    const id = await withdrawal();
    await ticks(40);
    const text = email('WITHDRAWALS_NOT_PAID', id);
    expect(text).toContain('top the balance up');
    expect(text).not.toContain('Next:');
  });

  it('when Whop never says whether it was made: ops are told to look for it, never to send it again', async () => {
    const id = await withdrawal();
    contract.fail('POST /payouts', ...Array<WhopFault>(50).fill('lost_before'));
    await ticks(45);
    const text = email('WITHDRAWALS_NOT_PAID', id);
    expect(text).toContain("it may have gone out, so don't pay it another way: look for it in whop's dashboard");
    expect(text).not.toContain('wd:send');
    expect(email('WITHDRAWAL_UNRESOLVED', id)).toContain(`ops wd:unresolved ${id} --not-made --confirm 20.00`);
    expect(email('WHOP_NO_ANSWER', `First for withdrawal ${id}.`)).toContain('ops wd:list');
  });

  it('while alert email is down: said in the log, and told on the next tick once it is back', async () => {
    available = 0;
    const id = await withdrawal();
    emailDown = true;
    await ticks(40);
    expect(vi.mocked(console.error).mock.calls.flat().join('\n')).toContain('ALERT EMAIL NOT SENT (WITHDRAWALS_NOT_PAID)');
    emailDown = false;
    await ticks(20);
    email('WITHDRAWALS_NOT_PAID', id);
  });
});

describe('a call Whop refuses', () => {
  it('names the withdrawal it was for and the next step, once', async () => {
    const first = await withdrawal();
    pass(1);
    await withdrawal();
    contract.fail('POST /payouts', 'bank_warning', 'bank_warning');
    pass(2);
    await payoutTick();
    const text = email('WHOP_REFUSED', `First for withdrawal ${first}.`);
    expect(text).toContain('Whop answered 400 to POST /payouts: Whop error 400 (bank_warning_not_acknowledged');
    expect(text).toContain('Next: `ops wd:list`');
    expect(told('WITHDRAWAL_PAYOUT_REFUSED')).toHaveLength(2);
  });

  it('for our key: critical, and says to check the key and the account', async () => {
    const id = await withdrawal();
    contract.fail('POST /payouts/quotes', 'forbidden');
    pass(2);
    await payoutTick();
    const text = email('WHOP_REFUSED', `First for withdrawal ${id}.`);
    expect(told('WHOP_REFUSED')[0]!.subject).toMatch(/^\[Wildcard critical\]/);
    expect(text).toContain('check our key, its permissions and the account');
  });

  it('names a deposit by our key, and never what else the key holds', async () => {
    const id = randomUUID();
    const call = whopClient(cfg);
    contract.fail('POST /payments', 'down');
    await expect(call('POST', '/payments', { idempotencyKey: `wallet:${id}:ctok_secret1`, body: {} })).rejects.toThrow();
    await vi.waitFor(() => expect(told('WHOP_ERROR')).toHaveLength(1));
    email('WHOP_ERROR', `First for deposit ${id}.`);
    expect(JSON.stringify(inbox)).not.toContain('ctok_');
  });
});
