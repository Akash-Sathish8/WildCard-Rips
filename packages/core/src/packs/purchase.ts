import { randomUUID } from 'node:crypto';
import { eq, lte, sql } from 'drizzle-orm';
import { schema, type Tx } from '@rip/db';
import { isDemoAccount } from '../accounts/demo';
import { assertRegionAllows, enabledCategoriesFor, type GeoContext } from '../compliance/regions';
import { alertInBackground, inTransaction, type Alert, type CoreContext } from '../context';
import { DomainError } from '../errors';
import { draw, offerVersionOf, oddsVersionOf, poolSnapshotKey, productIdentityOf } from '../fairness/fairness';
import { claimNonce } from '../fairness/seeds';
import { withIdempotency } from '../idempotency';
import { lockUserCash } from '../ledger/ledger';
import { copyItem } from '../inventory/items';
import { postInventoryIntake, postPackSale } from '../ledger/operations';
import { formatUsd, type Cents } from '../money';
import { holdStock, unprovenStock } from '../pricing/stock';
import type { EvCheck } from './ev';
import { applyEvGuard, enforceEvBand, firstLevelFailure, loadActivePool, lockPack, recordOddsRevision } from './pool';
import { poolAt, VOLATILITY_LABEL, type Volatility } from './volatility';

export interface PurchaseInput {
  userId: string;
  packId: string;
  idempotencyKey: string;
  geo: GeoContext;
  /** The price the client showed. If the pack price changed since, the purchase is refused. */
  expectedPriceCents?: Cents;
  /** The odds the player picked. Default 'classic'. */
  volatility?: Volatility;
  /** The odds version (oddsVersionOf) the client showed for that level. If the odds changed since, the purchase is refused. */
  expectedOddsVersion?: string;
  /**
   * The offer version (offerVersionOf) the client showed for that level: the price and every item's
   * odds and value. If any of it changed since, the purchase is refused. Older apps leave it out.
   */
  expectedOfferVersion?: string;
}

export interface PurchaseResult {
  pullId: string;
  /** True when this idempotency key was already processed and the original pull is returned. */
  replayed: boolean;
}

/** Thrown inside the transaction to abort it; handled by pausing the pack in a separate transaction. */
class EvOutOfBand extends Error {
  constructor(readonly check: EvCheck) {
    super('ev out of band');
  }
}

/** The same, for a pack with a prize no recent reading says is in stock (soldOutLeaves). */
class StockUnproven extends Error {
  constructor(readonly productKeys: string[]) {
    super('stock unproven');
  }
}

/** On the readings as they are now: one may have come in before its pack was re-solved. */
async function requireStock(tx: Tx, packId: string, now: Date) {
  const unproven = await unprovenStock(tx, [packId], now);
  if (unproven.length) throw new StockUnproven(unproven.map((x) => x.productKey ?? 'a prize with no product'));
}

/** Ops hear of it once a day for each pack, however many players try. */
async function alertStockUnproven(ctx: CoreContext, packId: string, keys: string[]) {
  const { alertReminders: r } = schema;
  const now = ctx.now();
  const [due] = await ctx.db
    .insert(r)
    .values({ key: `stock_unproven:${packId}`, toldAt: now })
    .onConflictDoUpdate({ target: r.key, set: { toldAt: now }, setWhere: lte(r.toldAt, new Date(now.getTime() - 24 * 60 * 60 * 1000)) })
    .returning({ key: r.key });
  if (!due) return;
  alertInBackground(ctx.alerts, {
    severity: 'critical',
    code: 'pack_stock_unproven',
    message: `A purchase was refused, and no money taken: ${keys.length} ${keys.length === 1 ? 'prize' : 'prizes'} in its pack can't be shown to be in stock (${keys.slice(0, 10).join(', ')}${keys.length > 10 ? `, and ${keys.length - 10} more` : ''}). They leave within minutes; run the store check to bring them back (docs/stock-check.md).`,
    data: { packId, productKeys: keys },
  });
}

/**
 * Buy and rip a pack. In one transaction: lock the pack, verify it is sellable,
 * debit the user, draw provably-fairly from the live pool, hand the user a copy
 * of the drawn item (draws are with replacement), record the pull, and re-check
 * EV. Either all of it happens or none of it does.
 *
 * Lock order: pack row -> user cash row -> fairness seed row -> pool entry/item rows
 * -> system ledger rows (in account-code order). Where only what stores have may be won (soldOutLeaves), the stock's turn (holdStock)
 * comes after the seed row.
 */
export async function purchasePack(ctx: CoreContext, input: PurchaseInput): Promise<PurchaseResult> {
  const [[packMeta], demo] = await Promise.all([
    ctx.db.select({ categoryId: schema.packs.categoryId }).from(schema.packs).where(eq(schema.packs.id, input.packId)),
    isDemoAccount(ctx.db, input.userId),
  ]);
  if (!packMeta) throw new DomainError('NOT_FOUND', 'Pack not found');
  // A category off by default that this player can't see: there is no such pack, in the same words.
  const plugin = ctx.registry.has(packMeta.categoryId) ? ctx.registry.get(packMeta.categoryId) : null;
  if (plugin?.defaultEnabled === false && !(await enabledCategoriesFor(ctx, input.geo.ipRegion, input.userId)).includes(plugin)) throw new DomainError('NOT_FOUND', 'Pack not found');
  // Demo accounts (play money) may open closed categories too.
  if (!demo && plugin?.rippable === false) {
    throw new DomainError('PACK_UNAVAILABLE', 'Not available yet', { categoryId: packMeta.categoryId });
  }
  await assertRegionAllows(ctx, input.geo, { feature: 'packs', categoryId: packMeta.categoryId, userId: input.userId });

  const level: Volatility = input.volatility ?? 'classic';
  const alerts: Alert[] = [];
  try {
    const { result, replayed } = await inTransaction(ctx.db, (tx) =>
      withIdempotency(
        tx,
        {
          principal: `user:${input.userId}`,
          scope: 'packs.purchase',
          key: input.idempotencyKey,
          // Classic (and no odds version) hashes exactly as before, so keys from older clients still replay.
          request: {
            packId: input.packId,
            expectedPriceCents: input.expectedPriceCents,
            ...(level !== 'classic' ? { volatility: level } : {}),
            ...(input.expectedOddsVersion !== undefined ? { expectedOddsVersion: input.expectedOddsVersion } : {}),
            ...(input.expectedOfferVersion !== undefined ? { expectedOfferVersion: input.expectedOfferVersion } : {}),
          },
        },
        async () => {
          alerts.length = 0; // a retried transaction starts clean
          // Shared: buyers of one pack don't wait for each other; a reprice or pause still waits for them.
          const pack = await lockPack(tx, input.packId, 'share');
          // After the lock, which may have taken a while: a reading that ran out meanwhile no longer counts.
          const now = ctx.now();
          if (pack.status !== 'active') {
            throw new DomainError('PACK_UNAVAILABLE', 'This pack is not on sale right now', { status: pack.status });
          }
          if (input.expectedPriceCents !== undefined && input.expectedPriceCents !== pack.priceCents) {
            throw new DomainError('PRICE_CHANGED', `The price changed to ${formatUsd(pack.priceCents)}`, {
              priceCents: pack.priceCents.toString(),
            });
          }
          if (plugin?.soldOutLeaves) {
            // Refused early if it can be. What decides is asked again before the draw.
            await requireStock(tx, pack.id, now);
          }
          const pool = await loadActivePool(tx, pack.id);
          const pre = firstLevelFailure(pack, pool);
          if (pre) throw new EvOutOfBand(pre.check);
          const odds = poolAt(pool, level);
          if (!odds) throw new DomainError('VALIDATION', `${VOLATILITY_LABEL[level]} odds aren't available for this pack right now`, { volatility: level });
          if (input.expectedOddsVersion !== undefined) {
            const oddsVersion = oddsVersionOf(odds);
            if (oddsVersion !== input.expectedOddsVersion) {
              throw new DomainError('ODDS_CHANGED', 'The odds just changed. Check them and open again.', { oddsVersion, volatility: level });
            }
          }
          if (input.expectedOfferVersion !== undefined) {
            // The values shown beside the odds (and the tiers and payout worked out from them) are part
            // of what the player agreed to: the same weights over different values is a different offer.
            const offerVersion = offerVersionOf(pack.priceCents, odds);
            if (offerVersion !== input.expectedOfferVersion) {
              throw new DomainError('ODDS_CHANGED', 'This pack just changed. Check it and open again.', { offerVersion, oddsVersion: oddsVersionOf(odds), volatility: level });
            }
          }
          const notAvailable = pool.find((p) => p.itemStatus !== 'available');
          if (notAvailable) throw new Error(`integrity: pooled item ${notAvailable.itemId} is ${notAvailable.itemStatus}`);

          // The offer being bought, on record before the draw (a pack on sale since before revisions
          // were kept gets its first one here). Stored and linked only: the draw below is unchanged.
          const offer = await recordOddsRevision(tx, pack, pool, 'purchase', now);

          const cash = await lockUserCash(tx, input.userId);
          // Spending plays through deposited money first. After the cash lock: deposits take the cash
          // row, then the user row, and the same order here means the two never deadlock.
          await tx
            .update(schema.users)
            .set({ unplayedDepositCents: sql`GREATEST(${schema.users.unplayedDepositCents} - ${pack.priceCents}, 0)` })
            .where(eq(schema.users.id, input.userId));
          if (cash.available < pack.priceCents) {
            throw new DomainError('INSUFFICIENT_FUNDS', 'Not enough balance for this pack', {
              availableCents: cash.available.toString(),
              priceCents: pack.priceCents.toString(),
            });
          }

          const { seed, serverSeed, nonce } = await claimNonce(tx, ctx.seedKey, input.userId);
          if (plugin?.soldOutLeaves) {
            // After the last wait and before the draw, so the answer can't depend on it. What stores say from here on waits for this purchase.
            await holdStock(tx);
            await requireStock(tx, pack.id, ctx.now());
          }
          const result = draw({
            serverSeed,
            clientSeed: seed.clientSeed,
            nonce,
            pool: odds.map((p) => ({ entryId: p.entryId, itemId: p.itemId, weight: p.weight })),
          });
          const chosen = pool.find((p) => p.entryId === result.selected.entryId)!;

          // Drawn with replacement: the pool entry and its unit stay in the pack. The buyer gets a
          // new unit of the same product (we drop ship), booked into inventory and straight out again.
          const copy = await copyItem(tx, chosen.itemId, { status: 'owned', ownerUserId: input.userId }, now);
          if (!copy) throw new Error('integrity: selected item was not available');
          // The proof's award claim: the drawn unit and the unit handed over, each read from its own
          // row, are the same product. A copy that differed would roll the whole purchase back. The
          // drawn unit is read in the statement that copied it: an edit landing at that instant
          // changes later purchases, not this one.
          const sourceProduct = productIdentityOf(copy.source);
          const awardProduct = productIdentityOf(copy.product);
          if (sourceProduct.hash !== awardProduct.hash) throw new Error(`integrity: awarded item ${copy.id} is not the product drawn (${chosen.itemId})`);
          await postInventoryIntake(tx, { itemId: copy.id, cost: copy.costBasisCents, demo });

          // The pool is stored once and shared by every pull drawn from it (see schema.poolSnapshots).
          const snap = poolSnapshotKey(result.snapshot);
          await tx
            .insert(schema.poolSnapshots)
            .values({ hash: snap.hash, entries: result.snapshot, createdAt: now })
            .onConflictDoNothing({ target: schema.poolSnapshots.hash });

          const pullId = randomUUID();
          const sale = await postPackSale(tx, {
            pullId,
            userId: input.userId,
            packId: pack.id,
            itemId: copy.id,
            price: pack.priceCents,
            itemCost: copy.costBasisCents,
            demo,
          });

          await tx.insert(schema.pulls).values({
            id: pullId,
            userId: input.userId,
            packId: pack.id,
            itemId: copy.id,
            priceCents: pack.priceCents,
            fmvAtRevealCents: chosen.fmvCents!,
            fmvSource: chosen.fmvSource ?? 'unknown',
            buybackPolicy: ctx.registry.get(pack.categoryId).buybackPolicy,
            seedId: seed.id,
            serverSeedHash: seed.serverSeedHash,
            clientSeed: seed.clientSeed,
            nonce,
            hmacHex: result.hmacHex,
            roll: result.roll.toString(),
            totalWeight: result.totalWeight,
            poolSnapshot: [],
            poolSnapshotHash: snap.hash,
            oddsRevisionId: offer.id,
            // Recorded only: nothing above (the pool, its order, the weights, the roll) reads it.
            proofProvenance: {
              v: 1,
              source: { entryId: result.selected.entryId, itemId: chosen.itemId, product: sourceProduct },
              award: { itemId: copy.id, product: awardProduct },
              display: {
                revisionId: offer.id,
                revision: offer.revision,
                oddsVersion: oddsVersionOf(result.snapshot),
                offerVersion: offerVersionOf(pack.priceCents, odds),
                acceptedOddsVersion: input.expectedOddsVersion ?? null,
                acceptedOfferVersion: input.expectedOfferVersion ?? null,
              },
            },
            selectedIndex: result.selectedIndex,
            volatility: level,
            purchaseTransactionId: sale.transactionId,
            createdAt: now,
          });

          // Re-check EV for the next buyer. With replacement the pool is unchanged, so this passes.
          const guard = await applyEvGuard(tx, pack, pool, 'pull', now);
          if (guard.alert) alerts.push(guard.alert);

          return { pullId };
        },
      ),
    );
    // The rip is done: the player doesn't wait for the email to go out.
    for (const a of alerts) alertInBackground(ctx.alerts, a);
    return { pullId: result.pullId, replayed };
  } catch (err) {
    if (err instanceof StockUnproven) {
      await alertStockUnproven(ctx, input.packId, err.productKeys);
      throw new DomainError('PACK_UNAVAILABLE', 'This pack is temporarily unavailable');
    }
    if (err instanceof EvOutOfBand) {
      await enforceEvBand(ctx, input.packId, 'purchase_precheck');
      throw new DomainError('PACK_UNAVAILABLE', 'This pack is temporarily unavailable', { reason: err.check.ok ? null : err.check.reason });
    }
    throw err;
  }
}
