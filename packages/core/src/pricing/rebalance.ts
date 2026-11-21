import { createHash } from 'node:crypto';
import { and, asc, eq, inArray, ne, sql, type SQL } from 'drizzle-orm';
import { schema, type Tx } from '@rip/db';
import { writeAudit } from '../audit';
import { inTransaction, isUniqueViolation, type Actor, type Alert, type CoreContext } from '../context';
import { ceilToDollar, formatUsd, type Cents } from '../money';
import { checkEvBand } from '../packs/ev';
import { activateLocked, loadActivePool, lockPack, type PackRow } from '../packs/pool';
import { solveWeights } from '../packs/solve';
import { solveVolatility, VOLATILITIES, type Volatility } from '../packs/volatility';
import { FREE_SHIPPING_FROM_CENTS } from '../shipping/shipments';
import { DEFAULT_MAX_FEED_AGE_DAYS, feedPriceAppliesTo, isStaleQuote } from './applies';
import type { FeedRow } from './feed';

/** A price may move at most this much (in bps of the current value) in one run without review. */
export const MAX_MOVE_BPS = 5_000;
/** A feed must quote at least this share of the products in the packs, or the run aborts. */
export const MIN_FEED_COVERAGE_BPS = 8_000;
/** Pool entries the job took out and may put back. A null reason is a manual removal. */
export const JOB_REMOVAL_REASONS = ['unpriced', 'out_of_stock', 'held'] as const;
export type JobRemovalReason = (typeof JOB_REMOVAL_REASONS)[number];
/** Pauses this job may lift once a pack is back in band. */
const AUTO_PAUSES = new Set(['ev_guard', 'rebalance']);

export interface RebalanceOptions {
  /** Quotes from the price feed. Null: rebalance on current prices only, and pull nothing as unpriced. */
  feed: { name: string; rows: readonly FeedRow[] } | null;
  /** Run everything, then roll each pack back. No alerts. */
  dryRun?: boolean;
  /** Apply price moves beyond ±50% (once, after correcting made-up prices). */
  acceptMoves?: boolean;
  /** Only these packs. */
  packIds?: readonly string[];
  /** Only packs the EV guard or this job paused (the frequent tick). */
  onlyAutoPaused?: boolean;
  /** Quotes older than this many days count as missing (default 3). */
  maxFeedAgeDays?: number;
  /** Minimum expected margin per rip. Unset: margins are reported, not enforced. */
  margin?: MarginPolicy;
}

/**
 * What a rip must leave WildCard, on expected cost: every pulled bottle's supplier cost (the feed's
 * cost, else the unit's cost basis), plus a shipping label for every bottle that ships free, plus
 * the processor's cut of the price. Conservative: assumes every pull ships, none sells back.
 */
export interface MarginPolicy {
  /** Below this (bps of price) a level is withdrawn; for Classic the pack pauses. */
  floorBps: number;
  /** Card processing cost as bps of the price (0 when rips are paid from balance). */
  processorFeeBps: number;
  /** What one free-shipping label costs WildCard. */
  labelCostCents: Cents;
  freeShippingFromCents?: Cents;
}

export interface PriceChange {
  itemId: string;
  productKey: string | null;
  fromCents: string | null;
  toCents: string;
}

export interface PackReport {
  packId: string;
  slug: string;
  name: string;
  outcome: 'rebalanced' | 'unchanged' | 'paused' | 'skipped' | 'error';
  note?: string;
  statusBefore: string;
  statusAfter: string;
  ratioBpsBefore: number | null;
  ratioBpsAfter: number | null;
  poolSizeBefore: number;
  poolSizeAfter: number;
  pricesChanged: number;
  weightsChanged: number;
  pulled: Array<{ itemId: string; productKey: string | null; reason: JobRemovalReason }>;
  restored: Array<{ itemId: string; productKey: string | null }>;
  /** Units worth at least the pack's target EV: the bottles that hold its payout up. */
  headroom: number;
  /** Classic's expected margin (levelsMarginBps.classic), for older readers. */
  marginBps: number | null;
  /** Expected margin per level after the run (MarginPolicy terms; bps of price); null when a cost is unknown or the level isn't offered. */
  levelsMarginBps: Record<Volatility, number | null>;
  /** Payout of each volatility level after the run (bps of price); null where the level isn't offered. */
  levelsBps: Record<Volatility, number | null>;
}

export interface RebalanceReport {
  feed: string | null;
  dryRun: boolean;
  startedAt: string;
  finishedAt: string;
  /** Share of pooled products the feed quoted, in bps. Null without a feed. */
  coverageBps: number | null;
  aborted: string | null;
  packs: PackReport[];
  /** Price moves over ±50% that were not applied (the bottles are held out of their packs). */
  held: Array<{ productKey: string; fromCents: string; toCents: string }>;
  /** Feed rows ignored as stale (older than maxFeedAgeDays). */
  staleQuotes: number;
  /** Items outside any pool (owned by users, or unpooled) whose value changed. */
  otherItemsRepriced: number;
}

class DryRunRollback extends Error {
  constructor(readonly report: PackReport) {
    super('dry run');
  }
}

/** True for lock timeouts and unique violations: one pack failing should not stop the others. */
function isPerPackConflict(err: unknown): boolean {
  if (isUniqueViolation(err)) return true;
  let e: unknown = err;
  for (let i = 0; i < 4 && e && typeof e === 'object'; i++) {
    if ((e as { code?: unknown }).code === '55P03') return true;
    e = (e as { cause?: unknown }).cause;
  }
  return false;
}

function movedTooFar(from: Cents | null, to: Cents): boolean {
  if (from === null || from <= 0n) return false;
  const diff = to > from ? to - from : from - to;
  return diff * 10_000n > from * BigInt(MAX_MOVE_BPS);
}

function weightsHash(rows: ReadonlyArray<{ entryId: string; weight: number; weightSteady?: number | null; weightWild?: number | null }>): string {
  const h = createHash('sha256');
  for (const r of [...rows].sort((a, b) => (a.entryId < b.entryId ? -1 : 1))) h.update(`${r.entryId}:${r.weight}:${r.weightSteady ?? ''}:${r.weightWild ?? ''};`);
  return h.digest('hex').slice(0, 16);
}

const valuesSql = (rows: SQL[]) => sql.join(rows, sql`, `);

/**
 * Expected margin of one rip at these odds (bps of price), on MarginPolicy terms: price minus each
 * bottle's cost and, for bottles that ship free, a label, weighted by odds; minus the processor's
 * cut. Null when any bottle's cost is unknown.
 */
export function expectedMarginBps(price: Cents, values: readonly Cents[], costs: ReadonlyArray<Cents | null>, weights: readonly number[], policy?: MarginPolicy): number | null {
  if (costs.some((c) => c === null)) return null;
  const label = policy?.labelCostCents ?? 0n;
  const freeFrom = policy?.freeShippingFromCents ?? FREE_SHIPPING_FROM_CENTS;
  let total = 0n;
  let cost = 0n;
  for (let i = 0; i < weights.length; i++) {
    const w = BigInt(weights[i]!);
    total += w;
    cost += w * (costs[i]! + (values[i]! >= freeFrom ? label : 0n));
  }
  if (total === 0n) return null;
  return Number(((price * total - cost) * 10_000n) / (price * total)) - (policy?.processorFeeBps ?? 0);
}

/**
 * Reprice every bottle from the feed (rounded up to the dollar) and re-solve every pack's odds back
 * to its target EV, one pack at a time, each in one transaction holding the pack lock (the same lock
 * a purchase takes, so a draw never sees half-updated odds). Bottles without a fresh price, out of
 * stock, or whose price moved over ±50% are taken out of their pack (and put back on a later run
 * once that's resolved). Packs paused by the EV guard or by this job are resumed when back in band;
 * packs paused by an admin are left alone.
 */
export async function repriceAndRebalance(ctx: CoreContext, actor: Actor, opts: RebalanceOptions): Promise<RebalanceReport> {
  const startedAt = ctx.now();
  // Stale quotes count as missing, so a frozen supplier export can't keep old prices alive.
  const maxAgeDays = opts.maxFeedAgeDays ?? DEFAULT_MAX_FEED_AGE_DAYS;
  const freshRows = opts.feed ? opts.feed.rows.filter((r) => !isStaleQuote(r.asOf, startedAt, maxAgeDays)) : null;
  const feed = freshRows ? new Map(freshRows.map((r) => [r.productKey, r])) : null;
  const applies = (categoryId: string, attributes: unknown) => feedPriceAppliesTo(ctx, categoryId, attributes);
  const report: RebalanceReport = {
    feed: opts.feed?.name ?? null,
    dryRun: !!opts.dryRun,
    startedAt: startedAt.toISOString(),
    finishedAt: startedAt.toISOString(),
    coverageBps: null,
    aborted: null,
    packs: [],
    held: [],
    staleQuotes: 0,
    otherItemsRepriced: 0,
  };
  const alerts: Alert[] = [];
  const finish = async () => {
    report.finishedAt = ctx.now().toISOString();
    if (!opts.dryRun) for (const a of alerts) await ctx.alerts.send(a);
    return report;
  };

  const packFilter = opts.packIds?.length ? inArray(schema.packs.id, [...opts.packIds]) : undefined;
  const packs = await ctx.db.select().from(schema.packs).where(packFilter).orderBy(asc(schema.packs.slug));

  // Rails, before anything is written.
  if (opts.feed && freshRows) {
    report.staleQuotes = opts.feed.rows.length - freshRows.length;
    if (opts.feed.rows.length > 0 && freshRows.length === 0) {
      const newest = opts.feed.rows.reduce((m, r) => (r.asOf > m ? r.asOf : m), opts.feed.rows[0]!.asOf);
      report.aborted = `The ${opts.feed.name} feed is stale: its newest quote is from ${newest.toISOString().slice(0, 10)} (older than ${maxAgeDays} days). Nothing was changed.`;
      alerts.push({ severity: 'critical', code: 'reprice_aborted', message: report.aborted });
      return finish();
    }
  }
  if (feed) {
    // Coverage counts only what's for sale and priced by the feed: active entries in packs that are
    // on sale (or auto-paused), not overridden by hand, whose category takes feed prices. Products
    // the job already pulled, or that ops price by hand, don't make a healthy feed look short.
    const onSale = packs.filter((p) => p.status === 'active' || (p.status === 'paused' && AUTO_PAUSES.has(p.pausedBy ?? ''))).map((p) => p.id);
    const pooled = onSale.length
      ? await ctx.db
          .select({
            productKey: schema.items.productKey,
            overrideCents: schema.items.fmvOverrideCents,
            categoryId: schema.items.categoryId,
            attributes: schema.items.attributes,
          })
          .from(schema.poolEntries)
          .innerJoin(schema.items, eq(schema.items.id, schema.poolEntries.itemId))
          .where(and(inArray(schema.poolEntries.packId, onSale), eq(schema.poolEntries.status, 'active')))
      : [];
    const unmapped = pooled.filter((p) => !p.productKey).length;
    if (unmapped > 0) {
      report.aborted = `${unmapped} bottles in packs aren't linked to a catalog product (run ops catalog:link)`;
      alerts.push({ severity: 'critical', code: 'reprice_aborted', message: report.aborted });
      return finish();
    }
    const keys = new Set(pooled.filter((p) => p.overrideCents === null && applies(p.categoryId, p.attributes)).map((p) => p.productKey!));
    const covered = [...keys].filter((k) => feed.has(k)).length;
    report.coverageBps = keys.size === 0 ? 10_000 : Math.floor((covered * 10_000) / keys.size);
    if (report.coverageBps < MIN_FEED_COVERAGE_BPS) {
      report.aborted = `The ${opts.feed!.name} feed quotes only ${(report.coverageBps / 100).toFixed(1)}% of products in packs (minimum ${MIN_FEED_COVERAGE_BPS / 100}%). Nothing was changed.`;
      alerts.push({ severity: 'critical', code: 'reprice_aborted', message: report.aborted });
      return finish();
    }
    if (!opts.dryRun) await upsertProductPrices(ctx, freshRows!);
  }

  const heldKeys = new Map<string, { productKey: string; fromCents: string; toCents: string }>();
  for (const pack of packs) {
    try {
      const { packReport, packAlerts } = await inTransaction(ctx.db, async (tx) => {
        const out = await rebalancePack(tx, ctx.now(), actor, pack.id, feed, opts, heldKeys, applies);
        if (opts.dryRun) throw new DryRunRollback(out.packReport);
        return out;
      });
      report.packs.push(packReport);
      alerts.push(...packAlerts);
    } catch (err) {
      if (err instanceof DryRunRollback) {
        report.packs.push(err.report);
        continue;
      }
      const note = isPerPackConflict(err) ? `skipped this run: ${(err as Error).message}` : `failed: ${(err as Error).message}`;
      report.packs.push(emptyPackReport(pack, 'error', note));
      alerts.push({ severity: 'critical', code: 'rebalance_pack_failed', message: `Rebalancing "${pack.name}" (${pack.slug}) ${note}`, data: { packId: pack.id } });
    }
  }
  report.held = [...heldKeys.values()];
  if (report.held.length && !opts.acceptMoves) {
    alerts.push({
      severity: 'warning',
      code: 'reprice_held',
      message: `${report.held.length} bottles moved more than ±${MAX_MOVE_BPS / 100}% and were taken out of their packs until reviewed: ${report.held.slice(0, 5).map((h) => `${h.productKey} ${formatUsd(BigInt(h.fromCents))} → ${formatUsd(BigInt(h.toCents))}`).join(', ')}${report.held.length > 5 ? ', …' : ''}`,
    });
  }

  if (feed && !opts.packIds?.length && !opts.onlyAutoPaused) {
    // Packs this run actually repriced; bottles in the rest (draft, admin-paused) get the new prices here.
    const repriced = report.packs.filter((r) => r.outcome !== 'skipped' && r.outcome !== 'error').map((r) => r.packId);
    report.otherItemsRepriced = await repriceUnpooledItems(ctx, feed, opts, repriced, applies);
  }
  return finish();
}

function emptyPackReport(pack: PackRow, outcome: PackReport['outcome'], note?: string): PackReport {
  return {
    packId: pack.id,
    slug: pack.slug,
    name: pack.name,
    outcome,
    note,
    statusBefore: pack.status,
    statusAfter: pack.status,
    ratioBpsBefore: null,
    ratioBpsAfter: null,
    poolSizeBefore: 0,
    poolSizeAfter: 0,
    pricesChanged: 0,
    weightsChanged: 0,
    pulled: [],
    restored: [],
    headroom: 0,
    marginBps: null,
    levelsMarginBps: { steady: null, classic: null, wild: null },
    levelsBps: { steady: null, classic: null, wild: null },
  };
}

async function upsertProductPrices(ctx: CoreContext, rows: readonly FeedRow[]): Promise<void> {
  for (let i = 0; i < rows.length; i += 500) {
    const chunk = rows.slice(i, i + 500);
    await ctx.db
      .insert(schema.productPrices)
      .values(chunk.map((r) => ({ productKey: r.productKey, retailCents: r.retailCents, costCents: r.costCents, inStock: r.inStock, source: r.source, asOf: r.asOf, updatedAt: ctx.now() })))
      .onConflictDoUpdate({
        target: schema.productPrices.productKey,
        set: {
          retailCents: sql`excluded.retail_cents`,
          costCents: sql`excluded.cost_cents`,
          inStock: sql`excluded.in_stock`,
          source: sql`excluded.source`,
          asOf: sql`excluded.as_of`,
          updatedAt: sql`excluded.updated_at`,
        },
      });
  }
}

interface Candidate {
  entryId: string;
  itemId: string;
  entryStatus: 'active' | 'pulled' | 'removed';
  removedReason: string | null;
  productKey: string | null;
  itemStatus: string;
  oracleCents: Cents | null;
  overrideCents: Cents | null;
  categoryId: string;
  attributes: unknown;
}

async function rebalancePack(
  tx: Tx,
  now: Date,
  actor: Actor,
  packId: string,
  feed: Map<string, FeedRow> | null,
  opts: RebalanceOptions,
  heldKeys: Map<string, { productKey: string; fromCents: string; toCents: string }>,
  applies: (categoryId: string, attributes: unknown) => boolean = () => true,
): Promise<{ packReport: PackReport; packAlerts: Alert[] }> {
  const pack = await lockPack(tx, packId);
  const packAlerts: Alert[] = [];
  const autoPaused = pack.status === 'paused' && AUTO_PAUSES.has(pack.pausedBy ?? '');
  if (pack.status === 'archived' || pack.status === 'draft') return { packReport: emptyPackReport(pack, 'skipped', `pack is ${pack.status}`), packAlerts };
  if (pack.status === 'paused' && !autoPaused) return { packReport: emptyPackReport(pack, 'skipped', `paused by ${pack.pausedBy ?? 'an admin'}: ${pack.pausedReason ?? ''}`.trim()), packAlerts };
  if (opts.onlyAutoPaused && !autoPaused) return { packReport: emptyPackReport(pack, 'skipped', 'not paused by the EV guard'), packAlerts };

  const before = await loadActivePool(tx, packId);
  const beforeCheck = checkEvBand(pack, before);
  const pe = schema.poolEntries;
  const it = schema.items;
  // The pack's active entries, plus entries this job took out (one row per item, the active one first).
  const candidates: Candidate[] = await tx
    .selectDistinctOn([pe.itemId], {
      entryId: pe.id,
      itemId: pe.itemId,
      entryStatus: pe.status,
      removedReason: pe.removedReason,
      productKey: it.productKey,
      itemStatus: it.status,
      oracleCents: it.oracleFmvCents,
      overrideCents: it.fmvOverrideCents,
      categoryId: it.categoryId,
      attributes: it.attributes,
    })
    .from(pe)
    .innerJoin(it, eq(it.id, pe.itemId))
    .where(and(eq(pe.packId, packId), sql`(${pe.status} = 'active' OR (${pe.status} = 'removed' AND ${pe.removedReason} IN ('unpriced','out_of_stock','held')))`))
    .orderBy(pe.itemId, sql`(${pe.status} = 'active') DESC`, sql`${pe.removedAt} DESC NULLS LAST`);

  // Items this pack wants back but that are active in another pack (they can only be in one).
  const removedIds = candidates.filter((c) => c.entryStatus === 'removed').map((c) => c.itemId);
  const activeElsewhere = new Set(
    removedIds.length
      ? (await tx.select({ itemId: pe.itemId }).from(pe).where(and(inArray(pe.itemId, removedIds), eq(pe.status, 'active'), ne(pe.packId, packId)))).map((r) => r.itemId)
      : [],
  );

  const priceChanges: Array<PriceChange & { asOf: Date }> = [];
  const pulls: Array<{ entryId: string; itemId: string; productKey: string | null; reason: JobRemovalReason }> = [];
  const reasonChanges: Array<{ entryId: string; reason: JobRemovalReason }> = [];
  const restores: Array<{ entryId: string; itemId: string; productKey: string | null }> = [];

  for (const c of candidates) {
    // A unit the feed's price doesn't fit (a tester, a vintage batch) is priced by hand or not at all.
    const quote = feed && c.productKey && applies(c.categoryId, c.attributes) ? feed.get(c.productKey) : undefined;
    const target = quote ? ceilToDollar(quote.retailCents) : null;
    const held = target !== null && !opts.acceptMoves && movedTooFar(c.oracleCents, target);
    if (target !== null && !held && target !== c.oracleCents) {
      priceChanges.push({ itemId: c.itemId, productKey: c.productKey, fromCents: c.oracleCents?.toString() ?? null, toCents: target.toString(), asOf: quote!.asOf });
    }
    if (held && c.productKey) heldKeys.set(c.productKey, { productKey: c.productKey, fromCents: c.oracleCents!.toString(), toCents: target!.toString() });

    // Where this bottle should be: in the pack, or out for a reason.
    let want: 'active' | JobRemovalReason;
    if (!feed) {
      // No feed: keep everything as it is, except a bottle someone has priced by hand comes back.
      want = c.entryStatus === 'active' ? 'active' : c.overrideCents !== null ? 'active' : (c.removedReason as JobRemovalReason);
    } else if (quote?.inStock === false) want = 'out_of_stock';
    else if (c.overrideCents !== null) want = 'active';
    else if (!quote) want = 'unpriced';
    else if (held) want = 'held';
    else want = 'active';

    if (c.entryStatus === 'active' && want !== 'active') pulls.push({ entryId: c.entryId, itemId: c.itemId, productKey: c.productKey, reason: want });
    else if (c.entryStatus === 'removed' && want === 'active') {
      if (c.itemStatus === 'available' && !activeElsewhere.has(c.itemId)) restores.push({ entryId: c.entryId, itemId: c.itemId, productKey: c.productKey });
    } else if (c.entryStatus === 'removed' && want !== 'active' && want !== c.removedReason) reasonChanges.push({ entryId: c.entryId, reason: want });
  }

  if (priceChanges.length) {
    const source = `feed:${feed ? opts.feed!.name : 'none'}`;
    await tx.execute(sql`
      UPDATE items SET oracle_fmv_cents = v.cents, oracle_fmv_source = ${source}, oracle_fmv_at = v.as_of, updated_at = ${now.toISOString()}::timestamptz
      FROM (VALUES ${valuesSql(priceChanges.map((p) => sql`(${p.itemId}::uuid, ${p.toCents}::bigint, ${p.asOf.toISOString()}::timestamptz)`))}) AS v(id, cents, as_of)
      WHERE items.id = v.id`);
    await tx.insert(schema.priceQuotes).values(
      priceChanges.map((p) => ({ itemId: p.itemId, cents: BigInt(p.toCents), source, asOf: p.asOf, components: { previousCents: p.fromCents, rounding: 'ceil_dollar' } })),
    );
  }
  if (pulls.length) {
    await tx.execute(sql`
      UPDATE pool_entries SET status = 'removed', removed_at = ${now.toISOString()}::timestamptz, removed_reason = v.reason
      FROM (VALUES ${valuesSql(pulls.map((p) => sql`(${p.entryId}::uuid, ${p.reason})`))}) AS v(id, reason)
      WHERE pool_entries.id = v.id AND pool_entries.status = 'active'`);
  }
  if (reasonChanges.length) {
    await tx.execute(sql`
      UPDATE pool_entries SET removed_reason = v.reason
      FROM (VALUES ${valuesSql(reasonChanges.map((p) => sql`(${p.entryId}::uuid, ${p.reason})`))}) AS v(id, reason)
      WHERE pool_entries.id = v.id AND pool_entries.status = 'removed'`);
  }
  if (restores.length) {
    await tx
      .update(pe)
      .set({ status: 'active', removedAt: null, removedReason: null })
      .where(and(inArray(pe.id, restores.map((r) => r.entryId)), eq(pe.status, 'removed')));
  }

  // Re-solve the odds on what's in the pack now.
  const pool = await loadActivePool(tx, packId);
  const priced = pool.every((p) => p.fmvCents !== null && p.fmvCents > 0n);
  const solved = priced ? solveWeights(pool.map((p) => p.fmvCents!), pack) : null;
  let weightsChanged = 0;
  let statusAfter = pack.status;
  let afterRatio: number | null = beforeCheck.ratioBps;
  let finalPool = pool;
  const levelsBps: Record<Volatility, number | null> = { steady: null, classic: null, wild: null };
  const levelsMarginBps: Record<Volatility, number | null> = { steady: null, classic: null, wild: null };
  let belowFloor: number | null = null;
  if (solved?.ok) {
    // Steady and Wild ride along with Classic. A level that can't reach its own target is
    // withdrawn (null weights: not offered) rather than pausing the whole pack.
    const values = pool.map((p) => p.fmvCents!);
    const steady = solveVolatility(values, pack, 'steady');
    const wild = solveVolatility(values, pack, 'wild');
    const levelWeights: Record<Volatility, number[] | null> = {
      steady: steady.ok ? steady.weights : null,
      classic: solved.weights,
      wild: wild.ok ? wild.weights : null,
    };
    // Margin on expected cost, per level. A level below the floor is withdrawn; Classic below it
    // pauses the pack (below).
    const keyOf = new Map(candidates.map((c) => [c.itemId, c.productKey]));
    const costs = pool.map((p) => {
      const key = keyOf.get(p.itemId);
      const fed = key && feed ? feed.get(key)?.costCents : null;
      return fed ?? (p.costBasisCents > 0n ? p.costBasisCents : null);
    });
    for (const level of VOLATILITIES) {
      const w = levelWeights[level];
      levelsMarginBps[level] = w ? expectedMarginBps(pack.priceCents, values, costs, w, opts.margin) : null;
    }
    if (opts.margin) {
      for (const level of ['steady', 'wild'] as const) {
        const m = levelsMarginBps[level];
        if (m !== null && m < opts.margin.floorBps) {
          levelWeights[level] = null;
          packAlerts.push({
            severity: 'warning',
            code: 'volatility_withdrawn',
            message: `"${pack.name}" (${pack.slug}): ${level} odds withdrawn, expected margin ${(m / 100).toFixed(2)}% is under the ${(opts.margin.floorBps / 100).toFixed(2)}% floor.`,
            data: { packId, level, marginBps: m },
          });
          levelsMarginBps[level] = null;
        }
      }
      const m = levelsMarginBps.classic;
      if (m !== null && m < opts.margin.floorBps) belowFloor = m;
    }
    const next = pool.map((p, i) => ({
      entryId: p.entryId,
      weight: solved.weights[i]!,
      weightSteady: levelWeights.steady ? levelWeights.steady[i]! : null,
      weightWild: levelWeights.wild ? levelWeights.wild[i]! : null,
    }));
    const changed = next.filter((w, i) => w.weight !== pool[i]!.weight || w.weightSteady !== pool[i]!.weightSteady || w.weightWild !== pool[i]!.weightWild);
    weightsChanged = changed.length;
    if (changed.length) {
      await tx.execute(sql`
        UPDATE pool_entries SET weight = v.weight, weight_steady = v.steady, weight_wild = v.wild
        FROM (VALUES ${valuesSql(changed.map((w) => sql`(${w.entryId}::uuid, ${w.weight}::int, ${w.weightSteady}::int, ${w.weightWild}::int)`))}) AS v(id, weight, steady, wild)
        WHERE pool_entries.id = v.id`);
    }
    finalPool = pool.map((p, i) => ({ ...p, weight: next[i]!.weight, weightSteady: next[i]!.weightSteady, weightWild: next[i]!.weightWild }));
    afterRatio = solved.check.ratioBps;
    levelsBps.classic = solved.check.ratioBps;
    levelsBps.steady = steady.ok && levelWeights.steady ? steady.check.ratioBps : null;
    levelsBps.wild = wild.ok && levelWeights.wild ? wild.check.ratioBps : null;
    if (belowFloor !== null) {
      // Odds are right but the pack loses money on expected cost: off sale until prices or costs move.
      const reason = `rebalance:margin_floor (${(belowFloor / 100).toFixed(2)}%)`;
      if (pack.status === 'active' || autoPaused) {
        await tx.update(schema.packs).set({ status: 'paused', pausedReason: reason, pausedBy: 'rebalance', pausedAt: now, updatedAt: now }).where(eq(schema.packs.id, packId));
        if (pack.status === 'active') {
          await writeAudit(tx, { actor: { type: 'system', name: 'rebalance' }, action: 'pack.auto_paused', entityType: 'pack', entityId: packId, before: { status: pack.status }, after: { status: 'paused', reason } });
          packAlerts.push({
            severity: 'critical',
            code: 'pack_auto_paused',
            message: `Pack "${pack.name}" (${pack.slug}) paused: expected margin ${(belowFloor / 100).toFixed(2)}% is under the ${(opts.margin!.floorBps / 100).toFixed(2)}% floor.`,
            data: { packId, reason },
          });
        }
        statusAfter = 'paused';
      }
    } else if (autoPaused) {
      await activateLocked(tx, { type: 'system', name: 'rebalance' }, pack, finalPool, now);
      statusAfter = 'active';
    }
  } else {
    const reason = `rebalance:${!priced ? 'unpriced_item' : solved?.reason ?? 'empty_pool'}`;
    afterRatio = solved?.check?.ratioBps ?? null;
    if (pack.status === 'active') {
      await tx.update(schema.packs).set({ status: 'paused', pausedReason: reason, pausedBy: 'rebalance', pausedAt: now, updatedAt: now }).where(eq(schema.packs.id, packId));
      await writeAudit(tx, {
        actor: { type: 'system', name: 'rebalance' },
        action: 'pack.auto_paused',
        entityType: 'pack',
        entityId: packId,
        before: { status: pack.status },
        after: { status: 'paused', reason, poolSize: pool.length },
      });
      statusAfter = 'paused';
      packAlerts.push({
        severity: 'critical',
        code: 'pack_auto_paused',
        message: `Pack "${pack.name}" (${pack.slug}) paused: its odds can't reach the ${pack.evBandLowBps / 100}–${pack.evBandHighBps / 100}% band (${reason}, ${pool.length} bottles left).`,
        data: { packId, reason },
      });
    }
  }

  const threshold = (pack.priceCents * BigInt(pack.targetEvBps)) / 10_000n;
  const headroom = finalPool.filter((p) => (p.fmvCents ?? 0n) >= threshold).length;
  const marginBps = levelsMarginBps.classic;

  const changedSomething = priceChanges.length + pulls.length + restores.length + weightsChanged > 0 || statusAfter !== pack.status;
  if (changedSomething) {
    await writeAudit(tx, {
      actor,
      action: 'pack.rebalanced',
      entityType: 'pack',
      entityId: packId,
      before: { status: pack.status, ratioBps: beforeCheck.ratioBps, poolSize: before.length, weights: weightsHash(before) },
      after: {
        status: statusAfter,
        ratioBps: afterRatio,
        poolSize: finalPool.length,
        weights: weightsHash(finalPool),
        feed: opts.feed?.name ?? null,
        prices: priceChanges.map(({ itemId, fromCents, toCents }) => ({ itemId, fromCents, toCents })),
        pulled: pulls.map(({ itemId, reason }) => ({ itemId, reason })),
        restored: restores.map((r) => r.itemId),
      },
    });
  }

  return {
    packAlerts,
    packReport: {
      packId,
      slug: pack.slug,
      name: pack.name,
      outcome: statusAfter === 'paused' && pack.status !== 'paused' ? 'paused' : changedSomething ? 'rebalanced' : 'unchanged',
      statusBefore: pack.status,
      statusAfter,
      ratioBpsBefore: beforeCheck.ratioBps,
      ratioBpsAfter: afterRatio,
      poolSizeBefore: before.length,
      poolSizeAfter: finalPool.length,
      pricesChanged: priceChanges.length,
      weightsChanged,
      pulled: pulls.map(({ itemId, productKey, reason }) => ({ itemId, productKey, reason })),
      restored: restores.map(({ itemId, productKey }) => ({ itemId, productKey })),
      headroom,
      marginBps,
      levelsMarginBps,
      levelsBps,
    },
  };
}

/**
 * Items the pack runs didn't reprice still show a live value (vault totals, the shipping fee
 * threshold), so they follow the feed too: bottles in users' collections, unpooled ones, and bottles
 * in packs the run skipped (draft or admin-paused), so a pack reactivated later doesn't sell on
 * stale prices. Locked in id order, in chunks.
 */
async function repriceUnpooledItems(
  ctx: CoreContext,
  feed: Map<string, FeedRow>,
  opts: RebalanceOptions,
  repricedPackIds: readonly string[],
  applies: (categoryId: string, attributes: unknown) => boolean,
): Promise<number> {
  const it = schema.items;
  const inRepricedPack = repricedPackIds.length
    ? sql`EXISTS (SELECT 1 FROM pool_entries pe WHERE pe.item_id = ${it.id} AND pe.status = 'active' AND pe.pack_id IN (${sql.join(repricedPackIds.map((id) => sql`${id}::uuid`), sql`, `)}))`
    : sql`FALSE`;
  const rows = (
    await ctx.db
      .select({ id: it.id, productKey: it.productKey, oracleCents: it.oracleFmvCents, overrideCents: it.fmvOverrideCents, categoryId: it.categoryId, attributes: it.attributes })
      .from(it)
      .where(and(inArray(it.productKey, [...feed.keys()]), inArray(it.status, ['available', 'owned', 'ship_requested', 'shipped']), sql`NOT ${inRepricedPack}`))
      .orderBy(asc(it.id))
  ).filter((r) => applies(r.categoryId, r.attributes));
  const changes = rows
    .map((r) => {
      const q = feed.get(r.productKey!)!;
      const to = ceilToDollar(q.retailCents);
      return { ...r, to, asOf: q.asOf };
    })
    .filter((r) => r.to !== r.oracleCents && (opts.acceptMoves || !movedTooFar(r.oracleCents, r.to)));
  if (opts.dryRun) return changes.length;
  const source = `feed:${opts.feed!.name}`;
  for (let i = 0; i < changes.length; i += 500) {
    const chunk = changes.slice(i, i + 500);
    await inTransaction(ctx.db, async (tx) => {
      await tx.select({ id: it.id }).from(it).where(inArray(it.id, chunk.map((c) => c.id))).orderBy(asc(it.id)).for('update');
      await tx.execute(sql`
        UPDATE items SET oracle_fmv_cents = v.cents, oracle_fmv_source = ${source}, oracle_fmv_at = v.as_of, updated_at = ${ctx.now().toISOString()}::timestamptz
        FROM (VALUES ${valuesSql(chunk.map((c) => sql`(${c.id}::uuid, ${c.to.toString()}::bigint, ${c.asOf.toISOString()}::timestamptz)`))}) AS v(id, cents, as_of)
        WHERE items.id = v.id`);
      await tx.insert(schema.priceQuotes).values(chunk.map((c) => ({ itemId: c.id, cents: c.to, source, asOf: c.asOf, components: { previousCents: c.oracleCents?.toString() ?? null, rounding: 'ceil_dollar' } })));
    });
  }
  return changes.length;
}
