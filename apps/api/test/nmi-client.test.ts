import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { Payer } from '@rip/core';
import { centsFromAmount, nmiAmount, nmiPayments, paidSaleFromQuery, parseNmiResult, unrefundedSales, verifyNmiWebhook, type NmiConfig } from '../src/nmi';

type Req = { url: string; form: URLSearchParams };

/** Records every request; `respond` answers by endpoint. */
function fakeFetch(respond: (r: Req) => string) {
  const requests: Req[] = [];
  const doFetch = (async (url: string, init: RequestInit) => {
    const r = { url, form: new URLSearchParams(init.body as string) };
    requests.push(r);
    return new Response(respond(r), { status: 200 });
  }) as unknown as typeof fetch;
  return { requests, doFetch };
}

const cfg = (doFetch: typeof fetch): NmiConfig => ({ gatewayUrl: 'https://secure.nmi.com', securityKey: 'sec_key_test_123', tokenizationKey: 'tok-key-public', fetch: doFetch });
const payer: Payer = { email: 'a@b.co', firstName: 'Ann', lastName: 'Bee', address: { line1: '1 Franklin St', city: 'Chapel Hill', region: 'NC', postalCode: '27514', country: 'US' }, ip: '203.0.113.5' };
const refundTx = (id: string, amount: string) =>
  `<transaction><transaction_id>${id}</transaction_id><order_id>dep-1</order_id><condition>pendingsettlement</condition><action><amount>${amount}</amount><action_type>refund</action_type><success>1</success></action></transaction>`;
const NO_SALES = '<?xml version="1.0"?><nm_response></nm_response>';
const querySale = (id: string, amount: string, condition = 'pendingsettlement', success = '1') =>
  `<nm_response><transaction><transaction_id>${id}</transaction_id><order_id>dep-1</order_id><condition>${condition}</condition><action><amount>${amount}</amount><action_type>sale</action_type><success>${success}</success></action></transaction></nm_response>`;

describe('NMI deposits', () => {
  it('shows Collect.js card fields with the public key; nothing is created at NMI yet', async () => {
    const { requests, doFetch } = fakeFetch(() => '');
    const res = await nmiPayments(cfg(doFetch)).createPayment({ depositId: 'dep-1', userId: 'u', amount: 2500n, payer });
    expect(res).toEqual({ providerRef: null, checkoutUrl: null, cardForm: { provider: 'nmi', tokenizationKey: 'tok-key-public', scriptUrl: 'https://secure.nmi.com/token/Collect.js' }, settled: false });
    expect(requests).toHaveLength(0);
  });

  it('asks whether the deposit is already paid, then charges the token as a sale for the deposit', async () => {
    const { requests, doFetch } = fakeFetch((r) =>
      r.url.endsWith('/query.php') ? NO_SALES : 'response=1&responsetext=SUCCESS&authcode=123456&transactionid=9876543210&avsresponse=Y&cvvresponse=M&orderid=dep-1&response_code=100',
    );
    const res = await nmiPayments(cfg(doFetch)).chargeToken!({ depositId: 'dep-1', userId: 'user-1', amount: 2550n, token: 'tok_abc', payer });
    expect(res).toEqual({ approved: true, paymentId: '9876543210', amountCents: 2550n });
    expect(requests.map((r) => r.url)).toEqual(['https://secure.nmi.com/api/query.php', 'https://secure.nmi.com/api/transact.php']);
    expect(Object.fromEntries(requests[0]!.form)).toEqual({ security_key: 'sec_key_test_123', order_id: 'dep-1' });
    expect(Object.fromEntries(requests[1]!.form)).toMatchObject({
      security_key: 'sec_key_test_123',
      type: 'sale',
      payment_token: 'tok_abc',
      amount: '25.50',
      currency: 'USD',
      orderid: 'dep-1',
      first_name: 'Ann',
      last_name: 'Bee',
      email: 'a@b.co',
      address1: '1 Franklin St',
      state: 'NC',
      zip: '27514',
      ipaddress: '203.0.113.5',
      merchant_defined_field_1: 'user-1',
    });
  });

  it('leaves the email out on the sandbox (it only emails its own account owner)', async () => {
    const { requests, doFetch } = fakeFetch((r) => (r.url.endsWith('/query.php') ? NO_SALES : 'response=1&responsetext=SUCCESS&transactionid=1&response_code=100'));
    await nmiPayments({ ...cfg(doFetch), gatewayUrl: 'https://sandbox.nmi.com' }).chargeToken!({ depositId: 'dep-1', userId: 'u', amount: 2500n, token: 't', payer });
    expect(requests[1]!.form.get('email')).toBeNull();
    expect(requests[1]!.form.get('first_name')).toBe('Ann');
  });

  it('sends the typed billing ZIP; a different ZIP drops the saved street, and no address still sends the ZIP', async () => {
    const charge = async (p: Payer) => {
      const { requests, doFetch } = fakeFetch((r) => (r.url.endsWith('/query.php') ? NO_SALES : 'response=1&responsetext=SUCCESS&transactionid=1&response_code=100'));
      await nmiPayments(cfg(doFetch)).chargeToken!({ depositId: 'dep-1', userId: 'u', amount: 2500n, token: 't', payer: p });
      return Object.fromEntries(requests[1]!.form);
    };
    expect(await charge({ ...payer, billingZip: '27514' })).toMatchObject({ address1: '1 Franklin St', zip: '27514' });
    const moved = await charge({ ...payer, firstName: 'Card', lastName: 'Holder', billingZip: '10001' });
    expect(moved).toMatchObject({ first_name: 'Card', last_name: 'Holder', zip: '10001', country: 'US' });
    expect(moved.address1).toBeUndefined();
    expect(moved.city).toBeUndefined();
    const bare = await charge({ ...payer, address: null, billingZip: '27701' });
    expect(bare).toMatchObject({ zip: '27701', country: 'US' });
  });

  it('never charges a deposit that already has a successful sale (an earlier answer was lost)', async () => {
    const { requests, doFetch } = fakeFetch(() => querySale('1111', '25.00'));
    const res = await nmiPayments(cfg(doFetch)).chargeToken!({ depositId: 'dep-1', userId: 'u', amount: 2500n, token: 'tok_new', payer });
    expect(res).toEqual({ approved: true, paymentId: '1111', amountCents: 2500n });
    expect(requests).toHaveLength(1);
  });

  it('reports a decline with the processor text; a duplicate-check hit returns the earlier sale', async () => {
    const declined = fakeFetch((r) => (r.url.endsWith('/query.php') ? NO_SALES : 'response=2&responsetext=DECLINE&transactionid=555&response_code=200'));
    expect(await nmiPayments(cfg(declined.doFetch)).chargeToken!({ depositId: 'dep-1', userId: 'u', amount: 2500n, token: 't', payer })).toEqual({ approved: false, reason: 'DECLINE', paymentId: '555' });

    let queries = 0;
    const dup = fakeFetch((r) => {
      if (r.url.endsWith('/query.php')) return queries++ === 0 ? NO_SALES : querySale('2222', '25.00');
      return 'response=3&responsetext=Duplicate transaction REFID:1&transactionid=&response_code=430';
    });
    expect(await nmiPayments(cfg(dup.doFetch)).chargeToken!({ depositId: 'dep-1', userId: 'u', amount: 2500n, token: 't', payer })).toEqual({ approved: true, paymentId: '2222', amountCents: 2500n });
  });

  it('refunds a standing sale (or voids it if the refund is refused); skips one already refunded', async () => {
    const standing = (r: Req, answer: string) => (r.url.endsWith('/query.php') ? querySale('9876', '25.00') : answer);
    const refunded = fakeFetch((r) => standing(r, 'response=1&responsetext=SUCCESS&transactionid=77'));
    await nmiPayments(cfg(refunded.doFetch)).refundPayment!('9876', 'dep-1');
    expect(refunded.requests.map((r) => r.form.get('type') ?? 'query')).toEqual(['query', 'refund']);

    const voided = fakeFetch((r) => standing(r, r.form.get('type') === 'refund' ? 'response=3&responsetext=Refunds must be for settled transactions' : 'response=1&responsetext=Transaction Void Successful'));
    await nmiPayments(cfg(voided.doFetch)).refundPayment!('9876', 'dep-1');
    expect(voided.requests.filter((r) => r.form.get('type')).map((r) => [r.form.get('type'), r.form.get('transactionid')])).toEqual([['refund', '9876'], ['void', '9876']]);

    const neither = fakeFetch((r) => standing(r, 'response=3&responsetext=No'));
    await expect(nmiPayments(cfg(neither.doFetch)).refundPayment!('9876', 'dep-1')).rejects.toThrow(/refund failed/);

    // Already refunded (a refund transaction of -25.00 on the same order): nothing more to do.
    const done = fakeFetch(() => querySale('9876', '25.00').replace('</nm_response>', `${refundTx('9877', '-25.00')}</nm_response>`));
    await nmiPayments(cfg(done.doFetch)).refundPayment!('9876', 'dep-1');
    expect(done.requests).toHaveLength(1);
  });

  it('counts refunds against sales: a refunded sale no longer stands', () => {
    const xml = querySale('1', '25.00').replace('</nm_response>', `${refundTx('2', '-25.00')}</nm_response>`);
    expect(paidSaleFromQuery(xml)).toBeNull();
  });

  it('sets a refund against the sale it names, not the first sale on the order (#36)', async () => {
    // A (credited) then B (refunded by us). The refund names B, so A still stands and B doesn't.
    const refundOf = (id: string, of: string) => refundTx(id, '-25.00').replace('</transaction_id>', `</transaction_id><original_transaction_id>${of}</original_transaction_id>`);
    const two = querySale('A', '25.00').replace('</nm_response>', `${querySale('B', '25.00').replace(/<\/?nm_response>/g, '')}${refundOf('R', 'B')}</nm_response>`);
    expect(unrefundedSales(two).map((s) => s.transactionId)).toEqual(['A']);
    // A retried refund of B finds nothing standing and sends nothing (no false REFUND FAILED).
    const retry = fakeFetch(() => two);
    expect(await nmiPayments(cfg(retry.doFetch)).refundPayment!('B', 'dep-1')).toBeNull();
    expect(retry.requests).toHaveLength(1);
    expect(await nmiPayments(cfg(retry.doFetch)).paymentStanding!('A', 'dep-1')).toBe(true);
    expect(await nmiPayments(cfg(retry.doFetch)).paymentStanding!('B', 'dep-1')).toBe(false);
  });

  it('returns the refund or void id it sent', async () => {
    const standing = (r: Req, answer: string) => (r.url.endsWith('/query.php') ? querySale('9876', '25.00') : answer);
    const refunded = fakeFetch((r) => standing(r, 'response=1&responsetext=SUCCESS&transactionid=77'));
    expect(await nmiPayments(cfg(refunded.doFetch)).refundPayment!('9876', 'dep-1')).toEqual({ kind: 'refund', refundId: '77', amountCents: 2500n });
    const voided = fakeFetch((r) => standing(r, r.form.get('type') === 'refund' ? 'response=3&responsetext=No' : 'response=1&responsetext=OK&transactionid=9876'));
    expect(await nmiPayments(cfg(voided.doFetch)).refundPayment!('9876', 'dep-1')).toEqual({ kind: 'void', refundId: '9876', amountCents: 2500n });
  });

  it('reads amounts, answers and query results exactly', () => {
    expect(nmiAmount(2500n)).toBe('25.00');
    expect(nmiAmount(1005n)).toBe('10.05');
    expect(centsFromAmount('25.5')).toBe(2550n);
    expect(centsFromAmount(19.99)).toBe(1999n);
    expect(centsFromAmount('x')).toBeNull();
    expect(parseNmiResult('response=2&responsetext=DECLINE&transactionid=1')).toMatchObject({ response: '2', responsetext: 'DECLINE', transactionid: '1' });
    expect(paidSaleFromQuery(querySale('1', '10.00', 'failed'))).toBeNull();
    expect(paidSaleFromQuery(querySale('1', '10.00', 'complete', '0'))).toBeNull();
    expect(paidSaleFromQuery(querySale('1', '10.00', 'complete'))).toEqual({ transactionId: '1', amountCents: 1000n, condition: 'complete' });
  });
});

describe('NMI webhook signature', () => {
  it('checks the HMAC over nonce.body with the signing key', () => {
    const key = 'nmi-signing-key';
    const body = '{"event_type":"transaction.sale.success"}';
    const s = createHmac('sha256', key).update(`abc123.${body}`).digest('hex');
    expect(verifyNmiWebhook(body, `t=abc123,s=${s}`, key)).toBe(true);
    expect(verifyNmiWebhook(`${body} `, `t=abc123,s=${s}`, key)).toBe(false);
    expect(verifyNmiWebhook(body, `t=other,s=${s}`, key)).toBe(false);
    expect(verifyNmiWebhook(body, `t=abc123,s=${s}`, 'wrong-key')).toBe(false);
    expect(verifyNmiWebhook(body, 'garbage', key)).toBe(false);
    expect(verifyNmiWebhook(body, undefined, key)).toBe(false);
  });
});
