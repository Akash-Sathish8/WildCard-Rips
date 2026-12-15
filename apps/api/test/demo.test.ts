import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { schema } from '@rip/db';
import { createTestDb, truncateAll } from '@rip/db/testing';
import { activatePack, addToPool, categoryFlag, checkLedgerInvariants, createPack, ensureSystemAccounts, intakeItem, type CategoryPlugin, type CoreContext } from '@rip/core';
import { buildApp } from '../src/app';
import { makeOps } from '../src/ops/commands';
import type { Env } from '../src/env';
import { fakePayments, headerGeoProvider } from '../src/providers';
import { buildRegistry, INSTALLED_CATEGORIES } from '../src/registry';
import { DEMO_BALANCE_CENTS, DEMO_EMAIL_DOMAIN } from '../src/demo';
import { testIdentity } from './identity-keys';

const handle = createTestDb();
const clock = { now: new Date('2026-11-06T15:00:00.000Z') };
// A category that is both closed (rippable: false) and switched off everywhere: only demo accounts see and open it.
const CLOSED = 'closedscents';
const fragrances = INSTALLED_CATEGORIES.find((c) => c.id === 'fragrances')!;
const closedCategory = { ...fragrances, id: CLOSED, plugin: (env: object) => ({ ...(fragrances.plugin(env) as CategoryPlugin), id: CLOSED, displayName: 'Closed Scents', rippable: false }) };
const ctx: CoreContext = {
  db: handle.db,
  registry: buildRegistry({}, [...INSTALLED_CATEGORIES, closedCategory]),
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
let closedPackId: string;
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
        family: 'woody', discontinued: false, guideValueCents: String(guide),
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

  const closedIds: string[] = [];
  for (const [i, guide] of [1500, 2600, 9000].entries()) {
    const { item } = await intakeItem(ctx, actor, {
      categoryId: CLOSED,
      title: `Closed Scent ${i} EDP 100 ml`,
      attributes: {
        brand: 'Closed House', name: `Scent ${i}`, concentration: 'edp', sizeMl: 100, condition: 'sealed', fillPercent: 100,
        family: 'woody', discontinued: false, guideValueCents: String(guide),
      },
      costBasisCents: BigInt(guide) * 8n / 10n,
    });
    closedIds.push(item.id);
  }
  const closed = await createPack(ctx, actor, {
    slug: 'closed-test', name: 'Closed Test Pack', categoryId: CLOSED, tier: 'starter', priceCents: 2_000n,
    targetEvBps: 9000, evBandLowBps: 0, evBandHighBps: 1_000_000,
  });
  await addToPool(ctx, actor, closed.id, closedIds.map((itemId) => ({ itemId, weight: 1 })));
  await activatePack(ctx, actor, closed.id);
  closedPackId = closed.id;
  await handle.db.insert(schema.featureFlags).values({ flag: categoryFlag(CLOSED), region: '*', enabled: false });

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
    // The app says play money, never "available to withdraw".
    expect(wallet.json().demo).toBe(true);

    const report = await checkLedgerInvariants(handle.db);
    expect(report).toMatchObject({ totalSum: 0n, unbalancedTransactions: [], cacheMismatches: [], overdrawnUsers: [] });
  });

  it('can sell a pull back (play money stays in the account)', async () => {
    const t = await token();
    const buy = await app.inject({ method: 'POST', url: `/packs/${packId}/purchase`, headers: auth(t, 'demo-sell-buy-01'), payload: {} });
    const sell = await app.inject({ method: 'POST', url: `/pulls/${buy.json().pull.id}/sell`, headers: auth(t, 'demo-sell-0000001'), payload: {} });
    expect(sell.statusCode, sell.body).toBe(200);
  });

  it('ops demo:fund adds play money on top of the balance, and only to demo accounts', async () => {
    const ops = makeOps({ NODE_ENV: 'production' } as Env, ctx, { out: (...p) => void out.push(p.join(' ')), err: () => {} }, 'admin@rip.local');
    const t = await token();
    const before = BigInt((await app.inject({ method: 'GET', url: '/wallet', headers: auth(t) })).json().balanceCents);
    await ops['demo:fund']!([LOGIN, '1,000,000']);
    expect(out.at(-1)).toContain('Added $1000000.00 of play money');
    const after = await app.inject({ method: 'GET', url: '/wallet', headers: auth(t) });
    expect(BigInt(after.json().balanceCents)).toBe(before + 100_000_000n);
    // The refill only tops up to $10,000: the extra stays after a rip.
    await app.inject({ method: 'POST', url: `/packs/${packId}/purchase`, headers: auth(t, 'demo-fund-buy-0001'), payload: {} });
    const spent = await app.inject({ method: 'GET', url: '/wallet', headers: auth(t) });
    expect(BigInt(spent.json().balanceCents)).toBe(before + 100_000_000n - 500_000n);
    await expect(ops['demo:fund']!(['nobody-here', '5'])).rejects.toThrow('No demo account');
    await expect(ops['demo:fund']!([LOGIN, '0'])).rejects.toThrow('more than $0');
    const [audit] = await handle.db.select().from(schema.auditLog).where(eq(schema.auditLog.action, 'ops.demo_funded'));
    expect(audit?.after).toEqual({ amountCents: '100000000' });
    expect(await checkLedgerInvariants(handle.db)).toMatchObject({ totalSum: 0n, unbalancedTransactions: [], overdrawnUsers: [] });
  });

  it('sees and rips closed and hidden categories; nobody else sees them', async () => {
    const visitor = await app.inject({ method: 'GET', url: '/categories', headers: { 'x-dev-region': 'US-NC' } });
    expect(visitor.json().categories.map((c: { id: string }) => c.id)).not.toContain(CLOSED);
    const visitorPack = await app.inject({ method: 'GET', url: `/packs/${closedPackId}`, headers: { 'x-dev-region': 'US-NC' } });
    expect(visitorPack.statusCode).toBe(404);

    const t = await token();
    const cats = await app.inject({ method: 'GET', url: '/categories', headers: { authorization: `Bearer ${t}`, 'x-dev-region': 'US-NC' } });
    const all = cats.json().categories as Array<{ id: string; rippable: boolean }>;
    expect(all.find((c) => c.id === CLOSED)).toMatchObject({ rippable: true });
    expect(all.every((c) => c.rippable)).toBe(true);
    const packs = await app.inject({ method: 'GET', url: '/packs', headers: { authorization: `Bearer ${t}`, 'x-dev-region': 'US-NC' } });
    expect(packs.json().packs.map((p: { id: string }) => p.id)).toContain(closedPackId);

    const buy = await app.inject({ method: 'POST', url: `/packs/${closedPackId}/purchase`, headers: auth(t, 'demo-closed-buy-01'), payload: {} });
    expect(buy.statusCode, buy.body).toBe(200);
    const sell = await app.inject({ method: 'POST', url: `/pulls/${buy.json().pull.id}/sell`, headers: auth(t, 'demo-closed-sell-1'), payload: {} });
    expect(sell.statusCode, sell.body).toBe(200);
  });

  it('marks its pack sales, intakes and sell-backs as demo in the ledger', async () => {
    const txs = await handle.db.select().from(schema.ledgerTransactions);
    const byKind = (kind: string) => txs.filter((t) => t.kind === kind);
    for (const kind of ['pack_purchase', 'buyback']) {
      expect(byKind(kind).length, kind).toBeGreaterThan(0);
      for (const t of byKind(kind)) expect(t.metadata, kind).toMatchObject({ demo: true });
    }
    // Stock intake by the house (before any demo rip) is not demo; a demo rip's copy is.
    const intakes = byKind('inventory_intake');
    expect(intakes.some((t) => t.metadata.demo === true)).toBe(true);
    expect(intakes.some((t) => t.metadata.demo === undefined)).toBe(true);
  });

  let sharedToken = '';
  it('can share its shelves, and the public page says they are play money', async () => {
    const t = (sharedToken = await token());
    const named = await app.inject({ method: 'PUT', url: '/me/username', headers: auth(t), payload: { username: 'demoshowcase' } });
    expect(named.statusCode, named.body).toBe(200);
    const pub = await app.inject({ method: 'PUT', url: '/me/collection/visibility', headers: auth(t), payload: { public: true } });
    expect(pub.statusCode, pub.body).toBe(200);
    const seen = await app.inject({ method: 'GET', url: '/users/demoshowcase/collection', headers: { 'x-dev-region': 'US-NC' } });
    expect(seen.statusCode, seen.body).toBe(200);
    expect(seen.json()).toMatchObject({ username: 'demoshowcase', demo: true });
    expect(seen.json().items.length).toBeGreaterThan(0);
  });

  it('ops demo:rename changes the login and keeps the balance, shelves and password', async () => {
    const ops = makeOps({ NODE_ENV: 'production' } as Env, ctx, { out: (...p) => void out.push(p.join(' ')), err: () => {} }, 'admin@rip.local');
    // The session from before the rename (sign-ins per login are capped, so no new one here).
    const before = (await app.inject({ method: 'GET', url: '/wallet', headers: auth(sharedToken) })).json().balanceCents;
    await ops['demo:rename']!([LOGIN, 'Anna']);
    expect(out.at(-1)).toContain('now signs in as anna');
    const res = await signIn('Anna', PASSWORD);
    expect(res.statusCode, res.body).toBe(200);
    // The old login is now just an unknown name (checked on the session's account, not by signing in: sign-ins per login are capped).
    expect(res.json().user.id).toBe((await handle.db.select().from(schema.users).where(eq(schema.users.email, `anna@${DEMO_EMAIL_DOMAIN}`)))[0]!.id);
    expect(res.json().user.username).toBe('demoshowcase');
    const t = res.json().token;
    expect((await app.inject({ method: 'GET', url: '/wallet', headers: auth(t) })).json().balanceCents).toBe(before);
    await expect(ops['demo:rename']!(['nobody-here', 'x-y-z'])).rejects.toThrow('No demo account');
    await ops['demo:add']!(['someoneelse', PASSWORD]);
    await expect(ops['demo:rename']!(['anna', 'someoneelse'])).rejects.toThrow('already an account');
    await ops['demo:rename']!(['anna', LOGIN]);
    await handle.db.update(schema.users).set({ blockedAt: new Date() }).where(eq(schema.users.email, `someoneelse@${DEMO_EMAIL_DOMAIN}`));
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
    const again = await signIn(LOGIN, 'a-new-password-1');
    expect(again.statusCode, again.body).toBe(200);
    await ops['demo:list']!([]);
    expect(out.at(-1)).toContain('2 demo account(s)');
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
    expect(allTime).toContain(`  GMV (packs opened)      ${usd(gmv)}  ${pulls.length} packs, 1 player`);
    expect(allTime.some((l) => l.startsWith(`  Sold back               ${usd(sold)}`))).toBe(true);
    expect(allTime.some((l) => l.startsWith(`  House kept              ${usd(gmv - sold - kept)}`))).toBe(true);
  });
});
