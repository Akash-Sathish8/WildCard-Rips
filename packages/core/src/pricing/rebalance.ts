import { createHash } from 'node:crypto';
import { and, asc, eq, inArray, ne, sql, type SQL } from 'drizzle-orm';
import { schema, type Tx } from '@rip/db';
import { writeAudit } from '../audit';
import { inTransaction, isUniqueViolation, type Actor, type Alert, type CoreContext } from '../context';
import { ceilToDollar, formatUsd, type Cents } from '../money';
import { checkEvBand } from '../packs/ev';
import { DomainError } from '../errors';
import { activateLocked, activatePack, loadActivePool, lockPack, packChaseGroups, recordOddsRevision, type PackRow } from '../packs/pool';
import { toPluginItem } from '../inventory/items';
import type { CategoryPlugin } from '../categories/plugin';
import { levelChaseOdds, solveLevel } from '../packs/chase';
import type { Volatility } from '../packs/volatility';
import type { FeedRow } from './feed';

/** A price may move at most this much (in bps of the current value) in one run without review. */
export const MAX_MOVE_BPS = 5_000;
/** A store-check reading this old is not trusted (the evening check drops it from the feed too). */
export const STORE_CHECK_STALE_MS = 3 * 24 * 60 * 60 * 1000;
/** A feed must quote at least this share of the products in the packs, or the run aborts. */
export const MIN_FEED_COVERAGE_BPS = 8_000;
/**
 * Pool entries the job took out and may put back. A null reason is a manual removal. 'out_of_stock'
 * is no longer written (sold-out items stay winnable); entries removed with it before come back.
 */
export const JOB_REMOVAL_REASONS = ['unpriced', 'out_of_stock', 'held'] as const;
export type JobRemovalReason = (typeof JOB_REMOVAL_REASONS)[number];
/** Pauses this job may lift once a pack is back in band. */
const AUTO_PAUSES = new Set(['ev_guard', 'rebalance']);

export interface RebalanceOptions {
  /**
   * Quotes from the price feed. Null: rebalance on current prices only, and pull nothing as unpriced.
   * `categories` limits the feed to those categories' packs (a supplier that only sells makeup);
   * packs of other categories are re-solved on current prices, as with no feed. Omitted: every pack.
   */
  feed: { name: string; rows: readonly FeedRow[]; categories?: readonly string[] } | null;
  /** Run everything, then roll each pack back. No alerts. */
  dryRun?: boolean;
  /** Apply price moves beyond ±50% (once, after correcting made-up prices). */
  acceptMoves?: boolean;
  /**
   * The feed is a few corrections, not everything on sale: products it doesn't list keep their value
   * and their place. Without it they are taken out as unpriced, and a feed quoting too few is refused.
   */
  onlyListed?: boolean;
  /** Only these packs. */
  packIds?: readonly string[];
  /** Only packs the EV guard or this job paused (the frequent tick). */
  onlyAutoPaused?: boolean;
  /**
   * Re-ask the oracle of every `livePrices` category (bullion) before re-solving. Default: on for a
   * full run, off for the frequent tick (`onlyAutoPaused`) and for a pack subset.
   */
  livePrices?: boolean;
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
  /** 1 - expected supplier cost / price at Classic odds, when every bottle in the pool has a cost. */
  marginBps: number | null;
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
  /** Items outside any pool (owned by users, or unpooled) whose value changed. */
  otherItemsRepriced: number;
  /** Units of live-priced categories (bullion) requoted from their oracle this run. */
  liveRepriced?: number;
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
 * Reprice every bottle from the feed (rounded up to the dollar) and re-solve every pack's odds back
 * to its target EV, one pack at a time, each in one transaction holding the pack lock (the same lock
 * a purchase takes, so a draw never sees half-updated odds). Bottles without a fresh price or whose price moved over
 * ±50% are taken out of their pack (and put back on a later run once that's resolved). A bottle
 * its store says is sold out stays in at its last good price: a win is bought elsewhere and shipped. Packs paused by the EV guard or by this job are resumed when back in band;
 * packs paused by an admin are left alone.
 */
export async function repriceAndRebalance(ctx: CoreContext, actor: Actor, opts: RebalanceOptions): Promise<RebalanceReport> {
  const startedAt = ctx.now();
  // A row without a positive price is no quote at all (a sold-out page that shows no price): it is
  // dropped here, so it can never set a value of $0 anywhere below.
  const feedRows = opts.feed ? opts.feed.rows.filter((r) => r.retailCents > 0n) : [];
  const feed = opts.feed ? new Map(feedRows.map((r) => [r.productKey, r])) : null;
  const report: RebalanceReport = {
    feed: opts.feed?.name ?? null,
    dryRun: !!opts.dryRun,
    startedAt: startedAt.toISOString(),
    finishedAt: startedAt.toISOString(),
    coverageBps: null,
    aborted: null,
    packs: [],
    held: [],
    otherItemsRepriced: 0,
  };
  const alerts: Alert[] = [];
  const finish = async () => {
    report.finishedAt = ctx.now().toISOString();
    if (!opts.dryRun) for (const a of alerts) await ctx.alerts.send(a);
    return report;
  };

  // The frequent tick only touches packs the EV guard or this job paused: a live pack is never
  // locked (it would hold up every purchase of it) just to be skipped. Drifted live packs are found
  // without a lock and re-solved by name (correctDrift).
  const packFilter = and(
    opts.packIds?.length ? inArray(schema.packs.id, [...opts.packIds]) : undefined,
    opts.onlyAutoPaused ? and(eq(schema.packs.status, 'paused'), inArray(schema.packs.pausedBy, [...AUTO_PAUSES])) : undefined,
  );
  const listPacks = () => ctx.db.select().from(schema.packs).where(packFilter).orderBy(asc(schema.packs.slug));
  const packs = await listPacks();

  // Which packs the feed prices: all of them, or only its categories' (the others re-solve on current prices).
  const feedScope = opts.feed?.categories ? new Set(opts.feed.categories) : null;
  const priced = (pack: PackRow) => !!feed && (!feedScope || feedScope.has(pack.categoryId));
  const pricedPacks = packs.filter(priced);

  // Rails, before anything is written.
  if (feed && pricedPacks.length) {
    const pooled = await ctx.db
      .select({ productKey: schema.items.productKey, status: schema.poolEntries.status })
      .from(schema.poolEntries)
      .innerJoin(schema.items, eq(schema.items.id, schema.poolEntries.itemId))
      .where(
        and(
          inArray(schema.poolEntries.packId, pricedPacks.map((p) => p.id)),
          sql`(${schema.poolEntries.status} = 'active' OR (${schema.poolEntries.status} = 'removed' AND ${schema.poolEntries.removedReason} IN ('unpriced','out_of_stock','held')))`,
        ),
      );
    const unmapped = pooled.filter((p) => p.status === 'active' && !p.productKey).length;
    if (unmapped > 0) {
      report.aborted = `${unmapped} bottles in packs aren't linked to a catalog product (run ops catalog:link)`;
      alerts.push({ severity: 'critical', code: 'reprice_aborted', message: report.aborted });
      return finish();
    }
    const keys = new Set(pooled.map((p) => p.productKey!));
    const covered = [...keys].filter((k) => feed.has(k)).length;
    report.coverageBps = keys.size === 0 ? 10_000 : Math.floor((covered * 10_000) / keys.size);
    if (report.coverageBps < MIN_FEED_COVERAGE_BPS && !opts.onlyListed) {
      report.aborted = `The ${opts.feed!.name} feed quotes only ${(report.coverageBps / 100).toFixed(1)}% of products in packs (minimum ${MIN_FEED_COVERAGE_BPS / 100}%). Nothing was changed.`;
      alerts.push({ severity: 'critical', code: 'reprice_aborted', message: report.aborted });
      return finish();
    }
  }
  // Packs stocked since the list above, on the prices from before this feed: they get its prices too, but
  // weren't in the coverage check, so what it doesn't quote stays as it is.
  const newPacks = new Set<string>();
  if (feed && !opts.dryRun) {
    await upsertProductPrices(ctx, feedRows);
    const listed = new Set(packs.map((p) => p.id));
    for (const p of await listPacks()) {
      if (listed.has(p.id)) continue;
      newPacks.add(p.id);
      packs.push(p);
    }
  }

  // Live-priced categories (bullion) follow their oracle: every unit in stock or owned is requoted
  // first, so the odds below are solved on today's prices.
  const live = opts.livePrices ?? (!opts.onlyAutoPaused && !opts.packIds?.length);
  if (live && !opts.dryRun) {
    const liveIds = ctx.registry.list().filter((p) => p.livePrices).map((p) => p.id);
    if (liveIds.length) report.liveRepriced = await refreshLivePrices(ctx, liveIds, alerts);
  }

  const heldKeys = new Map<string, { productKey: string; fromCents: string; toCents: string }>();
  for (const pack of packs) {
    // Nothing to do for this pack (archived, a draft, paused by an admin): reported without taking its
    // lock. A pack that changes after this read is checked again under the lock.
    const skip = skipReason(pack, opts);
    if (skip) {
      report.packs.push(emptyPackReport(pack, 'skipped', skip));
      continue;
    }
    try {
      const { packReport, packAlerts } = await inTransaction(ctx.db, async (tx) => {
        const out = await rebalancePack(tx, ctx.now(), actor, pack.id, priced(pack) ? feed : null, newPacks.has(pack.id) ? { ...opts, onlyListed: true } : opts, heldKeys);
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
    report.otherItemsRepriced = await repriceUnpooledItems(ctx, feed, opts);
  }
  return finish();
}

/** One pack re-solved on its current prices, as part of the caller's transaction: what it throws undoes the caller's work too. */
export function rebalanceWithin(tx: Tx, ctx: CoreContext, actor: Actor, packId: string): Promise<{ packReport: PackReport; packAlerts: Alert[] }> {
  return rebalancePack(tx, ctx.now(), actor, packId, null, { feed: null }, new Map());
}

/**
 * Put a paused pack back on sale with its odds re-solved on today's prices, in one step: the pause is
 * handed to the rebalance, which re-solves and reactivates under the pack lock, so nobody rips the odds
 * it was paused with (the daily reprice skips an admin-paused pack, so its prices may have moved). A
 * draft is activated as it is. Refused, and left paused, when the odds can't reach the target.
 */
export async function resumePack(ctx: CoreContext, actor: Actor, packId: string): Promise<PackRow> {
  const pack = await inTransaction(ctx.db, async (tx) => {
    const p = await lockPack(tx, packId);
    if (p.status !== 'paused' || AUTO_PAUSES.has(p.pausedBy ?? '')) return p;
    const now = ctx.now();
    await tx.update(schema.packs).set({ pausedBy: 'rebalance', pausedReason: 'Resuming: re-solving the odds', updatedAt: now }).where(eq(schema.packs.id, packId));
    await writeAudit(tx, { actor, action: 'pack.resume_requested', entityType: 'pack', entityId: packId, before: { status: p.status, pausedBy: p.pausedBy, pausedReason: p.pausedReason } });
    return p;
  });
  if (pack.status === 'draft') return activatePack(ctx, actor, packId);
  if (pack.status === 'active') return pack;
  if (pack.status !== 'paused') throw new DomainError('INVALID_STATE', `Pack is ${pack.status}`);
  const report = await repriceAndRebalance(ctx, actor, { feed: null, packIds: [packId] });
  const [after] = await ctx.db.select().from(schema.packs).where(eq(schema.packs.id, packId));
  if (after!.status !== 'active') {
    const note = report.packs[0]?.note ?? after!.pausedReason ?? '';
    throw new DomainError('INVALID_STATE', `Still paused: its odds can't reach the target${note ? ` (${note})` : ''}`, { pausedReason: after!.pausedReason });
  }
  return after!;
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

const isAutoPaused = (pack: PackRow) => pack.status === 'paused' && AUTO_PAUSES.has(pack.pausedBy ?? '');

/** Why the rebalance leaves this pack alone, or null if it has work to do. */
function skipReason(pack: PackRow, opts: RebalanceOptions): string | null {
  if (pack.status === 'archived' || pack.status === 'draft') return `pack is ${pack.status}`;
  const autoPaused = isAutoPaused(pack);
  if (pack.status === 'paused' && !autoPaused) return `paused by ${pack.pausedBy ?? 'an admin'}: ${pack.pausedReason ?? ''}`.trim();
  if (opts.onlyAutoPaused && !autoPaused) return 'not paused by the EV guard';
  return null;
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
}

async function rebalancePack(
  tx: Tx,
  now: Date,
  actor: Actor,
  packId: string,
  feed: Map<string, FeedRow> | null,
  opts: RebalanceOptions,
  heldKeys: Map<string, { productKey: string; fromCents: string; toCents: string }>,
): Promise<{ packReport: PackReport; packAlerts: Alert[] }> {
  const pack = await lockPack(tx, packId);
  const packAlerts: Alert[] = [];
  const autoPaused = isAutoPaused(pack);
  const skip = skipReason(pack, opts);
  if (skip) return { packReport: emptyPackReport(pack, 'skipped', skip), packAlerts };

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

  // With no feed, the store's last price for a bottle an earlier run took out as sold out: that run
  // may have left it at an old value while the store's price moved past the hold.
  const soldOutKeys = feed ? [] : candidates.filter((c) => c.entryStatus === 'removed' && c.removedReason === 'out_of_stock' && c.productKey).map((c) => c.productKey!);
  const lastStorePrice = new Map(
    soldOutKeys.length
      ? (await tx.select({ productKey: schema.productPrices.productKey, retailCents: schema.productPrices.retailCents, source: schema.productPrices.source, asOf: schema.productPrices.asOf }).from(schema.productPrices).where(inArray(schema.productPrices.productKey, soldOutKeys))).map((r) => [r.productKey, r] as const)
      : [],
  );

  const priceChanges: Array<PriceChange & { asOf: Date }> = [];
  const pulls: Array<{ entryId: string; itemId: string; productKey: string | null; reason: JobRemovalReason }> = [];
  const reasonChanges: Array<{ entryId: string; reason: JobRemovalReason }> = [];
  const restores: Array<{ entryId: string; itemId: string; productKey: string | null }> = [];

  for (const c of candidates) {
    const quote = feed && c.productKey ? feed.get(c.productKey) : undefined;
    const target = quote ? ceilToDollar(quote.retailCents) : null;
    const held = target !== null && !opts.acceptMoves && !quote!.saleMove && movedTooFar(c.oracleCents, target);
    if (target !== null && !held && target !== c.oracleCents) {
      priceChanges.push({ itemId: c.itemId, productKey: c.productKey, fromCents: c.oracleCents?.toString() ?? null, toCents: target.toString(), asOf: quote!.asOf });
    }
    if (held && c.productKey) heldKeys.set(c.productKey, { productKey: c.productKey, fromCents: c.oracleCents!.toString(), toCents: target!.toString() });

    // Where this bottle should be: in the pack, or out for a reason. Sold out at its store is not a
    // reason (decision 2026-12-27): it stays winnable at its last good price, and a win is bought
    // from another site and shipped (SOLD_OUT_WIN).
    const usablePrice = c.overrideCents !== null || (c.oracleCents !== null && c.oracleCents > 0n);
    let want: 'active' | JobRemovalReason;
    if (!feed) {
      // No feed: keep everything as it is, except that a bottle someone has priced by hand comes
      // back, and so does one an earlier run took out as sold out while it still has a price.
      // One whose store price has since moved too far from its value is held instead (accepting a
      // move needs a feed to price it from).
      const store = c.productKey ? lastStorePrice.get(c.productKey) : undefined;
      const storeTarget = store && store.retailCents > 0n ? ceilToDollar(store.retailCents) : null;
      // A store-check reading too old to trust doesn't bring it back: it waits for a feed.
      const staleReading = !!store && store.source.startsWith('store-check:') && now.getTime() - new Date(store.asOf).getTime() >= STORE_CHECK_STALE_MS;
      if (c.entryStatus === 'active') want = 'active';
      else if (c.overrideCents !== null) want = 'active';
      else if (c.removedReason === 'out_of_stock' && staleReading) want = 'out_of_stock';
      else if (c.removedReason === 'out_of_stock' && usablePrice && storeTarget !== null && movedTooFar(c.oracleCents, storeTarget)) {
        want = 'held';
        heldKeys.set(c.productKey!, { productKey: c.productKey!, fromCents: c.oracleCents!.toString(), toCents: storeTarget.toString() });
      } else if (c.removedReason === 'out_of_stock' && usablePrice) want = 'active';
      else want = c.removedReason as JobRemovalReason;
    } else if (c.overrideCents !== null) want = 'active';
    else if (!quote && opts.onlyListed) want = c.entryStatus === 'active' ? 'active' : (c.removedReason as JobRemovalReason);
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
  const chaseOdds = packChaseGroups(pack);
  const chaseFlags = pool.map((p) => p.chaseGroup);
  const solved = priced ? solveLevel(pool.map((p) => p.fmvCents!), chaseFlags, pack, 'classic', pack.classicShape, levelChaseOdds(chaseOdds, 'classic')) : null;
  let weightsChanged = 0;
  let statusAfter = pack.status;
  let afterRatio: number | null = beforeCheck.ratioBps;
  let finalPool = pool;
  const levelsBps: Record<Volatility, number | null> = { steady: null, classic: null, wild: null };
  // Steady and Wild ride along with Classic. A level that can't reach its own target is
  // withdrawn (null weights: not offered) rather than pausing the whole pack; one whose published
  // chase group has nothing left to win pauses it, as on Classic.
  const values = solved?.ok ? pool.map((p) => p.fmvCents!) : [];
  const steady = solved?.ok ? solveLevel(values, chaseFlags, pack, 'steady', pack.classicShape, levelChaseOdds(chaseOdds, 'steady')) : null;
  const wild = solved?.ok && pack.wildOffered ? solveLevel(values, chaseFlags, pack, 'wild', 'standard', levelChaseOdds(chaseOdds, 'wild')) : null;
  const chaseGone = [solved, steady, wild].some((l) => l && !l.ok && l.reason === 'chase_unavailable');
  if (solved?.ok && steady && !chaseGone) {
    const next = pool.map((p, i) => ({
      entryId: p.entryId,
      weight: solved.weights[i]!,
      weightSteady: steady.ok ? steady.weights[i]! : null,
      weightWild: wild?.ok ? wild.weights[i]! : null,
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
    levelsBps.steady = steady.ok ? steady.check.ratioBps : null;
    levelsBps.wild = wild?.ok ? wild.check.ratioBps : null;
    if (autoPaused) {
      await activateLocked(tx, { type: 'system', name: 'rebalance' }, pack, finalPool, now);
      statusAfter = 'active';
    }
  } else {
    const reason = `rebalance:${!priced ? 'unpriced_item' : chaseGone ? 'chase_unavailable' : solved && !solved.ok ? solved.reason : 'empty_pool'}`;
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
        message: `Pack "${pack.name}" (${pack.slug}) paused: ${chaseGone ? 'a chase group it publishes odds for has nothing left to win' : `its odds can't reach the ${pack.evBandLowBps / 100}–${pack.evBandHighBps / 100}% band`} (${reason}, ${pool.length} bottles left).`,
        data: { packId, reason },
      });
    }
  }

  const threshold = (pack.priceCents * BigInt(pack.targetEvBps)) / 10_000n;
  const headroom = finalPool.filter((p) => (p.fmvCents ?? 0n) >= threshold).length;
  let marginBps: number | null = null;
  if (feed && finalPool.length) {
    let total = 0n;
    let cost = 0n;
    let known = true;
    const keyOf = new Map(candidates.map((c) => [c.itemId, c.productKey]));
    for (const p of finalPool) {
      const key = keyOf.get(p.itemId);
      const q = key ? feed.get(key) : undefined;
      if (!q?.costCents) {
        known = false;
        break;
      }
      total += BigInt(p.weight);
      cost += BigInt(p.weight) * q.costCents;
    }
    if (known && total > 0n) marginBps = Number(((pack.priceCents * total - cost) * 10_000n) / (pack.priceCents * total));
  }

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
  // What the pack offers from here on (new prices, pool, weights or status), in this same
  // transaction: a rolled-back or dry run leaves no revision, and a run that changed nothing adds none.
  const [packAfter] = await tx.select().from(schema.packs).where(eq(schema.packs.id, packId));
  await recordOddsRevision(tx, packAfter!, await loadActivePool(tx, packId), 'pack.rebalanced', now);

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
      levelsBps,
    },
  };
}

/**
 * Items outside any active pool (in users' collections, or unpooled) still show a live value (vault
 * totals, the shipping fee threshold), so they follow the feed too. Locked in id order, in chunks.
 */
async function repriceUnpooledItems(ctx: CoreContext, feed: Map<string, FeedRow>, opts: RebalanceOptions): Promise<number> {
  const it = schema.items;
  const rows = await ctx.db
    .select({ id: it.id, productKey: it.productKey, oracleCents: it.oracleFmvCents })
    .from(it)
    .where(
      and(
        inArray(it.productKey, [...feed.keys()]),
        inArray(it.status, ['available', 'owned', 'ship_requested', 'shipped']),
        sql`NOT EXISTS (SELECT 1 FROM pool_entries pe WHERE pe.item_id = ${it.id} AND pe.status = 'active')`,
      ),
    )
    .orderBy(asc(it.id));
  const changes = rows
    .map((r) => {
      const q = feed.get(r.productKey!)!;
      const to = ceilToDollar(q.retailCents);
      return { ...r, to, asOf: q.asOf, saleMove: q.saleMove };
    })
    .filter((r) => r.to !== r.oracleCents && (opts.acceptMoves || r.saleMove || !movedTooFar(r.oracleCents, r.to)));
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

/**
 * Requote every unit of these categories that is in stock or in a collection from the category's
 * oracle (floored at valueFloor, rounded up to the dollar). No EV guard per item: the caller
 * re-solves every pack right after. Returns how many units changed value.
 */
async function refreshLivePrices(ctx: CoreContext, categoryIds: readonly string[], alerts: Alert[]): Promise<number> {
  const it = schema.items;
  const rows = await ctx.db
    .select()
    .from(it)
    .where(and(inArray(it.categoryId, [...categoryIds]), inArray(it.status, ['available', 'owned', 'ship_requested'])))
    .orderBy(asc(it.id));
  let changed = 0;
  for (let i = 0; i < rows.length; i += 200) {
    const chunk = rows.slice(i, i + 200);
    const quotes: Array<{ row: (typeof rows)[number]; cents: Cents; floor: Cents | null; quote: Awaited<ReturnType<CategoryPlugin['priceOracle']>> }> = [];
    for (const row of chunk) {
      try {
        const plugin = ctx.registry.get(row.categoryId);
        const item = toPluginItem(ctx, row);
        const quote = await plugin.priceOracle(item);
        const floor = plugin.valueFloor ? await plugin.valueFloor(item) : null;
        const raw = floor !== null && floor > quote.cents ? floor : quote.cents;
        const cents = ceilToDollar(raw);
        if (cents !== row.oracleFmvCents) quotes.push({ row, cents, floor, quote });
      } catch (err) {
        alerts.push({ severity: 'warning', code: 'live_price_failed', message: `Could not requote ${row.title}: ${(err as Error).message}`, data: { itemId: row.id } });
      }
    }
    if (!quotes.length) continue;
    await inTransaction(ctx.db, async (tx) => {
      await tx.insert(schema.priceQuotes).values(
        quotes.map(({ row, cents, floor, quote }) => ({
          itemId: row.id,
          cents,
          floorCents: floor,
          source: floor !== null && floor > quote.cents ? 'value_floor' : quote.source,
          asOf: quote.asOf,
          components: { ...(quote.components ?? {}), oracleCents: quote.cents.toString() },
        })),
      );
      for (const { row, cents, quote } of quotes) {
        await tx.update(it).set({ oracleFmvCents: cents, oracleFmvSource: quote.source, oracleFmvAt: quote.asOf, updatedAt: ctx.now() }).where(eq(it.id, row.id));
      }
    });
    changed += quotes.length;
  }
  return changed;
}
