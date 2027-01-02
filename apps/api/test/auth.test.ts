/**
 * Sign-in hardening: /auth/email/start answers the same for every email, the password is judged
 * only after the code proves the inbox, codes lock after 20 wrong guesses a day, reset codes are
 * 8 digits, moving the shipping address needs a recent sign-in, and rate limits count IPv6 by /64.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { exportJWK, generateKeyPair, jwtVerify, SignJWT } from 'jose';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { and, eq } from 'drizzle-orm';
import { schema } from '@rip/db';
import { createTestDb, truncateAll } from '@rip/db/testing';
import { ensureSystemAccounts, type Alert, type CoreContext } from '@rip/core';
import { hash as hashPassword, verify as verifyPassword } from '@node-rs/argon2';
import { buildApp } from '../src/app';
import { devCodes, type Env } from '../src/env';
import { makeOps } from '../src/ops/commands';
import { headerGeoProvider, fakePayments, resendEmailSender, type AccountNotice } from '../src/providers';
import { rateLimitIp } from '../deploy/src/network';
import { publishedKeys } from '../src/identity';
import { buildRegistry } from '../src/registry';
import { REAUTH_WINDOW_MS } from '../src/routes';
import { OPEN_CODE_FAILURES_PER_DAY } from '../src/auth';
import { testIdentity } from './identity-keys';
import { fakeResend } from './resend-fake';

const handle = createTestDb();
const START = new Date('2026-11-06T15:00:00.000Z');
const clock = { now: START };
const alerts: Alert[] = [];
let noticesFail = false;
let codesFail = false;
const emailUnavailable = () => Object.assign(new Error('Resend is not answering'), { code: 'EMAIL_UNAVAILABLE' });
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
        if (codesFail) throw emailUnavailable();
        mail.push({ to, kind: 'login', code });
      },
      async sendPasswordResetCode(to, code) {
        if (codesFail) throw emailUnavailable();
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

let ipsGiven = 0;
/** A new network every time. Drawn at random from 250, a long test could give one email more than its ten starts from one of them. */
const ip = () => {
  const n = ipsGiven++;
  return `198.18.${Math.floor(n / 250) % 256}.${(n % 250) + 1}`;
};
/** Each start a second after the last, so "the newest code" is well defined under the frozen clock. */
const start = (email: string, password = PASSWORD, from = ip()) => {
  clock.now = new Date(clock.now.getTime() + 1000);
  return app.inject({ method: 'POST', url: '/auth/email/start', payload: { email, password }, headers: { ...REGION, 'x-test-ip': from } });
};
/** `password`: what the person entering the code typed. Left out, it is an app from before verify took one. */
const verify = (email: string, code: string, password?: string) =>
  app.inject({ method: 'POST', url: '/auth/email/verify', payload: { email, code, password }, headers: { ...REGION, 'x-test-ip': ip() } });
const wrongCode = (code: string, digits = 6) => String((Number(code) + 1) % 10 ** digits).padStart(digits, '0');

/** An email account with PASSWORD, made directly in the database. */
async function passwordAccount(): Promise<string> {
  const email = `${randomUUID()}@test.local`;
  await handle.db.insert(schema.users).values({ email, passwordHash: await hashPassword(PASSWORD) });
  return email;
}

/** An account made with Apple: it has no password. */
async function appleAccount(sub = `apple-${randomUUID()}`): Promise<string> {
  const email = `${randomUUID()}@test.local`;
  const apple = await app.inject({ method: 'POST', url: '/auth/apple', headers: REGION, payload: await ids.apple({ sub, email, email_verified: 'true' }) });
  expect(apple.statusCode).toBe(200);
  return email;
}

/** Forgot password, start to finish: sets `newPassword` and signs in. */
async function resetPassword(email: string, newPassword: string): Promise<void> {
  const before = mail.filter((m) => m.to === email && m.kind === 'reset').length;
  expect((await app.inject({ method: 'POST', url: '/auth/password/reset/start', payload: { email }, headers: { ...REGION, 'x-test-ip': ip() } })).statusCode).toBe(200);
  await expect.poll(() => mail.filter((m) => m.to === email && m.kind === 'reset').length).toBe(before + 1);
  const res = await app.inject({
    method: 'POST',
    url: '/auth/password/reset/finish',
    payload: { email, code: lastCode(email, 'reset')!, newPassword },
    headers: { ...REGION, 'x-test-ip': ip() },
  });
  expect(res.statusCode, res.body).toBe(200);
}

async function signIn(email: string, password = PASSWORD): Promise<string> {
  expect((await start(email, password)).statusCode).toBe(200);
  const res = await verify(email, lastCode(email, 'login')!, password);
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
    // A sixth is answered like the rest and sends nothing.
    const sent = mail.length;
    const sixth = await start(email, 'wrong guess number 6');
    expect([sixth.statusCode, sixth.json()]).toEqual([200, { ok: true }]);
    expect(mail.length).toBe(sent);
    // The way out is still open.
    const reset = await app.inject({ method: 'POST', url: '/auth/password/reset/start', payload: { email }, headers: { ...REGION, 'x-test-ip': ip() } });
    expect(reset.statusCode).toBe(200);
    await expect.poll(() => lastCode(email, 'reset')).toMatch(/^\d{8}$/);
  });
});

describe('A taken-over account, by the steps in docs/support.md', () => {
  const run = async (command: string, ...args: string[]) => {
    const lines: string[] = [];
    await makeOps({ NODE_ENV: 'test' } as Env, ctx, { out: (...p) => void lines.push(p.join(' ')), err: () => {} }, 'boss@test.local')[command]!(args);
    return lines.join('\n');
  };
  const me = async (token: string) => (await app.inject({ method: 'GET', url: '/me', headers: { ...REGION, authorization: `Bearer ${token}` } })).json().user ?? null;
  const askReset = (email: string) => app.inject({ method: 'POST', url: '/auth/password/reset/start', payload: { email }, headers: { ...REGION, 'x-test-ip': ip() } });
  beforeAll(async () => void (await handle.db.insert(schema.users).values({ email: 'boss@test.local', role: 'admin' }).onConflictDoNothing()));

  it('block ends every session; unblock lets the owner reset the password while the hold stays', async () => {
    const email = await passwordAccount();
    const thief = await signIn(email);
    // A hold alone leaves the thief signed in.
    await run('user:hold', email, 'refund under review');
    expect(await me(thief)).not.toBeNull();

    await run('user:block', email, 'taken over');
    expect(await me(thief)).toBeNull();
    // Blocked, the owner can't reset either: no code is sent.
    const sent = mail.length;
    await askReset(email);
    await new Promise((done) => setTimeout(done, 100));
    expect(mail.length).toBe(sent);
    expect(await run('user:identity', email)).toMatch(/Blocked since[^]*Payments hold, 2 reason\(s\), code [0-9a-f]{8}:[^]*refund under review[^]*blocked: taken over/);

    // Unblocked: the old session stays dead, and the payments hold stays.
    await run('user:unblock', email);
    expect(await me(thief)).toBeNull();
    expect(await run('user:identity', email)).toMatch(/Not blocked\nPayments hold, 2 reason/);
    await askReset(email);
    await expect.poll(() => lastCode(email, 'reset')).toMatch(/^\d{8}$/);
    const reset = await app.inject({ method: 'POST', url: '/auth/password/reset/finish', payload: { email, code: lastCode(email, 'reset')!, newPassword: 'a brand new password' }, headers: { 'x-test-ip': ip() } });
    expect(reset.statusCode, reset.body).toBe(200);
    expect(await me(reset.json().token)).not.toBeNull();

    // Releasing needs the code of the hold that was checked.
    const codeOf = async () => /code ([0-9a-f]{8}):/.exec(await run('user:identity', email))![1]!;
    const checked = await codeOf();
    await expect(run('user:release', email)).rejects.toThrow(new RegExp(`refund under review[^]*blocked: taken over[^]*${checked}`));
    expect(await codeOf()).toBe(checked);
    // B releases those two; two new ones arrive; A's old command must not clear them.
    expect(await run('user:release', email, checked)).toContain('Released');
    expect(await run('user:identity', email)).toMatch(/Not blocked\nNo payments hold/);
    await run('user:hold', email, 'new one');
    await run('user:hold', email, 'new two');
    await expect(run('user:release', email, checked)).rejects.toThrow(/is for another hold[^]*new one[^]*new two/);
    expect(await run('user:identity', email)).toMatch(/2 reason\(s\)[^]*new one[^]*new two/);
    // Nor a reason that came after the check.
    const two = await codeOf();
    await run('user:hold', email, 'new three');
    await expect(run('user:release', email, two)).rejects.toThrow('new three');
    expect(await run('user:release', email, await codeOf())).toContain('Released');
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

describe('Wrong codes', () => {
  it('never lock an email: past 20 in a day the team is told once, and its own codes still work', async () => {
    const email = await passwordAccount();
    const before = alerts.length;
    const resetStart = () => app.inject({ method: 'POST', url: '/auth/password/reset/start', payload: { email }, headers: { 'x-test-ip': ip() } });
    const resetCodes = () => mail.filter((m) => m.to === email && m.kind === 'reset').length;
    // A stranger spends every try of five codes: 25 wrong guesses.
    for (let i = 0; i < 5; i++) {
      await start(email);
      const code = lastCode(email, 'login')!;
      for (let n = 0; n < 5; n++) expect((await verify(email, wrongCode(code))).statusCode).toBe(401);
      // Five tries a code: the right one is refused once they're spent.
      expect((await verify(email, code)).statusCode).toBe(401);
    }
    expect(alerts.slice(before)).toEqual([expect.objectContaining({ severity: 'warning', code: 'AUTH_CODE_GUESSING', data: { userId: expect.any(String), purpose: 'login' } })]);

    // The player can reset their password at once...
    const resets = resetCodes();
    expect((await resetStart()).statusCode).toBe(200);
    await expect.poll(resetCodes).toBe(resets + 1);
    const reset = await app.inject({
      method: 'POST',
      url: '/auth/password/reset/finish',
      payload: { email, code: lastCode(email, 'reset')!, newPassword: PASSWORD },
      headers: { 'x-test-ip': ip() },
    });
    expect(reset.statusCode, reset.body).toBe(200);
    // ...and sign in with a code once the 15-minute budget of five is over, not a day later.
    clock.now = new Date(START.getTime() + 16 * 60_000);
    await signIn(email);
    expect(alerts.length - before).toBe(1);
  });
});

describe('A day of guessing at an account without a password', () => {
  const MALLORY = 'mallory chose this password';
  const OWN = 'the owner chose this one';
  const at = (ms: number) => new Date(START.getTime() + ms);
  /** Every try the server spent on this email's sign-in codes: each is a guess it compared. */
  const triesSpent = async (email: string) =>
    (await handle.runtime.sql`SELECT coalesce(sum(attempts), 0)::int AS n FROM email_login_codes WHERE email = ${email} AND purpose = 'login'`)[0]!.n as number;
  const sessions = async (email: string) =>
    (await handle.runtime.sql`SELECT count(*)::int AS n FROM sessions s JOIN users u ON u.id = s.user_id WHERE u.email = ${email}`)[0]!.n as number;
  const savedHash = async (email: string) =>
    (await handle.db.select({ passwordHash: schema.users.passwordHash }).from(schema.users).where(eq(schema.users.email, email)))[0]?.passwordHash ?? null;
  const sentTo = (email: string, kind: 'login' | 'codes_paused') => mail.filter((m) => m.to === email && m.kind === kind).length;
  beforeEach(() => {
    signup.inviteOnly = false;
  });
  afterEach(() => {
    signup.inviteOnly = true;
  });

  it(`a start and wrong-code loop all day from many IPs never gets in or saves a password, and the owner still signs in`, async () => {
    const sub = `apple-${randomUUID()}`;
    const email = await appleAccount(sub);
    const ownSessions = await sessions(email);

    // The first minutes: three codes, ten wrong guesses. The third code still has tries left, and
    // even typed right (a lucky guess) it is refused now.
    await start(email, MALLORY);
    for (let n = 0; n < 5; n++) expect((await verify(email, wrongCode(lastCode(email, 'login')!), MALLORY)).statusCode).toBe(401);
    await start(email, MALLORY);
    for (let n = 0; n < 4; n++) expect((await verify(email, wrongCode(lastCode(email, 'login')!), MALLORY)).statusCode).toBe(401);
    await start(email, MALLORY);
    const lucky = lastCode(email, 'login')!;
    expect((await verify(email, wrongCode(lucky), MALLORY)).statusCode).toBe(401);
    expect(await triesSpent(email)).toBe(OPEN_CODE_FAILURES_PER_DAY);
    // Answered like any wrong code.
    const refused = await verify(email, lucky, MALLORY);
    expect([refused.statusCode, refused.json()]).toEqual([401, (await verify(email, wrongCode(lucky), MALLORY)).json()]);

    // Then all day: every 15 minutes, as many starts as answer, five wrong guesses after each.
    for (let t = 15 * 60_000; t < 24 * 60 * 60_000 - 15 * 60_000; t += 15 * 60_000) {
      clock.now = at(t);
      for (let s = 0; s < 10; s++) {
        expect((await start(email, MALLORY)).json()).toEqual({ ok: true });
        for (let n = 0; n < 5; n++) expect((await verify(email, wrongCode(lastCode(email, 'login')!), MALLORY)).statusCode).toBe(401);
      }
    }
    // A day's guessing was compared ten times, and got nothing: no session, no password.
    expect(await triesSpent(email)).toBe(OPEN_CODE_FAILURES_PER_DAY);
    expect(await sessions(email)).toBe(ownSessions);
    expect(await savedHash(email)).toBeNull();
    // After the first three, the inbox heard why there are no codes, not a code a minute.
    expect(sentTo(email, 'login')).toBe(3);
    expect(sentTo(email, 'codes_paused')).toBeGreaterThan(0);

    // The owner: Apple signs in as ever.
    const apple = await app.inject({ method: 'POST', url: '/auth/apple', headers: REGION, payload: await ids.apple({ sub, email, email_verified: 'true' }) });
    expect(apple.statusCode).toBe(200);
    expect(apple.json().user.email).toBe(email);
    // And Forgot password, whose codes are 8 digits and the owner's inbox's alone, adds a password
    // that signs in with an email code at once.
    await resetPassword(email, OWN);
    await signIn(email, OWN);
    // Mallory's password never became the account's.
    expect((await start(email, MALLORY)).statusCode).toBe(200);
    expect((await verify(email, lastCode(email, 'login')!, MALLORY)).json().error.code).toBe('WRONG_PASSWORD');
  }, 300_000);

  it("past the bound the owner's start emails why instead of a code, and a day later codes sign in again", async () => {
    const email = await appleAccount();
    for (let c = 0; c < 2; c++) {
      await start(email, MALLORY);
      for (let n = 0; n < 5; n++) await verify(email, wrongCode(lastCode(email, 'login')!), MALLORY);
    }
    expect((await start(email, OWN)).json()).toEqual({ ok: true });
    expect(sentTo(email, 'login')).toBe(2);
    await expect.poll(() => sentTo(email, 'codes_paused')).toBe(1);

    // A stranger keeps asking as the day ends: five more "paused" emails in the last 15 minutes...
    clock.now = at(24 * 60 * 60_000 - 5 * 60_000);
    for (let s = 0; s < 5; s++) expect((await start(email, MALLORY)).statusCode).toBe(200);
    await expect.poll(() => sentTo(email, 'codes_paused')).toBe(6);
    // ...and they don't hold back the owner's code once the day's guesses have aged out.
    clock.now = at(24 * 60 * 60_000 + 60_000);
    expect((await start(email, OWN)).statusCode).toBe(200);
    expect(sentTo(email, 'login')).toBe(3);
    expect((await verify(email, lastCode(email, 'login')!, OWN)).statusCode).toBe(200);
    expect(await savedHash(email)).toBeNull();
  });

  it('wrong Forgot password codes are not sign-in guesses: they never pause sign-in codes', async () => {
    const email = await appleAccount();
    const resetStart = () => app.inject({ method: 'POST', url: '/auth/password/reset/start', payload: { email }, headers: { ...REGION, 'x-test-ip': ip() } });
    const resets = () => mail.filter((m) => m.to === email && m.kind === 'reset').length;
    for (let c = 0; c < 2; c++) {
      clock.now = new Date(clock.now.getTime() + 1000);
      expect((await resetStart()).statusCode).toBe(200);
      await expect.poll(resets).toBe(c + 1);
      const code = lastCode(email, 'reset')!;
      for (let n = 0; n < 5; n++) {
        const res = await app.inject({ method: 'POST', url: '/auth/password/reset/finish', payload: { email, code: wrongCode(code, 8), newPassword: OWN }, headers: { ...REGION, 'x-test-ip': ip() } });
        expect(res.statusCode).toBe(401);
      }
    }
    expect((await start(email, OWN)).statusCode).toBe(200);
    expect((await verify(email, lastCode(email, 'login')!, OWN)).statusCode).toBe(200);
  });

  it('an account with a password is never paused: its owner signs in through the same day of guessing', async () => {
    const email = await passwordAccount();
    for (let c = 0; c < 4; c++) {
      await start(email, MALLORY);
      for (let n = 0; n < 5; n++) await verify(email, wrongCode(lastCode(email, 'login')!), MALLORY);
    }
    clock.now = at(16 * 60_000);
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

  it('the first address and a new place both need a recent sign-in and email the account', async () => {
    const email = await passwordAccount();
    const token = await signIn(email);
    const sent = () => mail.filter((m) => m.to === email && m.kind === 'address_changed');
    const stale = () => {
      clock.now = new Date(clock.now.getTime() + REAUTH_WINDOW_MS + 60_000);
    };
    stale();

    // First address on an old session: refused, nothing saved, so a shipment can't pick it up.
    const first = await put(token, '1 Franklin St');
    expect(first.statusCode).toBe(403);
    expect(first.json().error).toMatchObject({ code: 'REAUTH_REQUIRED', message: 'For your security, sign in again, then save your address.' });
    const none = await app.inject({ method: 'GET', url: '/me', headers: { authorization: `Bearer ${token}`, ...REGION } });
    expect(none.json().user.address).toBeNull();
    expect(sent()).toHaveLength(0);

    // A fresh sign-in sets it, and the account's inbox hears.
    const fresh = await signIn(email);
    expect((await put(fresh, '1 Franklin St')).statusCode).toBe(200);
    expect(sent()).toEqual([expect.objectContaining({ notice: { kind: 'address_changed', address: '1 Franklin St, Chapel Hill, NC 27514' } })]);

    // Re-saving the same place on an old session: no sign-in needed, no email.
    stale();
    expect((await put(fresh, ' 1 franklin st ')).statusCode).toBe(200);
    expect(sent()).toHaveLength(1);

    const moved = await put(fresh, '9 Main St', 'Durham');
    expect(moved.statusCode).toBe(403);
    expect(moved.json().error).toMatchObject({ code: 'REAUTH_REQUIRED', message: 'For your security, sign in again, then change your address.' });
    const me = await app.inject({ method: 'GET', url: '/me', headers: { authorization: `Bearer ${fresh}`, ...REGION } });
    expect(me.json().user.address.line1).toBe('1 franklin st'); // as last saved

    const again = await signIn(email);
    expect((await put(again, '9 Main St', 'Durham')).statusCode).toBe(200);
    expect(sent()).toHaveLength(2);
    expect(sent()[1]).toEqual(expect.objectContaining({ notice: { kind: 'address_changed', address: '9 Main St, Durham, NC 27514' } }));
  });

  it('two changes in the same minute: Resend takes both emails, each with its own address', async () => {
    const email = await passwordAccount();
    const token = await signIn(email);
    expect((await put(token, '1 Franklin St')).statusCode).toBe(200);
    const resend = fakeResend();
    const real = await buildApp({
      ctx,
      geo: headerGeoProvider,
      payments: fakePayments,
      email: resendEmailSender('re_key', 'x@y.z', resend.fetch, 0),
      identity: ids.verifier,
      sessionSecret: 'x'.repeat(48),
      exposeDevCodes: false,
      logger: false,
    });
    const before = alerts.length;
    // The key's minute is the machine's clock: hold it, so both are in one minute.
    const minute = vi.spyOn(Date, 'now').mockReturnValue(Date.now());
    try {
      for (const line1 of ['9 Main St', '10 Main St']) {
        const res = await real.inject({
          method: 'PUT',
          url: '/me/address',
          headers: { authorization: `Bearer ${token}`, ...REGION },
          payload: { line1, city: 'Durham', region: 'NC', postalCode: '27514', recipientName: 'Jordan Lee' },
        });
        expect(res.statusCode, res.body).toBe(200);
      }
    } finally {
      minute.mockRestore();
      await real.close();
    }
    expect(resend.requests.map((r) => r.status)).toEqual([200, 200]);
    expect(resend.sent.map((m) => [m.to, /^\d+ Main St.*$/m.exec(m.text)?.[0]])).toEqual([
      [[email], '9 Main St, Durham, NC 27514'],
      [[email], '10 Main St, Durham, NC 27514'],
    ]);
    expect(alerts.slice(before)).toEqual([]);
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

  it('caps password checks per IP and email, and never on the email alone', async () => {
    const email = await passwordAccount();
    // Argon2 runs at most ten times per IP for one email...
    for (let i = 0; i < 10; i++) expect((await start(email, `not the password ${i}`, '203.0.113.201')).statusCode).toBe(200);
    const capped = await start(email, PASSWORD, '203.0.113.201');
    expect(capped.statusCode).toBe(429);
    expect(capped.json().error.code).toBe('RATE_LIMITED');
    // ...and however many IPs try an email, its owner is not refused from theirs.
    for (let i = 0; i < 20; i++) expect((await start(email, `not the password ${i}`, `203.0.113.${i + 1}`)).statusCode).toBe(200);
    await signIn(email);
  });
});

describe("A stranger can't use up an email's codes", () => {
  const sentTo = (email: string, kind: 'login' | 'reset') => mail.filter((m) => m.to === email && m.kind === kind).length;
  const codeRows = (email: string, purpose: 'login' | 'password_reset') =>
    handle.db
      .select()
      .from(schema.emailLoginCodes)
      .where(and(eq(schema.emailLoginCodes.email, email), eq(schema.emailLoginCodes.purpose, purpose)));
  const resetStart = (email: string) => {
    clock.now = new Date(clock.now.getTime() + 1000);
    return app.inject({ method: 'POST', url: '/auth/password/reset/start', payload: { email }, headers: { ...REGION, 'x-test-ip': ip() } });
  };
  const resetFinish = (email: string, code: string) =>
    app.inject({ method: 'POST', url: '/auth/password/reset/finish', payload: { email, code, newPassword: PASSWORD }, headers: { ...REGION, 'x-test-ip': ip() } });

  it('thirty wrong-password starts send five emails, and the owner still signs in', async () => {
    const email = await passwordAccount();
    for (let i = 0; i < 30; i++) {
      const res = await start(email, `a stranger's guess ${i}`);
      expect([res.statusCode, res.json()]).toEqual([200, { ok: true }]);
    }
    expect(sentTo(email, 'login')).toBe(5);
    expect(await codeRows(email, 'login')).toHaveLength(5);
    await signIn(email);
    expect(sentTo(email, 'login')).toBe(6);
  });

  it("the owner's code survives a stranger's five, and a wrong-password code uses up only its own kind", async () => {
    const email = await passwordAccount();
    expect((await start(email)).statusCode).toBe(200);
    const mine = lastCode(email, 'login')!;
    for (let i = 0; i < 5; i++) await start(email, `a stranger's guess ${i}`);
    // The owner mistypes once too, and is told so by that code.
    expect((await verify(email, lastCode(email, 'login')!)).json().error.code).toBe('WRONG_PASSWORD');
    const res = await verify(email, mine);
    expect(res.statusCode, res.body).toBe(200);
  });

  it('wrong guesses at every code still leave the owner a new one, up to ten emails', async () => {
    const email = await passwordAccount();
    // With a code that still works in the inbox, a sixth start sends nothing.
    for (let i = 0; i < 6; i++) expect((await start(email)).statusCode).toBe(200);
    expect(sentTo(email, 'login')).toBe(5);
    // A stranger spends its tries (the newest's tries cover the pair): now the owner gets another.
    for (let n = 0; n < 5; n++) expect((await verify(email, wrongCode(lastCode(email, 'login')!))).statusCode).toBe(401);
    await signIn(email);
    expect(sentTo(email, 'login')).toBe(6);
    // And so on, but never past ten.
    for (let i = 0; i < 8; i++) {
      expect((await start(email)).statusCode).toBe(200);
      for (let n = 0; n < 5; n++) await verify(email, wrongCode(lastCode(email, 'login')!));
    }
    expect(sentTo(email, 'login')).toBe(10);
    expect(await codeRows(email, 'login')).toHaveLength(10);
  });

  it('twenty reset asks send five emails; the one in the inbox works, and a guessed-out one is replaced', async () => {
    const email = await passwordAccount();
    for (let i = 0; i < 20; i++) {
      const res = await resetStart(email);
      expect([res.statusCode, res.json()]).toEqual([200, { ok: true }]);
    }
    await expect.poll(() => sentTo(email, 'reset')).toBe(5);
    expect(await codeRows(email, 'password_reset')).toHaveLength(5);
    // A stranger guesses the newest out; the owner asks again and gets one that works.
    const newest = lastCode(email, 'reset')!;
    for (let n = 0; n < 5; n++) expect((await resetFinish(email, wrongCode(newest, 8))).statusCode).toBe(401);
    expect((await resetFinish(email, newest)).statusCode).toBe(401);
    expect((await resetStart(email)).statusCode).toBe(200);
    await expect.poll(() => sentTo(email, 'reset')).toBe(6);
    const done = await resetFinish(email, lastCode(email, 'reset')!);
    expect(done.statusCode, done.body).toBe(200);
    // Wrong passwords at sign-in never touched the reset budget, and the other way round.
    await signIn(email);
  });

  it('past ten reset emails in the window nothing more is sent', async () => {
    const email = await passwordAccount();
    for (let i = 0; i < 14; i++) {
      expect((await resetStart(email)).statusCode).toBe(200);
      await expect.poll(async () => (await codeRows(email, 'password_reset')).length).toBe(Math.min(i + 1, 10));
      const [newest] = (await codeRows(email, 'password_reset')).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
      await handle.db.update(schema.emailLoginCodes).set({ attempts: 5 }).where(eq(schema.emailLoginCodes.id, newest!.id));
      clock.now = new Date(clock.now.getTime() + 1000);
    }
    expect(sentTo(email, 'reset')).toBe(10);
  });

  it('over budget, every start answers alike: account or not, right password or wrong, email up or down', async () => {
    const email = await passwordAccount();
    const stranger = `${randomUUID()}@test.local`;
    for (let i = 0; i < 5; i++) await start(email, `a stranger's guess ${i}`);
    for (let i = 0; i < 5; i++) await start(stranger);
    codesFail = true;
    try {
      const answers = [await start(email), await start(email, 'still not the password'), await start(stranger), await resetStart(email), await resetStart(stranger)];
      for (const res of answers) expect([res.statusCode, res.json()]).toEqual([200, { ok: true }]);
      // The owner's unsent code is taken back, so it didn't cost one of their five.
      await expect.poll(async () => (await codeRows(email, 'login')).length).toBe(5);
      await expect.poll(async () => (await codeRows(email, 'password_reset')).length).toBe(0);
    } finally {
      codesFail = false;
    }
    for (let i = 0; i < 5; i++) expect((await start(email)).statusCode).toBe(200);
    await expect.poll(() => sentTo(email, 'login')).toBe(10);
  });

  it("a code that couldn't be sent says so and gives its slot back, whatever a stranger has spent", async () => {
    // Clear of the 15 minutes an earlier test's failure keeps ops from being told again.
    clock.now = new Date(START.getTime() + 60 * 60_000);
    alerts.length = 0;
    const email = await passwordAccount();
    for (let i = 0; i < 4; i++) await start(email, `a stranger's guess ${i}`);
    codesFail = true;
    try {
      // The fifth for this email, of either kind, still waits for the email and reports it.
      const res = await start(email);
      expect([res.statusCode, res.json().error.code]).toEqual([503, 'EMAIL_UNAVAILABLE']);
      expect(alerts.map((a) => `${a.severity} ${a.code}`)).toEqual(['critical EMAIL_UNAVAILABLE']);
      expect(await codeRows(email, 'login')).toHaveLength(4);
    } finally {
      codesFail = false;
    }
    for (let i = 0; i < 5; i++) expect((await start(email)).statusCode).toBe(200);
    expect(sentTo(email, 'login')).toBe(9);
  });

  it('the team still hears of guessing when a guess counts against both kinds of code and steps over 20', async () => {
    const email = await passwordAccount();
    const before = alerts.length;
    const guess = async (times: number) => {
      for (let n = 0; n < times; n++) expect((await verify(email, wrongCode(lastCode(email, 'login')!))).statusCode).toBe(401);
    };
    await start(email);
    await guess(1); // 1
    await start(email, 'not the password');
    await guess(4); // 9
    await start(email);
    await guess(1); // 11
    await start(email, 'still not the password');
    await guess(4); // 19
    await start(email);
    await guess(1); // 21
    await guess(2);
    expect(alerts.slice(before).filter((a) => a.code === 'AUTH_CODE_GUESSING')).toHaveLength(1);
  });

  it('a burst of starts or reset asks at once still sends five', async () => {
    const email = await passwordAccount();
    const burst = await Promise.all(Array.from({ length: 12 }, () => start(email)));
    expect(burst.every((r) => r.statusCode === 200)).toBe(true);
    expect(await codeRows(email, 'login')).toHaveLength(5);
    const asks = await Promise.all(Array.from({ length: 12 }, () => resetStart(email)));
    expect(asks.every((r) => r.statusCode === 200)).toBe(true);
    expect(await codeRows(email, 'password_reset')).toHaveLength(5);
    await expect.poll(() => sentTo(email, 'reset')).toBe(5);
  });
});

describe('A first password is saved only when the person entering the code typed it, and only at sign-up', () => {
  const OWN = 'the owner chose this one';
  const THEIRS = 'the stranger chose this one';
  const sentTo = (email: string) => mail.filter((m) => m.to === email && m.kind === 'login').length;
  const savedHash = async (email: string) =>
    (await handle.db.select({ passwordHash: schema.users.passwordHash }).from(schema.users).where(eq(schema.users.email, email)))[0]?.passwordHash ?? null;
  const sessions = async (email: string) =>
    (await handle.runtime.sql`SELECT 1 FROM sessions s JOIN users u ON u.id = s.user_id WHERE u.email = ${email}`).length;
  beforeEach(() => {
    signup.inviteOnly = false;
  });
  afterEach(() => {
    signup.inviteOnly = true;
  });

  /** An email with no account yet. */
  const kinds = {
    'a new sign-up': async () => `${randomUUID()}@test.local`,
  };

  /** The owner's password, and only it, is the account's from here on. */
  const expectOwnPassword = async (email: string) => {
    expect(await verifyPassword((await savedHash(email))!, OWN)).toBe(true);
    await signIn(email, OWN);
    expect((await start(email, THEIRS)).statusCode).toBe(200);
    expect((await verify(email, lastCode(email, 'login')!, THEIRS)).json().error.code).toBe('WRONG_PASSWORD');
  };

  for (const [kind, make] of Object.entries(kinds)) {
    it(`${kind}: a stranger asked first, five times, and the owner's own ask was dropped`, async () => {
      const email = await make();
      const before = await sessions(email);
      for (let i = 0; i < 5; i++) expect((await start(email, THEIRS)).statusCode).toBe(200);
      expect(sentTo(email)).toBe(5);
      // The owner's ask answers the same, and no code is written for it.
      expect((await start(email, OWN)).json()).toEqual({ ok: true });
      expect(sentTo(email)).toBe(5);
      // The newest code in the inbox is the stranger's: it must not make their password the account's.
      const refused = await verify(email, lastCode(email, 'login')!, OWN);
      expect(refused.statusCode).toBe(401);
      expect(refused.json().error.code).toBe('WRONG_PASSWORD');
      expect(await savedHash(email)).toBeNull();
      expect(await sessions(email)).toBe(before);
      // The stranger's codes ended with it, so typing the password again is sent a code that works.
      expect((await start(email, OWN)).statusCode).toBe(200);
      expect(sentTo(email)).toBe(6);
      expect((await verify(email, lastCode(email, 'login')!, OWN)).statusCode).toBe(200);
      await expectOwnPassword(email);
    });

    it(`${kind}: a stranger asked after the owner, and the owner enters the stranger's code`, async () => {
      const email = await make();
      expect((await start(email, OWN)).statusCode).toBe(200);
      expect((await start(email, THEIRS)).statusCode).toBe(200);
      const refused = await verify(email, lastCode(email, 'login')!, OWN);
      expect(refused.json().error.code).toBe('WRONG_PASSWORD');
      expect(await savedHash(email)).toBeNull();
      expect((await start(email, OWN)).statusCode).toBe(200);
      expect((await verify(email, lastCode(email, 'login')!, OWN)).statusCode).toBe(200);
      await expectOwnPassword(email);
    });

    it(`${kind}: a stranger asked after the owner, and the owner enters their own code`, async () => {
      const email = await make();
      expect((await start(email, OWN)).statusCode).toBe(200);
      const own = lastCode(email, 'login')!;
      expect((await start(email, THEIRS)).statusCode).toBe(200);
      expect((await verify(email, own, OWN)).statusCode).toBe(200);
      await expectOwnPassword(email);
    });

    it(`${kind}: an app that sends no password with the code is signed in, and no password is saved`, async () => {
      const email = await make();
      expect((await start(email, THEIRS)).statusCode).toBe(200);
      expect((await start(email, OWN)).statusCode).toBe(200);
      // Either code: the app can't say which password its person typed.
      const res = await verify(email, lastCode(email, 'login')!);
      expect(res.statusCode).toBe(200);
      expect(res.json().user.email).toBe(email);
      expect(await savedHash(email)).toBeNull();
      // The account exists now: a code never saves a password for it, even from an app that sends one.
      expect((await start(email, OWN)).statusCode).toBe(200);
      expect((await verify(email, lastCode(email, 'login')!, OWN)).statusCode).toBe(200);
      expect(await savedHash(email)).toBeNull();
      await resetPassword(email, OWN);
      await expectOwnPassword(email);
    });
  }

  it("an Apple account: a code signs in, whoever asked for it, and never saves the password typed", async () => {
    const email = await appleAccount();
    // A stranger asks with their password and enters the code with it: the code proves the inbox, not the password.
    expect((await start(email, THEIRS)).statusCode).toBe(200);
    expect((await verify(email, lastCode(email, 'login')!, THEIRS)).statusCode).toBe(200);
    expect(await savedHash(email)).toBeNull();
    // The owner's own password isn't saved by a code either.
    expect((await start(email, OWN)).statusCode).toBe(200);
    expect((await verify(email, lastCode(email, 'login')!, OWN)).statusCode).toBe(200);
    expect(await savedHash(email)).toBeNull();
    // Forgot password is how it gets one.
    await resetPassword(email, OWN);
    await expectOwnPassword(email);
  });

  it('an account that has a password signs in with or without it sent again', async () => {
    const email = await passwordAccount();
    expect((await start(email)).statusCode).toBe(200);
    expect((await verify(email, lastCode(email, 'login')!)).statusCode).toBe(200);
    expect((await start(email)).statusCode).toBe(200);
    // What is sent with the code is not a second password check: the code was asked for with the right one.
    expect((await verify(email, lastCode(email, 'login')!, 'anything else at all')).statusCode).toBe(200);
  });
});

describe('A password reset ends every earlier sign-in', () => {
  const NEW_PASSWORD = 'a brand new passphrase';
  const me = (token: string) => app.inject({ method: 'GET', url: '/me', headers: { authorization: `Bearer ${token}`, ...REGION } });
  const resetCode = async (email: string) => {
    const sent = () => mail.filter((m) => m.to === email && m.kind === 'reset').length;
    const before = sent();
    const res = await app.inject({ method: 'POST', url: '/auth/password/reset/start', payload: { email }, headers: { ...REGION, 'x-test-ip': ip() } });
    expect(res.statusCode).toBe(200);
    await expect.poll(sent).toBe(before + 1);
    return lastCode(email, 'reset')!;
  };
  const finishReset = (email: string, code: string, newPassword = NEW_PASSWORD) =>
    app.inject({ method: 'POST', url: '/auth/password/reset/finish', payload: { email, code, newPassword }, headers: { ...REGION, 'x-test-ip': ip() } });
  /** Transactions waiting on a row lock right now. */
  const waiting = async () => {
    const [row] = await handle.runtime.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`;
    return row!.n;
  };

  it('a sign-in code issued with the old password stops working, old sessions end, and the new password signs in', async () => {
    const email = await passwordAccount();
    const session = await signIn(email);
    // The old password was right, and its code is still waiting in the inbox.
    await start(email);
    const oldCode = lastCode(email, 'login')!;

    const reset = await finishReset(email, await resetCode(email));
    expect(reset.statusCode, reset.body).toBe(200);

    const late = await verify(email, oldCode);
    expect(late.statusCode).toBe(401);
    expect(late.json().error).toMatchObject({ code: 'UNAUTHENTICATED', message: 'That code is invalid or expired' });
    expect(late.json().token).toBeUndefined();
    expect((await me(session)).statusCode).toBe(401);
    expect((await me(reset.json().token)).statusCode).toBe(200);

    // The old password is now a wrong password; the new one signs in.
    await start(email);
    expect((await verify(email, lastCode(email, 'login')!)).json().error.code).toBe('WRONG_PASSWORD');
    expect((await me(await signIn(email, NEW_PASSWORD))).statusCode).toBe(200);
  });

  it('a sign-in caught halfway when the reset lands leaves no session of its own', async () => {
    const email = await passwordAccount();
    await start(email);
    const oldCode = lastCode(email, 'login')!;
    const code = await resetCode(email);

    // Hold the sign-in code's row, so the sign-in stops in the middle of its transaction.
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    let locked!: () => void;
    const isLocked = new Promise<void>((r) => (locked = r));
    const holder = handle.runtime.sql.begin(async (sql) => {
      await sql`SELECT id FROM email_login_codes WHERE email = ${email} AND purpose = 'login' FOR UPDATE`;
      locked();
      await held;
    });
    await isLocked;
    let login: Awaited<ReturnType<typeof verify>>;
    let reset: Awaited<ReturnType<typeof finishReset>>;
    try {
      const loginDone = verify(email, oldCode);
      await expect.poll(waiting).toBe(1);
      // The reset runs while the sign-in is stuck: it either finishes or queues behind it.
      let resetSettled = false;
      const resetDone = finishReset(email, code).finally(() => (resetSettled = true));
      await expect.poll(async () => resetSettled || (await waiting()) === 2, { timeout: 10_000 }).toBe(true);
      release();
      [login, reset] = await Promise.all([loginDone, resetDone]);
    } finally {
      release();
      await holder;
    }

    expect(reset.statusCode, reset.body).toBe(200);
    expect((await me(reset.json().token)).statusCode).toBe(200);
    // Whichever way it went, the old-password sign-in holds no working session.
    if (login.statusCode === 200) expect((await me(login.json().token)).statusCode).toBe(401);
    else expect(login.json().error.code).toBe('UNAUTHENTICATED');
    const live = await handle.runtime.sql`SELECT s.id FROM sessions s JOIN users u ON u.id = s.user_id WHERE u.email = ${email} AND s.revoked_at IS NULL`;
    expect(live).toHaveLength(1);
  });

  it('a reset and an old-password sign-in at the same moment leave only the reset signed in', async () => {
    await Promise.all(
      Array.from({ length: 12 }, async () => {
        const email = await passwordAccount();
        expect((await app.inject({ method: 'POST', url: '/auth/email/start', payload: { email, password: PASSWORD }, headers: { ...REGION, 'x-test-ip': ip() } })).statusCode).toBe(200);
        const oldCode = lastCode(email, 'login')!;
        const code = await resetCode(email);
        const [login, reset] = await Promise.all([verify(email, oldCode), finishReset(email, code)]);
        expect(reset.statusCode, reset.body).toBe(200);
        if (login.statusCode === 200) expect((await me(login.json().token)).statusCode).toBe(401);
        else expect(login.json().error.code).toBe('UNAUTHENTICATED');
        const live = await handle.runtime.sql`SELECT s.id FROM sessions s JOIN users u ON u.id = s.user_id WHERE u.email = ${email} AND s.revoked_at IS NULL`;
        expect(live).toHaveLength(1);
      }),
    );
  });

  it('an old-password sign-in started while the reset lands gets no usable code', async () => {
    for (let i = 0; i < 12; i++) {
      const email = await passwordAccount();
      const code = await resetCode(email);
      const [started, reset] = await Promise.all([
        app.inject({ method: 'POST', url: '/auth/email/start', payload: { email, password: PASSWORD }, headers: { ...REGION, 'x-test-ip': ip() } }),
        finishReset(email, code),
      ]);
      expect(started.statusCode).toBe(200);
      expect(reset.statusCode, reset.body).toBe(200);
      // The code was either ended by the reset or marked as a wrong password: never a session.
      const late = await verify(email, lastCode(email, 'login')!);
      expect(late.statusCode, `round ${i}`).toBe(401);
      expect(['UNAUTHENTICATED', 'WRONG_PASSWORD']).toContain(late.json().error.code);
    }
  });

  it('a reset that fails partway changes nothing: the password, the sessions and the sign-in code stand', async () => {
    const email = await passwordAccount();
    const session = await signIn(email);
    await start(email);
    const loginCode = lastCode(email, 'login')!;
    const code = await resetCode(email);
    // A blocked account can't open the reset's session, so the whole reset rolls back.
    await handle.runtime.sql`UPDATE users SET blocked_at = now() WHERE email = ${email}`;
    expect((await finishReset(email, code)).json().error.code).toBe('ACCOUNT_BLOCKED');
    await handle.runtime.sql`UPDATE users SET blocked_at = NULL WHERE email = ${email}`;

    expect((await me(session)).statusCode).toBe(200);
    const res = await verify(email, loginCode);
    expect(res.statusCode, res.body).toBe(200);
  });
});

describe("Apple's or Google's signing keys can't be read", () => {
  const post = (url: string, payload: object) => app.inject({ method: 'POST', url, payload, headers: { ...REGION, 'x-test-ip': ip() } });
  const told = (name: string) => alerts.filter((a) => a.code === 'SIGNIN_UNAVAILABLE' && a.data?.provider === name);
  beforeAll(() => {
    signup.inviteOnly = false;
  });
  afterEach(() => ids.answerKeysWith(null));
  afterAll(() => {
    signup.inviteOnly = true;
  });

  for (const [provider, name] of [['apple', 'Apple'], ['google', 'Google']] as const) {
    it(`${provider}: the player hears it isn't them, ops hear once per 15 minutes, and the same token works after`, async () => {
      alerts.length = 0;
      const body = await ids[provider]({ sub: `${provider}-${randomUUID()}`, email: `${randomUUID()}@gmail.com`, email_verified: true });
      const key = ids.keySet.keys[0]!;
      const failures = [
        () => Promise.reject(new TypeError('fetch failed')),
        () => Promise.resolve(new Response('down', { status: 503 })),
        () => Promise.resolve(new Response('<html>')),
        () => Promise.resolve(Response.json({ nothing: true })),
        () => Promise.resolve(Response.json(null)),
        // Read fine, and nothing in it can check a signature.
        ...[[], [{}], [null], [{ ...key, n: '' }], [{ ...key, e: '' }], [{ ...key, use: 'enc' }], [{ ...key, key_ops: [] }], [{ ...key, kid: undefined }], [key, key]].map(
          (keys) => () => Promise.resolve(Response.json({ keys })),
        ),
      ];
      for (const fail of failures) {
        ids.answerKeysWith(fail);
        const res = await post(`/auth/${provider}`, body);
        expect(res.statusCode).toBe(503);
        expect(res.json().error).toMatchObject({ code: 'SIGNIN_UNAVAILABLE', message: `${name} sign-in isn't answering. Try again in a minute, or use your email.` });
      }
      expect(told(name)).toHaveLength(1);
      expect(told(name)[0]!.message).toContain('no answer');
      clock.now = new Date(START.getTime() + 15 * 60_000);
      // What the parser says about this one quotes it.
      ids.answerKeysWith(() => Promise.resolve(new Response('someone@example.com')));
      await post(`/auth/${provider}`, body);
      expect(told(name)).toHaveLength(2);
      expect(told(name)[1]!.message).toContain('an answer that could not be read');
      expect(JSON.stringify(alerts)).not.toContain('someone@');

      // None of those was kept: the first good answer counts at once, and that one is kept.
      ids.answerKeysWith(() => Promise.resolve(Response.json(ids.keySet)));
      const before = ids.timesAsked();
      expect((await post(`/auth/${provider}`, body)).statusCode).toBe(200);
      expect((await post(`/auth/${provider}`, body)).statusCode).toBe(401);
      expect(ids.timesAsked() - before).toBe(1);
    });
  }

  it('a set with one broken key never replaces the good keys we have; a key for something else is passed over', async () => {
    const pair = async (kid: string) => {
      const { publicKey, privateKey } = await generateKeyPair('RS256');
      const token = await new SignJWT({}).setProtectedHeader({ alg: 'RS256', kid }).sign(privateKey);
      return { token, jwk: { ...(await exportJWK(publicKey)), kid, use: 'sig', alg: 'RS256' } };
    };
    const [a, b, stranger] = await Promise.all([pair('a'), pair('b'), pair('c')]);
    let answer: object[] = [a.jwk, b.jwk];
    let asked = 0;
    const keys = publishedKeys('Apple', 'https://keys.test/', () => {
      asked++;
      return Promise.resolve(Response.json({ keys: answer }));
    });
    const start = Date.now();
    vi.useFakeTimers({ toFake: ['Date'], now: start });
    try {
      await jwtVerify(a.token, keys);
      // Past the wait between two reads, a key id we don't know asks again.
      for (const [i, broken] of [{ ...a.jwk, n: '' }, { ...a.jwk, kid: undefined }, { ...a.jwk, kty: undefined }, null].entries()) {
        vi.setSystemTime(start + (i + 1) * 31_000);
        answer = [broken!, b.jwk];
        await expect(jwtVerify(stranger.token, keys)).rejects.toMatchObject({ code: 'SIGNIN_UNAVAILABLE', message: 'a broken signing key' });
        await jwtVerify(a.token, keys);
        await jwtVerify(b.token, keys);
      }
      expect(asked).toBe(5);

      vi.setSystemTime(start + 5 * 31_000);
      answer = [{ kty: 'EC', kid: 'e' }, { ...a.jwk, kid: 'enc', use: 'enc' }, a.jwk, stranger.jwk];
      await jwtVerify(stranger.token, keys);
      await jwtVerify(a.token, keys);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a token signed with a key they never had is still just refused, and tells nobody', async () => {
    alerts.length = 0;
    const strangers = await testIdentity();
    const body = await strangers.google({ sub: 'g-1', email: 'g@gmail.com', email_verified: true });
    ids.answerKeysWith(() => Promise.resolve(Response.json({ keys: [{ ...ids.keySet.keys[0]!, kid: 'another-key' }] })));
    expect((await post('/auth/google', body)).statusCode).toBe(401);
    ids.answerKeysWith(null);
    expect((await post('/auth/google', body)).statusCode).toBe(401);
    expect(alerts).toEqual([]);
  });
});

describe('An Apple or Google ID token signs in once', () => {
  const me = (token: string) => app.inject({ method: 'GET', url: '/me', headers: { authorization: `Bearer ${token}`, ...REGION } });
  const post = (url: '/auth/apple' | '/auth/google', payload: object) => app.inject({ method: 'POST', url, payload, headers: { ...REGION, 'x-test-ip': ip() } });
  const REFUSED = { code: 'UNAUTHENTICATED', message: 'Couldn’t verify that sign-in. Try again.' };
  const sessionsOf = async (email: string) => {
    const [row] = await handle.runtime.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM sessions s JOIN users u ON u.id = s.user_id WHERE u.email = ${email}`;
    return row!.n;
  };
  const claims = (provider: 'apple' | 'google') => {
    const email = `${randomUUID()}@gmail.com`;
    return { email, claims: { sub: `${provider}-${randomUUID()}`, email, email_verified: true } };
  };

  beforeAll(() => {
    signup.inviteOnly = false;
  });
  afterAll(() => {
    signup.inviteOnly = true;
  });

  for (const provider of ['apple', 'google'] as const) {
    const url = `/auth/${provider}` as const;

    it(`${provider}: the same token sent again is refused and opens no second session`, async () => {
      const { email, claims: c } = claims(provider);
      const body = await ids[provider](c);
      const first = await post(url, body);
      expect(first.statusCode, first.body).toBe(200);

      const replay = await post(url, body);
      expect(replay.statusCode).toBe(401);
      expect(replay.json().error).toMatchObject(REFUSED);
      expect(replay.json().token).toBeUndefined();
      expect(replay.headers['set-cookie']).toBeUndefined();
      expect(await sessionsOf(email)).toBe(1);
      // The session the first use opened is untouched.
      expect((await me(first.json().token)).statusCode).toBe(200);
    });

    it(`${provider}: the same token sent ten times at once opens exactly one session`, async () => {
      const { email, claims: c } = claims(provider);
      const body = await ids[provider](c);
      const all = await Promise.all(Array.from({ length: 10 }, () => post(url, body)));
      expect(all.filter((r) => r.statusCode === 200)).toHaveLength(1);
      const refused = all.filter((r) => r.statusCode !== 200);
      expect(refused).toHaveLength(9);
      for (const r of refused) {
        expect(r.statusCode).toBe(401);
        expect(r.json().error).toMatchObject(REFUSED);
      }
      expect(await sessionsOf(email)).toBe(1);
    });

    it(`${provider}: after logout the token can't sign back in, and a fresh one can`, async () => {
      const { claims: c } = claims(provider);
      const body = await ids[provider](c);
      const session = (await post(url, body)).json().token as string;
      const out = await app.inject({ method: 'POST', url: '/auth/logout', headers: { authorization: `Bearer ${session}`, ...REGION } });
      expect(out.statusCode).toBe(200);
      expect((await me(session)).statusCode).toBe(401);

      const replay = await post(url, body);
      expect(replay.statusCode).toBe(401);
      expect(replay.json().error).toMatchObject(REFUSED);

      const fresh = await post(url, await ids[provider](c));
      expect(fresh.statusCode, fresh.body).toBe(200);
      expect((await me(fresh.json().token)).statusCode).toBe(200);
    });
  }

  it('a token re-encoded with a different signature tail is still the same token', async () => {
    const { email, claims: c } = claims('google');
    const body = await ids.google(c);
    expect((await post('/auth/google', body)).statusCode).toBe(200);
    // base64url leaves spare bits in the last character: other characters decode to the same signature bytes.
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
    const last = body.idToken.at(-1)!;
    const twin = alphabet[alphabet.indexOf(last) ^ 1]!;
    const replay = await post('/auth/google', { ...body, idToken: body.idToken.slice(0, -1) + twin });
    expect(replay.statusCode).toBe(401);
    expect(await sessionsOf(email)).toBe(1);
  });

  it('a token used with one provider is not accepted by the other', async () => {
    const { claims: c } = claims('apple');
    const { identityToken, rawNonce } = await ids.apple(c);
    const wrong = await post('/auth/google', { idToken: identityToken, rawNonce });
    expect(wrong.statusCode).toBe(401);
    // Refused before it was used: Apple still takes it, once.
    expect((await post('/auth/apple', { identityToken, rawNonce })).statusCode).toBe(200);
    expect((await post('/auth/apple', { identityToken, rawNonce })).statusCode).toBe(401);
  });

  it('an expired token is refused, used before or not', async () => {
    const { claims: c } = claims('apple');
    const expired = await post('/auth/apple', await ids.apple(c, { expiresIn: Math.floor(Date.now() / 1000) - 3600 }));
    expect(expired.statusCode).toBe(401);
    expect(expired.json().error).toMatchObject(REFUSED);
  });

  it("a sign-in that fails partway doesn't use the token up, and opens nothing", async () => {
    const { email, claims: c } = claims('google');
    expect((await post('/auth/google', await ids.google(c))).statusCode).toBe(200);
    // A blocked account can't open a session, so the whole sign-in rolls back.
    await handle.runtime.sql`UPDATE users SET blocked_at = now() WHERE email = ${email}`;
    const body = await ids.google(c);
    expect((await post('/auth/google', body)).json().error.code).toBe('ACCOUNT_BLOCKED');
    expect(await sessionsOf(email)).toBe(1);
    await handle.runtime.sql`UPDATE users SET blocked_at = NULL WHERE email = ${email}`;

    expect((await post('/auth/google', body)).statusCode).toBe(200);
    expect((await post('/auth/google', body)).statusCode).toBe(401);
    expect(await sessionsOf(email)).toBe(2);
  });

  it('an uninvited sign-up is refused the same way every time, and only the invite makes the token count', async () => {
    signup.inviteOnly = true;
    try {
      const { email, claims: c } = claims('google');
      const body = await ids.google(c);
      expect((await post('/auth/google', body)).json().error.code).toBe('INVITE_REQUIRED');
      expect((await post('/auth/google', body)).json().error.code).toBe('INVITE_REQUIRED');
      await handle.db.insert(schema.invites).values({ email, invitedBy: 'test' });
      expect((await post('/auth/google', body)).statusCode).toBe(200);
      expect((await post('/auth/google', body)).statusCode).toBe(401);
      expect(await sessionsOf(email)).toBe(1);
    } finally {
      signup.inviteOnly = false;
    }
  });

  it('only the hash of a used token is kept, with its expiry', async () => {
    const { claims: c } = claims('apple');
    const body = await ids.apple(c);
    await handle.runtime.sql`DELETE FROM used_identity_tokens`;
    expect((await post('/auth/apple', body)).statusCode).toBe(200);
    const rows = await handle.runtime.sql<Array<{ provider: string; token_hash: string; expires_at: string | Date }>>`SELECT provider, token_hash, expires_at FROM used_identity_tokens`;
    expect(rows).toHaveLength(1);
    expect(rows[0]!.provider).toBe('apple');
    expect(rows[0]!.token_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(body.identityToken).not.toContain(rows[0]!.token_hash);
    expect(Math.abs(new Date(rows[0]!.expires_at).getTime() - (Date.now() + 10 * 60_000))).toBeLessThan(60_000);
  });

  it('used tokens are forgotten only well after they expire', async () => {
    const { claims: c } = claims('google');
    const live = await ids.google(c);
    expect((await post('/auth/google', live)).statusCode).toBe(200);
    await handle.runtime.sql`INSERT INTO used_identity_tokens (provider, token_hash, expires_at) VALUES ('google', 'long-gone', now() - interval '2 days'), ('google', 'just-expired', now() - interval '1 minute')`;
    expect((await post('/auth/google', await ids.google(c))).statusCode).toBe(200);
    const left = (await handle.runtime.sql<Array<{ token_hash: string }>>`SELECT token_hash FROM used_identity_tokens WHERE token_hash IN ('long-gone', 'just-expired')`).map((r) => r.token_hash);
    expect(left).toEqual(['just-expired']);
    expect((await post('/auth/google', live)).statusCode).toBe(401);
  });
});

// A deployed test copy (soak) runs console email outside production, and anyone can reach it.
describe("The creator's link a player signed up from", () => {
  const post = (url: string, payload: object) => app.inject({ method: 'POST', url, payload, headers: { ...REGION, 'x-test-ip': ip() } });
  const creatorOf = async (email: string) => {
    const [row] = await handle.runtime.sql<Array<{ signup_creator: string | null }>>`SELECT signup_creator FROM users WHERE email = ${email}`;
    return row?.signup_creator;
  };
  const emailSignIn = async (email: string, creator?: unknown) => {
    expect((await start(email)).statusCode).toBe(200);
    return post('/auth/email/verify', { email, code: lastCode(email, 'login')!, password: PASSWORD, creator });
  };

  beforeAll(() => {
    signup.inviteOnly = false;
  });
  afterAll(() => {
    signup.inviteOnly = true;
  });

  it('email: stored at sign-up, and a later sign-in from another link, or none, leaves it alone', async () => {
    const email = `${randomUUID()}@test.local`;
    const first = await emailSignIn(email, '  Mia_Rips ');
    expect(first.statusCode, first.body).toBe(200);
    expect(await creatorOf(email)).toBe('mia_rips');

    expect((await emailSignIn(email, 'someone-else')).statusCode).toBe(200);
    expect(await creatorOf(email)).toBe('mia_rips');
    expect((await emailSignIn(email)).statusCode).toBe(200);
    expect(await creatorOf(email)).toBe('mia_rips');
  });

  it('email: an account made without a creator never gains one', async () => {
    const email = `${randomUUID()}@test.local`;
    expect((await emailSignIn(email)).statusCode).toBe(200);
    expect(await creatorOf(email)).toBeNull();
    expect((await emailSignIn(email, 'mia')).statusCode).toBe(200);
    expect(await creatorOf(email)).toBeNull();
  });

  for (const provider of ['apple', 'google'] as const) {
    it(`${provider}: stored at sign-up and never replaced`, async () => {
      const email = `${randomUUID()}@gmail.com`;
      const c = { sub: `${provider}-${randomUUID()}`, email, email_verified: true };
      const first = await post(`/auth/${provider}`, { ...(await ids[provider](c)), creator: 'mia' });
      expect(first.statusCode, first.body).toBe(200);
      expect(await creatorOf(email)).toBe('mia');

      expect((await post(`/auth/${provider}`, { ...(await ids[provider](c)), creator: 'zed' })).statusCode).toBe(200);
      expect(await creatorOf(email)).toBe('mia');
    });
  }

  it("a Google sign-in that joins an email account keeps the account's creator", async () => {
    const email = `${randomUUID()}@gmail.com`;
    expect((await emailSignIn(email, 'mia')).statusCode).toBe(200);
    const joined = await post('/auth/google', { ...(await ids.google({ sub: `google-${randomUUID()}`, email, email_verified: true })), creator: 'zed' });
    expect(joined.statusCode, joined.body).toBe(200);
    expect(await creatorOf(email)).toBe('mia');
  });

  it('other account changes leave it alone, and no response sends it back', async () => {
    const email = `${randomUUID()}@test.local`;
    const signedIn = await emailSignIn(email, 'mia');
    expect(signedIn.body).not.toContain('mia');
    const auth = { authorization: `Bearer ${signedIn.json().token}`, ...REGION };
    const me = await app.inject({ method: 'GET', url: '/me', headers: auth });
    expect(me.statusCode).toBe(200);
    expect(me.body).not.toContain('mia');

    expect((await post('/auth/password/reset/start', { email })).statusCode).toBe(200);
    const reset = await post('/auth/password/reset/finish', { email, code: lastCode(email, 'reset')!, newPassword: 'a new long password', creator: 'zed' });
    expect(reset.statusCode, reset.body).toBe(200);
    expect(await creatorOf(email)).toBe('mia');
  });

  it('a malformed creator is no creator, and never refuses the sign-up', async () => {
    for (const bad of ['', '   ', 'a b', '<script>', '-lead', 'x'.repeat(65), 42, { a: 1 }, ['mia'], null]) {
      const email = `${randomUUID()}@test.local`;
      const res = await emailSignIn(email, bad);
      expect(res.statusCode, `${JSON.stringify(bad)}: ${res.body}`).toBe(200);
      expect(await creatorOf(email)).toBeNull();
    }
  });
});

describe('sign-in codes in the response', () => {
  const OPS = 'o'.repeat(40);
  const base = { NODE_ENV: 'development', EMAIL_PROVIDER: 'console', DATABASE_URL: 'postgres://localhost:5432/rip_dev', OPS_SECRET: undefined } as const;
  const deployed = { ...base, DATABASE_URL: 'postgres://u:p@ep-soak.us-east-2.aws.neon.tech/soak?sslmode=require' };

  it('are for a local copy; a deployed one gives them to its OPS_SECRET only, and to nobody without one', () => {
    expect(devCodes(base)).toBe(true);
    expect(devCodes({ ...base, NODE_ENV: 'test', DATABASE_URL: 'postgres://postgres:postgres@127.0.0.1:5432/rip_test_1' })).toBe(true);
    expect(devCodes(deployed)).toBe(false);
    // The host decides, not the word somewhere in the URL.
    expect(devCodes({ ...base, DATABASE_URL: 'postgres://localhost:pw@ep-soak.neon.tech/localhost?options=127.0.0.1' })).toBe(false);
    expect(devCodes({ ...base, DATABASE_URL: 'postgres://u:p@localhost.example.com/soak' })).toBe(false);
    // The driver connects to `?host=`, and to what follows the last @ before the path.
    for (const url of [
      'postgres://localhost/soak?host=ep-soak.neon.tech',
      'postgres://localhost#@ep-soak.neon.tech/soak',
      'postgres://localhost,ep-soak.neon.tech/soak',
      'postgres:///soak',
    ]) {
      expect(devCodes({ ...base, DATABASE_URL: url })).toBe(false);
    }
    expect(devCodes({ ...base, DATABASE_URL: 'postgres://u:p@[::1]:5432/rip' })).toBe(true);
    expect(devCodes({ ...deployed, OPS_SECRET: OPS })).toEqual({ secret: OPS });
    expect(devCodes({ ...base, OPS_SECRET: OPS, NODE_ENV: 'production' })).toBe(false);
    expect(devCodes({ ...base, OPS_SECRET: OPS, EMAIL_PROVIDER: 'resend' })).toBe(false);
  });

  it('a deployed copy answers a stranger without the code, and the load scripts with it', async () => {
    const soak = await buildApp({
      ctx,
      geo: headerGeoProvider,
      payments: fakePayments,
      email: { name: 'test', async sendLoginCode() {}, async sendPasswordResetCode() {} },
      identity: ids.verifier,
      sessionSecret: 'x'.repeat(48),
      exposeDevCodes: devCodes({ ...deployed, OPS_SECRET: OPS }),
      clientIp: testIp,
      emailAuthPerIp: 1000,
      logger: false,
    });
    try {
      const email = `${randomUUID()}@soak.test`;
      const post = (url: string, payload: object, headers: Record<string, string> = {}) => {
        clock.now = new Date(clock.now.getTime() + 1000);
        return soak.inject({ method: 'POST', url, payload, headers: { ...REGION, 'x-test-ip': ip(), ...headers } });
      };
      const signIn = (headers?: Record<string, string>) => post('/auth/email/start', { email, password: PASSWORD }, headers);

      for (const headers of [undefined, { 'x-ops-secret': 'o'.repeat(39) }, { 'x-ops-secret': 'p'.repeat(40) }]) {
        const res = await signIn(headers);
        expect(res.statusCode).toBe(200);
        expect(res.json()).toEqual({ ok: true });
      }
      const trusted = await signIn({ 'x-ops-secret': OPS });
      expect(trusted.json().devCode).toMatch(/^\d{6}$/);
      const verified = await post('/auth/email/verify', { email, code: trusted.json().devCode, password: PASSWORD });
      expect(verified.statusCode).toBe(200);

      // The account exists now, so a reset issues a code: the same rule.
      expect((await post('/auth/password/reset/start', { email })).json()).toEqual({ ok: true });
      expect((await post('/auth/password/reset/start', { email }, { 'x-ops-secret': OPS })).json().devCode).toMatch(/^\d{8}$/);
    } finally {
      await soak.close();
    }
  });
});
