import { createHash } from 'node:crypto';
import { and, asc, eq, inArray, isNotNull, isNull, like, ne, sql, type SQL } from 'drizzle-orm';
import { DbUnavailable, LockLost, pgCode, schema, type Tx } from '@rip/db';
import { writeAudit } from '../audit';
import { inTransaction, inTransactionOrDryRun, isUniqueViolation, type Actor, type Alert, type CoreContext } from '../context';
import { ceilToDollar, formatUsd, type Cents } from '../money';
import { checkEvBand } from '../packs/ev';
import { DomainError } from '../errors';
import { activateLocked, loadActivePool, lockPack, packChaseGroups, recordOddsRevision, type PackRow } from '../packs/pool';
import { toPluginItem } from '../inventory/items';
import type { CategoryPlugin } from '../categories/plugin';
import { levelChaseOdds, solveLevel } from '../packs/chase';
import type { Volatility } from '../packs/volatility';
import { acceptedPrices, isStoreReading, MAX_MOVE_BPS, movedTooFar, pricedBy, STORE_CHECK_STALE_MS, type AcceptedPrice, type StoredPrice, type StoreRead } from './accepted';
import type { FeedRow } from './feed';
import { withPriceLock } from './lock';
import { recordStockWithin, STOCK_PROOF_MS, stockProven, stockReadings } from './stock';

/** A feed must quote at least this share of the products in the packs, or the run aborts. */
export const MIN_FEED_COVERAGE_BPS = 8_000;
/** The source of a price no store or person gave: the catalog's, of a product whose first reading is held. */
export const CATALOG_PRICE = 'catalog';
/**
 * Pool entries the job took out and may put back. A null reason is a manual removal. 'out_of_stock'
 * is only written where the category says so (soldOutLeaves); elsewhere sold-out items stay winnable, and entries removed with it before come back.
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
   * `askedAt`: just before it was asked for. A product whose price was set or held since keeps that one.
   */
  feed: { name: string; rows: readonly FeedRow[]; categories?: readonly string[]; askedAt?: Date } | null;
  /** Run everything, then roll each pack back. No alerts. */
  dryRun?: boolean;
  /** Apply price moves beyond ±50% (once, after correcting made-up prices). */
  acceptMoves?: boolean;
  /**
   * The feed is what was read or corrected, not everything on sale: products it doesn't list keep their
   * value and their place. Without it they are taken out as unpriced, and a feed quoting too few is refused.
   * A store reading older than the price we hold is ignored. Any other row is a person's price: dated now.
   */
  onlyListed?: boolean;
  /** The feed is all we could read at this store, enough of it: what it lacks may now be too old (acceptedPrices). */
  storeRead?: StoreRead;
  /** A held price (over ±50%) isn't applied, and its product stays in its packs. */
  keepHeld?: boolean;
  /** Put these packs on sale if their odds can be solved: drafts too. */
  activate?: boolean;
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
  /** What kind of error it was: its code, or its class. */
  failure?: string;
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

export interface OlderRow {
  productKey: string;
  source: string;
  asOf: string;
  heldAsOf: string;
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
  /** Price moves over ±50% that were not applied. The product is out of its packs, unless it `stays` at the old price. */
  held: Array<{ productKey: string; fromCents: string; toCents: string; stays?: true }>;
  /** Quotes ignored: we hold a newer price. */
  older?: OlderRow[];
  /** Items outside any pool (owned by users, or unpooled) whose value changed. */
  otherItemsRepriced: number;
  /** Units of live-priced categories (bullion) requoted from their oracle this run. */
  liveRepriced?: number;
}

/** A run that stopped half way, and what it did until then. */
export class RepriceFailed extends Error {
  constructor(
    readonly report: RebalanceReport,
    cause: unknown,
  ) {
    super(cause instanceof Error ? cause.message : String(cause), { cause });
  }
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
 * its store says is sold out stays in at its last good price (a win is bought elsewhere and shipped), unless its category is soldOutLeaves. Packs paused by the EV guard or by this job are resumed when back in band;
 * packs paused by an admin are left alone. One price command runs at a time (withPriceLock).
 */
export function repriceAndRebalance(ctx: CoreContext, actor: Actor, opts: RebalanceOptions): Promise<RebalanceReport> {
  return withPriceLock(ctx, () => repriceLocked(ctx, actor, opts));
}

async function repriceLocked(ctx: CoreContext, actor: Actor, opts: RebalanceOptions): Promise<RebalanceReport> {
  const startedAt = ctx.now().toISOString();
  const report: RebalanceReport = { feed: opts.feed?.name ?? null, dryRun: !!opts.dryRun, startedAt, finishedAt: startedAt, coverageBps: null, aborted: null, packs: [], held: [], otherItemsRepriced: 0 };
  const alerts: Alert[] = [];
  // Whatever stops it: what it did until then is reported, and ops are told of it.
  const finish = async () => {
    report.finishedAt = ctx.now().toISOString();
    if (!opts.dryRun) for (const a of alerts) await ctx.alerts.send(a);
  };
  try {
    await runReprice(ctx, actor, opts, report, alerts);
  } catch (err) {
    await finish();
    throw new RepriceFailed(report, err);
  }
  await finish();
  return report;
}

async function runReprice(ctx: CoreContext, actor: Actor, opts: RebalanceOptions, report: RebalanceReport, alerts: Alert[]): Promise<void> {
  // A row without a positive price is no quote at all (a sold-out page that shows no price): it is
  // dropped here, so it can never set a value of $0 anywhere below.
  let feedRows = opts.feed ? opts.feed.rows.filter((r) => r.retailCents > 0n) : [];
  // Nor is another category's product in a feed for some categories.
  const feedScope = opts.feed?.categories ? new Set(opts.feed.categories) : null;
  if (feedScope && feedRows.length) {
    const it = schema.items;
    const foreign = new Set((await ctx.db.select({ key: it.productKey }).from(it).where(inArray(it.productKey, feedRows.map((r) => r.productKey))).groupBy(it.productKey).having(sql`NOT bool_or(${inArray(it.categoryId, [...feedScope])})`)).map((r) => r.key));
    feedRows = feedRows.filter((r) => !foreign.has(r.productKey));
  }
  const quoted = new Set(feedRows.map((r) => r.productKey));

  // The frequent tick only touches packs the EV guard or this job paused: a live pack is never
  // locked (it would hold up every purchase of it) just to be skipped. Drifted live packs are found
  // without a lock and re-solved by name (correctDrift).
  // A partial feed only touches the packs that hold (or held) what it lists, or what is too old by it.
  const pe = schema.poolEntries;
  const old = opts.storeRead ? [...(await acceptedPrices(ctx.db, undefined, opts.storeRead))].filter(([, price]) => price.tooOld).map(([key]) => key) : [];
  const listed = opts.onlyListed ? [...quoted, ...old] : null;
  const packFilter = and(
    listed ? inArray(schema.packs.id, ctx.db.select({ id: pe.packId }).from(pe).innerJoin(schema.items, eq(schema.items.id, pe.itemId)).where(inArray(schema.items.productKey, listed))) : undefined,
    opts.packIds?.length ? inArray(schema.packs.id, [...opts.packIds]) : undefined,
    opts.onlyAutoPaused ? and(eq(schema.packs.status, 'paused'), inArray(schema.packs.pausedBy, [...AUTO_PAUSES])) : undefined,
  );
  const packs = await ctx.db.select().from(schema.packs).where(packFilter).orderBy(asc(schema.packs.slug));

  // Which packs the feed prices: all of them, or only its categories' (the others re-solve on current prices).
  const priced = (pack: PackRow) => !!opts.feed && (!feedScope || feedScope.has(pack.categoryId));
  const pricedPacks = packs.filter(priced);

  // Rails, before anything is written.
  if (opts.feed && pricedPacks.length) {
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
      return;
    }
    const keys = new Set(pooled.map((p) => p.productKey!));
    const covered = [...keys].filter((k) => quoted.has(k)).length;
    report.coverageBps = keys.size === 0 ? 10_000 : Math.floor((covered * 10_000) / keys.size);
    if (report.coverageBps < MIN_FEED_COVERAGE_BPS && !opts.onlyListed) {
      report.aborted = `The ${opts.feed!.name} feed quotes only ${(report.coverageBps / 100).toFixed(1)}% of products in packs (minimum ${MIN_FEED_COVERAGE_BPS / 100}%). Nothing was changed.`;
      alerts.push({ severity: 'critical', code: 'reprice_aborted', message: report.aborted });
      return;
    }
  }
  // On its own, before the prices: it counts at once, whatever comes of them.
  if (opts.feed) await inTransactionOrDryRun(ctx.db, !!opts.dryRun, (tx) => noteSoldOut(tx, ctx, feedRows, opts));
  // What each product is worth is decided here, once: the packs only take it.
  const decided = opts.feed
    ? await inTransactionOrDryRun(ctx.db, !!opts.dryRun, (tx) => storePrices(tx, ctx.now(), feedRows, opts))
    : { prices: await acceptedPrices(ctx.db), listed: new Set<string>(), held: new Map<string, Held>(), older: [] };
  if (opts.feed) report.older = decided.older;
  report.held = await reviewHeld(ctx, decided, !!opts.dryRun);

  // Live-priced categories (bullion) follow their oracle: every unit in stock or owned is requoted
  // first, so the odds below are solved on today's prices.
  const live = opts.livePrices ?? (!opts.onlyAutoPaused && !opts.packIds?.length && !opts.onlyListed);
  if (live && !opts.dryRun) {
    const liveIds = ctx.registry.list().filter((p) => p.livePrices).map((p) => p.id);
    if (liveIds.length) report.liveRepriced = await refreshLivePrices(ctx, liveIds, alerts);
  }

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
        const out = await rebalancePack(tx, ctx.now(), actor, pack.id, priced(pack), ctx.registry, decided, opts);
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
      report.packs.push({ ...emptyPackReport(pack, 'error', note), failure: pgCode(err) ?? (err instanceof DomainError ? err.code : (err as Error).constructor.name) });
      alerts.push({ severity: 'critical', code: 'rebalance_pack_failed', message: `Rebalancing "${pack.name}" (${pack.slug}) ${note}`, data: { packId: pack.id } });
      // The next packs go on, but not without the database or the lock, nor for an upload that is sent again whole.
      if (opts.onlyListed || err instanceof LockLost || err instanceof DbUnavailable) {
        throw new Error(`"${pack.name}" (${pack.slug}) ${note}`, { cause: err });
      }
    }
  }
  if (opts.feed && !opts.packIds?.length && !opts.onlyAutoPaused) {
    report.otherItemsRepriced = await repriceUnpooledItems(ctx, decided, opts);
  }
}

/**
 * One pack re-solved on the prices we hold (and with `activate` put on sale), as part of the caller's transaction:
 * what it throws undoes the caller's work too. The caller has the price lock.
 */
export async function rebalanceWithin(tx: Tx, ctx: CoreContext, actor: Actor, packId: string, activate = false): Promise<{ packReport: PackReport; packAlerts: Alert[] }> {
  const decided: Decided = { prices: await acceptedPrices(tx), listed: new Set(), held: new Map(), older: [] };
  return rebalancePack(tx, ctx.now(), actor, packId, false, ctx.registry, decided, { feed: null, activate });
}

/**
 * Put a paused pack or a draft on sale at today's prices with its odds re-solved, in one step under the pack
 * lock, so nobody rips the odds it was paused with (a reprice skips a pack that isn't on sale). Refused, and
 * left as it was, when the odds can't reach the target.
 */
export const resumePack = (ctx: CoreContext, actor: Actor, packId: string): Promise<PackRow> => withPriceLock(ctx, async () => {
  const pack = await inTransaction(ctx.db, async (tx) => {
    const p = await lockPack(tx, packId);
    if (p.status !== 'paused' || AUTO_PAUSES.has(p.pausedBy ?? '')) return p;
    const now = ctx.now();
    await tx.update(schema.packs).set({ pausedBy: 'rebalance', pausedReason: 'Resuming: re-solving the odds', updatedAt: now }).where(eq(schema.packs.id, packId));
    await writeAudit(tx, { actor, action: 'pack.resume_requested', entityType: 'pack', entityId: packId, before: { status: p.status, pausedBy: p.pausedBy, pausedReason: p.pausedReason } });
    return p;
  });
  if (pack.status === 'active') return pack;
  if (pack.status === 'archived') throw new DomainError('INVALID_STATE', `Pack is ${pack.status}`);
  const report = await repriceAndRebalance(ctx, actor, { feed: null, packIds: [packId], activate: true });
  const [after] = await ctx.db.select().from(schema.packs).where(eq(schema.packs.id, packId));
  if (after!.status !== 'active') {
    const note = report.packs[0]?.note ?? after!.pausedReason ?? '';
    throw new DomainError('INVALID_STATE', `Still ${after!.status === 'draft' ? 'a draft' : 'paused'}: its odds can't reach the target${note ? ` (${note})` : ''}`, { pausedReason: after!.pausedReason });
  }
  return after!;
});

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

/** A sale is believed while the regular price is within half of the catalog's... */
const nearCatalog = (cents: Cents, catalog: Cents) => (cents > catalog ? cents - catalog : catalog - cents) * 2n <= catalog;
/** ...and the sale price is at least a quarter of it (a $3 driver is a misread). */
const isSale = (r: FeedRow) => !!r.catalogCents && !!r.regularCents && r.regularCents > r.retailCents && nearCatalog(r.regularCents, r.catalogCents) && r.retailCents * 4n >= r.regularCents;

/** The regular price a sale ends at, give or take a tenth. */
const nearRegular = (cents: Cents, regular: Cents) => (cents > regular ? cents - regular : regular - cents) * 10n <= regular;

type Held = RebalanceReport['held'][number];
interface Decided {
  prices: Map<string, AcceptedPrice>;
  /** What the feed quoted, and we took or held. */
  listed: Set<string>;
  /** Those held for review this time. */
  held: Map<string, Held>;
  older: OlderRow[];
}

/**
 * Where a category only has what its stores have (soldOutLeaves), a person or a supplier who says "sold out" is believed
 * too, whatever comes of the price. "In stock" is only a store's to say: its upload notes that (apps/api/src/stock-check.ts).
 */
async function noteSoldOut(tx: Tx, ctx: CoreContext, rows: readonly FeedRow[], opts: RebalanceOptions): Promise<void> {
  const strict = ctx.registry.list().filter((c) => c.soldOutLeaves).map((c) => c.id);
  const out = strict.length ? rows.filter((r) => r.inStock === false) : [];
  if (!out.length) return;
  const it = schema.items;
  const keys = new Set((await tx.selectDistinct({ key: it.productKey }).from(it).where(and(inArray(it.categoryId, strict), inArray(it.productKey, out.map((r) => r.productKey))))).map((r) => r.key));
  const now = ctx.now();
  // A price set by hand is dated now (storePrices), and so is what it says of the stock.
  const readAt = (r: FeedRow) => (opts.onlyListed && !isStoreReading(r.source) ? now : r.asOf);
  await recordStockWithin(tx, out.filter((r) => keys.has(r.productKey)).map((r) => ({ productKey: r.productKey, source: r.source, inStock: false, readAt: readAt(r) })), now);
}

/**
 * Judge each quote once, by the product's last accepted price, and write what is accepted to product_prices.
 *
 * Listed rows (onlyListed): a store reading older than the price we hold is ignored. A person's price is
 * dated now. A row that doesn't say the stock changes only the price. A supplier's quote is ignored if the
 * product was priced or held after we asked for it: it counts as quoted, at the price we hold.
 *
 * What a full feed leaves out is noted on the product (omitted_at), until a price is accepted: it is out of every
 * pack, those not on sale now too. Not if it was priced after we asked.
 *
 * One held for review changes nothing we hold, not even a date: it is noted (held_cents) until a person, or a
 * quote near the last accepted price, ends it. A sale doesn't. A store's rise on a row of the previous version
 * (`old`) may be the end of a sale, so it takes nothing out, and the row stays as old until a price is accepted.
 */
async function storePrices(tx: Tx, now: Date, rows: readonly FeedRow[], opts: RebalanceOptions): Promise<Decided> {
  const p = schema.productPrices;
  const quoted = new Set(rows.map((r) => r.productKey));
  const omitted = opts.onlyListed ? [] : (await feedProducts(tx, opts)).filter((key) => !quoted.has(key));
  const last = await acceptedPrices(tx, [...quoted, ...omitted]);
  const askedAt = opts.onlyListed ? undefined : opts.feed?.askedAt;
  const listed = new Set<string>();
  const held = new Map<string, Held>();
  const older: OlderRow[] = [];
  const values: Array<typeof p.$inferInsert> = [];
  for (const row of rows) {
    const known = last.get(row.productKey);
    const before = known?.row;
    const priced = before && pricedBy(before);
    const since = before && changedAt(before);
    if (since && askedAt && since > askedAt) {
      older.push({ productKey: row.productKey, source: row.source, asOf: askedAt.toISOString(), heldAsOf: since.toISOString() });
      listed.add(row.productKey);
      continue;
    }
    const reading = isStoreReading(row.source);
    const r = opts.onlyListed && !reading ? { ...row, asOf: now } : row;
    // Nor is one older than a reading held, or a whole list without it, since. As old, from the same store: the same upload sent again, after
    // some packs failed.
    const newest = priced && [before.heldAsOf, before.omittedAt].reduce<Date>((a, b) => (b && b > a ? b : a), priced.at);
    if (opts.onlyListed && reading && newest && (r.asOf < newest || (r.asOf.getTime() === priced.at.getTime() && r.source !== priced.source))) {
      older.push({ productKey: r.productKey, source: r.source, asOf: r.asOf.toISOString(), heldAsOf: newest.toISOString() });
      continue;
    }
    listed.add(r.productKey);
    const to = ceilToDollar(r.retailCents);
    const sale = isSale(r);
    const saleEnded = !!known && !!priced?.regular && to > known.cents && nearRegular(r.retailCents, priced.regular);
    if (known && movedTooFar(known.cents, to) && !opts.acceptMoves && ((known.held !== null && !known.old) || !(sale || saleEnded))) {
      const stays = !!known.old && reading && to > known.cents;
      held.set(r.productKey, { productKey: r.productKey, fromCents: known.cents.toString(), toCents: to.toString(), ...(stays ? { stays } : {}) });
      if (opts.keepHeld && !stays) {
        // As if it wasn't read: it stays where it is.
        listed.delete(r.productKey);
        continue;
      }
      // Never priced before: at what it is worth, as never read.
      const kept = before ?? neverPriced(r.productKey);
      values.push({ ...kept, retailCents: priced?.accepted ? before!.retailCents : known.cents, ...(stays ? {} : { priceSource: priced?.source ?? kept.source, priceAsOf: priced?.at ?? kept.asOf }), heldCents: r.retailCents, heldAsOf: r.asOf, updatedAt: now });
      continue;
    }
    const keepStock = !!opts.onlyListed && r.inStock === null && !!before;
    values.push({
      productKey: r.productKey,
      retailCents: r.retailCents,
      costCents: r.costCents,
      inStock: keepStock ? before.inStock : r.inStock,
      source: keepStock ? before.source : r.source,
      // Never after the price, which would then look older than its row (pricedBy).
      asOf: keepStock && before.asOf < r.asOf ? before.asOf : r.asOf,
      priceSource: r.source,
      priceAsOf: r.asOf,
      regularCents: sale ? r.regularCents : null,
      heldCents: null,
      heldAsOf: null,
      omittedAt: null,
      updatedAt: now,
    });
  }
  for (const key of omitted) {
    const known = last.get(key);
    if (!known || (known.row && askedAt && changedAt(known.row) > askedAt)) continue;
    values.push({ ...(known.row ?? { ...neverPriced(key), retailCents: known.cents, priceSource: CATALOG_PRICE, priceAsOf: new Date(0), updatedAt: now }), omittedAt: askedAt ?? now });
  }
  const names = ['retailCents', 'costCents', 'inStock', 'source', 'asOf', 'priceSource', 'priceAsOf', 'regularCents', 'heldCents', 'heldAsOf', 'omittedAt', 'updatedAt'] as const;
  const set = Object.fromEntries(names.map((n) => [n, sql`excluded.${sql.identifier(p[n].name)}`]));
  for (let i = 0; i < values.length; i += 500) await tx.insert(p).values(values.slice(i, i + 500)).onConflictDoUpdate({ target: p.productKey, set });
  // A hold that ended is over: the next one is news, at the same price too.
  const told = schema.alertReminders.key;
  const ended = values.filter((v) => !v.heldCents && !v.omittedAt).map((v) => v.productKey);
  if (ended.length) await tx.delete(schema.alertReminders).where(and(like(told, `${HELD_TOLD}%`), inArray(sql`split_part(${told}, ':', 2)`, ended)));
  return { prices: await acceptedPrices(tx, undefined, opts.storeRead), listed, held, older };
}

/** A store-check reading too old to bring anything back. */
const isStale = (row: StoredPrice | undefined, now: Date) => {
  if (!row) return false;
  const { at, source } = pricedBy(row);
  return source.startsWith('store-check:') && now.getTime() - at.getTime() >= STORE_CHECK_STALE_MS;
};
/** When we last changed what we hold of it. */
const changedAt = (row: StoredPrice) => (row.omittedAt && row.omittedAt > row.updatedAt ? row.omittedAt : row.updatedAt);
const neverPriced = (productKey: string) => ({ productKey, costCents: null, inStock: null, source: CATALOG_PRICE, asOf: new Date(0) });

/** The products a full feed should quote: those of its categories. */
async function feedProducts(tx: Tx, { feed }: RebalanceOptions): Promise<string[]> {
  const it = schema.items;
  const rows = await tx.selectDistinct({ key: it.productKey }).from(it).where(and(isNotNull(it.productKey), isNull(it.fmvOverrideCents), feed?.categories ? inArray(it.categoryId, [...feed.categories]) : undefined));
  return rows.map((r) => r.key!);
}

const HELD_TOLD = 'reprice_held:';

const heldAlert = (held: readonly Held[], staying: boolean): Alert => ({
  severity: 'warning',
  code: 'reprice_held',
  message: `${held.length} bottles moved more than ±${MAX_MOVE_BPS / 100}% and ${staying ? 'stay in their packs at the old price' : 'are out of their packs'} until reviewed: ${held.map((h) => `${h.productKey} ${formatUsd(BigInt(h.fromCents))} → ${formatUsd(BigInt(h.toCents))}`).join(', ')}`,
});

/**
 * This run's held prices of products in the packs, for its report. And tell ops of every one we hold, once per
 * product and price, and once more if it then leaves its packs. At once, whatever stops this run later or stopped
 * the one before. Noted as told only once the alert was taken for sending: otherwise the next run tells it.
 */
async function reviewHeld(ctx: CoreContext, { prices, held }: Decided, dryRun: boolean): Promise<Held[]> {
  const { poolEntries: pe, items: it, alertReminders: r } = schema;
  const all = new Map([...prices].flatMap(([key, p]) => (p.held === null ? [] : [[key, { productKey: key, fromCents: p.cents.toString(), toCents: ceilToDollar(p.held).toString() }]])));
  for (const [key, h] of held) all.set(key, h);
  if (!all.size) return [];
  const packed = await ctx.db
    .select({ key: it.productKey, some: sql<boolean>`bool_or(${pe.status} = 'active')`, every: sql<boolean>`bool_and(${pe.status} = 'active')` })
    .from(pe)
    .innerJoin(it, eq(it.id, pe.itemId))
    .where(and(inArray(it.productKey, [...all.keys()]), isNull(it.fmvOverrideCents), sql`(${pe.status} = 'active' OR (${pe.status} = 'removed' AND ${pe.removedReason} IS NOT NULL))`))
    .groupBy(it.productKey);
  // It stays where it is if we didn't note this one (keepHeld), or if its price is from before this version.
  const stays = new Map(packed.map(({ key, some, every }) => [key!, (prices.get(key!)?.held ?? null) === null ? some : every && !!prices.get(key!)!.old]));
  const report = [...held.values()].filter((h) => stays.has(h.productKey));
  if (dryRun) return report;
  for (const staying of [true, false]) {
    const keys = new Map([...stays].filter(([, s]) => s === staying).map(([key]) => [`${HELD_TOLD}${key}:${all.get(key)!.toCents}${staying ? ':stays' : ''}`, all.get(key)!]));
    if (!keys.size) continue;
    // If the database can't say, tell: twice beats never.
    const told = await ctx.db.select({ key: r.key }).from(r).where(inArray(r.key, [...keys.keys()])).catch(() => []);
    const due = [...keys.keys()].filter((key) => !told.some((x) => x.key === key));
    if (!due.length) continue;
    const alert = heldAlert(due.map((key) => keys.get(key)!), staying);
    const send = async () => (ctx.alerts.sendDelivered ? ctx.alerts.sendDelivered(alert) : (await ctx.alerts.send(alert), true));
    if (await send().catch(() => false)) await ctx.db.insert(r).values(due.map((key) => ({ key, toldAt: ctx.now() }))).onConflictDoNothing().catch(() => undefined);
  }
  return report;
}

const isAutoPaused = (pack: PackRow) => pack.status === 'paused' && AUTO_PAUSES.has(pack.pausedBy ?? '');

/** Why the rebalance leaves this pack alone, or null if it has work to do. */
function skipReason(pack: PackRow, opts: RebalanceOptions): string | null {
  if (pack.status === 'archived' || (pack.status === 'draft' && !opts.activate)) return `pack is ${pack.status}`;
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
  /** The feed prices this pack: what it doesn't list has no price. */
  fed: boolean,
  registry: CoreContext['registry'],
  decided: Decided,
  opts: RebalanceOptions,
): Promise<{ packReport: PackReport; packAlerts: Alert[] }> {
  const pack = await lockPack(tx, packId);
  // Its prices are the oracle's of the moment (bullion), not those we store.
  const { livePrices, soldOutLeaves } = registry.get(pack.categoryId);
  const live = !!livePrices;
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

  const priceChanges: Array<PriceChange & { asOf: Date }> = [];
  const pulls: Array<{ entryId: string; itemId: string; productKey: string | null; reason: JobRemovalReason }> = [];
  const reasonChanges: Array<{ entryId: string; reason: JobRemovalReason }> = [];
  const restores: Array<{ entryId: string; itemId: string; productKey: string | null }> = [];
  const heldBack: Held[] = [];

  const stock = soldOutLeaves ? await stockReadings(tx, candidates.flatMap((c) => c.productKey ?? [])) : null;
  for (const c of candidates) {
    const key = c.productKey ?? '';
    const listed = decided.listed.has(key);
    const known = decided.prices.get(key);
    const price = live && !listed ? undefined : known;
    const held = !!price?.row && price.held !== null;

    // Where this bottle should be: in the pack, or out for a reason. Sold out at its store is not a
    // reason (decision 2026-12-27): it stays winnable at its last good price, and a win is bought
    // from another site and shipped (SOLD_OUT_WIN). Unless its category only has what its
    // stores have: then no recent reading that says in stock is a reason, whatever else is so.
    const active = c.entryStatus === 'active';
    let want: 'active' | JobRemovalReason;
    if (stock && !stockProven(stock.get(key), now)) want = 'out_of_stock';
    else if (c.overrideCents !== null) want = 'active';
    // A price of the previous version (`old`) takes nothing out.
    else if (held && !(active && (opts.keepHeld || price?.old))) want = 'held';
    else if (known ? known.omitted || price?.tooOld : fed && !opts.onlyListed) want = 'unpriced';
    else if (active || listed) want = 'active';
    // Out, and nothing above says so any more: back. Sold out is no reason by itself, unless the last reading is
    // 3 days old; one worth over 50% more or less than the stored price is held. One out as unpriced or held needs
    // a price accepted by this version.
    else if (c.removedReason === 'out_of_stock' && c.oracleCents) {
      want = isStale(price?.row, now) ? 'out_of_stock' : 'active';
      if (want === 'active' && price?.row && movedTooFar(c.oracleCents, price.cents)) {
        want = 'held';
        heldBack.push({ productKey: key, fromCents: c.oracleCents.toString(), toCents: price.cents.toString() });
      }
    } else if (price?.row && pricedBy(price.row).accepted) want = 'active';
    else want = c.removedReason as JobRemovalReason;

    // A price of its own stays. So does one from before this version, of a unit already in, until a new one is
    // accepted. One that comes back takes the stored price.
    if (price?.row && !(price.old && active) && c.overrideCents === null && price.cents !== c.oracleCents && (listed || want === 'active')) {
      priceChanges.push({ itemId: c.itemId, productKey: c.productKey, fromCents: c.oracleCents?.toString() ?? null, toCents: price.cents.toString(), asOf: pricedBy(price.row).at });
    }

    if (c.entryStatus === 'active' && want !== 'active') pulls.push({ entryId: c.entryId, itemId: c.itemId, productKey: c.productKey, reason: want });
    else if (c.entryStatus === 'removed' && want === 'active') {
      if (c.itemStatus === 'available' && !activeElsewhere.has(c.itemId)) restores.push({ entryId: c.entryId, itemId: c.itemId, productKey: c.productKey });
    } else if (c.entryStatus === 'removed' && want !== 'active' && want !== c.removedReason) reasonChanges.push({ entryId: c.entryId, reason: want });
  }

  if (heldBack.length) packAlerts.push(heldAlert(heldBack, false));
  const gone = [...new Set(pulls.filter((p) => p.reason === 'out_of_stock').map((p) => p.productKey ?? p.itemId))];
  if (gone.length) {
    packAlerts.push({
      severity: 'warning',
      code: 'prizes_not_in_stock',
      message: `${gone.length} ${gone.length === 1 ? 'prize' : 'prizes'} left "${pack.name}" (${pack.slug}): sold out at the store, or not read as in stock in the last ${STOCK_PROOF_MS / 3_600_000} hours. They come back when the store check finds them in stock: ${gone.slice(0, 10).join(', ')}${gone.length > 10 ? `, and ${gone.length - 10} more` : ''}.`,
      data: { packId, productKeys: gone },
    });
  }

  if (priceChanges.length) {
    const source = `feed:${fed ? opts.feed!.name : 'none'}`;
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
  let note: string | undefined;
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
    if (autoPaused || (opts.activate && pack.status !== 'active')) {
      await activateLocked(tx, opts.activate ? actor : { type: 'system', name: 'rebalance' }, pack, finalPool, now);
      statusAfter = 'active';
    }
  } else {
    const reason = `rebalance:${!priced ? 'unpriced_item' : chaseGone ? 'chase_unavailable' : solved && !solved.ok ? solved.reason : 'empty_pool'}`;
    afterRatio = solved?.check?.ratioBps ?? null;
    if (opts.activate) note = reason;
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
  if (fed && finalPool.length) {
    let total = 0n;
    let cost = 0n;
    let known = true;
    const keyOf = new Map(candidates.map((c) => [c.itemId, c.productKey]));
    for (const p of finalPool) {
      const key = keyOf.get(p.itemId);
      const q = key && decided.listed.has(key) ? decided.prices.get(key)?.row : undefined;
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
      note,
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
async function repriceUnpooledItems(ctx: CoreContext, { prices, listed }: Decided, opts: RebalanceOptions): Promise<number> {
  const it = schema.items;
  const rows = await ctx.db
    .select({ id: it.id, productKey: it.productKey, oracleCents: it.oracleFmvCents })
    .from(it)
    .where(
      and(
        inArray(it.productKey, [...listed].filter((k) => !prices.get(k)!.old)),
        inArray(it.status, ['available', 'owned', 'ship_requested', 'shipped']),
        sql`NOT EXISTS (SELECT 1 FROM pool_entries pe WHERE pe.item_id = ${it.id} AND pe.status = 'active')`,
      ),
    )
    .orderBy(asc(it.id));
  const changes = rows
    .map((r) => {
      const price = prices.get(r.productKey!)!;
      return { ...r, to: price.cents, asOf: pricedBy(price.row!).at };
    })
    .filter((r) => r.to !== r.oracleCents);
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
