/**
 * What gets out of a provider's answer: into the alert emails, the log, and an error printed any
 * way at all. Whatever Whop or Resend repeats, in whatever form, only what provider-said.ts lists does.
 */
import { inspect } from 'node:util';
import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import type { Alert } from '@rip/core';
import { inWords, reasonSaid, statusSaid, whatWasSaid, whyNoAnswer } from '../src/provider-said';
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
  'as JSON in JSON': { message: JSON.stringify({ error: { line1: STREET, token: TOKEN } }) },
};
const PRIVATE = /gossamer|hollow|4471|synthetic|6044|8827193|R29zc2/i;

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
    it(`Whop repeating what we sent ${form}: only the call, the status and how much was left out`, async () => {
      for (const body of [{ error }, error]) {
        const { alerts, printed } = await refused(() => Response.json(body, { status: 400 }));
        expect(alerts).toHaveLength(1);
        expect(alerts[0]!.message).toMatch(/^Whop answered 400 to POST \/payments: Whop error 400( \(\d+ characters not shown\))?$/);
        expect(printed).not.toMatch(PRIVATE);
      }
    });
  }

  it('says what staff can use: the code, a message we list, the field, the permission, the request', async () => {
    const id = 'req_7Fh2kLm9Qx';
    const answer = (error: object) => refused(() => Response.json({ error }, { status: 400, headers: { 'x-request-id': id } }));
    const { alerts } = await answer({ type: 'invalid_request', code: 'invalid_postal_code', message: `postal_code ${STREET} is not valid`, param: 'shipping_address.postal_code' });
    expect(alerts[0]!.message).toBe(`Whop answered 400 to POST /payments: Whop error 400 (invalid_postal_code, invalid_request, about shipping_address.postal_code, postal_code, 48 characters not shown, request ${id})`);
    expect(alerts[0]!.data).toMatchObject({ code: 'invalid_postal_code', type: 'invalid_request', requestId: id, hidden: 48 });
    expect((await answer({ type: 'invalid_request', message: 'Insufficient balance' })).err.message).toBe(`Whop error 400: Insufficient balance (invalid_request, request ${id})`);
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

  it('Resend repeating the email: its status and code', async () => {
    const send = (body: unknown, status = 422) => resendEmailSender('key', 'from@x', (async () => Response.json(body, { status })) as typeof fetch, 0).sendLoginCode('ada@example.test', '482913').then(() => '', (e: Error) => e.message);
    expect(await send({ error: `To: ${STREET}` })).toBe('Resend error 422 (27 characters not shown)');
    expect(await send({ name: 'validation_error', message: `482913 to ada@example.test, ${STREET}` })).toBe('Resend error 422 (validation_error, 51 characters not shown)');
    expect(await send({ name: 'invalid_api_key', message: 'API key is invalid' }, 403)).toBe('Resend error 403: API key is invalid (invalid_api_key): check the API key and the sending domain in Resend');
  });
});
