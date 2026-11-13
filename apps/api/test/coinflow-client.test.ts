import { describe, expect, it } from 'vitest';
import { coinflowPayments, coinflowPayouts, type CoinflowConfig } from '../src/coinflow';

// The requests the Coinflow client makes, checked against the shapes in docs.coinflow.cash.

type Call = { method: string; url: string; headers: Record<string, string>; body: unknown };

function fakeFetch(respond: (c: Call) => { status?: number; body?: unknown }) {
  const calls: Call[] = [];
  const doFetch = (async (url: string, init: RequestInit = {}) => {
    const c: Call = {
      method: init.method ?? 'GET',
      url,
      headers: (init.headers ?? {}) as Record<string, string>,
      body: init.body ? JSON.parse(init.body as string) : undefined,
    };
    calls.push(c);
    const r = respond(c);
    return new Response(r.body === undefined ? '' : typeof r.body === 'string' ? r.body : JSON.stringify(r.body), { status: r.status ?? 200 });
  }) as typeof fetch;
  return { calls, doFetch };
}

const cfg = (doFetch: typeof fetch, extra: Partial<CoinflowConfig> = {}): CoinflowConfig => ({
  env: 'sandbox',
  apiKey: 'cf_test_key',
  merchantId: 'wildcard',
  returnUrls: { app: 'wildcard://coinflow/return', web: 'https://app.example.com/wallet/return' },
  fetch: doFetch,
  ...extra,
});

const payer = {
  email: 'a@b.co',
  firstName: 'Ada',
  lastName: 'Lovelace',
  address: { line1: '1 Franklin St', city: 'Chapel Hill', region: 'NC', postalCode: '27514', country: 'US' },
  ip: '203.0.113.9',
};

describe('Coinflow checkout', () => {
  it('asks for a checkout link bound to the deposit, user and device IP', async () => {
    const { calls, doFetch } = fakeFetch(() => ({ body: { link: 'https://sandbox-merchant.coinflow.cash/purchase-v2/wildcard?x=1' } }));
    const res = await coinflowPayments(cfg(doFetch)).createPayment({ depositId: 'dep-1', userId: 'user-1', amount: 2500n, payer });
    expect(res).toEqual({ providerRef: null, checkoutUrl: 'https://sandbox-merchant.coinflow.cash/purchase-v2/wildcard?x=1', settled: false });
    const [c] = calls;
    expect(c!.method).toBe('POST');
    expect(c!.url).toBe('https://api-sandbox.coinflow.cash/api/checkout/link');
    expect(c!.headers).toMatchObject({ authorization: 'cf_test_key', 'x-coinflow-auth-user-id': 'user-1' });
    expect(c!.body).toMatchObject({
      subtotal: { cents: 2500, currency: 'USD' },
      email: 'a@b.co',
      customerInfo: { firstName: 'Ada', lastName: 'Lovelace', address: '1 Franklin St', city: 'Chapel Hill', state: 'NC', zip: '27514', country: 'US' },
      webhookInfo: { depositId: 'dep-1', userId: 'user-1' },
      idempotencyKey: 'deposit:dep-1',
      chargebackProtectionData: [{ productType: 'topUp', quantity: 1 }],
      standaloneLinkConfig: { callbackUrl: 'wildcard://coinflow/return', endUserDeviceIpAddress: '203.0.113.9' },
    });
  });

  it('uses the production host in production', async () => {
    const { calls, doFetch } = fakeFetch(() => ({ body: { link: 'https://x' } }));
    await coinflowPayments(cfg(doFetch, { env: 'production' })).createPayment({ depositId: 'd', userId: 'u', amount: 1000n, payer });
    expect(calls[0]!.url).toBe('https://api.coinflow.cash/api/checkout/link');
  });

  it('swaps a local IP for the public one in development', async () => {
    const { calls, doFetch } = fakeFetch((c) => (c.url === 'https://api.ipify.org' ? { body: '198.51.100.7' } : { body: { link: 'https://x' } }));
    const provider = coinflowPayments(cfg(doFetch, { resolveLocalIp: true }));
    await provider.createPayment({ depositId: 'd', userId: 'u', amount: 1000n, payer: { ...payer, ip: '127.0.0.1' } });
    await provider.createPayment({ depositId: 'd', userId: 'u', amount: 1000n, payer: { ...payer, ip: '::1' } });
    expect(calls.filter((c) => c.url === 'https://api.ipify.org')).toHaveLength(1);
    expect((calls.at(-1)!.body as { standaloneLinkConfig: { endUserDeviceIpAddress: string } }).standaloneLinkConfig.endUserDeviceIpAddress).toBe('198.51.100.7');
  });

  it('surfaces Coinflow errors', async () => {
    const { doFetch } = fakeFetch(() => ({ status: 400, body: { message: 'bad subtotal' } }));
    await expect(coinflowPayments(cfg(doFetch)).createPayment({ depositId: 'd', userId: 'u', amount: 1000n, payer })).rejects.toThrow(/Coinflow error 400: bad subtotal/);
  });

  it('refunds once: a payment that already has a refund is left alone', async () => {
    let refunds = 0;
    const { calls, doFetch } = fakeFetch((c) => {
      if (c.method === 'PUT') {
        refunds++;
        return { body: 1 };
      }
      return { body: { refundInfo: { count: refunds } } };
    });
    const provider = coinflowPayments(cfg(doFetch));
    await provider.refundPayment!('pay-1', 'dep-1');
    await provider.refundPayment!('pay-1', 'dep-1');
    const puts = calls.filter((c) => c.method === 'PUT');
    expect(puts).toHaveLength(1);
    expect(puts[0]).toMatchObject({ url: 'https://api-sandbox.coinflow.cash/api/merchant/payments/pay-1/refund', body: { refundReason: 'userCancellation' } });
  });
});

describe('Coinflow withdrawals', () => {
  const info = {
    userId: 'user-1',
    email: 'a@b.co',
    firstName: 'Ada',
    lastName: 'Lovelace',
    dateOfBirth: '1990-04-12',
    address: payer.address,
    ssnLast4: '1234',
  };

  it('registers the user for KYC and passes on the verification page when more is needed', async () => {
    const { calls, doFetch } = fakeFetch(() => ({ status: 451, body: { verification: { status: 'pending' }, verificationLink: 'https://verify.coinflow/abc' } }));
    expect(await coinflowPayouts(cfg(doFetch)).verifyIdentity(info)).toEqual({ status: 'pending', url: 'https://verify.coinflow/abc' });
    expect(calls[0]).toMatchObject({
      method: 'POST',
      url: 'https://api-sandbox.coinflow.cash/api/withdraw/kyc',
      headers: { authorization: 'cf_test_key', 'x-coinflow-auth-user-id': 'user-1' },
      body: {
        merchantId: 'wildcard',
        redirectLink: 'wildcard://coinflow/return',
        info: { email: 'a@b.co', firstName: 'Ada', surName: 'Lovelace', physicalAddress: '1 Franklin St', city: 'Chapel Hill', state: 'NC', zip: '27514', country: 'US', dob: '19900412', ssn: '1234' },
      },
    });
  });

  it('maps approved and rejected, and re-reads an existing withdrawer without the SSN', async () => {
    const approved = fakeFetch(() => ({ body: { withdrawer: { verification: { status: 'approved' } } } }));
    expect(await coinflowPayouts(cfg(approved.doFetch)).verifyIdentity(info)).toEqual({ status: 'verified', url: null });
    const rejected = fakeFetch(() => ({ body: { withdrawer: { verification: { status: 'rejected' } } } }));
    expect(await coinflowPayouts(cfg(rejected.doFetch)).verifyIdentity({ ...info, ssnLast4: null })).toEqual({ status: 'rejected', url: null });
    expect(rejected.calls[0]!.method).toBe('GET');
    expect(rejected.calls[0]!.url).toMatch(/\/api\/withdraw\?redirectLink=/);
    const none = fakeFetch(() => ({ status: 404, body: { message: 'not found' } }));
    await expect(coinflowPayouts(cfg(none.doFetch)).verifyIdentity({ ...info, ssnLast4: null })).rejects.toMatchObject({ code: 'VALIDATION' });
  });

  it('builds the hosted bank-linking URL from a session key', async () => {
    const { calls, doFetch } = fakeFetch(() => ({ body: { key: 'sess.jwt' } }));
    const url = new URL(await coinflowPayouts(cfg(doFetch)).payoutAccountLinkUrl('user-1'));
    expect(calls[0]).toMatchObject({ method: 'GET', url: 'https://api-sandbox.coinflow.cash/api/auth/session-key', headers: { 'x-coinflow-auth-user-id': 'user-1' } });
    expect(url.origin + url.pathname).toBe('https://sandbox.coinflow.cash/solana/withdraw/wildcard');
    expect(url.searchParams.get('sessionKey')).toBe('sess.jwt');
    expect(url.searchParams.get('bankAccountLinkRedirect')).toBe('wildcard://coinflow/return');
  });

  it('picks a linked bank account before a debit card, skipping deleted ones', async () => {
    const { doFetch } = fakeFetch(() => ({
      body: {
        withdrawer: {
          bankAccounts: [{ token: 'old', alias: 'Old', last4: '0000', isDeleted: true }, { token: 'bank', alias: 'Chase', last4: '1234' }],
          cards: [{ token: 'card', last4: '4242', type: 'Visa' }],
        },
      },
    }));
    expect(await coinflowPayouts(cfg(doFetch)).payoutAccount('user-1')).toEqual({ token: 'bank', label: 'Chase ••••1234', speed: 'standard' });
    const cardOnly = fakeFetch(() => ({ body: { withdrawer: { bankAccounts: [], cards: [{ token: 'card', last4: '4242', type: 'Visa' }] } } }));
    expect(await coinflowPayouts(cfg(cardOnly.doFetch)).payoutAccount('user-1')).toEqual({ token: 'card', label: 'Visa ••••4242', speed: 'card' });
    const nothing = fakeFetch(() => ({ status: 404, body: {} }));
    expect(await coinflowPayouts(cfg(nothing.doFetch)).payoutAccount('user-1')).toBeNull();
  });

  it('pays out idempotently per withdrawal and retries a 503', async () => {
    let n = 0;
    const { calls, doFetch } = fakeFetch(() => (++n === 1 ? { status: 503, body: {} } : { body: { signature: 'sig123', effectiveSpeed: 'standard' } }));
    const res = await coinflowPayouts(cfg(doFetch)).sendPayout({
      withdrawalId: 'wd-1',
      userId: 'user-1',
      amount: 1500n,
      account: { token: 'bank', label: 'Chase ••••1234', speed: 'standard' },
    });
    expect(res).toEqual({ reference: 'coinflow:sig123:standard' });
    expect(calls).toHaveLength(2);
    expect(calls[1]).toMatchObject({
      method: 'POST',
      url: 'https://api-sandbox.coinflow.cash/api/merchant/withdraws/payout/delegated',
      body: { speed: 'standard', userId: 'user-1', idempotencyKey: 'withdrawal:wd-1', account: 'bank', amount: { cents: 1500, currency: 'USD' }, waitForConfirmation: false },
    });
  });
});
