import { and, asc, eq, inArray } from 'drizzle-orm';
import { schema } from '@rip/db';
import type { Actor, CoreContext } from '../context';
import { chaseOddsHold, checkLevels, loadActivePool } from '../packs/pool';
import { bandFor, VOLATILITY_LABEL, type Volatility } from '../packs/volatility';
import { unprovenStock } from './accepted';
import { repriceAndRebalance, type RebalanceReport } from './rebalance';

/**
 * A live pack whose payout is this far (bps of price) from its target, at any level it offers, has
 * drifted. Every price change re-solves its packs' odds (to within 10 bp), so drift means a value
 * moved some other way: a hand edit, a path that forgot to re-solve. The EV guard alone would only
 * pause it at the edge of its ±5% band, after weeks of paying the wrong edge.
 */
export const DRIFT_ALERT_BPS = 50;

export interface PackDrift {
  packId: string;
  slug: string;
  name: string;
  level: Volatility;
  targetBps: number;
  ratioBps: number;
  /** The stored weights don't give the chase odds the pack publishes at this level (it can't be bought until re-solved). */
  chaseOff: boolean;
}

/** Every active pack's offered levels whose payout is DRIFT_ALERT_BPS or more off target, or whose chase odds aren't the published ones. Read-only. */
export async function findDriftedPacks(ctx: CoreContext): Promise<PackDrift[]> {
  const packs = await ctx.db.select().from(schema.packs).where(eq(schema.packs.status, 'active')).orderBy(asc(schema.packs.slug));
  const out: PackDrift[] = [];
  for (const pack of packs) {
    const pool = await loadActivePool(ctx.db, pack.id);
    for (const { level, check } of checkLevels(pack, pool)) {
      // Unpriced or empty: the EV guard pauses those at the next rip; nothing to measure here.
      if (check.ratioBps === null) continue;
      const targetBps = bandFor(pack, level).targetEvBps;
      const chaseOff = !chaseOddsHold(pack, pool, level);
      if (chaseOff || Math.abs(check.ratioBps - targetBps) >= DRIFT_ALERT_BPS) {
        out.push({ packId: pack.id, slug: pack.slug, name: pack.name, level, targetBps, ratioBps: check.ratioBps, chaseOff });
      }
    }
  }
  return out;
}

/**
 * Live packs of a category that only has what its stores have (soldOutLeaves), with a product no recent reading says is
 * in stock: re-solved without it, or paused (the rebalance tells ops). Purchases of them are refused until then. Run by the 5-minute tick.
 */
export async function dropUnprovenStock(ctx: CoreContext, actor: Actor): Promise<RebalanceReport | null> {
  const categories = ctx.registry.list().filter((c) => c.soldOutLeaves).map((c) => c.id);
  if (!categories.length) return null;
  const packs = await ctx.db.select({ id: schema.packs.id }).from(schema.packs).where(and(eq(schema.packs.status, 'active'), inArray(schema.packs.categoryId, categories)));
  const packIds = [...new Set((await unprovenStock(ctx.db, packs.map((p) => p.id), ctx.now())).map((x) => x.packId))];
  return packIds.length ? repriceAndRebalance(ctx, actor, { feed: null, packIds }) : null;
}

const pct = (bps: number) => `${(bps / 100).toFixed(2)}%`;

/**
 * Find drifted packs, alert, and re-solve them on current prices (a pack that can't be re-solved is
 * paused by the rebalance, which alerts again). Run by the 5-minute tick.
 */
export async function correctDrift(ctx: CoreContext, actor: Actor): Promise<{ drifted: PackDrift[]; report: RebalanceReport | null }> {
  const drifted = await findDriftedPacks(ctx);
  if (!drifted.length) return { drifted, report: null };
  const packIds = [...new Set(drifted.map((d) => d.packId))];
  const report = await repriceAndRebalance(ctx, actor, { feed: null, packIds });
  const after = new Map(report.packs.map((p) => [p.packId, p]));
  const lines = drifted.map((d) => {
    const p = after.get(d.packId);
    // A Steady or Wild level that can't reach its target is withdrawn (not offered) rather than pausing the pack.
    const fixed =
      p?.statusAfter !== 'active' ? `now ${p?.statusAfter ?? 'unknown'}${p?.note ? ` (${p.note})` : ''}` : p.levelsBps[d.level] === null ? `${VOLATILITY_LABEL[d.level]} withdrawn (its odds can't reach the target)` : 're-solved';
    return `"${d.name}" (${d.slug}) ${VOLATILITY_LABEL[d.level]} ${d.chaseOff ? 'was off its published chase odds' : `paid ${pct(d.ratioBps)} against a ${pct(d.targetBps)} target`}: ${fixed}`;
  });
  await ctx.alerts.send({
    severity: 'warning',
    code: 'pack_ev_drift',
    message: `${packIds.length === 1 ? 'A live pack' : `${packIds.length} live packs`} drifted ${DRIFT_ALERT_BPS / 100}% or more off their payout target or off their published chase odds, so a price or pool moved without its odds being re-solved. ${lines.join('; ')}. Find what changed the price (audit log, price_quotes).`,
    data: { drifted },
  });
  return { drifted, report };
}
