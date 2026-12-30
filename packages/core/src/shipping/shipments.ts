/**
 * Shipping a pulled bottle home. Fulfilment is manual for now: the user asks,
 * ops packs and posts it, then records the carrier and tracking number.
 *
 * Fee: SHIPPING_FEE_CENTS on every shipment, whatever the item is worth (never free:
 * Akash, 2026-12-13), paid from the WildCard balance when the user asks.
 */
import { and, desc, eq, inArray, sql, type SQL } from 'drizzle-orm';
import { schema } from '@rip/db';
import { assertNoHold } from '../accounts/holds';
import { assertNotDemoAccount } from '../accounts/demo';
import { writeAudit } from '../audit';
import { assertRegionAllows, type GeoContext } from '../compliance/regions';
import { inTransaction, inTransactionOrDryRun, type Actor, type BuyFrom, type CoreContext, type Tx } from '../context';
import { assertConfirmed, confirmationCode } from '../confirmation';
import { DomainError } from '../errors';
import { withIdempotency } from '../idempotency';
import { lockUserCash } from '../ledger/ledger';
import { postParcelCredit, postShippingFee, postShippingFeeRefunded, pullPaidKey, shippingFeeRefundKey } from '../ledger/operations';
import { formatUsd, type Cents } from '../money';
import { itemCard } from '../views/views';

export const SHIPPING_FEE_CENTS: Cents = 999n;

export type ShipmentRow = typeof schema.shipments.$inferSelect;

export interface ShipQuote {
  pullId: string;
  valueCents: Cents;
  feeCents: Cents;
  address: { recipientName: string | null; line1: string; line2: string | null; city: string; region: string; postalCode: string } | null;
  /** Why this can't ship yet, if it can't: ADDRESS_REQUIRED or SHIP_REGION_BLOCKED. */
  blockedReason: 'ADDRESS_REQUIRED' | 'SHIP_REGION_BLOCKED' | null;
  /** Why the category can't ship to the address's region ("Fragrance ships by ground only"), when blocked and the category says. */
  blockedMessage: string | null;
  /** Hazardous goods (fragrance): ground shipping only. */
  hazmat: boolean;
}

async function loadPullForShipping(db: CoreContext['db'], userId: string, pullId: string) {
  const [row] = await db
    .select({ pull: schema.pulls, item: schema.items })
    .from(schema.pulls)
    .innerJoin(schema.items, eq(schema.items.id, schema.pulls.itemId))
    .where(and(eq(schema.pulls.id, pullId), eq(schema.pulls.userId, userId)));
  if (!row) throw new DomainError('NOT_FOUND', 'Pull not found');
  return row;
}

function blockedRegions(ctx: CoreContext, categoryId: string): Set<string> {
  return new Set(ctx.registry.get(categoryId).shippingRules.blockedShipRegions);
}

/** The category's line for a blocked region, e.g. "Fragrance ships by ground only, so we can't ship to HI". */
export function blockedRegionMessage(ctx: CoreContext, categoryId: string, region: string): string {
  const rules = ctx.registry.get(categoryId).shippingRules;
  return rules.blockedRegionMessage ? `${rules.blockedRegionMessage}, so we can't ship to ${region}` : `We can't ship this to ${region} yet`;
}

function regionBlocked(blocked: Set<string>, region: string): boolean {
  return blocked.has(region) || blocked.has(`US-${region}`);
}

/** What shipping this bottle would cost and where it would go. Read-only. */
export async function shipQuote(ctx: CoreContext, userId: string, pullId: string): Promise<ShipQuote> {
  const { pull, item } = await loadPullForShipping(ctx.db, userId, pullId);
  const valueCents = item.fmvCents ?? pull.fmvAtRevealCents;
  const [addr] = await ctx.db.select().from(schema.addresses).where(eq(schema.addresses.userId, userId));
  let blockedReason: ShipQuote['blockedReason'] = null;
  if (!addr || !addr.recipientName) blockedReason = 'ADDRESS_REQUIRED';
  else if (regionBlocked(blockedRegions(ctx, item.categoryId), addr.region)) blockedReason = 'SHIP_REGION_BLOCKED';
  return {
    pullId,
    valueCents,
    feeCents: SHIPPING_FEE_CENTS,
    address: addr
      ? { recipientName: addr.recipientName, line1: addr.line1, line2: addr.line2, city: addr.city, region: addr.region, postalCode: addr.postalCode }
      : null,
    blockedReason,
    blockedMessage: blockedReason === 'SHIP_REGION_BLOCKED' ? (ctx.registry.get(item.categoryId).shippingRules.blockedRegionMessage ?? null) : null,
    hazmat: ctx.registry.get(item.categoryId).shippingRules.hazmat,
  };
}

export interface RequestShipmentInput {
  userId: string;
  pullId: string;
  idempotencyKey: string;
  geo: GeoContext;
  /** The fee the user saw. If it changed (the bottle's value crossed the threshold), refuse. */
  expectedFeeCents?: Cents;
}

/**
 * Ask for a bottle to be shipped. Lock order matches sellBack: user cash -> pull -> item.
 * The bottle leaves the collection (status ship_requested) and can no longer be sold back.
 */
export async function requestShipment(ctx: CoreContext, input: RequestShipmentInput): Promise<{ shipment: ShipmentRow; replayed: boolean }> {
  await assertNotDemoAccount(ctx.db, input.userId);
  const { item: peek } = await loadPullForShipping(ctx.db, input.userId, input.pullId);
  await assertRegionAllows(ctx, input.geo, { feature: 'shipping', categoryId: peek.categoryId, userId: input.userId });
  const blocked = blockedRegions(ctx, peek.categoryId);

  const { result, replayed } = await inTransaction(ctx.db, (tx) =>
    withIdempotency(
      tx,
      {
        principal: `user:${input.userId}`,
        scope: 'pulls.ship',
        key: input.idempotencyKey,
        request: { pullId: input.pullId, expectedFeeCents: input.expectedFeeCents },
      },
      async () => {
        const now = ctx.now();
        const cash = await lockUserCash(tx, input.userId);
        // Again under the lock (demo funding takes it): flagged while this request waited.
        await assertNotDemoAccount(tx, input.userId);
        await assertNoHold(tx, input.userId, 'self');
        const [pull] = await tx
          .select()
          .from(schema.pulls)
          .where(and(eq(schema.pulls.id, input.pullId), eq(schema.pulls.userId, input.userId)))
          .for('update');
        if (!pull) throw new DomainError('NOT_FOUND', 'Pull not found');
        if (pull.status !== 'revealed' && pull.status !== 'vaulted') {
          throw new DomainError('INVALID_STATE', `This can't be shipped (it is ${pull.status})`, { status: pull.status });
        }
        const [item] = await tx.select().from(schema.items).where(eq(schema.items.id, pull.itemId)).for('update');
        if (!item || item.status !== 'owned' || item.ownerUserId !== input.userId) {
          throw new Error(`integrity: item ${pull.itemId} is not owned by the shipper`);
        }

        const [addr] = await tx.select().from(schema.addresses).where(eq(schema.addresses.userId, input.userId));
        if (!addr || !addr.recipientName) throw new DomainError('ADDRESS_REQUIRED', 'Add a shipping address first');
        if (regionBlocked(blocked, addr.region)) {
          throw new DomainError('SHIP_REGION_BLOCKED', blockedRegionMessage(ctx, item.categoryId, addr.region), { region: addr.region });
        }

        const fee = SHIPPING_FEE_CENTS;
        if (input.expectedFeeCents !== undefined && fee !== input.expectedFeeCents) {
          throw new DomainError('PRICE_CHANGED', 'The shipping fee changed', { feeCents: fee.toString() });
        }
        if (cash.available < fee) {
          throw new DomainError('INSUFFICIENT_FUNDS', 'Not enough balance for shipping', {
            availableCents: cash.available.toString(),
            priceCents: fee.toString(),
          });
        }

        const [shipment] = await tx
          .insert(schema.shipments)
          .values({
            userId: input.userId,
            pullId: pull.id,
            itemId: item.id,
            feeCents: fee,
            recipientName: addr.recipientName,
            line1: addr.line1,
            line2: addr.line2,
            city: addr.city,
            region: addr.region,
            postalCode: addr.postalCode,
            country: addr.country,
            createdAt: now,
          })
          .returning();
        let row = shipment!;
        if (fee > 0n) {
          const posted = await postShippingFee(tx, { shipmentId: row.id, userId: input.userId, amount: fee });
          const [withFee] = await tx
            .update(schema.shipments)
            .set({ feeTransactionId: posted.transactionId })
            .where(eq(schema.shipments.id, row.id))
            .returning();
          row = withFee!;
        }
        await tx.update(schema.items).set({ status: 'ship_requested', updatedAt: now }).where(eq(schema.items.id, item.id));
        await tx
          .update(schema.pulls)
          .set({ status: 'ship_requested', decidedAt: pull.decidedAt ?? now })
          .where(eq(schema.pulls.id, pull.id));
        await writeAudit(tx, {
          actor: { type: 'user', userId: input.userId },
          action: 'shipment.requested',
          entityType: 'shipment',
          entityId: row.id,
          after: { pullId: pull.id, itemId: item.id, feeCents: fee },
        });
        // Stored as JSON for replays: keep it to the id and re-read the row below.
        return { id: row.id };
      },
    ),
  );
  const [shipment] = await ctx.db.select().from(schema.shipments).where(eq(schema.shipments.id, result.id));
  if (!shipment) throw new Error(`shipment ${result.id} vanished`);
  if (!replayed) {
    const [item] = await ctx.db
      .select()
      .from(schema.items)
      .where(eq(schema.items.id, shipment.itemId));
    const title = item ? itemCard(ctx, item).display.fullLabel : 'an item';
    const from = item && ctx.buyFrom ? await ctx.buyFrom(item).catch(() => null) : null;
    void Promise.resolve(
      ctx.alerts.send({
        severity: 'info',
        code: 'SHIPMENT_REQUESTED',
        message: `Ship ${title} (shipment ${shipment.id})`,
        data: { shipmentId: shipment.id, userId: input.userId, pullId: input.pullId },
        text: shipmentEmail(shipment, title, item?.fmvCents ?? null, from),
      }),
    ).catch(() => {});
  }
  return { shipment, replayed };
}

/** The ops email for a new shipment: what to buy, where it goes, and how to record the tracking. */
export function shipmentEmail(s: ShipmentRow, title: string, valueCents: Cents | null, from: BuyFrom | null): string {
  return [
    'Buy this item:',
    title,
    ...(from ? [`${from.store}${from.itemNumber ? `, item ${from.itemNumber}` : ''}`] : ['No store on file: look it up by name.']),
    ...(from?.url ? [from.url] : []),
    ...(valueCents !== null ? [`Worth ${formatUsd(valueCents)}. The player paid ${formatUsd(s.feeCents)} shipping.`] : []),
    '',
    `Check ops ship:list for shipment ${s.id} and its address before buying.`,
    '',
    'When it ships, add the tracking:',
    `ops ship:mark ${s.id} <carrier> <tracking number>`,
  ].join('\n');
}

/** What's in the parcel, so a list of shipments can say which bottle each one is. */
export interface ShipmentItem {
  title: string;
  imageUrl: string | null;
}

/** The most shipments one answer holds, and what an app that doesn't page gets. */
export const SHIPMENTS_MAX = 1000;

/** One page of shipments, newest first. `cursor` is the last shipment id of the page before; `nextCursor` is null on the last page. */
export async function listShipments(
  ctx: CoreContext,
  userId: string,
  { limit = SHIPMENTS_MAX, cursor }: { limit?: number; cursor?: string } = {},
): Promise<{ shipments: (ShipmentRow & { item: ShipmentItem })[]; nextCursor: string | null }> {
  const s = schema.shipments;
  let olderThan: SQL | undefined;
  if (cursor !== undefined) {
    const [row] = await ctx.db.select({ id: s.id }).from(s).where(and(eq(s.id, cursor), eq(s.userId, userId)));
    if (!row) throw new DomainError('VALIDATION', 'Unknown cursor');
    // Compared in Postgres: a JS Date would drop the microseconds of created_at.
    olderThan = sql`(${s.createdAt}, ${s.id}) < (SELECT c.created_at, c.id FROM shipments c WHERE c.id = ${cursor})`;
  }
  const rows = await ctx.db
    .select({ shipment: schema.shipments, item: schema.items })
    .from(schema.shipments)
    .innerJoin(schema.items, eq(schema.items.id, schema.shipments.itemId))
    .where(and(eq(s.userId, userId), olderThan))
    .orderBy(desc(s.createdAt), desc(s.id))
    .limit(limit + 1);
  const shipments = rows.slice(0, limit).map((r) => ({ ...r.shipment, item: { title: itemCard(ctx, r.item).display.fullLabel, imageUrl: r.item.photos[0] ?? null } }));
  return { shipments, nextCursor: rows.length > limit ? shipments.at(-1)!.id : null };
}

async function lockShipment(tx: Tx, id: string): Promise<ShipmentRow> {
  const [row] = await tx.select().from(schema.shipments).where(eq(schema.shipments.id, id)).for('update');
  if (!row) throw new DomainError('NOT_FOUND', 'Shipment not found');
  return row;
}

/** Ops: the parcel left. Records carrier + tracking; the bottle is now shipped. */
export async function markShipmentShipped(
  ctx: CoreContext,
  actor: Actor,
  id: string,
  carrier: string,
  trackingNumber: string,
): Promise<ShipmentRow> {
  return inTransaction(ctx.db, async (tx) => {
    const row = await lockShipment(tx, id);
    if (row.status !== 'requested' && row.status !== 'shipped') {
      throw new DomainError('INVALID_STATE', `Shipment is ${row.status}`);
    }
    // Correcting the tracking of a parcel already gone is fine; dispatching for a held owner isn't.
    if (row.status === 'requested') await assertNoHold(tx, row.userId, 'ops');
    const now = ctx.now();
    const [updated] = await tx
      .update(schema.shipments)
      .set({ status: 'shipped', carrier, trackingNumber, shippedAt: row.shippedAt ?? now })
      .where(eq(schema.shipments.id, id))
      .returning();
    await tx.update(schema.items).set({ status: 'shipped', updatedAt: now }).where(eq(schema.items.id, row.itemId));
    await tx.update(schema.pulls).set({ status: 'shipped' }).where(eq(schema.pulls.id, row.pullId));
    await writeAudit(tx, { actor, action: 'shipment.shipped', entityType: 'shipment', entityId: id, before: { status: row.status }, after: { carrier, trackingNumber } });
    return updated!;
  });
}

/** Ops: carrier says delivered. */
export async function markShipmentDelivered(ctx: CoreContext, actor: Actor, id: string): Promise<ShipmentRow> {
  return inTransaction(ctx.db, async (tx) => {
    const row = await lockShipment(tx, id);
    if (row.status === 'delivered') return row;
    if (row.status !== 'shipped') throw new DomainError('INVALID_STATE', `Shipment is ${row.status}`);
    const [updated] = await tx
      .update(schema.shipments)
      .set({ status: 'delivered', deliveredAt: ctx.now() })
      .where(eq(schema.shipments.id, id))
      .returning();
    await writeAudit(tx, { actor, action: 'shipment.delivered', entityType: 'shipment', entityId: id });
    return updated!;
  });
}

/**
 * Ops: cancel a shipment that hasn't left. The fee is refunded and the bottle goes
 * back into the user's collection. If the account was deleted meanwhile, nobody can use either:
 * the fee stays platform revenue (forfeited with the rest) and the bottle goes back to inventory,
 * closed like a forfeited pull (sold for 0).
 */
export async function cancelShipment(ctx: CoreContext, actor: Actor, id: string, reason: string): Promise<ShipmentRow> {
  return inTransaction(ctx.db, async (tx) => {
    const [peek] = await tx.select({ userId: schema.shipments.userId }).from(schema.shipments).where(eq(schema.shipments.id, id));
    if (!peek) throw new DomainError('NOT_FOUND', 'Shipment not found');
    await lockUserCash(tx, peek.userId);
    const row = await lockShipment(tx, id);
    if (row.status === 'canceled') return row;
    if (row.status !== 'requested') throw new DomainError('INVALID_STATE', `Shipment is ${row.status}; it can't be canceled`);
    const now = ctx.now();
    const [owner] = await tx.select({ deletedAt: schema.users.deletedAt }).from(schema.users).where(eq(schema.users.id, row.userId));
    const forfeited = Boolean(owner?.deletedAt);
    if (row.feeCents > 0n && !forfeited) await postShippingFeeRefunded(tx, { shipmentId: row.id, userId: row.userId, amount: row.feeCents });
    const [updated] = await tx
      .update(schema.shipments)
      .set({ status: 'canceled', canceledAt: now })
      .where(eq(schema.shipments.id, id))
      .returning();
    if (forfeited) {
      const [pull] = await tx.select({ decidedAt: schema.pulls.decidedAt }).from(schema.pulls).where(eq(schema.pulls.id, row.pullId));
      await tx
        .update(schema.items)
        .set({ status: 'available', ownerUserId: null, costBasisCents: 0n, updatedAt: now })
        .where(eq(schema.items.id, row.itemId));
      await tx
        .update(schema.pulls)
        .set({ status: 'sold', soldForCents: 0n, soldAt: now, decidedAt: pull?.decidedAt ?? now })
        .where(eq(schema.pulls.id, row.pullId));
    } else {
      await tx.update(schema.items).set({ status: 'owned', updatedAt: now }).where(eq(schema.items.id, row.itemId));
      await tx.update(schema.pulls).set({ status: 'vaulted' }).where(eq(schema.pulls.id, row.pullId));
    }
    await writeAudit(tx, { actor, action: 'shipment.canceled', entityType: 'shipment', entityId: id, reason, after: { forfeited } });
    return updated!;
  });
}

// ---------------------------------------------------------------------------
// A parcel lost, damaged or wrong after it left. A person decides: credit it, or send another.
// ---------------------------------------------------------------------------

export const PARCEL_PROBLEMS = ['lost', 'damaged', 'wrong'] as const;
export type ParcelProblem = (typeof PARCEL_PROBLEMS)[number];

const REPLACED = 'shipment.replaced';

/** The parcel an operator is asked to check, as it is under the locks. */
export interface ParcelShown {
  shipment: ShipmentRow;
  title: string;
  email: string;
  /** The account is closed: `email` reaches nobody. */
  closed: boolean;
  /** Names this parcel, its player, the problem and what would be paid: the real run needs it from the dry run. */
  code: string;
}

/**
 * A parcel that left and hasn't been made right yet, locked (cash -> shipment -> pull -> user) so two
 * operators, or a credit and a replacement, take turns: the second finds what the first did. With
 * the user's row locked, a hold or a block being placed now is seen here or waits for this.
 */
async function lockUnsettledParcel(tx: Tx, id: string, problem: ParcelProblem) {
  const [peek] = await tx.select({ userId: schema.shipments.userId }).from(schema.shipments).where(eq(schema.shipments.id, id));
  if (!peek) throw new DomainError('NOT_FOUND', 'Shipment not found');
  await lockUserCash(tx, peek.userId);
  const shipment = await lockShipment(tx, id);
  if (shipment.status !== 'shipped' && shipment.status !== 'delivered') {
    throw new DomainError('INVALID_STATE', `Shipment is ${shipment.status}: this is only for a parcel that has left${shipment.status === 'requested' ? ' (ship:cancel refunds one that hasn\'t)' : ''}`);
  }
  const [pull] = await tx.select().from(schema.pulls).where(eq(schema.pulls.id, shipment.pullId)).for('update');
  if (!pull || pull.status !== 'shipped') throw new DomainError('INVALID_STATE', `The pull is ${pull?.status ?? 'missing'}, not shipped`);
  const paid = await tx
    .select({ kind: schema.ledgerTransactions.kind, at: schema.ledgerTransactions.createdAt })
    .from(schema.ledgerTransactions)
    .where(inArray(schema.ledgerTransactions.idempotencyKey, [pullPaidKey(pull.id), shippingFeeRefundKey(id)]));
  if (paid[0]) throw new DomainError('INVALID_STATE', `Already paid back on ${paid[0].at.toISOString().slice(0, 10)} (${paid.map((p) => p.kind).join(', ')})`);
  const [replaced] = await tx
    .select({ at: schema.auditLog.createdAt })
    .from(schema.auditLog)
    .where(and(eq(schema.auditLog.entityType, 'shipment'), eq(schema.auditLog.entityId, id), eq(schema.auditLog.action, REPLACED)))
    .limit(1);
  if (replaced) throw new DomainError('INVALID_STATE', `Already replaced on ${replaced.at.toISOString().slice(0, 10)}`);
  const [owner] = await tx.select().from(schema.users).where(eq(schema.users.id, shipment.userId)).for('no key update');
  // A payment under review may already be giving this money back, and nothing is sent to a held player.
  await assertNoHold(tx, shipment.userId, 'ops');
  const [item] = await tx.select({ title: schema.items.title }).from(schema.items).where(eq(schema.items.id, shipment.itemId));
  const code = confirmationCode('parcel', problem, shipment, pull.id, pull.fmvAtRevealCents, item!.title, owner!.email);
  const shown: ParcelShown = { shipment, title: item!.title, email: owner!.email, closed: owner!.deletedAt !== null, code };
  return { shipment, pull, shown };
}

export interface ParcelCredit extends ParcelShown {
  shipmentId: string;
  userId: string;
  itemId: string;
  /** The item's value at the pull, as a buyout pays (buyOutPull): cash, not added funds to play first. */
  valueCents: Cents;
  feeCents: Cents;
  totalCents: Cents;
}

/**
 * Ops (ship:credit): pay the player the item's value at the pull and the shipping fee, once ever.
 * `code` is the dry run's (`ParcelShown`); without it, or once anything it showed changed, it's refused. The pull stays shipped.
 */
export async function creditParcel(
  ctx: CoreContext,
  actor: Actor,
  id: string,
  problem: ParcelProblem,
  reason: string,
  opts: { code?: string; dryRun?: boolean } = {},
): Promise<ParcelCredit> {
  return inTransactionOrDryRun(ctx.db, opts.dryRun === true, async (tx) => {
    const { shipment, pull, shown } = await lockUnsettledParcel(tx, id, problem);
    if (shown.closed) throw new DomainError('INVALID_STATE', 'The account is closed: there is no balance to credit');
    await assertNotDemoAccount(tx, shipment.userId);
    const value = pull.fmvAtRevealCents;
    if (value <= 0n) throw new DomainError('INVALID_STATE', 'This item has no value on record');
    const total = value + shipment.feeCents;
    if (!opts.dryRun) assertConfirmed(opts.code, shown.code, 'parcel');
    const posted = [await postParcelCredit(tx, { shipmentId: id, pullId: pull.id, itemId: pull.itemId, userId: shipment.userId, amount: value })];
    if (shipment.feeCents > 0n) posted.push(await postShippingFeeRefunded(tx, { shipmentId: id, userId: shipment.userId, amount: shipment.feeCents }));
    if (posted.some((p) => p.replayed)) throw new DomainError('INVALID_STATE', 'Already paid back');
    await writeAudit(tx, {
      actor,
      action: 'shipment.credited',
      entityType: 'shipment',
      entityId: id,
      reason,
      after: { problem, pullId: pull.id, valueCents: value, feeCents: shipment.feeCents },
    });
    return { ...shown, shipmentId: id, userId: shipment.userId, itemId: pull.itemId, valueCents: value, feeCents: shipment.feeCents, totalCents: total };
  });
}

/** Ops (ship:replaced): another one was sent instead. No money moves; from then on the parcel can't be credited. */
export async function recordParcelReplaced(ctx: CoreContext, actor: Actor, id: string, problem: ParcelProblem, reason: string, opts: { code?: string; dryRun?: boolean } = {}): Promise<ParcelShown> {
  return inTransactionOrDryRun(ctx.db, opts.dryRun === true, async (tx) => {
    const { shipment, shown } = await lockUnsettledParcel(tx, id, problem);
    if (!opts.dryRun) assertConfirmed(opts.code, shown.code, 'parcel');
    await writeAudit(tx, { actor, action: REPLACED, entityType: 'shipment', entityId: id, reason, after: { problem, pullId: shipment.pullId } });
    return shown;
  });
}
