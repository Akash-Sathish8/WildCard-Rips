import { and, eq, inArray, sql } from 'drizzle-orm';
import { schema, type DbOrTx, type Tx } from '@rip/db';
import { writeAudit } from '../audit';
import { categoryManifest, defaultShelf } from '../categories/manifest';
import { inTransaction, type Actor, type Alert, type CoreContext } from '../context';
import { DomainError } from '../errors';
import { formatUsd, type Cents } from '../money';
import { checkEvBand, type EvCheck } from './ev';

export type PackRow = typeof schema.packs.$inferSelect;

export interface PoolRow {
  entryId: string;
  itemId: string;
  weight: number;
  title: string;
  categoryId: string;
  itemStatus: (typeof schema.itemStatus.enumValues)[number];
  fmvCents: Cents | null;
  fmvSource: string | null;
  costBasisCents: Cents;
  attributes: Record<string, unknown>;
  photos: string[];
  photoCredit: string | null;
}

/** Active pool entries for a pack, joined with live item data. */
export async function loadActivePool(db: DbOrTx, packId: string): Promise<PoolRow[]> {
  const pe = schema.poolEntries;
  const i = schema.items;
  return db
    .select({
      entryId: pe.id,
      itemId: pe.itemId,
      weight: pe.weight,
      title: i.title,
      categoryId: i.categoryId,
      itemStatus: i.status,
      fmvCents: i.fmvCents,
      fmvSource: sql<string | null>`CASE WHEN ${i.fmvOverrideCents} IS NOT NULL THEN 'override' ELSE ${i.oracleFmvSource} END`,
      costBasisCents: i.costBasisCents,
      attributes: i.attributes,
      photos: i.photos,
      photoCredit: i.photoCredit,
    })
    .from(pe)
    .innerJoin(i, eq(i.id, pe.itemId))
    .where(and(eq(pe.packId, packId), eq(pe.status, 'active')));
}

export async function lockPack(tx: Tx, packId: string): Promise<PackRow> {
  const [pack] = await tx.select().from(schema.packs).where(eq(schema.packs.id, packId)).for('update');
  if (!pack) throw new DomainError('NOT_FOUND', 'Pack not found', { packId });
  return pack;
}

export function describeEvFailure(check: EvCheck & { ok: false }): string {
  const ratio = check.ratioBps === null ? '' : ` (EV ratio ${(check.ratioBps / 100).toFixed(2)}%)`;
  return `ev_guard:${check.reason}${ratio}`;
}

/**
 * Pause an active pack whose pool has left its EV band. Runs inside the caller's
 * transaction (the pack row must already be locked). Returns an alert to send
 * after commit, or null if nothing changed.
 */
export async function applyEvGuard(
  tx: Tx,
  pack: PackRow,
  pool: readonly PoolRow[],
  trigger: string,
  now: Date,
): Promise<{ check: EvCheck; alert: Alert | null }> {
  const check = checkEvBand(pack, pool);
  if (check.ok || pack.status !== 'active') return { check, alert: null };
  const reason = describeEvFailure(check);
  await tx
    .update(schema.packs)
    .set({ status: 'paused', pausedReason: reason, pausedBy: 'ev_guard', pausedAt: now, updatedAt: now })
    .where(eq(schema.packs.id, pack.id));
  await writeAudit(tx, {
    actor: { type: 'system', name: 'ev_guard' },
    action: 'pack.auto_paused',
    entityType: 'pack',
    entityId: pack.id,
    before: { status: pack.status },
    after: { status: 'paused', reason, trigger, ratioBps: check.ratioBps, evCents: check.evCents },
  });
  return {
    check,
    alert: {
      severity: 'warning',
      code: 'pack_auto_paused',
      message: `Pack "${pack.name}" paused: ${reason} at price ${formatUsd(pack.priceCents)} (trigger: ${trigger})`,
      data: { packId: pack.id, reason, trigger },
    },
  };
}

/** Lock the pack, re-evaluate its EV from live prices, and pause it if out of band. */
export async function enforceEvBand(ctx: CoreContext, packId: string, trigger: string): Promise<EvCheck> {
  const { check, alert } = await inTransaction(ctx.db, async (tx) => {
    const pack = await lockPack(tx, packId);
    const pool = await loadActivePool(tx, packId);
    return applyEvGuard(tx, pack, pool, trigger, ctx.now());
  });
  if (alert) await ctx.alerts.send(alert);
  return check;
}

/** Packs whose active pool contains any of these items. */
export async function packsContainingItems(db: DbOrTx, itemIds: string[]): Promise<string[]> {
  if (itemIds.length === 0) return [];
  const rows = await db
    .selectDistinct({ packId: schema.poolEntries.packId })
    .from(schema.poolEntries)
    .where(and(inArray(schema.poolEntries.itemId, itemIds), eq(schema.poolEntries.status, 'active')));
  return rows.map((r) => r.packId);
}

// ---------------------------------------------------------------------------
// Admin pool management
// ---------------------------------------------------------------------------

export interface CreatePackInput {
  slug: string;
  name: string;
  description?: string;
  categoryId: string;
  tier: string;
  /** The Packs-screen tab (a shelf id from the category's manifest). Defaults to its first shelf. */
  shelf?: string;
  priceCents: Cents;
  targetEvBps: number;
  evBandLowBps: number;
  evBandHighBps: number;
  imageUrl?: string;
}

export async function createPack(ctx: CoreContext, actor: Actor, input: CreatePackInput): Promise<PackRow> {
  const manifest = categoryManifest(ctx.registry.get(input.categoryId));
  const shelf = input.shelf ?? defaultShelf(manifest);
  const shelves = manifest.shelves.map((s) => s.id);
  if (shelves.length === 0 ? shelf !== '' : !shelves.includes(shelf)) {
    throw new DomainError('VALIDATION', `Shelf "${shelf}" isn't one of ${manifest.displayName}'s shelves${shelves.length ? ` (${shelves.join(', ')})` : ' (it has one shelf: leave shelf out)'}`);
  }
  if (input.priceCents <= 0n) throw new DomainError('VALIDATION', 'Price must be positive');
  if (!(0 <= input.evBandLowBps && input.evBandLowBps <= input.targetEvBps && input.targetEvBps <= input.evBandHighBps)) {
    throw new DomainError('VALIDATION', 'EV band must satisfy low <= target <= high');
  }
  return inTransaction(ctx.db, async (tx) => {
    const [pack] = await tx
      .insert(schema.packs)
      .values({ ...input, shelf, description: input.description ?? null, imageUrl: input.imageUrl ?? null, status: 'draft' })
      .returning();
    await writeAudit(tx, { actor, action: 'pack.created', entityType: 'pack', entityId: pack!.id, after: pack });
    return pack!;
  });
}

function poolSummary(pool: readonly PoolRow[]) {
  return pool.map((p) => ({ itemId: p.itemId, weight: p.weight }));
}

async function mutatePool(
  ctx: CoreContext,
  actor: Actor,
  packId: string,
  action: string,
  mutate: (tx: Tx, pack: PackRow) => Promise<void>,
): Promise<EvCheck> {
  const { check, alert } = await inTransaction(ctx.db, async (tx) => {
    const pack = await lockPack(tx, packId);
    if (pack.status === 'archived') throw new DomainError('INVALID_STATE', 'Archived packs cannot be changed');
    const before = await loadActivePool(tx, packId);
    await mutate(tx, pack);
    const after = await loadActivePool(tx, packId);
    await writeAudit(tx, {
      actor,
      action,
      entityType: 'pack',
      entityId: packId,
      before: poolSummary(before),
      after: poolSummary(after),
    });
    return applyEvGuard(tx, pack, after, action, ctx.now());
  });
  if (alert) await ctx.alerts.send(alert);
  return check;
}

export function addToPool(
  ctx: CoreContext,
  actor: Actor,
  packId: string,
  entries: Array<{ itemId: string; weight: number }>,
): Promise<EvCheck> {
  return mutatePool(ctx, actor, packId, 'pool.items_added', async (tx, pack) => {
    for (const e of entries) {
      if (!Number.isSafeInteger(e.weight) || e.weight <= 0) throw new DomainError('VALIDATION', 'Weights must be positive integers');
      const [item] = await tx.select().from(schema.items).where(eq(schema.items.id, e.itemId)).for('update');
      if (!item) throw new DomainError('NOT_FOUND', 'Item not found', { itemId: e.itemId });
      if (item.categoryId !== pack.categoryId) throw new DomainError('VALIDATION', 'Item category does not match pack', { itemId: e.itemId });
      if (item.status !== 'available') throw new DomainError('INVALID_STATE', `Item is ${item.status}, not available`, { itemId: e.itemId });
      const [inPool] = await tx
        .select({ packId: schema.poolEntries.packId })
        .from(schema.poolEntries)
        .where(and(eq(schema.poolEntries.itemId, e.itemId), eq(schema.poolEntries.status, 'active')));
      if (inPool) throw new DomainError('INVALID_STATE', 'Item is already in an active pool', { itemId: e.itemId, packId: inPool.packId });
      await tx.insert(schema.poolEntries).values({ packId: pack.id, itemId: e.itemId, weight: e.weight });
    }
  });
}

export function removeFromPool(ctx: CoreContext, actor: Actor, packId: string, itemIds: string[]): Promise<EvCheck> {
  return mutatePool(ctx, actor, packId, 'pool.items_removed', async (tx) => {
    for (const itemId of itemIds) {
      const res = await tx
        .update(schema.poolEntries)
        .set({ status: 'removed', removedAt: ctx.now() })
        .where(and(eq(schema.poolEntries.packId, packId), eq(schema.poolEntries.itemId, itemId), eq(schema.poolEntries.status, 'active')))
        .returning({ id: schema.poolEntries.id });
      if (res.length === 0) throw new DomainError('NOT_FOUND', 'Item is not in this pool', { itemId });
    }
  });
}

export function setPoolWeights(
  ctx: CoreContext,
  actor: Actor,
  packId: string,
  entries: Array<{ itemId: string; weight: number }>,
): Promise<EvCheck> {
  return mutatePool(ctx, actor, packId, 'pool.weights_changed', async (tx) => {
    for (const e of entries) {
      if (!Number.isSafeInteger(e.weight) || e.weight <= 0) throw new DomainError('VALIDATION', 'Weights must be positive integers');
      const res = await tx
        .update(schema.poolEntries)
        .set({ weight: e.weight })
        .where(and(eq(schema.poolEntries.packId, packId), eq(schema.poolEntries.itemId, e.itemId), eq(schema.poolEntries.status, 'active')))
        .returning({ id: schema.poolEntries.id });
      if (res.length === 0) throw new DomainError('NOT_FOUND', 'Item is not in this pool', { itemId: e.itemId });
    }
  });
}

/** Put a pack on sale. Refuses unless the pool is non-empty, fully priced, and in its EV band. */
export async function activatePack(ctx: CoreContext, actor: Actor, packId: string): Promise<PackRow> {
  return inTransaction(ctx.db, async (tx) => {
    const pack = await lockPack(tx, packId);
    return activateLocked(tx, actor, pack, await loadActivePool(tx, packId), ctx.now());
  });
}

/** activatePack inside the caller's transaction; the pack row must already be locked. */
export async function activateLocked(tx: Tx, actor: Actor, pack: PackRow, pool: readonly PoolRow[], now: Date): Promise<PackRow> {
  if (pack.status === 'archived') throw new DomainError('INVALID_STATE', 'Archived packs cannot be activated');
  const check = checkEvBand(pack, pool);
  if (!check.ok) {
    throw new DomainError('INVALID_STATE', `Cannot activate: ${describeEvFailure(check)}`, {
      reason: check.reason,
      ratioBps: check.ratioBps,
    });
  }
  const [updated] = await tx
    .update(schema.packs)
    .set({ status: 'active', pausedReason: null, pausedBy: null, pausedAt: null, updatedAt: now })
    .where(eq(schema.packs.id, pack.id))
    .returning();
  await writeAudit(tx, {
    actor,
    action: 'pack.activated',
    entityType: 'pack',
    entityId: pack.id,
    before: { status: pack.status, pausedBy: pack.pausedBy },
    after: { status: 'active', ratioBps: check.ratioBps },
  });
  return updated!;
}

export async function pausePack(ctx: CoreContext, actor: Actor, packId: string, reason: string): Promise<PackRow> {
  if (!reason.trim()) throw new DomainError('VALIDATION', 'A reason is required');
  return inTransaction(ctx.db, async (tx) => {
    const pack = await lockPack(tx, packId);
    if (pack.status !== 'active') throw new DomainError('INVALID_STATE', `Pack is ${pack.status}`);
    const [updated] = await tx
      .update(schema.packs)
      .set({ status: 'paused', pausedReason: reason, pausedBy: 'admin', pausedAt: ctx.now(), updatedAt: ctx.now() })
      .where(eq(schema.packs.id, packId))
      .returning();
    await writeAudit(tx, { actor, action: 'pack.paused', entityType: 'pack', entityId: packId, before: { status: pack.status }, after: { status: 'paused' }, reason });
    return updated!;
  });
}
