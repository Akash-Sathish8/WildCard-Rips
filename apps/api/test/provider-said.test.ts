/**
 * What gets out of a provider's answer: into the alert emails, the log, and an error printed any
 * way at all. Whatever Whop or Resend repeats, in whatever form, only what provider-said.ts lists does.
 */
import { inspect } from 'node:util';
import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import type { Alert } from '@rip/core';
import { inWords, reasonSaid, recordedReason, recordedStatus, statusSaid, whatWasSaid, whyNoAnswer } from '../src/provider-said';
import { resendEmailSender } from '../src/providers';
import { whopClient, whopErrorAlerts, whopPayments, type WhopConfig } from '../src/whop';

const TOKEN = 'ctok_Synthetic4471Zq';
const STREET = '4471 Gossamer Hollow Rd';
const ACCOUNT = '604418827193';

/** The same values, as an answer might repeat them. */
const ECHOES: Record<string, unknown> = {
  'in its words': { message: `No ${TOKEN}, ${STREET}, ${ACCOUNT}` },
  'as numbers': { message: Number(ACCOUNT), code: Number(ACCOUNT), type: Number(ACCOUNT), param: Number(ACCOUNT) },
  'inside other fields': { details: { address: { line1: STREET }, card: [[TOKEN]] }, params: [{ line1: STREET }, STREET] },
  'as keys': { [TOKEN]: 1, [STREET]: { [ACCOUNT]: 1 } },
  'spaced out': { message: '6044 1882 7193', code: '6044-1882-7193' },
  encoded: { message: encodeURIComponent(STREET), code: Buffer.from(STREET).toString('base64'), type: Buffer.from(ACCOUNT).toString('hex') },
  'in part': { message: 'gossamer', code: '8827193', type: 'gossamer', param: 'gossamer' },
  'as its code, type and field': { code: TOKEN, type: STREET, param: `address.${STREET}`, params: [TOKEN] },
  'shaped like codes': { code: 'ctok_synthetic', type: 'ada_lovelace', param: 'gossamer_hollow' },
  'as JSON in JSON': { message: JSON.stringify({ error: { line1: STREET, token: TOKEN } }) },
};
const PRIVATE = /gossamer|hollow|4471|synthetic|6044|8827193|R29zc2|lovelace/i;

/** One refused call: the alert, the error, and the log line Fastify writes for it. */
async function refused(respond: () => Response | Promise<Response>) {
  const alerts: Alert[] = [];
  const cfg: WhopConfig = { env: 'sandbox', apiKey: 'k', accountId: 'biz_ours', returnUrls: { app: 'a://r', web: 'https://w/r' }, onError: whopErrorAlerts({ send: (a) => void alerts.push(a) }), fetch: (async () => respond()) as typeof fetch };
  const err: unknown = await whopClient(cfg)('POST', '/payments', { body: { token: TOKEN } }).then(() => null, (e: unknown) => e);
  expect(err).toBeInstanceOf(Error);
  const lines: string[] = [];
  const app = Fastify({ logger: { stream: { write: (l: string) => void lines.push(l) } } });
  app.log.error({ err }, 'failed');
  app.log.error(err);
  await app.close();
  return { alerts, err: err as Error, printed: [...lines, inspect(err, { depth: 20, showHidden: true }), JSON.stringify(err), String((err as Error).stack), JSON.stringify(alerts)].join('\n') };
}

describe("a provider's answer in alerts and the log", () => {
  for (const [form, error] of Object.entries(ECHOES)) {
    it(`Whop repeating what we sent ${form}: only the call, the status and that something was left out`, async () => {
      for (const body of [{ error }, error]) {
        const { alerts, printed } = await refused(() => Response.json(body, { status: 400, headers: { 'x-request-id': TOKEN, 'request-id': STREET } }));
        expect(alerts).toHaveLength(1);
        expect(alerts[0]!.message).toMatch(/^Whop answered 400 to POST \/payments: Whop error 400( \((a code we don't list)?(, )?(\d+ characters not shown)?\))?$/);
        expect(printed).not.toMatch(PRIVATE);
      }
    });
  }

  it('says what staff can use: the code, a message we list, the field, the permission', async () => {
    const answer = (error: object) => refused(() => Response.json({ error }, { status: 400 }));
    const { alerts } = await answer({ type: 'invalid_request', code: 'address_country_sanctioned', message: `postal_code ${STREET} is not valid`, param: 'shipping_address.postal_code' });
    expect(alerts[0]!.message).toBe(`Whop answered 400 to POST /payments: Whop error 400 (address_country_sanctioned, invalid_request, about shipping_address.postal_code, postal_code, 48 characters not shown)`);
    expect(alerts[0]!.data).toMatchObject({ code: 'address_country_sanctioned', type: 'invalid_request', hidden: 48 });
    expect((await answer({ type: 'invalid_request', message: 'Insufficient balance' })).err.message).toBe(`Whop error 400: Insufficient balance (invalid_request)`);
    expect((await answer({ type: 'forbidden', message: 'This key is missing payout:withdraw_funds' })).err.message).toContain('about payout:withdraw_funds');
    // A listed message with anything added isn't one.
    expect((await answer({ message: `Insufficient balance ${ACCOUNT}` })).err.message).not.toContain('Insufficient');
  });

  it("no answer: the kind of error and the network's code, not its words or its cause", async () => {
    const cause = Object.assign(new Error(`bad header ${TOKEN}`), { code: 'ECONNRESET', body: STREET });
    const { alerts, printed } = await refused(() => Promise.reject(Object.assign(new TypeError(`fetch failed ${TOKEN}`, { cause }), { request: STREET })));
    expect(alerts[0]).toMatchObject({ code: 'WHOP_NO_ANSWER', message: 'Whop did not answer POST /payments (TypeError, ECONNRESET).' });
    expect(printed).not.toMatch(PRIVATE);
    expect((await refused(() => Promise.reject(new DOMException('timed out', 'TimeoutError')))).alerts[0]!.message).toBe('Whop did not answer POST /payments (TimeoutError).');
    // Thrown things of any shape.
    const hostile = { get name(): string { throw new Error(TOKEN); } };
    for (const thrown of [TOKEN, null, { name: TOKEN, code: TOKEN }, hostile]) expect(whyNoAnswer(thrown)).toBe('an error');
  });

  it('is told however the answer is made: deep, huge, empty or not JSON', async () => {
    const deep = `${'['.repeat(7_000)}${']'.repeat(7_000)}`;
    const answers = [deep, `{"error":${deep}}`, `{"error":{"code":${deep},"type":${deep},"message":${deep},"param":${deep},"params":${deep}}}`, `{"error":{"message":"${'postal_code '.repeat(200_000)}"}}`, '', 'null', '7', '<html>', '{"error":null}', '{"error":{"__proto__":{"code":"a_b"}}}'];
    for (const text of answers) {
      const { alerts } = await refused(() => new Response(text, { status: 400 }));
      expect(alerts[0]!.message, text.slice(0, 40)).toMatch(/^Whop answered 400 to POST \/payments: Whop error 400/);
      expect(alerts[0]!.message.length).toBeLessThan(200);
    }
    const unreadable = new Proxy({}, { get: () => { throw new RangeError(TOKEN); } });
    expect(inWords('Whop error 400', whatWasSaid(unreadable))).toBe('Whop error 400');
  });

  it('a decline that comes back as an answer: its code or a message we list', async () => {
    const pay = (payment: object) =>
      whopPayments({ env: 'sandbox', apiKey: 'k', accountId: 'biz_ours', returnUrls: { app: 'a://r', web: 'https://w/r' }, fetch: (async () => Response.json({ id: 'pay_1', status: 'failed', ...payment })) as typeof fetch }).payWallet!({
        depositId: 'd', userId: 'u', amount: 1000n, quoteId: 'q', confirmationToken: TOKEN,
        payer: { email: 'a@b.co', firstName: 'A', lastName: 'B', ip: null, address: { line1: STREET, city: 'X', region: 'NC', postalCode: '27514', country: 'US' } } as never,
      });
    expect((await pay({ failure_message: `Token ${TOKEN} declined`, decline_code: 'expired_card' })).declineReason).toBe('expired_card');
    expect((await pay({ failure_message: `Token ${TOKEN} declined` })).declineReason).toBe("a reason we don't list: see Whop's dashboard");
    expect((await pay({ failure_message: 'Your card was declined.' })).declineReason).toBe('Your card was declined.');
    expect((await pay({})).declineReason).toBeNull();
    expect(reasonSaid(null, '')).toBeNull();
    expect([statusSaid('in_transit'), statusSaid('processing'), statusSaid(STREET), statusSaid(7)]).toEqual(['in_transit', 'processing', 'unlisted', 'unlisted']);
  });

  it('a reason or a status recorded before: told only as it would be written today', () => {
    const unlisted = "a reason we don't list: see Whop's dashboard";
    const same = ['declined', 'insufficient_funds', 'Your card was declined.', 'Your card was declined. (expired_card)', unlisted, 'Refunded at the processor before it was credited', 'account deleted before the payment settled',
      'payout wdrl_1AbC is failed', 'Whop error 400', 'Whop error 400: Insufficient balance (invalid_request)', "Whop error 400 (a code we don't list, invalid_request, about address.city, postal_code, payout:withdraw_funds, 12 characters not shown)", `Whop error 400 (${unlisted})`];
    for (const text of same) expect(recordedReason(text)).toBe(text);
    for (const text of [TOKEN, `Card ${TOKEN} declined`, 'ada_lovelace', `Your card was declined. (${TOKEN})`, `account_closed: ${STREET}`, `payout ${TOKEN} is failed`, `(${STREET})`, 'insufficient_funds (Ada)', '']) expect(recordedReason(text)).toBe(unlisted);
    for (const text of [`Whop error 400: ${STREET}`, `Whop error 400: Insufficient balance (${TOKEN})`, `Whop error 400 (about ${STREET})`, `Whop error 400: (${STREET}) (invalid_request)`]) expect(recordedReason(text)).toBe(`Whop error 400 (${unlisted})`);
    expect(['processing (in_transit)', 'failed', 'untracked', TOKEN, `processing (${STREET})`].map(recordedStatus)).toEqual(['processing (in_transit)', 'failed', 'untracked', 'unlisted', 'processing (unlisted)']);
  });

  it('different refusals of one call are different alerts, though their words are not shown; one with other ids and numbers is the same', async () => {
    const alerts: Alert[] = [];
    const failures: unknown[] = [];
    let answer = '';
    const tell = whopErrorAlerts({ send: (a) => void alerts.push(a) });
    const call = whopClient({ env: 'sandbox', apiKey: 'k', accountId: 'biz_ours', returnUrls: { app: 'a://r', web: 'https://w/r' }, onError: (f, same) => { failures.push(f); tell(f, same); }, fetch: (async () => new Response(answer, { status: 400 })) as typeof fetch });
    const refuse = async (message: string, type = 'invalid_request') => {
      answer = JSON.stringify({ sent: Math.random(), error: { type, message } });
      await expect(call('POST', '/payments')).rejects.toThrow('Whop error 400');
      return alerts.length;
    };
    expect(await refuse('Invalid card details')).toBe(1);
    expect(await refuse('Payments are disabled for the business')).toBe(2);
    expect(await refuse('Invalid card details')).toBe(2);
    // Same words, another type; and one never seen, unlisted.
    expect(await refuse('Invalid card details', 'card_error_x')).toBe(3);
    expect(await refuse('Invalid card details', 'card_error_y')).toBe(4);
    expect(await refuse('Payment pay_1AbCdEfG of $15.90 for ada@x.io on 2026-12-30 (ref 0f9a-77) failed')).toBe(5);
    expect(await refuse('Payment pay_XyZwVuTs of $1,215 for bo@y.co on 2027-01-02 (ref 88) failed')).toBe(5);
    // Not one word or fingerprint of it anywhere.
    const shown = JSON.stringify([alerts, failures]);
    expect(shown).not.toMatch(/card details|disabled|pay_|card_error|[0-9a-f]{32}/i);
    // Only so many are remembered: after 500 others the first is told again, a recent one isn't.
    const words = (n: number) => [...String(n)].map((d) => 'abcdefghij'[Number(d)]).join('');
    for (let n = 1000; n < 1500; n++) await refuse(`Problem ${words(n)}`);
    expect(alerts).toHaveLength(505);
    expect(await refuse(`Problem ${words(1499)}`)).toBe(505);
    expect(await refuse('Invalid card details')).toBe(506);
  });

  it('the same words about another field, or with a code or type that differs only in its digits, are another alert', async () => {
    const alerts: Alert[] = [];
    let answer: object = {};
    const call = whopClient({ env: 'sandbox', apiKey: 'k', accountId: 'biz_ours', returnUrls: { app: 'a://r', web: 'https://w/r' }, onError: whopErrorAlerts({ send: (a) => void alerts.push(a) }), fetch: (async () => Response.json(answer, { status: 400 })) as typeof fetch });
    const count = async (error: object) => {
      answer = { error };
      await expect(call('POST', '/payouts')).rejects.toThrow('Whop error 400');
      return alerts.length;
    };
    const base = { type: 'bad_request', message: 'Invalid value for request 81' };
    let n = 0;
    for (const over of [{ param: 'quote_token' }, { param: 'payout_method_id' }, { param: 'made_up_1' }, { param: 'made_up_2' }, { params: ['line1'] }, { params: ['line2'] }, { params: ['line1', 'line2'] }, { code: 'error_1001' }, { code: 'error_1002' }, { type: 'error_1001' }, { type: 'error_1002' }, { code: 1001 }, { code: 1002 }]) {
      expect(await count({ ...base, ...over }), JSON.stringify(over)).toBe(++n);
      // Again, with another number in its words: the same one.
      expect(await count({ ...base, message: 'Invalid value for request 82', ...over }), JSON.stringify(over)).toBe(n);
    }
    expect(JSON.stringify(alerts)).not.toMatch(/made_up|error_100|[0-9a-f]{32}/);
  });

  it('an answer from Resend that breaks off is tried again, whatever its status', async () => {
    let calls = 0;
    const broken = () => new Response(new ReadableStream({ start: (c) => c.error(new TypeError(`terminated ${STREET}`)) }), { status: 422 });
    const flaky = (async () => (++calls === 1 ? broken() : Response.json({ id: '1' }))) as typeof fetch;
    await resendEmailSender('key', 'from@x', flaky, 0).sendLoginCode('ada@example.test', '482913');
    expect(calls).toBe(2);
    calls = 0;
    const down = (async () => (calls++, broken())) as typeof fetch;
    await expect(resendEmailSender('key', 'from@x', down, 0).sendLoginCode('ada@example.test', '482913')).rejects.toThrow("Resend didn't answer (TypeError)");
    expect(calls).toBe(2);
  });

  it('Resend repeating the email: its status and code', async () => {
    const send = (body: unknown, status = 422) => resendEmailSender('key', 'from@x', (async () => Response.json(body, { status })) as typeof fetch, 0).sendLoginCode('ada@example.test', '482913').then(() => '', (e: Error) => e.message);
    expect(await send({ error: `To: ${STREET}` })).toBe('Resend error 422 (27 characters not shown)');
    expect(await send({ name: 'validation_error', message: `482913 to ada@example.test, ${STREET}` })).toBe('Resend error 422 (validation_error, 51 characters not shown)');
    expect(await send({ name: 'invalid_api_key', message: 'API key is invalid' }, 403)).toBe('Resend error 403: API key is invalid (invalid_api_key): check the API key and the sending domain in Resend');
  });
});
