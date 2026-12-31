/**
 * Refill pools that ran dry under the old depleting draw.
 *
 * Before packs drew with replacement, every pull flipped its pool entry to 'pulled' and handed the
 * pooled unit to the buyer, so pools shrank until the odds solver gave up and paused the pack.
 * restorePools puts every such entry back:
 *
 *   - the unit is back in inventory ('available', e.g. sold back) and in no other active pool:
 *     the entry is reactivated as it was;
 *   - the unit is still with a player (owned, ship_requested, shipped): a new unit of the same
 *     product is booked into inventory at the same cost (an inventory intake on the ledger) and
 *     gets a new active entry with the old entry's weights. The old entry stays 'pulled' as history.
 *
 * The restored weights are the old ones, so run the rebalance afterwards (`ops rebalance`) to
 * re-solve every pack's odds on current prices and lift the automatic pauses.
 */
import { and, asc, eq, ne, sql } from 'drizzle-orm';
import { schema, type Tx } from '@rip/db';
import { writeAudit } from '../audit';
import { inTransaction, type Actor, type Alert, type CoreContext } from '../context';
import { copyItem } from '../inventory/items';
import { postInventoryIntake } from '../ledger/operations';
import type { Cents } from '../money';
import { applyEvGuard, loadActivePool, lockPack } from './pool';

export const POOL_ENTRY_RESTORED = 'pool.entry_restored';

export interface RestoredPack {
  packId: string;
  slug: string;
  name: string;
  status: string;
  /** Pulled entries whose unit was back in inventory: reactivated. */
  reactivated: number;
  /** Pulled entries whose unit a player still has: a new unit and entry with the same weights. */
  restocked: number;
  /** Book value of the new units (inventory intake). */
  intakeCents: Cents;
  /** Entries left alone, with why. */
  skipped: { entryId: string; itemId: string; reason: string }[];
  activeBefore: number;
  activeAfter: number;
}

export interface RestoreReport {
  dryRun: boolean;
  packs: RestoredPack[];
}

class DryRunRollback extends Error {
  constructor(readonly result: { pack: RestoredPack; alert: Alert | null }) {
    super('dry run');
  }
}

/** Pulled entries no earlier restore already replaced. */
function pendingEntries(tx: Tx, packId: string) {
  const pe = schema.poolEntries;
  const i = schema.items;
  return tx
    .select({ entryId: pe.id, itemId: pe.itemId, weight: pe.weight, weightSteady: pe.weightSteady, weightWild: pe.weightWild, chaseGroup: pe.chaseGroup, itemStatus: i.status })
    .from(pe)
    .innerJoin(i, eq(i.id, pe.itemId))
    .where(
      and(
        eq(pe.packId, packId),
        eq(pe.status, 'pulled'),
        sql`NOT EXISTS (SELECT 1 FROM audit_log a WHERE a.entity_type = 'pool_entry' AND a.entity_id = ${pe.id}::text AND a.action = ${POOL_ENTRY_RESTORED})`,
      ),
    )
    .orderBy(asc(pe.pulledAt), asc(pe.id))
    .for('update', { of: pe });
}

async function restorePack(ctx: CoreContext, actor: Actor, packId: string, dryRun: boolean): Promise<{ pack: RestoredPack; alert: Alert | null }> {
  const run = async (tx: Tx) => {
    const now = ctx.now();
    const pack = await lockPack(tx, packId);
    const activeBefore = (await loadActivePool(tx, packId)).length;
    const out: RestoredPack = { packId, slug: pack.slug, name: pack.name, status: pack.status, reactivated: 0, restocked: 0, intakeCents: 0n, skipped: [], activeBefore, activeAfter: activeBefore };
    for (const e of await pendingEntries(tx, packId)) {
      if (e.itemStatus === 'available') {
        const [elsewhere] = await tx
          .select({ packId: schema.poolEntries.packId })
          .from(schema.poolEntries)
          .where(and(eq(schema.poolEntries.itemId, e.itemId), eq(schema.poolEntries.status, 'active'), ne(schema.poolEntries.id, e.entryId)));
        if (elsewhere) {
          out.skipped.push({ entryId: e.entryId, itemId: e.itemId, reason: 'unit already in an active pool' });
          continue;
        }
        await tx.update(schema.poolEntries).set({ status: 'active', pulledAt: null }).where(eq(schema.poolEntries.id, e.entryId));
        await writeAudit(tx, { actor, action: POOL_ENTRY_RESTORED, entityType: 'pool_entry', entityId: e.entryId, before: { status: 'pulled' }, after: { status: 'active', mode: 'reactivated', packId, itemId: e.itemId } });
        out.reactivated++;
      } else if (e.itemStatus === 'owned' || e.itemStatus === 'ship_requested' || e.itemStatus === 'shipped') {
        const copy = await copyItem(tx, e.itemId, { status: 'available' }, now, { anyStatus: true });
        if (!copy) throw new Error(`integrity: item ${e.itemId} vanished`);
        await postInventoryIntake(tx, { itemId: copy.id, cost: copy.costBasisCents });
        const [entry] = await tx
          .insert(schema.poolEntries)
          .values({ packId, itemId: copy.id, weight: e.weight, weightSteady: e.weightSteady, weightWild: e.weightWild, chaseGroup: e.chaseGroup, addedAt: now })
          .returning({ id: schema.poolEntries.id });
        await writeAudit(tx, { actor, action: POOL_ENTRY_RESTORED, entityType: 'pool_entry', entityId: e.entryId, after: { mode: 'restocked', packId, fromItemId: e.itemId, itemId: copy.id, entryId: entry!.id, costBasisCents: copy.costBasisCents } });
        out.restocked++;
        out.intakeCents += copy.costBasisCents;
      } else {
        out.skipped.push({ entryId: e.entryId, itemId: e.itemId, reason: `unit is ${e.itemStatus}` });
      }
    }
    const pool = await loadActivePool(tx, packId);
    out.activeAfter = pool.length;
    // The old weights may put the pool out of band, or off the chase odds it publishes: pause it (as ev_guard, which rebalance lifts)
    // rather than sell at odds nobody solved.
    const changed = out.reactivated + out.restocked > 0;
    const guard = changed ? await applyEvGuard(tx, pack, pool, 'pools_restore', now) : { alert: null };
    const result = { pack: out, alert: guard.alert };
    if (dryRun) throw new DryRunRollback(result);
    return result;
  };
  try {
    return await inTransaction(ctx.db, run);
  } catch (err) {
    if (err instanceof DryRunRollback) return { ...err.result, alert: null };
    throw err;
  }
}

/** Refill every non-archived pack's pool from its pulled entries. `dryRun` reports without writing. */
export async function restorePools(ctx: CoreContext, actor: Actor, opts: { dryRun?: boolean } = {}): Promise<RestoreReport> {
  const dryRun = opts.dryRun ?? false;
  const packs = await ctx.db
    .select({ id: schema.packs.id })
    .from(schema.packs)
    .where(ne(schema.packs.status, 'archived'))
    .orderBy(asc(schema.packs.slug));
  const report: RestoreReport = { dryRun, packs: [] };
  for (const { id } of packs) {
    const { pack, alert } = await restorePack(ctx, actor, id, dryRun);
    if (alert) await ctx.alerts.send(alert);
    report.packs.push(pack);
  }
  return report;
}
