/** The want list: /me/wants. Kept with the account, only its owner sees it, and nothing about the odds changes. */
import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { schema } from '@rip/db';
import { createTestDb, truncateAll } from '@rip/db/testing';
import { WANT_CHANGE_MAX, WANT_KEY_MAX, WANT_LIST_MAX, activatePack, addToPool, createPack, ensureSystemAccounts, intakeItem, type CoreContext } from '@rip/core';
import { buildApp } from '../src/app';
import { fakePayments, headerGeoProvider } from '../src/providers';
import { buildRegistry } from '../src/registry';
import { testIdentity } from './identity-keys';

const handle = createTestDb();
const ctx: CoreContext = { db: handle.db, registry: buildRegistry({}), seedKey: randomBytes(32), alerts: { send() {} }, now: () => new Date('2026-12-29T15:00:00.000Z') };
const REGION = { 'x-dev-region': 'US-NC' };
let app: FastifyInstance;
let packA: string;
let packB: string;

interface Card { categoryId: string; title: string; subtitle: string; badges: string[]; fmvCents: string; oneIn?: number | null }
interface Detail { odds: { item: Card; weight: number }[]; totalWeight: string; topItems: Card[]; volatilities: unknown }
/** As the web builds it (apps/web/src/features/packs/pool.ts productKey). */
const webKey = (i: Card) => JSON.stringify([i.categoryId, i.title, i.subtitle, i.badges]);
const made = (n: number) => JSON.stringify(['fragrances', `Made up ${n}`, '', []]);

beforeAll(async () => {
  await truncateAll();
  await ensureSystemAccounts(handle.db);
  app = await buildApp({
    ctx, geo: headerGeoProvider, payments: fakePayments, email: { name: 'test', async sendLoginCode() {} },
    identity: (await testIdentity()).verifier, sessionSecret: 'x'.repeat(48), exposeDevCodes: true, logger: false,
  });
  const actor = { type: 'system', name: 'test' } as const;
  const unit = async (i: number, guide: number) =>
    (await intakeItem(ctx, actor, {
      categoryId: 'fragrances', title: `House Scent ${i} EDP 100 ml`,
      attributes: { brand: 'House', name: `Scent ${i}`, concentration: 'edp', sizeMl: 100, condition: 'sealed', fillPercent: 100, family: 'woody', discontinued: false, guideValueCents: String(guide) },
      costBasisCents: BigInt(guide) * 8n / 10n,
    })).item.id;
  const pack = async (slug: string, ids: { itemId: string; weight: number }[]) => {
    const p = await createPack(ctx, actor, { slug, name: slug, categoryId: 'fragrances', tier: 'starter', priceCents: 2500n, targetEvBps: 9000, evBandLowBps: 0, evBandHighBps: 9_999 });
    await addToPool(ctx, actor, p.id, ids);
    await activatePack(ctx, actor, p.id);
    return p.id;
  };
  // Scent 5 is in both packs, and twice in the first: two units of one product.
  packA = await pack('wants-a', [
    { itemId: await unit(1, 800), weight: 700 }, { itemId: await unit(2, 1200), weight: 289 }, { itemId: await unit(3, 3000), weight: 4 },
    { itemId: await unit(5, 9000), weight: 3 }, { itemId: await unit(5, 9000), weight: 4 },
  ]);
  packB = await pack('wants-b', [{ itemId: await unit(1, 800), weight: 90 }, { itemId: await unit(4, 1500), weight: 9 }, { itemId: await unit(5, 9000), weight: 1 }]);
});

afterAll(async () => {
  await app.close();
  await handle.close();
});

async function signIn(): Promise<{ authorization: string } & typeof REGION> {
  const email = `${randomUUID()}@test.local`;
  const start = await app.inject({ method: 'POST', url: '/auth/email/start', payload: { email, password: 'correct horse battery' }, headers: REGION });
  const verify = await app.inject({ method: 'POST', url: '/auth/email/verify', payload: { email, code: start.json().devCode }, headers: REGION });
  return { authorization: `Bearer ${verify.json().token}`, ...REGION };
}
type Headers = Awaited<ReturnType<typeof signIn>>;
const wants = async (headers: Headers) => (await app.inject({ method: 'GET', url: '/me/wants', headers })).json();
const change = (headers: Headers, payload: object) => app.inject({ method: 'PUT', url: '/me/wants', headers, payload });
const detail = async (id: string): Promise<Detail> => (await app.inject({ method: 'GET', url: `/packs/${id}`, headers: REGION })).json();

describe('the want list', () => {
  it('keeps a product with the account, and counts the packs that hold it once each', async () => {
    const me = await signIn();
    expect(await wants(me)).toEqual({ keys: [], packs: {} });
    const page = await detail(packA);
    const scent5 = webKey(page.odds.find((o) => o.item.title.includes('Scent 5'))!.item);
    const scent2 = webKey(page.odds.find((o) => o.item.title.includes('Scent 2'))!.item);

    const added = await change(me, { add: [scent5] });
    expect(added.statusCode).toBe(200);
    // Two units in the first pack are one product; the second pack has it too.
    expect(added.json()).toEqual({ keys: [scent5], packs: { [packA]: 1, [packB]: 1 } });
    expect((await change(me, { add: [scent2, scent5] })).json().packs).toEqual({ [packA]: 2, [packB]: 1 });
    expect((await wants(me)).keys.sort()).toEqual([scent2, scent5].sort());

    // The same change twice does nothing the second time.
    expect((await change(me, { remove: [scent5] })).json()).toEqual({ keys: [scent2], packs: { [packA]: 1 } });
    expect((await change(me, { remove: [scent5] })).json()).toEqual({ keys: [scent2], packs: { [packA]: 1 } });
  });

  it('is only its owner’s, and needs an account', async () => {
    const [a, b] = [await signIn(), await signIn()];
    await change(a, { add: [made(1)] });
    expect((await wants(b)).keys).toEqual([]);
    await change(b, { remove: [made(1)] });
    expect((await wants(a)).keys).toEqual([made(1)]);
    for (const method of ['GET', 'PUT'] as const) {
      const out = await app.inject({ method, url: '/me/wants', headers: REGION, ...(method === 'PUT' ? { payload: { add: [made(1)] } } : {}) });
      expect(out.statusCode).toBe(401);
    }
  });

  it('never moves the odds: a pack is the same before and after, for its owner too', async () => {
    const me = await signIn();
    const before = await detail(packA);
    await change(me, { add: before.odds.map((o) => webKey(o.item)) });
    expect(await detail(packA)).toEqual(before);
    const mine = (await app.inject({ method: 'GET', url: `/packs/${packA}`, headers: me })).json();
    expect({ ...mine, fairness: null }).toEqual(before);
  });

  it('refuses anything that isn’t a product key, and keeps none of that change', async () => {
    const me = await signIn();
    for (const bad of ['hello', '[]', '["fragrances","x",""]', '["fragrances","x","",[1]]', '["","x","",[]]', '["fragrances", "x", "", []]', JSON.stringify(['f', 'x'.repeat(WANT_KEY_MAX), '', []]), '']) {
      const res = await change(me, { add: [made(1), bad] });
      expect(res.statusCode, bad.slice(0, 40)).toBe(400);
      expect(res.json().error.code).toBe('VALIDATION');
    }
    expect((await change(me, { add: Array.from({ length: WANT_CHANGE_MAX + 1 }, (_, i) => made(i)) })).statusCode).toBe(400);
    expect((await wants(me)).keys).toEqual([]);
  });

  it('stops at the limit, even for changes sent at once, and says so by what it answers', async () => {
    const me = await signIn();
    const lots = Array.from({ length: WANT_LIST_MAX / WANT_CHANGE_MAX + 1 }, (_, l) => Array.from({ length: WANT_CHANGE_MAX }, (_, i) => made(l * WANT_CHANGE_MAX + i)));
    const sent = await Promise.all(lots.map((add) => change(me, { add })));
    expect(sent.map((r) => r.statusCode)).toEqual(lots.map(() => 200));
    const full = (await wants(me)).keys as string[];
    expect(full).toHaveLength(WANT_LIST_MAX);
    expect((await change(me, { add: [made(9999)] })).json().keys).not.toContain(made(9999));
    // Taking one off makes room, in the same change.
    expect((await change(me, { remove: [full[0]], add: [made(9999)] })).json().keys).toContain(made(9999));
  });

  it('leaves out packs of a category this player can\u2019t see, from both answers, and counts them for one who can', async () => {
    const me = await signIn();
    const insider = await signIn();
    const key = webKey((await detail(packA)).odds[0]!.item);
    expect(Object.keys((await change(me, { add: [key] })).json().packs)).toContain(packA);
    await change(insider, { add: [key] });
    const { user } = (await app.inject({ method: 'GET', url: '/me', headers: insider })).json();
    const flag = 'category:fragrances';
    await handle.db.insert(schema.featureFlags).values({ flag, region: '*', enabled: false });
    await handle.db.insert(schema.featureFlagUsers).values({ flag, userId: user.id, enabled: true });
    try {
      expect(await wants(me)).toEqual({ keys: [key], packs: {} });
      expect((await change(me, { add: [key] })).json()).toEqual({ keys: [key], packs: {} });
      expect(Object.keys((await wants(insider)).packs)).toContain(packA);
    } finally {
      await handle.db.delete(schema.featureFlagUsers).where(eq(schema.featureFlagUsers.flag, flag));
      await handle.db.delete(schema.featureFlags).where(eq(schema.featureFlags.flag, flag));
    }
    // Off in one region only: gone there, still counted elsewhere.
    await handle.db.insert(schema.featureFlags).values({ flag, region: 'US-NC', enabled: false });
    try {
      expect((await wants(me)).packs).toEqual({});
      expect(Object.keys((await wants({ ...me, 'x-dev-region': 'US-VA' })).packs)).toContain(packA);
    } finally {
      await handle.db.delete(schema.featureFlags).where(eq(schema.featureFlags.flag, flag));
    }
  });

  it('goes with the account when it is deleted', async () => {
    const me = await signIn();
    const { user } = (await app.inject({ method: 'GET', url: '/me', headers: me })).json();
    await change(me, { add: [made(1)] });
    const rows = () => handle.db.select().from(schema.wantedProducts).where(eq(schema.wantedProducts.userId, user.id));
    expect(await rows()).toHaveLength(1);
    expect((await app.inject({ method: 'DELETE', url: '/me', headers: me, payload: { expectedBalanceCents: '0', expectedItems: 0 } })).statusCode).toBe(200);
    expect(await rows()).toHaveLength(0);
  });
});

describe('Top pulls’ odds', () => {
  it('gives each one its exact chance, every unit of the product counted, the same on the shelf and the page', async () => {
    const page = await detail(packA);
    const total = Number(page.totalWeight);
    expect(page.topItems).toHaveLength(3);
    for (const top of page.topItems) {
      const weight = page.odds.filter((o) => webKey(o.item) === webKey(top) && o.item.fmvCents === top.fmvCents).reduce((n, o) => n + o.weight, 0);
      expect(top.oneIn, top.title).toBe(Math.round(total / weight));
    }
    // 7 in 1,000 over two units: 1 in 142.86.
    expect(page.topItems[0]).toMatchObject({ fmvCents: '9000', oneIn: 143 });
    const shelf = (await app.inject({ method: 'GET', url: '/packs', headers: REGION })).json().packs.find((p: { id: string }) => p.id === packA);
    expect(shelf.topItems).toEqual(page.topItems);
  });
});
