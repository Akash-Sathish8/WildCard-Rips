// The first re-solve on every state an earlier version can have left, against what that version (ed3184ea) does with it.
// legacy-rows.txt has a line for each: what it did, and where this one differs, what it does and why.
import { readFileSync, writeFileSync } from 'node:fs';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { eq, inArray, sql } from 'drizzle-orm';
import { schema } from '@rip/db';
import { repriceAndRebalance, resumePack } from '../src/index';
import { createActivePack, createItems, makeEnv, resetData } from './helpers';

const TABLE = new URL('./legacy-rows.txt', import.meta.url);
const STORED = 1500n;
const UNIT = { equal: 1500n, near: 1700n, higher: 3500n, lower: 600n };
const HOURS = { fresh: 24, stale: 72, missing: null };
const states = ['active', 'out_of_stock', 'unpriced', 'held'].flatMap((entry) =>
  ['active', 'paused'].flatMap((pack) =>
    (['equal', 'near', 'higher', 'lower'] as const).flatMap((unit) =>
      (['fresh', 'stale', 'missing'] as const).flatMap((stored) =>
        ['alone', 'shared'].map((product) => ({ entry, pack, unit, stored, product, name: [entry, pack, unit, stored, product].join(' ') })),
      ),
    ),
  ),
);

const env = makeEnv();
beforeAll(async () => resetData(env));
afterAll(() => env.handle.close());

it('takes back, holds and leaves what the version before did, but for the reasons in the table', async () => {
  const { db } = env.ctx;
  const { items, poolEntries, packs, productPrices } = schema;
  const now = env.ctx.now().getTime();
  const units = await createItems(env, states.map((s) => UNIT[s.unit]));
  // The same product in another pack on sale, at the stored price.
  const others = await createItems(env, states.map(() => STORED));
  const packOf = async (ids: string[]) => createActivePack(env, [...ids, ...(await createItems(env, [400n, 900n, 5000n]))].map((itemId) => ({ itemId, weight: 1 })), { priceCents: 2000n });
  await packOf(others.filter((_, i) => states[i]!.product === 'shared'));
  const active = await packOf(units.filter((_, i) => states[i]!.pack === 'active'));
  const paused = await packOf(units.filter((_, i) => states[i]!.pack === 'paused'));
  await db.update(items).set({ productKey: sql`${items.id}::text` });
  for (const [i, s] of states.entries()) {
    await db.update(items).set({ productKey: s.name }).where(inArray(items.id, s.product === 'shared' ? [units[i]!, others[i]!] : [units[i]!]));
    if (s.entry !== 'active') await db.update(poolEntries).set({ status: 'removed', removedReason: s.entry, removedAt: new Date(now - 30 * 3_600_000) }).where(eq(poolEntries.itemId, units[i]!));
    const hours = HOURS[s.stored];
    if (hours === null) continue;
    const at = new Date(now - hours * 3_600_000);
    await db.insert(productPrices).values({ productKey: s.name, retailCents: STORED, inStock: s.entry !== 'out_of_stock', source: 'store-check:target', asOf: at, updatedAt: at });
  }
  await db.update(packs).set({ status: 'paused', pausedBy: 'admin', pausedReason: 'looking' }).where(eq(packs.id, paused));
  env.alerts.length = 0;
  await repriceAndRebalance(env.ctx, env.admin, { feed: null });
  await resumePack(env.ctx, env.admin, paused);

  expect((await db.select().from(packs).where(inArray(packs.id, [active, paused]))).map((p) => p.status)).toEqual(['active', 'active']);
  const rows = await db.select({ id: items.id, cents: items.oracleFmvCents, status: poolEntries.status, reason: poolEntries.removedReason }).from(poolEntries).innerJoin(items, eq(items.id, poolEntries.itemId));
  const after = new Map(rows.map((r) => [r.id, r]));
  const told = env.alerts.filter((a) => a.code === 'reprice_held').flatMap((a) => a.message.split(/: |, /));
  const did = states.map((s, i) => {
    const e = after.get(units[i]!)!;
    return `${e.status === 'active' ? 'in' : e.reason} $${Number(e.cents) / 100}${told.some((t) => t.startsWith(`${s.name} $`)) ? ', told' : ''}`;
  });
  // LEGACY_OUT=<file>: write what this version does (how the table's second column was made, at ed3184ea).
  if (process.env.LEGACY_OUT) return writeFileSync(process.env.LEGACY_OUT, states.map((s, i) => `${s.name} | ${did[i]}`).join('\n') + '\n');
  const table = readFileSync(TABLE, 'utf8').trim().split('\n').map((l) => l.split('|').map((c) => c.trim()));
  expect(states.map((s, i) => `${s.name}: ${did[i]}`)).toEqual(table.map(([name, main, ours]) => `${name}: ${ours ?? main}`));
  // A difference needs its reason.
  expect(table.filter(([, , ours, why]) => ours !== undefined && !why)).toEqual([]);
});
