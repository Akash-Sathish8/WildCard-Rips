/**
 * Test harness for @rip/core. Uses a test-only "widgets" category so the core
 * suite never depends on a real category package.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { schema, type DbHandle } from '@rip/db';
import { createTestDb, truncateAll } from '@rip/db/testing';
import {
  CategoryRegistry,
  DEFAULT_BUYBACK_POLICY,
  activatePack,
  addToPool,
  createPack,
  ensureSystemAccounts,
  ensureUserCashAccount,
  inTransaction,
  intakeItem,
  postDepositSettled,
  type Actor,
  type Alert,
  type CategoryPlugin,
  type CoreContext,
  type PoolEntryWeights,
} from '../src/index';

export const widgetSchema = z.object({
  sku: z.string().min(1),
  valueCents: z.string().regex(/^\d+$/),
});
export type WidgetAttrs = z.infer<typeof widgetSchema>;

/** Price overrides by sku, so tests can move the market. */
export const widgetPrices = new Map<string, bigint>();

export const widgetsPlugin: CategoryPlugin<WidgetAttrs> = {
  id: 'widgets',
  displayName: 'Widgets',
  itemSchema: widgetSchema,
  async authenticate(item) {
    const ok = !item.attributes.sku.startsWith('FAKE');
    return { ok, method: 'test', reasons: ok ? [] : ['counterfeit sku'], details: {}, checkedAt: new Date() };
  },
  async priceOracle(item) {
    const cents = widgetPrices.get(item.attributes.sku) ?? BigInt(item.attributes.valueCents);
    return { cents, source: 'test_oracle', asOf: new Date() };
  },
  buybackPolicy: DEFAULT_BUYBACK_POLICY,
  shippingRules: { insuranceRequired: true, signatureRequiredAboveCents: 50_000n, hazmat: false, blockedShipRegions: [] },
  restrictedRegions: ['CA-QC'],
  presentItem: (a) => ({ subtitle: `SKU ${a.sku}`, badges: [], facts: [{ label: 'SKU', value: a.sku }] }),
};

export interface TestEnv {
  ctx: CoreContext;
  handle: DbHandle;
  alerts: Alert[];
  clock: { now: Date; advance(ms: number): void };
  admin: Actor;
}

export const GEO_NC = { ipRegion: 'US-NC', addressRegion: null };

export function makeEnv(opts: { poolSize?: number } = {}): TestEnv {
  const handle = createTestDb({ max: opts.poolSize ?? 12 });
  const alerts: Alert[] = [];
  const clock = {
    now: new Date('2026-11-01T12:00:00.000Z'),
    advance(ms: number) {
      this.now = new Date(this.now.getTime() + ms);
    },
  };
  const ctx: CoreContext = {
    db: handle.db,
    registry: new CategoryRegistry([widgetsPlugin as CategoryPlugin]),
    seedKey: randomBytes(32),
    alerts: { send: (a) => void alerts.push(a) },
    now: () => clock.now,
  };
  return { ctx, handle, alerts, clock, admin: { type: 'system', name: 'test' } };
}

/** Wipe all data and restore the rows migrations normally provide. */
export async function resetData(env: TestEnv): Promise<void> {
  await truncateAll();
  await ensureSystemAccounts(env.ctx.db);
  await env.ctx.db.insert(schema.blockedRegions).values({ code: 'US-WA', reason: 'default' });
  widgetPrices.clear();
}

export async function createUser(env: TestEnv, depositCents = 0n): Promise<string> {
  const [u] = await env.ctx.db
    .insert(schema.users)
    .values({ email: `${randomUUID()}@test.local` })
    .returning({ id: schema.users.id });
  if (depositCents > 0n) await fund(env, u!.id, depositCents);
  return u!.id;
}

export async function fund(env: TestEnv, userId: string, amount: bigint): Promise<void> {
  await inTransaction(env.ctx.db, async (tx) => {
    const [dep] = await tx
      .insert(schema.deposits)
      .values({ userId, provider: 'test', amountCents: amount, idempotencyKey: randomUUID(), status: 'succeeded' })
      .returning({ id: schema.deposits.id });
    await ensureUserCashAccount(tx, userId);
    await postDepositSettled(tx, { depositId: dep!.id, userId, amount, provider: 'test' });
  });
}

export async function createItems(env: TestEnv, values: bigint[], cost = (v: bigint) => (v * 8n) / 10n): Promise<string[]> {
  const ids: string[] = [];
  for (const v of values) {
    const sku = `W-${randomUUID().slice(0, 8)}`;
    const { item } = await intakeItem(env.ctx, env.admin, {
      categoryId: 'widgets',
      title: `Widget ${sku}`,
      attributes: { sku, valueCents: v.toString() },
      costBasisCents: cost(v),
    });
    ids.push(item.id);
  }
  return ids;
}

/** An active pack with the given pool. Defaults to a wide EV band so the guard only trips on an empty pool. */
export async function createActivePack(
  env: TestEnv,
  pool: PoolEntryWeights[],
  opts: { priceCents?: bigint; target?: number; low?: number; high?: number } = {},
): Promise<string> {
  const pack = await createPack(env.ctx, env.admin, {
    slug: `pack-${randomUUID().slice(0, 8)}`,
    name: 'Test Pack',
    categoryId: 'widgets',
    tier: 'core',
    priceCents: opts.priceCents ?? 1000n,
    targetEvBps: opts.target ?? 9000,
    evBandLowBps: opts.low ?? 0,
    evBandHighBps: opts.high ?? 1_000_000,
  });
  await addToPool(env.ctx, env.admin, pack.id, pool);
  await activatePack(env.ctx, env.admin, pack.id);
  return pack.id;
}

export const idem = () => `k_${randomUUID()}`;
