/**
 * Sign-in hardening: /auth/email/start answers the same for every email, the password is judged
 * only after the code proves the inbox, codes lock after 20 wrong guesses a day, reset codes are
 * 8 digits, moving the shipping address needs a recent sign-in, and rate limits count IPv6 by /64.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { schema } from '@rip/db';
import { createTestDb, truncateAll } from '@rip/db/testing';
import { ensureSystemAccounts, type Alert, type CoreContext } from '@rip/core';
import { hash as hashPassword } from '@node-rs/argon2';
import { buildApp } from '../src/app';
import { headerGeoProvider, fakePayments, rateLimitIp, type AccountNotice } from '../src/providers';
import { buildRegistry } from '../src/registry';
import { REAUTH_WINDOW_MS } from '../src/routes';
import { testIdentity } from './identity-keys';

const handle = createTestDb();
const START = new Date('2026-11-06T15:00:00.000Z');
const clock = { now: START };
const alerts: Alert[] = [];
let noticesFail = false;
const ctx: CoreContext = {
  db: handle.db,
  registry: buildRegistry({}),
  seedKey: randomBytes(32),
  alerts: {
    send(a) {
      alerts.push(a);
    },
  },
  now: () => clock.now,
};
const REGION = { 'x-dev-region': 'US-NC' };
const PASSWORD = 'correct horse battery';

/** Everything emailed, newest last. */
const mail: Array<{ to: string; kind: 'login' | 'reset' | AccountNotice['kind']; code?: string; notice?: AccountNotice }> = [];
const lastCode = (to: string, kind: 'login' | 'reset') => mail.filter((m) => m.to === to && m.kind === kind).at(-1)?.code;
const signup = { inviteOnly: true };

let app: FastifyInstance;
let ids: Awaited<ReturnType<typeof testIdentity>>;

/** Requests name their IP in a header, so tests can come from many addresses. */
const testIp = (req: FastifyRequest) => String(req.headers['x-test-ip'] ?? '192.0.2.1');

beforeAll(async () => {
  await truncateAll();
  await ensureSystemAccounts(handle.db);
  ids = await testIdentity();
  app = await buildApp({
    ctx,
    geo: headerGeoProvider,
    payments: fakePayments,
    email: {
      name: 'test',
      async sendLoginCode(to, code) {
        mail.push({ to, kind: 'login', code });
      },
      async sendPasswordResetCode(to, code) {
        mail.push({ to, kind: 'reset', code });
      },
      async sendNotice(to, notice) {
        if (noticesFail) throw new Error('Resend 429: rate_limit_exceeded');
        mail.push({ to, kind: notice.kind, notice });
      },
    },
    identity: ids.verifier,
    sessionSecret: 'x'.repeat(48),
    // Production-like: codes only reach the inbox.
    exposeDevCodes: false,
    clientIp: testIp,
    emailAuthPerIp: 1000,
    signup,
    logger: false,
  });
});

afterAll(async () => {
  await app.close();
  await handle.close();
});

beforeEach(() => {
  clock.now = START;
});

const ip = () => `198.51.100.${Math.floor(Math.random() * 250) + 1}`;
/** Each start a second after the last, so "the newest code" is well defined under the frozen clock. */
const start = (email: string, password = PASSWORD, from = ip()) => {
  clock.now = new Date(clock.now.getTime() + 1000);
  return app.inject({ method: 'POST', url: '/auth/email/start', payload: { email, password }, headers: { ...REGION, 'x-test-ip': from } });
};
const verify = (email: string, code: string) =>
  app.inject({ method: 'POST', url: '/auth/email/verify', payload: { email, code }, headers: { ...REGION, 'x-test-ip': ip() } });
const wrongCode = (code: string, digits = 6) => String((Number(code) + 1) % 10 ** digits).padStart(digits, '0');

/** An email account with PASSWORD, made directly in the database. */
async function passwordAccount(): Promise<string> {
  const email = `${randomUUID()}@test.local`;
  await handle.db.insert(schema.users).values({ email, passwordHash: await hashPassword(PASSWORD) });
  return email;
}

async function signIn(email: string, password = PASSWORD): Promise<string> {
  expect((await start(email, password)).statusCode).toBe(200);
  const res = await verify(email, lastCode(email, 'login')!);
  expect(res.statusCode).toBe(200);
  return res.json().token as string;
}

describe('/auth/email/start says nothing about the email', () => {
  it('answers identically for an account, a wrong password, an Apple-only account, an invite and a stranger', async () => {
    const account = await passwordAccount();
    const appleOnly = `${randomUUID()}@test.local`;
    signup.inviteOnly = false;
    const apple = await app.inject({
      method: 'POST',
      url: '/auth/apple',
      headers: REGION,
      payload: await ids.apple({ sub: `apple-${randomUUID()}`, email: appleOnly, email_verified: 'true' }),
    });
    expect(apple.statusCode).toBe(200);
    signup.inviteOnly = true;
    const invited = `${randomUUID()}@test.local`;
    await handle.db.insert(schema.invites).values({ email: invited, invitedBy: 'test' });
    const stranger = `${randomUUID()}@test.local`;

    const answers = await Promise.all([
      start(account),
      start(account, 'not the password'),
      start(appleOnly, 'any new password'),
      start(invited),
      start(stranger),
    ]);
    for (const res of answers) {
      expect(res.statusCode).toBe(200);
      expect(res.body).toBe('{"ok":true}');
    }
    // What differs goes to the inbox: a code, or the invite-only note (and no code).
    for (const email of [account, appleOnly, invited]) expect(lastCode(email, 'login')).toMatch(/^\d{6}$/);
    expect(lastCode(stranger, 'login')).toBeUndefined();
    expect(mail.filter((m) => m.to === stranger).map((m) => m.kind)).toEqual(['invite_only']);
  });

  it('refuses a too-short password for every email alike', async () => {
    const account = await passwordAccount();
    for (const email of [account, `${randomUUID()}@test.local`]) {
      const res = await start(email, 'short');
      expect(res.statusCode).toBe(400);
      expect(res.json().error.code).toBe('VALIDATION');
    }
  });
});

describe('The password is judged after the code', () => {
  it('reports a wrong password only once the code is right, then needs a new code', async () => {
    const email = await passwordAccount();
    await start(email, 'not the password');
    const code = lastCode(email, 'login')!;

    // A wrong code says nothing about the password.
    const badCode = await verify(email, wrongCode(code));
    expect(badCode.json().error).toMatchObject({ code: 'UNAUTHENTICATED', message: 'That code is invalid or expired' });

    const wrong = await verify(email, code);
    expect(wrong.statusCode).toBe(401);
    expect(wrong.json().error).toMatchObject({ code: 'WRONG_PASSWORD', message: 'Wrong password. Try again.' });
    // No session was opened, and the code is used up.
    expect(wrong.json().token).toBeUndefined();
    expect((await verify(email, code)).json().error.code).toBe('UNAUTHENTICATED');

    await signIn(email);
  });

  it('five wrong passwords still leave Forgot password open', async () => {
    const email = await passwordAccount();
    // Each wrong password spends a sign-in code (it is judged after the code).
    for (let i = 0; i < 5; i++) {
      expect((await start(email, `wrong guess number ${i}`)).statusCode).toBe(200);
      expect((await verify(email, lastCode(email, 'login')!)).json().error.code).toBe('WRONG_PASSWORD');
    }
    expect((await start(email, 'wrong guess number 6')).json().error.code).toBe('RATE_LIMITED');
    // The way out is still open.
    const reset = await app.inject({ method: 'POST', url: '/auth/password/reset/start', payload: { email }, headers: { ...REGION, 'x-test-ip': ip() } });
    expect(reset.statusCode).toBe(200);
    await expect.poll(() => lastCode(email, 'reset')).toMatch(/^\d{8}$/);
  });
});

describe('Send a new code', () => {
  it('the first email\'s code still works after asking for a new one, on the same budget of tries, and both are used up', async () => {
    const email = await passwordAccount();
    await start(email);
    const first = lastCode(email, 'login')!;
    await start(email);
    const second = lastCode(email, 'login')!;
    expect(second).not.toBe(first);

    // The first email lands late and its code is typed: it signs in.
    const res = await verify(email, first);
    expect(res.statusCode, res.body).toBe(200);
    // Neither code works again.
    expect((await verify(email, first)).json().error.code).toBe('UNAUTHENTICATED');
    expect((await verify(email, second)).json().error.code).toBe('UNAUTHENTICATED');

    // Guesses still have one budget of 5, however many codes are live.
    await start(email);
    const a = lastCode(email, 'login')!;
    await start(email);
    const b = lastCode(email, 'login')!;
    const wrong = ['000000', '111111', '222222', '333333', '444444', '555555'].filter((c) => c !== a && c !== b).slice(0, 5);
    for (const w of wrong) expect((await verify(email, w)).statusCode).toBe(401);
    expect((await verify(email, b)).json().error.code).toBe('UNAUTHENTICATED');
  });
});

describe('Code lockout', () => {
  it('stops every code for an email after 20 wrong guesses in a day, alerts once, and lifts after a day', async () => {
    const email = await passwordAccount();
    const before = alerts.length;
    const guessWrong = async (n: number) => {
      const code = lastCode(email, 'login')!;
      for (let i = 0; i < n; i++) expect((await verify(email, wrongCode(code))).statusCode).toBe(401);
    };
    // 19 wrong guesses across four codes.
    for (const n of [5, 5, 5, 4]) {
      await start(email);
      await guessWrong(n);
    }
    // A reset code issued before the lockout...
    await app.inject({ method: 'POST', url: '/auth/password/reset/start', payload: { email }, headers: { 'x-test-ip': ip() } });
    await expect.poll(() => lastCode(email, 'reset')).toBeDefined();
    const resetCode = lastCode(email, 'reset')!;
    expect(resetCode).toMatch(/^\d{8}$/);
    // ...and the 20th wrong guess.
    await guessWrong(1);
    expect(alerts.slice(before)).toEqual([expect.objectContaining({ severity: 'warning', code: 'AUTH_CODES_LOCKED', data: { email, purpose: 'login' } })]);

    // Now even the right reset code is refused, the same way as a wrong one.
    const reset = await app.inject({
      method: 'POST',
      url: '/auth/password/reset/finish',
      payload: { email, code: resetCode, newPassword: 'a takeover password' },
      headers: { 'x-test-ip': ip() },
    });
    expect(reset.statusCode).toBe(401);
    expect(reset.json().error).toMatchObject({ code: 'UNAUTHENTICATED', message: 'That code is invalid or expired' });

    // Past the 15-minute code budget: asking again answers the same, but the email says codes are paused.
    clock.now = new Date(START.getTime() + 16 * 60_000);
    const sentBefore = mail.length;
    expect((await start(email)).body).toBe('{"ok":true}');
    expect((await app.inject({ method: 'POST', url: '/auth/password/reset/start', payload: { email }, headers: { 'x-test-ip': ip() } })).body).toBe(
      '{"ok":true}',
    );
    // (Forgot password's email goes after its answer.)
    await expect.poll(() => mail.slice(sentBefore).map((m) => m.kind)).toEqual(['codes_paused', 'codes_paused']);
    expect(alerts.length - before).toBe(1);

    // A day later the old guesses have aged out.
    clock.now = new Date(START.getTime() + 24 * 60 * 60_000 + 60_000);
    await signIn(email);
  });
});

describe('Moving the shipping address', () => {
  const put = (token: string, line1: string, city = 'Chapel Hill') =>
    app.inject({
      method: 'PUT',
      url: '/me/address',
      headers: { authorization: `Bearer ${token}`, ...REGION },
      payload: { line1, city, region: 'NC', postalCode: '27514', recipientName: 'Jordan Lee' },
    });

  it('sets the first address on any session, but a new place needs a recent sign-in and emails the account', async () => {
    const email = await passwordAccount();
    const token = await signIn(email);
    const stale = new Date(START.getTime() + REAUTH_WINDOW_MS + 60_000);
    clock.now = stale;

    // First address and re-saving the same one: no sign-in needed, no email.
    expect((await put(token, '1 Franklin St')).statusCode).toBe(200);
    expect((await put(token, ' 1 franklin st ')).statusCode).toBe(200);
    expect(mail.filter((m) => m.to === email && m.kind === 'address_changed')).toHaveLength(0);

    const moved = await put(token, '9 Main St', 'Durham');
    expect(moved.statusCode).toBe(403);
    expect(moved.json().error).toMatchObject({ code: 'REAUTH_REQUIRED', message: 'For your security, sign in again, then change your address.' });
    const me = await app.inject({ method: 'GET', url: '/me', headers: { authorization: `Bearer ${token}`, ...REGION } });
    expect(me.json().user.address.line1).toBe('1 franklin st'); // as last saved

    const fresh = await signIn(email);
    expect((await put(fresh, '9 Main St', 'Durham')).statusCode).toBe(200);
    const notice = mail.filter((m) => m.to === email && m.kind === 'address_changed');
    expect(notice).toEqual([expect.objectContaining({ notice: { kind: 'address_changed', address: '9 Main St, Durham, NC 27514' } })]);
  });

  it("an address-change email that doesn't send: the change stands, and ops hear", async () => {
    const email = await passwordAccount();
    const token = await signIn(email);
    expect((await put(token, '1 Franklin St')).statusCode).toBe(200);
    const before = alerts.length;
    noticesFail = true;
    try {
      expect((await put(token, '9 Main St', 'Durham')).statusCode).toBe(200);
    } finally {
      noticesFail = false;
    }
    expect(alerts.slice(before)).toEqual([
      expect.objectContaining({ severity: 'warning', code: 'SECURITY_NOTICE_NOT_SENT', data: expect.objectContaining({ kind: 'address_changed' }) }),
    ]);
  });

  it('says before the bank form whether saving a bank will need a fresh sign-in, with time to type', async () => {
    const email = await passwordAccount();
    const token = await signIn(email);
    const ask = async () =>
      (await app.inject({ method: 'GET', url: '/me/payout-account', headers: { authorization: `Bearer ${token}`, ...REGION } })).json().signInFirst;
    expect(await ask()).toBe(false);
    // Under three minutes left of the window: too little to type a bank in, so ask now.
    clock.now = new Date(START.getTime() + REAUTH_WINDOW_MS - 2 * 60_000);
    expect(await ask()).toBe(true);
    clock.now = new Date(START.getTime() + REAUTH_WINDOW_MS + 60_000);
    expect(await ask()).toBe(true);
  });
});

describe('Rate limit keys', () => {
  it('cuts IPv6 to its /64 and leaves IPv4 alone', () => {
    expect(rateLimitIp('203.0.113.7')).toBe('203.0.113.7');
    expect(rateLimitIp('2001:db8:1:2:3:4:5:6')).toBe('2001:db8:1:2::/64');
    expect(rateLimitIp('2001:DB8:1:2::ffff')).toBe('2001:db8:1:2::/64');
    expect(rateLimitIp('2001:db8::1')).toBe('2001:db8:0:0::/64');
    expect(rateLimitIp('[2001:db8:1:2::1]')).toBe('2001:db8:1:2::/64');
    expect(rateLimitIp('fe80::1%eth0')).toBe('fe80:0:0:0::/64');
    expect(rateLimitIp('::ffff:203.0.113.7')).toBe('203.0.113.7');
    expect(rateLimitIp('::1')).toBe('0:0:0:0::/64');
  });

  it('gives one IPv6 /64 one budget', async () => {
    const limited = await buildApp({
      ctx,
      geo: headerGeoProvider,
      payments: fakePayments,
      email: { name: 'test', async sendLoginCode() {} },
      identity: ids.verifier,
      sessionSecret: 'x'.repeat(48),
      exposeDevCodes: false,
      clientIp: testIp,
      emailAuthPerIp: 3,
      logger: false,
    });
    try {
      const reset = (from: string) =>
        limited.inject({ method: 'POST', url: '/auth/password/reset/start', payload: { email: `${randomUUID()}@test.local` }, headers: { 'x-test-ip': from } });
      // A new address in the same /64 for every request.
      expect((await reset('2001:db8:aa:bb::1')).statusCode).toBe(200);
      expect((await reset('2001:db8:aa:bb::2')).statusCode).toBe(200);
      expect((await reset('2001:db8:aa:bb::abcd:1')).statusCode).toBe(200);
      expect((await reset('2001:db8:aa:bb:ffff:ffff:ffff:ffff')).statusCode).toBe(429);
      // A different /64 has its own.
      expect((await reset('2001:db8:aa:bc::1')).statusCode).toBe(200);
    } finally {
      await limited.close();
    }
  });

  it('caps password checks for one email across any number of IPs', async () => {
    const email = `${randomUUID()}@test.local`;
    for (let i = 0; i < 20; i++) await start(email, PASSWORD, `203.0.113.${i + 1}`);
    // The per-email code budget has reset by now, but the password-check cap hasn't.
    clock.now = new Date(START.getTime() + 16 * 60_000);
    const capped = await start(email, PASSWORD, '203.0.113.200');
    expect(capped.statusCode).toBe(429);
    expect(capped.json().error.code).toBe('RATE_LIMITED');
    expect((await start(`${randomUUID()}@test.local`, PASSWORD, '203.0.113.200')).statusCode).toBe(200);
  });
});
