import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { schema } from '@rip/db';
import { createTestDb, truncateAll } from '@rip/db/testing';
import { activatePack, addToPool, checkLedgerInvariants, createPack, ensureSystemAccounts, intakeItem, type CoreContext } from '@rip/core';
import { buildApp } from '../src/app';
import { makeOps } from '../src/ops/commands';
import type { Env } from '../src/env';
import { fakePayments, headerGeoProvider } from '../src/providers';
import { buildRegistry } from '../src/registry';
import { DEMO_BALANCE_CENTS, DEMO_EMAIL_DOMAIN } from '../src/demo';
import { testIdentity } from './identity-keys';

const handle = createTestDb();
const clock = { now: new Date('2026-11-06T15:00:00.000Z') };
const ctx: CoreContext = {
  db: handle.db,
  registry: buildRegistry({ FRAGRANCE_BATCH_VERIFIER: 'fixture' }),
  seedKey: randomBytes(32),
  alerts: { send() {} },
  now: () => clock.now,
};
// A blocked state's IP: demo accounts play anyway; real accounts don't.
const BLOCKED_IP = { 'x-dev-region': 'US-WA' };
const LOGIN = 'demoTester';
const PASSWORD = 'demo-password-123';
let app: FastifyInstance;
let packId: string;
const out: string[] = [];

beforeAll(async () => {
  await truncateAll();
  await ensureSystemAccounts(handle.db);
  await handle.db.insert(schema.blockedRegions).values({ code: 'US-WA' });
  app = await buildApp({
    ctx,
    geo: headerGeoProvider,
    payments: fakePayments,
    email: { name: 'test', async sendLoginCode() { throw new Error('a demo sign-in must not send email'); } },
    identity: (await testIdentity()).verifier,
    sessionSecret: 'x'.repeat(48),
    exposeDevCodes: true,
    withdrawalsEnabled: true,
    signup: { inviteOnly: true },
    emailAuthPerIp: 1000,
    logger: false,
  });

  const actor = { type: 'system', name: 'test' } as const;
  const ids: string[] = [];
  for (const [i, guide] of [1500, 1800, 2200, 2600, 4500, 9000].entries()) {
    const { item } = await intakeItem(ctx, actor, {
      categoryId: 'fragrances',
      title: `Demo House Scent ${i} EDP 100 ml`,
      attributes: {
        brand: 'Demo House', name: `Scent ${i}`, concentration: 'edp', sizeMl: 100, condition: 'sealed', fillPercent: 100,
        family: 'woody', batchCode: `D${String(i).padStart(5, '0')}`, productionYear: null, discontinued: false, guideValueCents: String(guide),
      },
      costBasisCents: BigInt(guide) * 8n / 10n,
    });
    ids.push(item.id);
  }
  const pack = await createPack(ctx, actor, {
    slug: 'demo-test', name: 'Demo Test Pack', categoryId: 'fragrances', tier: 'starter', priceCents: 500_000n,
    targetEvBps: 9000, evBandLowBps: 0, evBandHighBps: 1_000_000,
  });
  await addToPool(ctx, actor, pack.id, ids.map((itemId) => ({ itemId, weight: 1 })));
  await activatePack(ctx, actor, pack.id);
  packId = pack.id;

  await handle.db.insert(schema.users).values({ email: 'admin@rip.local', role: 'admin' });
  // Made the way ops makes it in production.
  const ops = makeOps({ NODE_ENV: 'production' } as Env, ctx, { out: (...p) => void out.push(p.join(' ')), err: () => {} }, 'admin@rip.local');
  await ops['demo:add']!([LOGIN, PASSWORD]);
});

afterAll(async () => {
  await app.close();
  await handle.close();
});

const signIn = (login: string, password: string, headers: Record<string, string> = BLOCKED_IP) =>
  app.inject({ method: 'POST', url: '/auth/email/start', payload: { email: login, password }, headers });

async function token(): Promise<string> {
  const res = await signIn(LOGIN, PASSWORD);
  expect(res.statusCode).toBe(200);
  return res.json().token;
}

const auth = (t: string, key?: string) => ({ authorization: `Bearer ${t}`, ...BLOCKED_IP, ...(key ? { 'idempotency-key': key } : {}) });

describe('demo accounts', () => {
  it('ops demo:add makes a flagged, onboarded account with the demo balance', async () => {
    expect(out.join('\n')).toContain('Created demo account demotester');
    const [u] = await handle.db.select().from(schema.users).where(eq(schema.users.email, `demotester@${DEMO_EMAIL_DOMAIN}`));
    expect(u?.onboardedAt).not.toBeNull();
    expect(u?.termsVersion).not.toBeNull();
  });

  it('signs straight in with the login and password: no code, no invite, any IP, any case', async () => {
    const res = await signIn('DemoTester', PASSWORD);
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.token).toEqual(expect.any(String));
    expect(body.devCode).toBeUndefined();
    expect(body.user).toMatchObject({ homeRegion: 'NC', termsCurrent: true });
    expect(body.user.onboardedAt).not.toBeNull();
  });

  it('refuses a wrong password and unknown logins', async () => {
    expect((await signIn(LOGIN, 'not-the-password')).json().error.code).toBe('WRONG_PASSWORD');
    const unknown = await signIn('nobody-here', PASSWORD);
    expect(unknown.statusCode).toBe(400);
    expect(unknown.json().error.code).toBe('VALIDATION');
    // Ordinary emails still go through the code step.
    const email = await signIn('someone@example.com', 'whatever-password', { 'x-dev-region': 'US-NC' });
    expect(email.statusCode).toBe(200);
    expect(email.json().token).toBeUndefined();
  });

  it('has $10,000, rips packs bigger than it, and is topped back up', async () => {
    const t = await token();
    const me = await app.inject({ method: 'GET', url: '/me', headers: auth(t) });
    expect(me.json().balanceCents).toBe(DEMO_BALANCE_CENTS.toString());

    // $5,000 a pack from a blocked state's IP: three in a row spends past the $10,000.
    for (const n of [1, 2, 3]) {
      const buy = await app.inject({ method: 'POST', url: `/packs/${packId}/purchase`, headers: auth(t, `demo-buy-00000${n}`), payload: {} });
      expect(buy.statusCode, buy.body).toBe(200);
      expect(buy.json().pull.id).toEqual(expect.any(String));
    }
    const wallet = await app.inject({ method: 'GET', url: '/wallet', headers: auth(t) });
    expect(wallet.json().balanceCents).toBe(DEMO_BALANCE_CENTS.toString());

    const report = await checkLedgerInvariants(handle.db);
    expect(report).toMatchObject({ totalSum: 0n, unbalancedTransactions: [], cacheMismatches: [], overdrawnUsers: [] });
  });

  it('can sell a pull back (play money stays in the account)', async () => {
    const t = await token();
    const buy = await app.inject({ method: 'POST', url: `/packs/${packId}/purchase`, headers: auth(t, 'demo-sell-buy-01'), payload: {} });
    const sell = await app.inject({ method: 'POST', url: `/pulls/${buy.json().pull.id}/sell`, headers: auth(t, 'demo-sell-0000001'), payload: {} });
    expect(sell.statusCode, sell.body).toBe(200);
  });

  it('is locked out of everything that moves real money or bottles, or ends the account', async () => {
    const t = await token();
    const buy = await app.inject({ method: 'POST', url: `/packs/${packId}/purchase`, headers: auth(t, 'demo-lock-buy-01'), payload: {} });
    const pullId = buy.json().pull.id;
    const locked: Array<[string, string, unknown]> = [
      ['POST', `/pulls/${pullId}/ship`, {}],
      ['POST', '/wallet/withdrawals', { amountCents: '1000' }],
      ['POST', '/wallet/deposit', { amountCents: '1000' }],
      ['POST', '/me/identity/session', {}],
      ['PUT', '/me/payout-account/bank', { routingNumber: '021000021', accountNumber: '123456789', accountType: 'checking' }],
      ['GET', '/wallet/withdrawals/quote?amountCents=1000', undefined],
      ['POST', '/me/payout-account/link', {}],
      ['DELETE', '/me', {}],
    ];
    for (const [method, url, payload] of locked) {
      const res = await app.inject({ method: method as 'POST', url, headers: auth(t, 'demo-lock-0000001'), payload: payload as object | undefined });
      expect(res.statusCode, `${method} ${url}: ${res.body}`).toBe(403);
      expect(res.json().error.code).toBe('FORBIDDEN');
    }
  });

  it('demo:add again resets the password', async () => {
    const ops = makeOps({ NODE_ENV: 'production' } as Env, ctx, { out: (...p) => void out.push(p.join(' ')), err: () => {} }, 'admin@rip.local');
    await ops['demo:add']!([LOGIN, 'a-new-password-1']);
    expect((await signIn(LOGIN, PASSWORD)).json().error.code).toBe('WRONG_PASSWORD');
    expect((await signIn(LOGIN, 'a-new-password-1')).statusCode).toBe(200);
    await ops['demo:list']!([]);
    expect(out.at(-1)).toContain('1 demo account(s)');
  });

  it('ops stats leaves play money out of GMV, and counts it exactly with --with-demo', async () => {
    const run = async (args: string[]) => {
      const lines: string[] = [];
      const ops = makeOps({ NODE_ENV: 'production' } as Env, ctx, { out: (...p) => void lines.push(p.join(' ')), err: () => {} }, 'admin@rip.local');
      await ops.stats!(args);
      return lines;
    };
    const realOnly = await run([]);
    expect(realOnly[0]).toContain('Real money only');
    expect(realOnly.filter((l) => l.includes('GMV (packs opened)'))).toEqual(Array(3).fill('  GMV (packs opened)      $0.00  0 packs, 0 players'));

    const pulls = await handle.db.select().from(schema.pulls);
    expect(pulls.length).toBeGreaterThan(0);
    const usd = (v: bigint) => `$${(Number(v) / 100).toFixed(2)}`;
    const gmv = pulls.reduce((a, p) => a + p.priceCents, 0n);
    const sold = pulls.filter((p) => p.status === 'sold').reduce((a, p) => a + (p.soldForCents ?? 0n), 0n);
    const kept = pulls.filter((p) => p.status !== 'sold').reduce((a, p) => a + p.fmvAtRevealCents, 0n);
    const withDemo = await run(['30', '--with-demo']);
    expect(withDemo).toContain('Last 30 days');
    const allTime = withDemo.slice(withDemo.indexOf('All time'));
    expect(allTime).toContain(`  GMV (packs opened)      ${usd(gmv)}  ${pulls.length} packs, 1 players`);
    expect(allTime.some((l) => l.startsWith(`  Sold back               ${usd(sold)}`))).toBe(true);
    expect(allTime.some((l) => l.startsWith(`  House kept              ${usd(gmv - sold - kept)}`))).toBe(true);
  });
});
