/**
 * A creator sends a crowd: hundreds of people behind one public address (a campus, a dorm, a phone
 * carrier) sign in within 15 minutes. They all get in, and what one network, and one email, can do
 * stays bounded. The limiters count on the real clock, so only `Date` is faked here.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createTestDb, truncateAll } from '@rip/db/testing';
import { ensureSystemAccounts, type Alert, type CoreContext } from '@rip/core';
import { buildApp } from '../src/app';
import { EMAIL_QUEUE_WAIT_MS, EmailUnavailable, fakePayments, headerGeoProvider, resendPacers, type SendPacer } from '../src/providers';
import { buildRegistry } from '../src/registry';
import { EMAILS_PER_NETWORK_DAY, EMAILS_PER_NETWORK_MINUTE, OTHERS_PER_NETWORK, SIGNINS_PER_NETWORK, refusedCrowdAlert } from '../src/signin-limits';
import { limitKindFor } from '../deploy/src/limits';
import { testIdentity } from './identity-keys';

const PASSWORD = 'correct horse battery';
const START = new Date('2026-12-30T18:00:00.000Z');
const MINUTE = 60_000;
const CAMPUS = '203.0.113.50';

const handle = createTestDb();
const alerts: Alert[] = [];
const ctx: CoreContext = {
  db: handle.db,
  registry: buildRegistry({}),
  seedKey: randomBytes(32),
  alerts: { send: (a) => void alerts.push(a) },
  now: () => new Date(),
};
const codes = new Map<string, string[]>();
/** When each code goes out, at our real pace for Resend (`pacer`, production's). */
const goesOutAt = new Map<string, number>();
let pacer: SendPacer;
const sent = () => [...codes.values()].reduce((n, c) => n + c.length, 0);

/** The Worker's sign-in limit as deployed (wrangler.jsonc): so many a minute from one address. */
const edgeLimit = Number(/"name": "EMAIL_LIMIT".*?"limit": (\d+), "period": 60/.exec(readFileSync(new URL('../deploy/wrangler.jsonc', import.meta.url), 'utf8'))![1]);
const edgeSeen = new Map<string, number>();
function edgeLets(from: string, url: string): boolean {
  if (limitKindFor(url, 'POST') !== 'email') return true;
  const key = `${from}|${Math.floor(Date.now() / MINUTE)}`;
  edgeSeen.set(key, (edgeSeen.get(key) ?? 0) + 1);
  return edgeSeen.get(key)! <= edgeLimit;
}

let app: FastifyInstance;
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: START });
  await truncateAll();
  await ensureSystemAccounts(handle.db);
  alerts.length = 0;
  codes.clear();
  goesOutAt.clear();
  pacer = resendPacers(8, Date.now, async () => undefined).players;
  edgeSeen.clear();
  const keep = async (to: string, code: string, maxWaitMs = 6_000) => {
    const at = Date.now() + pacer.turnInMs();
    if (!(await pacer.take(maxWaitMs))) throw new EmailUnavailable('our own pace', 'pace', pacer.turnInMs());
    goesOutAt.set(to, at);
    codes.set(to, [...(codes.get(to) ?? []), code]);
  };
  // Production's limits: no emailAuthPerIp here.
  app = await buildApp({
    ctx,
    geo: headerGeoProvider,
    payments: fakePayments,
    email: { name: 'test', sendLoginCode: keep, sendPasswordResetCode: keep },
    identity: (await testIdentity()).verifier,
    sessionSecret: 'x'.repeat(48),
    exposeDevCodes: false,
    clientIp: (req) => String(req.headers['x-test-ip'] ?? CAMPUS),
    logger: false,
  });
});
afterEach(async () => {
  await app.close();
  vi.useRealTimers();
});
afterAll(() => handle.close());

const post = (url: string, payload: object, from = CAMPUS) => app.inject({ method: 'POST', url, payload, headers: { 'x-dev-region': 'US-NC', 'x-test-ip': from } });
const person = () => `${randomUUID()}@test.local`;
const later = (ms: number) => vi.setSystemTime(Date.now() + ms);
/** `n` calls, twenty at a time. */
async function each(n: number, call: (i: number) => Promise<unknown>): Promise<void> {
  for (let i = 0; i < n; i += 20) await Promise.all(Array.from({ length: Math.min(20, n - i) }, (_, j) => call(i + j)));
}

describe('a crowd on one address', () => {
  it('400 people in 15 minutes, 150 of them in the first, all sign in', async () => {
    const refused: string[] = [];
    const ask = async (who: string, url: string, payload: object) => {
      if (!edgeLets(CAMPUS, url)) return void refused.push(`${who}: edge`);
      const res = await post(url, payload);
      if (res.statusCode === 429) refused.push(`${who}: API`);
      return res;
    };
    let signedIn = 0;
    let arrived = 0;
    for (let minute = 0; minute < 15; minute++) {
      const from = arrived;
      arrived = minute === 0 ? 150 : Math.min(400, from + 18);
      await each(arrived - from, async (i) => {
        const n = from + i + 1;
        const who = `minute ${minute + 1}, person ${n}`;
        const email = person();
        await ask(who, '/auth/email/start', { email, password: PASSWORD });
        // One in four asks for another code; one in five mistypes theirs once.
        if (n % 4 === 0) await ask(who, '/auth/email/start', { email, password: PASSWORD });
        const code = codes.get(email)?.at(-1);
        if (!code) return;
        if (n % 5 === 0) await ask(who, '/auth/email/verify', { email, password: PASSWORD, code: code === '000000' ? '000001' : '000000' });
        if ((await ask(who, '/auth/email/verify', { email, password: PASSWORD, code }))?.statusCode === 200) signedIn++;
      });
      later(MINUTE);
    }
    expect({ signedIn, refused: refused.length, first: refused[0] }).toEqual({ signedIn: 400, refused: 0, first: undefined });
    expect(alerts).toEqual([]);
  }, 120_000);
});

describe('what one network can still not do', () => {
  /** Counted like any start, then refused as no email address: no password hashing. */
  const cheapStart = (i: number, from = CAMPUS) => post('/auth/email/start', { email: `nobody${i}@x`, password: PASSWORD }, from);
  const reset = (from = CAMPUS) => post('/auth/password/reset/start', { email: person() }, from);
  const refusedCount = async (n: number, call: (i: number) => Promise<{ statusCode: number }>) => {
    let refused = 0;
    await each(n, async (i) => void ((await call(i)).statusCode === 429 && refused++));
    return refused;
  };

  it('asks for 200 emails a minute at most, sign-ins and resets together', async () => {
    expect(await refusedCount(50, () => reset())).toBe(0);
    expect(await refusedCount(EMAILS_PER_NETWORK_MINUTE - 50, (i) => cheapStart(i))).toBe(0);
    for (const res of [await cheapStart(-1), await reset()]) {
      expect(res.statusCode).toBe(429);
      expect(res.headers['retry-after']).toBe('60');
      expect(res.json().error).toEqual({
        code: 'RATE_LIMITED',
        message: 'Too many sign-ins from this network. Try again in a minute, or try Apple or Google.',
        details: { retryAfterSeconds: 60, instead: 'social' },
      });
    }
    // Another network isn't held up, and Apple, Google and entering a code aren't either.
    expect((await reset('198.51.100.7')).statusCode).toBe(200);
    expect((await post('/auth/google', { idToken: 'x', rawNonce: 'n'.repeat(32) })).statusCode).not.toBe(429);
    expect((await post('/auth/email/verify', { email: person(), code: '123456' })).statusCode).toBe(401);
    later(MINUTE);
    expect((await reset()).statusCode).toBe(200);
  });

  it('leaves the mail queue to others, across the turn of a minute too', async () => {
    const start = (email: string, from?: string) => post('/auth/email/start', { email, password: PASSWORD }, from);
    // Its window opened by one ask, then all it can just before that minute ends and just after.
    await start(person());
    later(MINUTE - 1_000);
    await each(EMAILS_PER_NETWORK_MINUTE, () => start(person()));
    later(1_000);
    await each(EMAILS_PER_NETWORK_MINUTE, () => start(person()));
    const asked = Date.now();
    const others = Array.from({ length: 30 }, person);
    await each(30, async (i) => expect((await start(others[i]!, `198.51.100.${i + 1}`)).statusCode).toBe(200));
    await vi.waitFor(() => expect(others.filter((email) => !codes.has(email))).toEqual([]), { timeout: 2_000 });
    const slowest = Math.max(...others.map((email) => goesOutAt.get(email)! - asked));
    expect(slowest).toBeLessThan(35_000);
    // Not one email was refused for want of a turn.
    expect(alerts.filter((a) => a.code === 'EMAIL_UNAVAILABLE')).toEqual([]);
  });

  it('is still counted after thousands of other networks have come by', async () => {
    const same = { email: 'same@x', password: PASSWORD };
    for (let i = 0; i < 10; i++) expect((await post('/auth/email/start', same)).statusCode).toBe(400);
    for (let done = 10; done < SIGNINS_PER_NETWORK; done += 150) {
      await each(Math.min(150, SIGNINS_PER_NETWORK - done), (i) => cheapStart(i));
      later(MINUTE);
    }
    // The API's other limits (reports, payouts, deposits) are made one way: this one stands for them.
    const report = (from?: string) => post('/users/someone/report', { reason: 'other' }, from);
    await each(OTHERS_PER_NETWORK, () => report());
    expect((await report()).statusCode).toBe(429);
    const other = (i: number) => `10.0.${i >> 8}.${i & 255}`;
    await each(5_100, (i) => Promise.all([cheapStart(i, other(i)), report(other(i))]));
    expect((await report()).statusCode).toBe(429);
    expect((await cheapStart(-1)).statusCode).toBe(429);
    expect((await post('/auth/email/start', same)).json().error.message).toMatch(/^Too many tries/);
  });

  it('counts an IPv6 /64 as one network', async () => {
    expect(await refusedCount(EMAILS_PER_NETWORK_MINUTE, (i) => cheapStart(i, `2001:db8:1:2::${(i + 1).toString(16)}`))).toBe(0);
    expect((await cheapStart(-1, '2001:db8:1:2:ffff::1')).statusCode).toBe(429);
    expect((await cheapStart(-1, '2001:db8:1:3::1')).statusCode).toBe(400);
  });

  it('starts 600 sign-ins and 100 resets in 15 minutes, and is told how long is left', async () => {
    expect(await refusedCount(OTHERS_PER_NETWORK, () => reset())).toBe(0);
    expect((await reset()).json().error.message).toBe('Too many sign-ins from this network. Try again in 15 minutes, or try Apple or Google.');
    for (let done = 0; done < SIGNINS_PER_NETWORK; done += 150) {
      later(MINUTE);
      expect(await refusedCount(150, (i) => cheapStart(i))).toBe(0);
    }
    later(MINUTE);
    const res = await cheapStart(-1);
    expect(res.statusCode).toBe(429);
    // The first start was four minutes ago.
    expect(res.json().error).toMatchObject({ message: 'Too many sign-ins from this network. Try again in 11 minutes, or try Apple or Google.', details: { retryAfterSeconds: 660 } });
  });

  it('checks 600 codes, and 600 Apple or Google sign-ins, in 15 minutes', async () => {
    expect(await refusedCount(SIGNINS_PER_NETWORK, () => post('/auth/email/verify', { email: person(), code: '123456' }))).toBe(0);
    // Fifteen minutes is longer than a code lives (ten).
    const late = await post('/auth/email/verify', { email: person(), code: '123456' });
    expect(late.statusCode).toBe(429);
    expect(late.json().error).toMatchObject({
      message: 'Too many sign-ins from this network. Try again in 15 minutes with a new code, or try Apple or Google.',
      details: { instead: 'social', newCode: 'needed' },
    });
    // Ten minutes exactly is the end of even a code sent this second; less, and an older one may be over.
    later(5 * MINUTE);
    expect((await post('/auth/email/verify', { email: person(), code: '123456' })).json().error.message).toContain('Try again in 10 minutes with a new code,');
    later(MINUTE);
    const soon = await post('/auth/email/verify', { email: person(), code: '123456' });
    expect(soon.json().error).toMatchObject({
      message: 'Too many sign-ins from this network. Try again in 9 minutes (you may need a new code), or try Apple or Google.',
      details: { newCode: 'maybe' },
    });
    const google = () => post('/auth/google', { idToken: 'x', rawNonce: 'n'.repeat(32) });
    expect(await refusedCount(SIGNINS_PER_NETWORK, google)).toBe(0);
    const res = await google();
    expect(res.statusCode).toBe(429);
    expect(res.json().error).toMatchObject({ message: 'Too many sign-ins from this network. Try again in 15 minutes, or try your email.', details: { instead: 'email' } });
  });

  it('asks for 1,200 emails a day at most, and is told the longest wait that applies', async () => {
    expect(EMAILS_PER_NETWORK_DAY).toBe(1_200);
    const same = { email: 'same@x', password: PASSWORD };
    let done = 0;
    while (done < EMAILS_PER_NETWORK_DAY) {
      // As fast as the shorter limits allow: 600 every 15 minutes.
      for (let k = 0; k < 4 && done < EMAILS_PER_NETWORK_DAY; k++, done += 150) {
        expect(await refusedCount(Math.min(150, EMAILS_PER_NETWORK_DAY - done), (i) => (done + i >= EMAILS_PER_NETWORK_DAY - 10 ? post('/auth/email/start', same) : cheapStart(i)))).toBe(0);
        later(MINUTE);
      }
      later(11 * MINUTE);
    }
    const res = await cheapStart(-1);
    expect(res.statusCode).toBe(429);
    // Half an hour in: the minute's count is long over, the day's isn't.
    expect(res.json().error.message).toBe('Too many sign-ins from this network. Try again in 24 hours, or try Apple or Google.');
    // An email turned away by the network has used up none of its own tries.
    for (let i = 0; i < 12; i++) expect((await post('/auth/email/start', { email: 'other@x', password: PASSWORD })).json().error.message).toMatch(/^Too many sign-ins from this network/);
    // One that had used all ten here waits for the day too, not for its 15 minutes: header and body alike.
    const both = await post('/auth/email/start', same);
    expect(both.json().error.message).toBe('Too many tries. Try again in 24 hours, or try Apple or Google.');
    expect(both.headers['retry-after']).toBe(String(both.json().error.details.retryAfterSeconds));
    expect(Number(both.headers['retry-after'])).toBeGreaterThan(23 * 3600);
  });

  it('never fills the email queue: others still get their codes', async () => {
    const { players } = resendPacers(8, () => 0, async () => undefined);
    for (let i = 0; i < EMAILS_PER_NETWORK_MINUTE; i++) expect(await players.take(EMAIL_QUEUE_WAIT_MS)).toBe(true);
    expect(players.turnInMs()).toBeLessThan(EMAIL_QUEUE_WAIT_MS / 2);
    // The Worker's limit leaves room for the API's to refuse first, and is itself under a queueful.
    expect(edgeLimit).toBeGreaterThan(EMAILS_PER_NETWORK_MINUTE);
    expect(edgeLimit).toBeLessThan(players.perSecond * (EMAIL_QUEUE_WAIT_MS / 1000));
  });
});

describe('one email, from a network with room to spare', () => {
  it('is sent five codes in 15 minutes', async () => {
    const email = person();
    for (let i = 0; i < 9; i++) expect((await post('/auth/email/start', { email, password: PASSWORD })).statusCode).toBe(200);
    expect(sent()).toBe(5);
  });

  it('has its password tried ten times in 15 minutes, and is told when to try again', async () => {
    const email = person();
    for (let i = 0; i < 10; i++) expect((await post('/auth/email/start', { email, password: `guess number ${i}` })).statusCode).toBe(200);
    const res = await post('/auth/email/start', { email, password: PASSWORD });
    expect(res.statusCode).toBe(429);
    expect(res.json().error).toEqual({ code: 'RATE_LIMITED', message: 'Too many tries. Try again in 15 minutes, or try Apple or Google.', details: { retryAfterSeconds: 900, instead: 'social' } });
    expect(res.headers['retry-after']).toBe('900');
  });

  it('is not locked out by its network: refused ten times there, it gets a code a minute later', async () => {
    await each(EMAILS_PER_NETWORK_MINUTE, (i) => post('/auth/email/start', { email: `nobody${i}@x`, password: PASSWORD }));
    const email = person();
    for (let i = 0; i < 10; i++) expect((await post('/auth/email/start', { email, password: PASSWORD })).statusCode).toBe(429);
    later(MINUTE);
    expect((await post('/auth/email/start', { email, password: PASSWORD })).statusCode).toBe(200);
    expect(codes.get(email)).toHaveLength(1);
  });

  it('refused Apple, Google and code tries put off nothing: the next is let in when the first ones pass', async () => {
    const google = () => post('/auth/google', { idToken: 'x', rawNonce: 'n'.repeat(32) });
    const verify = () => post('/auth/email/verify', { email: person(), code: '123456' });
    for (const call of [google, verify]) {
      await each(SIGNINS_PER_NETWORK, call);
      later(14 * MINUTE);
      for (let i = 0; i < 20; i++) expect((await call()).statusCode).toBe(429);
      later(MINUTE);
      expect((await call()).statusCode).not.toBe(429);
    }
  });

  it('has a code guessed five times, then even the right one is refused', async () => {
    const email = person();
    await post('/auth/email/start', { email, password: PASSWORD });
    const code = codes.get(email)![0]!;
    const wrong = String((Number(code) + 1) % 1_000_000).padStart(6, '0');
    for (let i = 0; i < 5; i++) expect((await post('/auth/email/verify', { email, password: PASSWORD, code: wrong })).statusCode).toBe(401);
    expect((await post('/auth/email/verify', { email, password: PASSWORD, code })).statusCode).toBe(401);
  });
});

describe('ops hear when a network limit refuses many emails', () => {
  it('at ten different emails, not at one person trying again and again', async () => {
    await each(EMAILS_PER_NETWORK_MINUTE, (i) => post('/auth/email/start', { email: `nobody${i}@x`, password: PASSWORD }));
    const oneMore = (email: string) => post('/auth/password/reset/start', { email });
    for (let i = 0; i < 15; i++) expect((await oneMore('same@test.local')).statusCode).toBe(429);
    for (let i = 0; i < 8; i++) await oneMore(person());
    expect(alerts).toEqual([]);
    await oneMore(person());
    expect(alerts).toMatchObject([{ severity: 'warning', code: 'SIGNIN_NETWORK_LIMITED', data: { network: CAMPUS, attempts: 24 } }]);
    for (let i = 0; i < 20; i++) await oneMore(person());
    expect(alerts).toHaveLength(1);
  });

  it('Apple and Google tries are attempts, not people: one browser retrying is not a crowd', async () => {
    const google = () => post('/auth/google', { idToken: 'x', rawNonce: 'n'.repeat(32) });
    await each(SIGNINS_PER_NETWORK, google);
    for (let i = 0; i < 30; i++) expect((await google()).statusCode).toBe(429);
    expect(alerts).toEqual([]);
  });

  it('again after 15 minutes if it goes on, and once for many networks', () => {
    let t = 0;
    const told: Alert[] = [];
    const refused = refusedCrowdAlert({ send: (a) => void told.push(a) }, () => t);
    const crowd = (network: string) => Array.from({ length: 12 }, (_, i) => refused(network, `p${i}@x`));
    crowd('a');
    crowd('b');
    expect(told).toHaveLength(1);
    t = 15 * MINUTE;
    crowd('a');
    expect(told).toHaveLength(2);
  });
});
