/**
 * Whop provider wire-contract suite (Finding #21, CLAUDE.md rule 3).
 *
 * Proves without live money that our fake Whop enforces real provider refusals and limits
 * (authorization, API version, 255-byte Idempotency-Key, idempotency replay/mismatch, quote-charge
 * variant parity, tax-exclusive subtotal vs total, realistic 634-char tokens, payout minimums,
 * sub-account metadata refusal, ambiguous post-accept timeouts) and that our Whop clients satisfy
 * every constraint and alert on every refusal.
 */
import { describe, expect, it } from 'vitest';
import type { Payer } from '@rip/core';
import { PayoutRefused, type PayoutAccount } from '../src/payouts';
import { whopErrorAlerts, whopPayments, whopPayouts, WHOP_API_VERSION, type PayoutMethodStore, type WhopConfig, type WhopFailure } from '../src/whop';
import { withWhopContract } from './whop-contract';

const API_KEY = 'whop_contract_test_key';
const OURS = 'biz_ours';
const SUB = 'biz_player1';
const REAL_QUOTE_TOKEN = `qt_${'k'.repeat(631)}`; // 634 chars, matching production Whop (2026-12-11)
const REAL_WALLET_TOKEN = `ctok_${'c'.repeat(600)}`;

const payer: Payer = {
  email: 'player@example.com',
  firstName: 'Ann',
  lastName: 'Bee',
  address: { line1: '1 Main St', city: 'Chapel Hill', region: 'NC', postalCode: '27514', country: 'US' },
  ip: '203.0.113.5',
};

const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });

function makeContractFake() {
  let paymentSeq = 0;
  let payoutSeq = 0;
  let quoteSeq = 0;
  const payments = new Map<string, Record<string, unknown>>();
  const payouts = new Map<string, Record<string, unknown>>();
  const balances = new Map<string, number>([
    [OURS, 50_000],
    [SUB, 50_000],
  ]);

  const contract = withWhopContract(
    async (url, init) => {
      const method = (init.method ?? 'GET').toUpperCase();
      const path = url.replace(/^https:\/\/(sandbox-)?api\.whop\.com\/api\/v1/, '').split('?')[0]!;
      const body = init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};

      if (method === 'POST' && path === '/checkout_configurations') {
        return json({ id: 'ch_contract_1', purchase_url: 'https://whop.com/checkout/ch_contract_1' });
      }
      if (method === 'POST' && path === '/payment_quotes') {
        const v = body.variant as { initial_price: number; override_tax_type: string };
        const total = v.override_tax_type === 'exclusive' ? v.initial_price * 1.0725 : v.initial_price;
        return json({ id: `pq_${++quoteSeq}`, total: { amount: total.toFixed(2), currency: 'usd' } });
      }
      if (method === 'POST' && path === '/payments') {
        const id = `pay_c${++paymentSeq}`;
        const v = body.variant as { initial_price: number };
        const row = {
          id,
          account_id: body.account_id,
          status: 'paid',
          currency: 'usd',
          paid_at: new Date().toISOString(),
          settlement_time_at: new Date(Date.now() + 4 * 86_400_000).toISOString(),
          metadata: body.metadata ?? {},
          subtotal: { amount: v.initial_price.toFixed(2), currency: 'usd' },
          refunded_amount: { amount: '0.00', currency: 'usd' },
          client_secret: `${id}_secret`,
        };
        payments.set(id, row);
        return json(row);
      }
      const payMatch = /^\/payments\/(pay_[A-Za-z0-9_]+)(\/refund)?$/.exec(path);
      if (payMatch) {
        const found = payments.get(payMatch[1]!);
        if (!found) return json({ error: { type: 'not_found', message: 'Payment not found' } }, 404);
        if (method === 'POST' && payMatch[2]) {
          found.refunded_amount = found.subtotal;
        }
        return json(found);
      }
      const acctMatch = /^\/accounts\/(biz_[A-Za-z0-9_]+)$/.exec(path);
      if (method === 'GET' && acctMatch) {
        const cents = balances.get(acctMatch[1]!) ?? 0;
        return json({ id: acctMatch[1], balances: [{ symbol: 'USD', breakdown: { available: (cents / 100).toFixed(2) } }] });
      }
      if (method === 'GET' && path === '/payouts') {
        return json({ data: [...payouts.values()], page_info: { has_next_page: false, end_cursor: null } });
      }
      if (method === 'POST' && path === '/payouts/quotes') {
        return json({ quote_token: REAL_QUOTE_TOKEN, fee: { amount: '2.50', currency: 'usd' }, net_amount: { amount: String(Number(body.amount) - 2.5), currency: 'usd' } });
      }
      if (method === 'POST' && path === '/payouts') {
        const id = `wdrl_c${++payoutSeq}`;
        const cents = Math.round(Number(body.amount) * 100);
        const acct = String(body.account_id);
        if ((balances.get(acct) ?? 0) < cents) {
          return json({ error: { type: 'bad_request', code: 'withdrawal_amount_over_available', message: 'The amount is over your available balance' } }, 400);
        }
        balances.set(acct, (balances.get(acct) ?? 0) - cents);
        const row = { id, status: 'requested', amount: body.amount, metadata: body.metadata ?? {}, notes: body.notes ?? null };
        payouts.set(id, row);
        return json(row);
      }
      return json({ error: { type: 'not_found', message: `No handler for ${method} ${path}` } }, 404);
    },
    { apiKey: API_KEY, primaryAccountId: OURS },
  );

  return {
    ...contract,
    payments,
    payouts,
    balances,
    paymentCount: () => paymentSeq,
    payoutCount: () => payoutSeq,
  };
}

const memoryStore = (): PayoutMethodStore => {
  const saved = new Map<string, PayoutAccount>();
  // As the real store answers: when it replaced a destination, null for the first.
  const save = async (u: string, a: PayoutAccount): Promise<Date | null> => {
    const changedAt = saved.has(u) ? new Date() : null;
    saved.set(u, a);
    return changedAt;
  };
  return { get: async (u) => saved.get(u) ?? null, set: save, setOwn: save };
};

const cfg = (doFetch: typeof fetch, over: Partial<WhopConfig> = {}): WhopConfig => ({
  env: 'sandbox',
  apiKey: API_KEY,
  accountId: OURS,
  returnUrls: { app: 'wildcardrips://wallet/return', web: 'https://app.example.com/wallet/return' },
  fetch: doFetch,
  ...over,
});

describe('Whop provider wire contract', () => {
  it('enforces authorization, api-version-date, and 255-byte Idempotency-Key limits, and alerts on refusal', async () => {
    const fake = makeContractFake();
    const failures: WhopFailure[] = [];
    const alerts: { severity: string; code: string }[] = [];
    const tell = whopErrorAlerts({ send: (a) => void alerts.push({ severity: a.severity, code: a.code }) });
    const onError = (f: WhopFailure) => {
      failures.push(f);
      tell(f);
    };

    // Wrong API key → 401 refused + critical alert.
    const badKey = whopPayments(cfg(fake.fetch, { apiKey: 'whop_wrong', onError }));
    await expect(badKey.createPayment({ depositId: 'dep-auth', userId: 'u-1', amount: 1000n, payer })).rejects.toThrow(/Whop error 401/);
    expect(failures[0]).toMatchObject({ status: 401, code: 'invalid_api_key' });
    expect(alerts[0]).toEqual({ severity: 'critical', code: 'WHOP_REFUSED' });

    // Missing api-version-date on raw wire call → 400.
    const noVer = await fake.fetch('https://sandbox-api.whop.com/api/v1/checkout_configurations', {
      method: 'POST',
      headers: { authorization: `Bearer ${API_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({}),
    });
    expect(noVer.status).toBe(400);

    // Over-long Idempotency-Key (>255 bytes) on raw wire call → 400 invalid_key.
    const tooLong = await fake.fetch('https://sandbox-api.whop.com/api/v1/payments', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${API_KEY}`,
        'api-version-date': WHOP_API_VERSION,
        'content-type': 'application/json',
        'idempotency-key': 'k'.repeat(256),
      },
      body: JSON.stringify({}),
    });
    expect(tooLong.status).toBe(400);
    expect(((await tooLong.json()) as { error: { code: string } }).error.code).toBe('invalid_key');
  });

  it('enforces idempotency replay, rejects parameter drift, and prevents duplicates after ambiguous timeout', async () => {
    const fake = makeContractFake();
    const payments = whopPayments(cfg(fake.fetch));

    const q = await payments.quoteWallet!({ amount: 2500n, payer });
    // Tax-exclusive: 7.25% sales tax on $25.00 → $26.81 total; subtotal remains $25.00.
    expect(q.totalCents).toBe(2681n);

    // Simulate Whop accepting POST /payments, storing the idempotent result, then dropping the connection.
    fake.dropNextResponse('POST /payments');
    await expect(
      payments.payWallet!({
        depositId: 'dep-ambig',
        chargeId: 'charge-1',
        userId: 'u-1',
        amount: 2500n,
        payer,
        quoteId: q.quoteId,
        confirmationToken: REAL_WALLET_TOKEN,
      }),
    ).rejects.toThrow(/timeout/i);
    expect(fake.paymentCount()).toBe(1);

    // Retry with the exact same parameters and realistic 605-char token (hashed <= 255 bytes) replays the original payment without creating a second one.
    const replayed = await payments.payWallet!({
      depositId: 'dep-ambig',
      chargeId: 'charge-1',
      userId: 'u-1',
      amount: 2500n,
      payer,
      quoteId: q.quoteId,
      confirmationToken: REAL_WALLET_TOKEN,
    });
    expect(replayed.paymentId).toBe('pay_c1');
    expect(fake.paymentCount()).toBe(1);

    // Stored payment has pre-tax subtotal ($25.00), not tax-inclusive total ($26.81).
    const fetched = await payments.paidPayment!('pay_c1');
    expect(fetched?.amountCents).toBe(2500n);

    // Parameter drift with the same Idempotency-Key (different deposit amount) is refused with 400 idempotency_key_mismatch.
    await expect(
      payments.payWallet!({
        depositId: 'dep-ambig',
        chargeId: 'charge-1',
        userId: 'u-1',
        amount: 5000n,
        payer,
        quoteId: q.quoteId,
        confirmationToken: REAL_WALLET_TOKEN,
      }),
    ).rejects.toThrow(/Whop error 400/);
    expect(fake.paymentCount()).toBe(1);
  });

  it('refuses a charge whose variant drifts from the quote', async () => {
    const fake = makeContractFake();
    const payments = whopPayments(cfg(fake.fetch));
    const q = await payments.quoteWallet!({ amount: 1000n, payer });

    // Attempting to charge $50 against a $10 quote is refused by the contract fake.
    await expect(
      payments.payWallet!({
        depositId: 'dep-drift',
        chargeId: 'charge-1',
        userId: 'u-1',
        amount: 5000n,
        payer,
        quoteId: q.quoteId,
        confirmationToken: 'ctok_drift',
      }),
    ).rejects.toThrow(/Whop error 400: Payment variant does not match quote/);
    expect(fake.paymentCount()).toBe(0);
  });

  it('enforces payout $10 minimum, sub-account metadata refusal, 634-char quote tokens, and no duplicate on timeout', async () => {
    const fake = makeContractFake();
    const payouts = whopPayouts(cfg(fake.fetch), memoryStore());
    const account: PayoutAccount = { token: 'potk_abc', label: 'Chase ••1234' };

    // Below $10 minimum → refused permanently.
    await expect(payouts.sendPayout({ withdrawalId: 'wd-small', userId: 'u-1', amount: 999n, account })).rejects.toBeInstanceOf(PayoutRefused);
    expect(fake.payoutCount()).toBe(0);

    // Sub-account payout with metadata is refused by the contract fake (real Whop 2026-12-15 behavior).
    const badSub = await fake.fetch('https://sandbox-api.whop.com/api/v1/payouts', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${API_KEY}`,
        'api-version-date': WHOP_API_VERSION,
        'content-type': 'application/json',
        'idempotency-key': 'wd-sub-meta',
      },
      body: JSON.stringify({
        account_id: SUB,
        payout_method_id: 'potk_sub',
        quote_token: REAL_QUOTE_TOKEN,
        amount: 15,
        currency: 'usd',
        metadata: { withdrawal_id: 'wd-sub' },
      }),
    });
    expect(badSub.status).toBe(400);
    expect(((await badSub.json()) as { error: { message: string } }).error.message).toMatch(/Metadata is not supported/);

    // Ambiguous post-accept timeout on POST /payouts: retry finds the existing payout via GET /payouts and never creates a second one.
    fake.dropNextResponse('POST /payouts');
    await expect(payouts.sendPayout({ withdrawalId: 'wd-ambig', userId: 'u-1', amount: 2500n, account })).rejects.toThrow(/timeout/i);
    expect(fake.payoutCount()).toBe(1);

    const recovered = await payouts.sendPayout({ withdrawalId: 'wd-ambig', userId: 'u-1', amount: 2500n, account });
    expect(recovered.reference).toBe('wdrl_c1');
    expect(fake.payoutCount()).toBe(1);
  });
});
