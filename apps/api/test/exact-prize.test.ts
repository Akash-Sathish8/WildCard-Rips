/**
 * The prize is the exact item the odds listed. A pack's page opens on part of its list, so a player can
 * rip before the rest is in: what they win is still a listed item, and it stays that item, down to its
 * size, shade, colour and condition, through the reveal, the collection, the shipment and ops' order.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { and, eq, sql } from 'drizzle-orm';
import { rawRun, schema } from '@rip/db';
import { createTestDb, truncateAll } from '@rip/db/testing';
import { ensureSystemAccounts, type Alert, type CoreContext, type ItemCardDto, type PackDetailDto, type PullViewDto } from '@rip/core';
import { buildApp } from '../src/app';
import { buyFrom } from '../src/buy-from';
import type { Env } from '../src/env';
import { makeOps } from '../src/ops/commands';
import { fakePayments, headerGeoProvider } from '../src/providers';
import { buildRegistry } from '../src/registry';
import { testIdentity } from './identity-keys';

const handle = createTestDb();
const db = handle.db;
const alerts: Alert[] = [];
const ctx: CoreContext = {
  db,
  registry: buildRegistry({ SPOT_PRICES: 'off' }),
  seedKey: randomBytes(32),
  alerts: { send: (a) => void alerts.push(a) },
  now: () => new Date(),
  catalogCacheMs: 60_000,
  buyFrom: async (item) => buyFrom(item, new Map()),
};
const ADMIN = 'admin@rip.local';
const REGION = { 'x-dev-region': 'US-NC' };
const out: string[] = [];
/** What the --keys file of pool:remove says. */
let keys = '';
const ops = makeOps({ NODE_ENV: 'test' } as Env, ctx, { out: (...p) => void out.push(p.join(' ')), err: () => {} }, ADMIN, undefined, { readTextFile: async () => keys });
let app: FastifyInstance;
let token = '';

const call = async <T>(method: 'GET' | 'POST' | 'PUT', url: string, payload?: object): Promise<T> => {
  const res = await app.inject({ method, url, headers: { ...REGION, authorization: `Bearer ${token}`, 'idempotency-key': randomUUID() }, ...(payload ? { payload } : {}) });
  expect(res.statusCode, `${method} ${url}: ${res.body.slice(0, 300)}`).toBe(200);
  return res.json() as T;
};
/** Everything the card says about the item, but not which unit it is. */
const said = ({ id: _id, ...card }: ItemCardDto) => card;
const classic = (d: PackDetailDto) => d.volatilities.find((v) => v.id === 'classic')!;

beforeAll(async () => {
  await truncateAll();
  await ensureSystemAccounts(db);
  await db.insert(schema.users).values({ email: ADMIN, role: 'admin' });
  await ops['catalog:stock']!(['--images', 'https://img.example.com/items']);
  // The catalog's bottles are all sealed: make some testers, so there is a condition to carry.
  await rawRun(db, sql`UPDATE items SET attributes = jsonb_set(attributes, '{condition}', '"tester"') WHERE category_id = 'fragrances'`);
  app = await buildApp({
    ctx, geo: headerGeoProvider, payments: fakePayments, email: { name: 'test', async sendLoginCode() {} }, identity: (await testIdentity()).verifier,
    sessionSecret: 'x'.repeat(48), exposeDevCodes: true, logger: false,
  });
  const login = { email: `${randomUUID()}@test.local`, password: 'correct horse battery' };
  const start = await app.inject({ method: 'POST', url: '/auth/email/start', headers: REGION, payload: login });
  token = (await app.inject({ method: 'POST', url: '/auth/email/verify', headers: REGION, payload: { ...login, code: start.json().devCode } })).json().token;
  await call('PUT', '/me/eligibility', { region: 'NC', acceptTerms: true });
  await call('PUT', '/me/profile', { legalFirstName: 'Test', legalLastName: 'User', dateOfBirth: '1990-04-12' });
  await call('PUT', '/me/address', { line1: '1 Franklin St', city: 'Chapel Hill', region: 'NC', postalCode: '27514', recipientName: 'Test User' });
  for (let i = 0; i < 4; i++) await call('POST', '/wallet/deposit', { amountCents: '250000' });
}, 120_000);
afterAll(async () => {
  await app.close();
  await handle.close();
});

/** The category's pack with the most of its chances on items (with these facts) its page doesn't open on, so a few rips reach one. */
async function partlyLoaded(categoryId: string, facts: string[] = []): Promise<{ id: string; first: PackDetailDto; all: PackDetailDto; off: number }> {
  const packs = await db.select({ id: schema.packs.id }).from(schema.packs).where(and(eq(schema.packs.categoryId, categoryId), eq(schema.packs.status, 'active')));
  const partly = [];
  for (const { id } of packs) {
    const first = await call<PackDetailDto>('GET', `/packs/${id}?odds=first`);
    if (!first.oddsPartial) continue;
    const onPage = new Set(first.odds.map((r) => r.item.id));
    const all = await call<PackDetailDto>('GET', `/packs/${id}`);
    const off = all.odds.filter((r) => !onPage.has(r.item.id) && facts.every((label) => r.item.facts.some((f) => f.label === label))).reduce((sum, r) => sum + r.weight, 0) / Number(all.totalWeight);
    partly.push({ id, first, all, off });
  }
  return partly.sort((x, y) => y.off - x.off)[0]!;
}

describe('a rip from a list that is only partly in', () => {
  it.each([
    { category: 'fragrances', facts: ['Size', 'Condition'] },
    { category: 'makeup', facts: ['Shade', 'Size'] },
    { category: 'wallets', facts: ['Colour'] },
  ])('$category: an item not on the page yet is the same one from the reveal to the order', async ({ category, facts }) => {
    const { id, first, all, off } = await partlyLoaded(category, facts);
    expect(off, 'enough of the odds are off the page for the draw to get there').toBeGreaterThan(0.1);
    const onPage = new Set(first.odds.map((r) => r.item.id));
    // Buy on what the page has, as the web does, until the draw gives one it hasn't got, with those facts.
    let pull!: PullViewDto;
    const terms = { expectedPriceCents: first.priceCents, expectedOddsVersion: classic(first).oddsVersion!, expectedOfferVersion: classic(first).offerVersion! };
    for (let tries = 0; ; tries++) {
      expect(tries, 'the draw never left the first rows').toBeLessThan(150);
      ({ pull } = await call<{ pull: PullViewDto }>('POST', `/packs/${id}/purchase`, terms));
      const has = facts.every((label) => pull.item.facts.some((f) => f.label === label));
      if (!onPage.has(pull.fairness.selectedItemId) && has) break;
      await call('POST', `/pulls/${pull.id}/sell`, {});
    }

    // The reveal: the listed item, at the listed value.
    const listed = all.odds.find((r) => r.item.id === pull.fairness.selectedItemId)!;
    expect(said(pull.item)).toEqual(said(listed.item));
    expect(pull.rarity).toBe(listed.rarity);
    expect(pull.item.id).toBe(pull.fairness.awardedItemId);
    // Its order needs every one of these to buy the right one.
    for (const label of facts) {
      const { value } = pull.item.facts.find((f) => f.label === label)!;
      expect(pull.item.display.fullLabel.toLowerCase(), label).toContain(value.toLowerCase());
    }

    // The collection.
    await call('POST', `/pulls/${pull.id}/vault`);
    const { items } = await call<{ items: PullViewDto[] }>('GET', '/vault');
    expect(items.find((p) => p.id === pull.id)!.item).toEqual(pull.item);

    // The shipping request, and the player's list of them.
    alerts.length = 0;
    const { shipment, pull: shipping } = await call<{ shipment: { id: string; item: { title: string } }; pull: PullViewDto }>('POST', `/pulls/${pull.id}/ship`, {});
    expect(shipping.item).toEqual(pull.item);
    expect(shipment.item.title).toBe(pull.item.display.fullLabel);
    const { shipments } = await call<{ shipments: { id: string; item: { title: string } }[] }>('GET', '/shipments');
    expect(shipments.find((s) => s.id === shipment.id)!.item.title).toBe(pull.item.display.fullLabel);

    // Ops' order: the same unit, named in full, with the store's own number for the item that was drawn.
    const [row] = await db.select().from(schema.shipments).where(eq(schema.shipments.id, shipment.id));
    expect(row).toMatchObject({ itemId: pull.item.id, pullId: pull.id });
    const [drawn] = await db.select().from(schema.items).where(eq(schema.items.id, listed.item.id));
    const [won] = await db.select().from(schema.items).where(eq(schema.items.id, pull.item.id));
    expect(won).toMatchObject({ title: drawn!.title, productKey: drawn!.productKey, attributes: drawn!.attributes, categoryId: category });
    out.length = 0;
    await ops['ship:list']!([]);
    expect(out.find((l) => l.startsWith(shipment.id))).toContain(pull.item.display.fullLabel);
    const order = alerts.find((a) => a.code === 'SHIPMENT_REQUESTED')!;
    expect(order.text!.split('\n')[1]).toBe(pull.item.display.fullLabel);
    const number = (drawn!.attributes as { retailerSku?: string }).retailerSku;
    if (category !== 'fragrances') expect(order.text).toContain(`item ${number!}`);
  }, 60_000);

  it('an item ops took out after the page opened: the rip is refused, and it is on no list and in no draw after', async () => {
    const { id, first, all } = await partlyLoaded('makeup');
    const onPage = new Set(first.odds.map((r) => r.item.id));
    const gone = all.odds.find((r) => !onPage.has(r.item.id) && r.weight > 0)!;
    const [unit] = await db.select().from(schema.items).where(eq(schema.items.id, gone.item.id));
    keys = unit!.productKey!;
    await ops['pool:remove']!(['--keys', 'keys.txt', 'no store has it']);

    const { balanceCents: before } = await call<{ balanceCents: string }>('GET', '/wallet');
    const stale = await app.inject({
      method: 'POST', url: `/packs/${id}/purchase`, headers: { ...REGION, authorization: `Bearer ${token}`, 'idempotency-key': randomUUID() },
      payload: { expectedPriceCents: first.priceCents, expectedOddsVersion: classic(first).oddsVersion, expectedOfferVersion: classic(first).offerVersion },
    });
    expect(stale.json().error.code).toBe('ODDS_CHANGED');
    expect((await call<{ balanceCents: string }>('GET', '/wallet')).balanceCents).toBe(before);

    for (const url of [`/packs/${id}?odds=first`, `/packs/${id}`]) {
      const { odds } = await call<PackDetailDto>('GET', url);
      expect(odds.map((r) => r.item.title), url).not.toContain(gone.item.title);
    }
    const { pull } = await call<{ pull: PullViewDto }>('POST', `/packs/${id}/purchase`, {});
    expect(pull.fairness.poolSnapshot!.map((e) => e.itemId)).not.toContain(gone.item.id);
  }, 60_000);
});
