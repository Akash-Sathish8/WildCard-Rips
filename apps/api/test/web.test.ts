/**
 * The web app: CORS, httpOnly cookie sessions and their CSRF guard, invite-only sign-up,
 * forgot password, re-auth before account deletion, Google's web audience, and the
 * per-client checkout return.
 */
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { schema } from '@rip/db';
import { createTestDb, truncateAll } from '@rip/db/testing';
import { ensureSystemAccounts, type ClientKind, type CoreContext, type PaymentsProvider } from '@rip/core';
import { eq } from 'drizzle-orm';
import { buildApp } from '../src/app';
import { headerGeoProvider } from '../src/providers';
import { buildRegistry } from '../src/registry';
import { REAUTH_WINDOW_MS } from '../src/routes';
import { addInvites, listInviteRequests, listInvites, parseEmails, revokeInvite } from '../src/invites';
import { GOOGLE_WEB_AUD, testIdentity } from './identity-keys';

const handle = createTestDb();
const clock = { now: new Date('2026-11-06T15:00:00.000Z') };
const ctx: CoreContext = {
  db: handle.db,
  registry: buildRegistry({}),
  seedKey: randomBytes(32),
  alerts: { send() {} },
  now: () => clock.now,
};
const ORIGIN = 'https://app.ripwildcard.test';
const REGION = { 'x-dev-region': 'US-NC' };
const WEB = { 'x-rip-client': 'web', origin: ORIGIN, ...REGION };
const PASSWORD = 'correct horse battery';

const signup = { inviteOnly: false };
const resetCodes: string[] = [];
const loginCodesTo: string[] = [];
const notices: Array<{ to: string; kind: string }> = [];
const paymentClients: (ClientKind | undefined)[] = [];
const recordingPayments: PaymentsProvider = {
  name: 'fake',
  async createPayment({ depositId, client }) {
    paymentClients.push(client);
    return { providerRef: `fake_${depositId}`, checkoutUrl: null, settled: true };
  },
};

let app: FastifyInstance;
let ids: Awaited<ReturnType<typeof testIdentity>>;

beforeAll(async () => {
  await truncateAll();
  await ensureSystemAccounts(handle.db);
  ids = await testIdentity();
  app = await buildApp({
    ctx,
    geo: headerGeoProvider,
    payments: recordingPayments,
    email: {
      name: 'test',
      async sendLoginCode(to) {
        loginCodesTo.push(to);
      },
      async sendPasswordResetCode(_to, code) {
        resetCodes.push(code);
      },
      async sendNotice(to, notice) {
        notices.push({ to, kind: notice.kind });
      },
    },
    identity: ids.verifier,
    sessionSecret: 'x'.repeat(48),
    exposeDevCodes: true,
    emailAuthPerIp: 1000,
    web: { origins: [ORIGIN], secure: false },
    signup,
    devRegionHeader: true,
    logger: false,
  });
});

afterAll(async () => {
  await app.close();
  await handle.close();
});

/** The session cookie a response set, as a Cookie header value. */
function sessionCookie(res: LightMyRequestResponse): string {
  const raw = res.headers['set-cookie'];
  const header = Array.isArray(raw) ? raw[0]! : raw!;
  expect(header).toMatch(/^rip_session=[A-Za-z0-9_-]{20,};/);
  return header.split(';')[0]!;
}

async function webSignIn(email = `${randomUUID()}@test.local`) {
  const start = await app.inject({ method: 'POST', url: '/auth/email/start', headers: WEB, payload: { email, password: PASSWORD } });
  expect(start.statusCode).toBe(200);
  const verify = await app.inject({ method: 'POST', url: '/auth/email/verify', headers: WEB, payload: { email, code: start.json().devCode } });
  expect(verify.statusCode).toBe(200);
  return { email, verify, cookie: sessionCookie(verify) };
}

describe('problems the web app reports', () => {
  it('takes a report from a signed-out or signed-in browser on our origin and tells ops', async () => {
    const sent: { code: string; data?: Record<string, unknown> }[] = [];
    const original = ctx.alerts;
    ctx.alerts = { send: (a) => void sent.push(a) };
    try {
      const blocked = { kind: 'blocked', directive: 'frame-src', url: 'https://pay.google.com/gp/p/ui/payframe?x=1', page: '/wallet', paying: true };
      // The browser's preflight for the app's own report.
      const pre = await app.inject({ method: 'OPTIONS', url: '/client/problems', headers: { origin: ORIGIN, 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type,x-rip-client' } });
      expect(pre.statusCode).toBe(204);
      const out = await app.inject({ method: 'POST', url: '/client/problems', headers: WEB, payload: blocked });
      expect(out.statusCode, out.body).toBe(200);
      expect(sent.map((a) => a.code)).toEqual(['WEB_BLOCKED']);
      expect(sent[0]!.data).toMatchObject({ origin: 'https://pay.google.com', userId: null });
      // Signed in: the report names the player, so support can ask what they saw.
      const { cookie } = await webSignIn();
      const mine = await app.inject({ method: 'POST', url: '/client/problems', headers: { ...WEB, cookie }, payload: { kind: 'pay', step: 'wallet_sheet', message: 'did not open' } });
      expect(mine.statusCode, mine.body).toBe(200);
      expect(sent[1]).toMatchObject({ code: 'WEB_PAY_PROBLEM' });
      expect(sent[1]!.data!.userId).toEqual(expect.any(String));
      // Not a report: refused, nothing said.
      const bad = await app.inject({ method: 'POST', url: '/client/problems', headers: WEB, payload: { kind: 'blocked', directive: 'img-src' } });
      expect(bad.statusCode).toBe(400);
      expect(sent).toHaveLength(2);
      // One address hammering it: answered the same, passed on no further.
      for (let i = 0; i < 30; i++) {
        const res = await app.inject({ method: 'POST', url: '/client/problems', headers: WEB, payload: { kind: 'blocked', directive: 'img-src', url: `https://n${i}.whop.com/x.png`, paying: true } });
        expect(res.statusCode).toBe(200);
      }
      expect(sent.length).toBeLessThanOrEqual(20);
    } finally {
      ctx.alerts = original;
    }
  });
});

it('the README runs a second checkout on another host: a browser keeps one cookie for every port of a host', () => {
  const readme = readFileSync(new URL('../../../README.md', import.meta.url), 'utf8');
  const second = /For a second dev server,[\s\S]*?```\n\n/.exec(readme)![0];
  const addresses = [...second.matchAll(/http:\/\/([^:/\s]+):\d+/g)].map((m) => m[1]);
  expect(addresses.length).toBeGreaterThanOrEqual(3); // where it is opened, its API, and the origin the API lets in
  expect(new Set(addresses)).toEqual(new Set(['127.0.0.1']));
  expect(readme).toContain('open http://localhost:5173.');
});

describe('CORS', () => {
  it('answers the web app’s preflight', async () => {
    const res = await app.inject({
      method: 'OPTIONS',
      url: '/packs/00000000-0000-0000-0000-000000000000/purchase',
      headers: { origin: ORIGIN, 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type,idempotency-key,x-rip-client' },
    });
    expect(res.statusCode).toBe(204);
    expect(res.headers['access-control-allow-origin']).toBe(ORIGIN);
    expect(res.headers['access-control-allow-credentials']).toBe('true');
    expect(String(res.headers['access-control-allow-headers'])).toContain('idempotency-key');
  });

  it('gives other origins nothing', async () => {
    const res = await app.inject({ method: 'OPTIONS', url: '/me', headers: { origin: 'https://evil.test', 'access-control-request-method': 'GET' } });
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('puts CORS headers on refusals too, so the app can read them', async () => {
    const res = await app.inject({ method: 'GET', url: '/me', headers: { origin: ORIGIN } });
    expect(res.statusCode).toBe(401);
    expect(res.headers['access-control-allow-origin']).toBe(ORIGIN);
  });
});

describe('Cookie sessions', () => {
  it('signs the web app in with an httpOnly cookie and never shows it the token', async () => {
    const { verify, cookie } = await webSignIn();
    expect(verify.json().token).toBeUndefined();
    expect(verify.json().user.email).toMatch(/@test\.local$/);
    expect(String(verify.headers['set-cookie'])).toMatch(/HttpOnly; SameSite=Lax; Max-Age=2592000/);
    const me = await app.inject({ method: 'GET', url: '/me', headers: { ...WEB, cookie } });
    expect(me.statusCode).toBe(200);
  });

  it('still gives the iOS app its token', async () => {
    const email = `${randomUUID()}@test.local`;
    const start = await app.inject({ method: 'POST', url: '/auth/email/start', headers: REGION, payload: { email, password: PASSWORD } });
    const verify = await app.inject({ method: 'POST', url: '/auth/email/verify', headers: REGION, payload: { email, code: start.json().devCode } });
    expect(verify.json().token).toMatch(/^[A-Za-z0-9_-]{20,}$/);
    expect(verify.headers['set-cookie']).toBeUndefined();
    // Bearer requests need no Origin.
    const me = await app.inject({ method: 'GET', url: '/me', headers: { authorization: `Bearer ${verify.json().token}` } });
    expect(me.statusCode).toBe(200);
  });

  it('refuses cookie-authenticated writes from anywhere but the app’s origin', async () => {
    const { cookie } = await webSignIn();
    const write = (headers: Record<string, string>) =>
      app.inject({ method: 'PUT', url: '/me/eligibility', headers: { ...REGION, cookie, ...headers }, payload: { region: 'NC', acceptTerms: true } });
    expect((await write({})).statusCode).toBe(403);
    expect((await write({ origin: 'https://evil.test' })).json().error.code).toBe('FORBIDDEN');
    expect((await write({ origin: ORIGIN })).statusCode).toBe(200);
    // Reads are fine without one (they can't change anything, and CORS keeps the answer from other sites).
    expect((await app.inject({ method: 'GET', url: '/me', headers: { cookie } })).statusCode).toBe(200);
  });

  it('only takes JSON bodies', async () => {
    const { cookie } = await webSignIn();
    const res = await app.inject({ method: 'POST', url: '/fairness/rotate', headers: { ...WEB, cookie, 'content-type': 'text/plain' }, payload: 'x' });
    expect(res.statusCode).toBe(415);
  });

  it('logs out: revokes the session and clears the cookie', async () => {
    const { cookie } = await webSignIn();
    const out = await app.inject({ method: 'POST', url: '/auth/logout', headers: { ...WEB, cookie } });
    expect(out.statusCode).toBe(200);
    expect(String(out.headers['set-cookie'])).toMatch(/^rip_session=; .*Max-Age=0/);
    expect((await app.inject({ method: 'GET', url: '/me', headers: { ...WEB, cookie } })).statusCode).toBe(401);
  });

  it('sends nosniff and no-store', async () => {
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['cache-control']).toBe('no-store');
    expect((await app.inject({ method: 'GET', url: '/health/ready' })).json()).toEqual({ ok: true });
  });
});

describe('Catalog answers and shared caches', () => {
  const CATALOG = ['/packs', '/categories'];

  it('marks a catalog answer public only for a request with nothing that could sign it in', async () => {
    for (const url of CATALOG) {
      const anon = await app.inject({ method: 'GET', url, headers: WEB });
      expect(anon.statusCode).toBe(200);
      expect(anon.headers['cache-control'], url).toBe('public, max-age=0');
      expect(anon.headers['set-cookie'], url).toBeUndefined();
      // The edge refuses an answer that varies on credentials; CORS varies on Origin only.
      expect(String(anon.headers.vary ?? '').toLowerCase(), url).not.toMatch(/cookie|authorization|\*/);
    }
  });

  it('never marks a signed-in catalog answer public, by cookie (any spelling the API reads) or token', async () => {
    const { cookie } = await webSignIn();
    const [name, value] = cookie.split('=') as [string, string];
    const spellings = [cookie, `a=1; ${cookie}`, `a=1;${cookie}`, `${name} =${value}`, `a=1;\t${name} = ${value} ; b=2`];
    for (const url of CATALOG) {
      for (const spelled of spellings) {
        const res = await app.inject({ method: 'GET', url, headers: { ...WEB, cookie: spelled } });
        expect(res.statusCode).toBe(200);
        expect(res.headers['cache-control'], `${url} ${spelled}`).toBe('no-store');
      }
    }
    // The spellings above really are signed in for the API (so the edge must treat them as such).
    for (const spelled of spellings) expect((await app.inject({ method: 'GET', url: '/me', headers: { ...WEB, cookie: spelled } })).statusCode, spelled).toBe(200);

    const email = `${randomUUID()}@test.local`;
    const start = await app.inject({ method: 'POST', url: '/auth/email/start', headers: REGION, payload: { email, password: PASSWORD } });
    const verify = await app.inject({ method: 'POST', url: '/auth/email/verify', headers: REGION, payload: { email, code: start.json().devCode } });
    const token = verify.json().token as string;
    expect(token).toMatch(/^[A-Za-z0-9_-]{20,}$/);
    for (const url of CATALOG) {
      const res = await app.inject({ method: 'GET', url, headers: { ...REGION, authorization: `Bearer ${token}` } });
      expect(res.statusCode).toBe(200);
      expect(res.headers['cache-control'], url).toBe('no-store');
    }
  });

  it('fails closed on credentials it does not accept, on errors, and on every other route', async () => {
    const closed: Array<Record<string, string>> = [
      { cookie: 'rip_session=not-a-session-but-long-enough' },
      { cookie: '_ga=1' },
      { authorization: 'Bearer not-a-session-but-long-enough' },
      { authorization: 'Basic x' },
    ];
    for (const headers of closed) {
      const res = await app.inject({ method: 'GET', url: '/packs', headers: { ...WEB, ...headers } });
      expect(res.headers['cache-control'], JSON.stringify(headers)).toBe('no-store');
    }
    const missing = await app.inject({ method: 'GET', url: `/packs/${randomUUID()}`, headers: WEB });
    expect(missing.statusCode).toBe(404);
    expect(missing.headers['cache-control']).toBe('no-store');
    for (const url of ['/me', '/health', '/wallet']) {
      expect((await app.inject({ method: 'GET', url, headers: WEB })).headers['cache-control'], url).toBe('no-store');
    }
  });

  it('answers a signed-in and a signed-out request at the same time each as itself', async () => {
    const { cookie } = await webSignIn();
    const asks = Array.from({ length: 20 }, (_, i) => app.inject({ method: 'GET', url: '/packs', headers: i % 2 ? { ...WEB, cookie } : WEB }));
    const answers = await Promise.all(asks);
    answers.forEach((res, i) => expect(res.headers['cache-control']).toBe(i % 2 ? 'no-store' : 'public, max-age=0'));
  });
});

describe('Invite-only sign-up', () => {
  it('emails new addresses without an invite how to get one, and sends no code', async () => {
    signup.inviteOnly = true;
    try {
      const email = `${randomUUID()}@test.local`;
      const start = await app.inject({ method: 'POST', url: '/auth/email/start', headers: WEB, payload: { email, password: PASSWORD } });
      // The same answer as any other email; the inbox gets the invite-only note.
      expect(start.statusCode).toBe(200);
      expect(start.json()).toEqual({ ok: true });
      expect(notices).toContainEqual({ to: email, kind: 'invite_only' });
      expect(loginCodesTo).not.toContain(email);

      const google = await app.inject({
        method: 'POST',
        url: '/auth/google',
        headers: WEB,
        payload: await ids.google({ sub: `g-${randomUUID()}`, email: `${randomUUID()}@gmail.com`, email_verified: true }),
      });
      expect(google.json().error.code).toBe('INVITE_REQUIRED');
      expect(google.json().error.message).not.toContain('ripwildcard.com');

      // Both attempts are on the waiting list once (a second try doesn't add a row), for ops to invite.
      await app.inject({ method: 'POST', url: '/auth/email/start', headers: WEB, payload: { email, password: PASSWORD } });
      const waiting = await listInviteRequests(handle.db);
      expect(waiting.filter((r) => r.email === email)).toEqual([expect.objectContaining({ email, source: 'email' })]);
      expect(waiting.some((r) => r.source === 'google')).toBe(true);

      // Invited (in any case): the account is created and the invite marked accepted.
      await handle.db.insert(schema.invites).values({ email, invitedBy: 'test' });
      clock.now = new Date(clock.now.getTime() + 1000); // the new code is the newest
      const again = await app.inject({ method: 'POST', url: '/auth/email/start', headers: WEB, payload: { email: email.toUpperCase(), password: PASSWORD } });
      expect(again.statusCode).toBe(200);
      const verify = await app.inject({ method: 'POST', url: '/auth/email/verify', headers: WEB, payload: { email, code: again.json().devCode } });
      expect(verify.statusCode).toBe(200);
      const [invite] = await handle.db.select().from(schema.invites).where(eq(schema.invites.email, email));
      expect(invite!.acceptedAt).not.toBeNull();
      // Invited: off the waiting list.
      expect((await listInviteRequests(handle.db)).some((r) => r.email === email)).toBe(false);
      const closed = await app.inject({ method: 'DELETE', url: '/me', headers: { ...WEB, cookie: sessionCookie(verify) } });
      expect(closed.statusCode, closed.body).toBe(200);
      expect(await handle.db.select().from(schema.invites).where(eq(schema.invites.email, email))).toHaveLength(0);
      expect((await listInviteRequests(handle.db)).some((r) => r.email === email)).toBe(false);
    } finally {
      signup.inviteOnly = false;
    }
  });

  it('lets existing accounts keep signing in, and honours revoked invites', async () => {
    const { email } = await webSignIn();
    signup.inviteOnly = true;
    try {
      const start = await app.inject({ method: 'POST', url: '/auth/email/start', headers: WEB, payload: { email, password: PASSWORD } });
      expect(start.statusCode).toBe(200);
      const revoked = `${randomUUID()}@test.local`;
      await handle.db.insert(schema.invites).values({ email: revoked, invitedBy: 'test', revokedAt: clock.now });
      const res = await app.inject({ method: 'POST', url: '/auth/email/start', headers: WEB, payload: { email: revoked, password: PASSWORD } });
      expect(res.json()).toEqual({ ok: true });
      expect(notices).toContainEqual({ to: revoked, kind: 'invite_only' });
    } finally {
      signup.inviteOnly = false;
    }
  });
});

describe('Google on the web', () => {
  it('accepts tokens issued to the web client id', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/auth/google',
      headers: WEB,
      payload: await ids.google({ sub: `g-${randomUUID()}`, email: `${randomUUID()}@gmail.com`, email_verified: true }, { aud: GOOGLE_WEB_AUD }),
    });
    expect(res.statusCode).toBe(200);
    sessionCookie(res);
  });
});

describe('Forgot password', () => {
  it('resets the password, ends other sessions and signs this device in', async () => {
    const { email, cookie: oldCookie } = await webSignIn();
    const start = await app.inject({ method: 'POST', url: '/auth/password/reset/start', headers: WEB, payload: { email } });
    expect(start.statusCode).toBe(200);
    const code = start.json().devCode as string;
    expect(code).toMatch(/^\d{8}$/);
    await expect.poll(() => resetCodes.at(-1)).toBe(code);

    // A reset code can't sign in, and a wrong code can't reset.
    expect((await app.inject({ method: 'POST', url: '/auth/email/verify', headers: WEB, payload: { email, code } })).statusCode).toBe(400);
    expect((await app.inject({ method: 'POST', url: '/auth/password/reset/finish', headers: WEB, payload: { email, code: '123456', newPassword: 'a brand new password' } })).statusCode).toBe(400);
    const wrong = code === '00000000' ? '11111111' : '00000000';
    const bad = await app.inject({ method: 'POST', url: '/auth/password/reset/finish', headers: WEB, payload: { email, code: wrong, newPassword: 'a brand new password' } });
    expect(bad.statusCode).toBe(401);
    const short = await app.inject({ method: 'POST', url: '/auth/password/reset/finish', headers: WEB, payload: { email, code, newPassword: 'short' } });
    expect(short.statusCode).toBe(400);

    const done = await app.inject({ method: 'POST', url: '/auth/password/reset/finish', headers: WEB, payload: { email, code, newPassword: 'a brand new password' } });
    expect(done.statusCode).toBe(200);
    // Whoever has the inbox can do this: the player is told it happened.
    expect(notices).toContainEqual({ to: email, kind: 'password_changed' });
    const fresh = sessionCookie(done);
    expect((await app.inject({ method: 'GET', url: '/me', headers: { ...WEB, cookie: oldCookie } })).statusCode).toBe(401);
    expect((await app.inject({ method: 'GET', url: '/me', headers: { ...WEB, cookie: fresh } })).statusCode).toBe(200);
    // The code is spent.
    const replay = await app.inject({ method: 'POST', url: '/auth/password/reset/finish', headers: WEB, payload: { email, code, newPassword: 'another new password' } });
    expect(replay.statusCode).toBe(401);
    // Old password out, new one in (judged once the code is entered).
    const signInWith = async (password: string) => {
      const started = await app.inject({ method: 'POST', url: '/auth/email/start', headers: WEB, payload: { email, password } });
      return app.inject({ method: 'POST', url: '/auth/email/verify', headers: WEB, payload: { email, code: started.json().devCode } });
    };
    expect((await signInWith(PASSWORD)).json().error.code).toBe('WRONG_PASSWORD');
    expect((await signInWith('a brand new password')).statusCode).toBe(200);
  });

  it('answers the same for an unknown email and sends nothing', async () => {
    const before = resetCodes.length;
    const res = await app.inject({ method: 'POST', url: '/auth/password/reset/start', headers: WEB, payload: { email: `${randomUUID()}@test.local` } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true });
    expect(resetCodes.length).toBe(before);
  });
});

describe('Deleting an account needs a recent sign-in', () => {
  it('asks for a fresh sign-in after the window, then deletes', async () => {
    const { email, cookie } = await webSignIn();
    const saved = clock.now;
    try {
      clock.now = new Date(saved.getTime() + REAUTH_WINDOW_MS + 1000);
      const stale = await app.inject({ method: 'DELETE', url: '/me', headers: { ...WEB, cookie } });
      expect(stale.statusCode).toBe(403);
      expect(stale.json().error.code).toBe('REAUTH_REQUIRED');

      const { cookie: fresh } = await webSignIn(email);
      const ok = await app.inject({ method: 'DELETE', url: '/me', headers: { ...WEB, cookie: fresh } });
      expect(ok.statusCode).toBe(200);
      expect(String(ok.headers['set-cookie'])).toMatch(/Max-Age=0/);
    } finally {
      clock.now = saved;
    }
  });
});

describe('Checkout return per client', () => {
  it('tells the payments provider which app is asking', async () => {
    const { cookie } = await webSignIn();
    const eligible = await app.inject({ method: 'PUT', url: '/me/eligibility', headers: { ...WEB, cookie }, payload: { region: 'NC', acceptTerms: true } });
    expect(eligible.statusCode).toBe(200);
    const details = { legalFirstName: 'Web', legalLastName: 'User', dateOfBirth: '1990-04-12' };
    expect((await app.inject({ method: 'PUT', url: '/me/profile', headers: { ...WEB, cookie }, payload: details })).statusCode).toBe(200);
    const home = { line1: '1 Franklin St', city: 'Chapel Hill', region: 'NC', postalCode: '27514' };
    expect((await app.inject({ method: 'PUT', url: '/me/address', headers: { ...WEB, cookie }, payload: home })).statusCode).toBe(200);
    const res = await app.inject({
      method: 'POST',
      url: '/wallet/deposit',
      headers: { ...WEB, cookie, 'idempotency-key': `dep-${randomUUID()}` },
      payload: { amountCents: '2500' },
    });
    expect(res.statusCode).toBe(200);
    expect(paymentClients.at(-1)).toBe('web');
  });
});

describe('Invites (ops)', () => {
  it('reads emails out of any export: lines, CSV, the KV key listing', () => {
    const kv = JSON.stringify([{ name: 'email:Ann@Example.com' }, { name: 'email:bob@example.co.uk' }, { name: 'rate:1.2.3.4' }]);
    expect(parseEmails(kv)).toEqual(['ann@example.com', 'bob@example.co.uk']);
    expect(parseEmails('email,createdAt\nann@example.com,2026\nANN@example.com,2026\n')).toEqual(['ann@example.com']);
  });

  it('adds, restores and revokes idempotently, with audit rows', async () => {
    const actor = { type: 'system', name: 'test' } as const;
    const a = `${randomUUID()}@test.local`;
    const b = `${randomUUID()}@test.local`;
    expect(await addInvites(ctx, actor, 'test', [a, b, a.toUpperCase()])).toEqual({ added: [a, b], existing: [], restored: [] });
    expect(await revokeInvite(ctx, actor, b)).toBe(true);
    expect(await revokeInvite(ctx, actor, b)).toBe(false);
    expect(await addInvites(ctx, actor, 'test', [a, b])).toEqual({ added: [], existing: [a], restored: [b] });
    const pending = await listInvites(handle.db, 'pending');
    expect(pending.map((r) => r.email)).toEqual(expect.arrayContaining([a, b]));
  });
});

describe('sessions extend while in use (S6)', () => {
  const DAY = 24 * 60 * 60_000;
  let start = clock.now;
  const at = (days: number) => (clock.now = new Date(start.getTime() + days * DAY));
  const me = (cookie: string) => app.inject({ method: 'GET', url: '/me', headers: { ...WEB, cookie } });
  const sessionRow = async (cookie: string) => {
    const tokenHash = createHash('sha256').update(cookie.split('=')[1]!).digest('hex');
    const [row] = await handle.db.select().from(schema.sessions).where(eq(schema.sessions.tokenHash, tokenHash));
    return row!;
  };
  beforeEach(() => {
    start = clock.now;
  });
  afterEach(() => {
    clock.now = start;
  });

  it('keeps a browser that comes back signed in past 30 days, and sends its cookie again', async () => {
    const { cookie } = await webSignIn();
    at(20);
    const res = await me(cookie);
    expect(res.statusCode).toBe(200);
    expect(String(res.headers['set-cookie'])).toBe(`${cookie}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000`);
    at(45);
    expect((await me(cookie)).statusCode).toBe(200);
    const row = await sessionRow(cookie);
    expect(row.expiresAt.getTime()).toBe(start.getTime() + 75 * DAY);
    expect(row.createdAt.getTime()).toBe(start.getTime());
  });

  it('still ends a session nobody used for 30 days', async () => {
    const { cookie } = await webSignIn();
    at(29);
    expect((await me(cookie)).statusCode).toBe(200);
    at(29 + 30.01);
    const res = await me(cookie);
    expect(res.statusCode).toBe(401);
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('writes at most once a day', async () => {
    const { cookie } = await webSignIn();
    at(0.9);
    const res = await me(cookie);
    expect(res.statusCode).toBe(200);
    expect(res.headers['set-cookie']).toBeUndefined();
    expect((await sessionRow(cookie)).expiresAt.getTime()).toBe(start.getTime() + 30 * DAY);
    at(1);
    expect((await me(cookie)).headers['set-cookie']).toBeDefined();
    at(1.5);
    expect((await me(cookie)).headers['set-cookie']).toBeUndefined();
    expect((await sessionRow(cookie)).expiresAt.getTime()).toBe(start.getTime() + 31 * DAY);
  });

  it('extends the iOS app’s token too, with no cookie', async () => {
    const email = `${randomUUID()}@test.local`;
    const begin = await app.inject({ method: 'POST', url: '/auth/email/start', headers: REGION, payload: { email, password: PASSWORD } });
    const verify = await app.inject({ method: 'POST', url: '/auth/email/verify', headers: REGION, payload: { email, code: begin.json().devCode } });
    const authorization = `Bearer ${verify.json().token}`;
    at(20);
    const res = await app.inject({ method: 'GET', url: '/me', headers: { ...REGION, authorization } });
    expect(res.statusCode).toBe(200);
    expect(res.headers['set-cookie']).toBeUndefined();
    at(45);
    expect((await app.inject({ method: 'GET', url: '/me', headers: { ...REGION, authorization } })).statusCode).toBe(200);
  });

  it('ends 90 days after the sign-in however much it is used', async () => {
    const { cookie } = await webSignIn();
    for (let day = 10; day < 90; day += 10) {
      at(day);
      expect((await me(cookie)).statusCode, `day ${day}`).toBe(200);
    }
    expect((await sessionRow(cookie)).expiresAt.getTime()).toBe(start.getTime() + 90 * DAY);
    at(89.9);
    expect((await me(cookie)).statusCode).toBe(200);
    at(90);
    expect((await me(cookie)).statusCode).toBe(401);
  });

  it('reaches the full 90 days when the last extension is shorter than a day', async () => {
    const { cookie } = await webSignIn();
    at(29.5);
    expect((await me(cookie)).statusCode).toBe(200);
    at(59.4);
    expect((await me(cookie)).statusCode).toBe(200);
    expect((await sessionRow(cookie)).expiresAt.getTime()).toBe(start.getTime() + 89.4 * DAY);
    at(60.5);
    expect((await me(cookie)).headers['set-cookie']).toBeDefined();
    expect((await sessionRow(cookie)).expiresAt.getTime()).toBe(start.getTime() + 90 * DAY);
    at(61);
    expect((await me(cookie)).headers['set-cookie']).toBeUndefined();
    at(89.9);
    expect((await me(cookie)).statusCode).toBe(200);
  });

  it('never brings back a logged-out session, and logout still only clears the cookie', async () => {
    const { cookie } = await webSignIn();
    at(20);
    const out = await app.inject({ method: 'POST', url: '/auth/logout', headers: { ...WEB, cookie } });
    expect(out.statusCode).toBe(200);
    expect(out.headers['set-cookie']).toBe('rip_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0');
    const after = await me(cookie);
    expect(after.statusCode).toBe(401);
    expect(after.headers['set-cookie']).toBeUndefined();
    expect((await sessionRow(cookie)).revokedAt).not.toBeNull();
  });

  it('does not make an old sign-in recent', async () => {
    const { cookie } = await webSignIn();
    at(20);
    expect((await me(cookie)).statusCode).toBe(200);
    const res = await app.inject({ method: 'DELETE', url: '/me', headers: { ...WEB, cookie } });
    expect(res.statusCode).toBe(403);
    expect(res.json().error.code).toBe('REAUTH_REQUIRED');
  });

  it('extends once when many requests arrive together', async () => {
    const { cookie } = await webSignIn();
    at(20);
    const all = await Promise.all(Array.from({ length: 12 }, () => me(cookie)));
    expect(all.map((r) => r.statusCode)).toEqual(Array(12).fill(200));
    expect(all.filter((r) => r.headers['set-cookie']).length).toBeGreaterThanOrEqual(1);
    expect((await sessionRow(cookie)).expiresAt.getTime()).toBe(start.getTime() + 50 * DAY);
  });
});
