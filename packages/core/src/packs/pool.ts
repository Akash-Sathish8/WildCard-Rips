import { createHash } from 'node:crypto';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { schema, type DbOrTx, type Tx } from '@rip/db';
import { writeAudit } from '../audit';
import { categoryManifest, defaultShelf } from '../categories/manifest';
import { alertInBackground, inTransaction, joinTransaction, type Actor, type Alert, type CoreContext } from '../context';
import { DomainError } from '../errors';
import { oddsVersionOf } from '../fairness/fairness';
import { formatUsd, type Cents } from '../money';
import { chaseOddsMatch, chaseOddsProblems, levelChaseOdds, type ChaseGroup, type ChaseGroupOdds, type ChaseOdds } from './chase';
import { MAX_EV_BPS, checkEvBand, type EvCheck } from './ev';
import { VOLATILITIES, bandFor, levelsOffered, poolAt, type ClassicShape, type Volatility } from './volatility';

export type PackRow = typeof schema.packs.$inferSelect;

export interface PoolRow {
  entryId: string;
  itemId: string;
  /** Classic odds. */
  weight: number;
  /** Steady and Wild odds; null until solved (that level isn't offered). */
  weightSteady: number | null;
  weightWild: number | null;
  /** The chase group whose fixed odds it shares (chase.ts); null: an everyday entry. */
  chaseGroup: ChaseGroup | null;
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
      weightSteady: pe.weightSteady,
      weightWild: pe.weightWild,
      chaseGroup: pe.chaseGroup,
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

/**
 * Lock a pack row. 'update' (pool changes, price, pause) excludes everyone; 'share' (a purchase,
 * which draws with replacement and leaves the pack as it is) lets buyers of one pack run side by
 * side while still waiting out any change to it.
 */
export async function lockPack(tx: Tx, packId: string, mode: 'update' | 'share' = 'update'): Promise<PackRow> {
  const [pack] = await tx.select().from(schema.packs).where(eq(schema.packs.id, packId)).for(mode);
  if (!pack) throw new DomainError('NOT_FOUND', 'Pack not found', { packId });
  return pack;
}

export function describeEvFailure(check: EvCheck & { ok: false }, level: Volatility = 'classic'): string {
  const ratio = check.ratioBps === null ? '' : ` (EV ratio ${(check.ratioBps / 100).toFixed(2)}%)`;
  return `ev_guard:${check.reason}${level === 'classic' ? '' : `:${level}`}${ratio}`;
}

/**
 * Every offered level of the pool against its own band (Classic first). The first failure is the
 * one that matters: a pack is only on sale while every level it offers is in band.
 */
export function checkLevels(pack: Pick<PackRow, 'priceCents' | 'targetEvBps' | 'evBandLowBps' | 'evBandHighBps'>, pool: readonly PoolRow[]): { level: Volatility; check: EvCheck }[] {
  const levels = pool.length === 0 ? (['classic'] as Volatility[]) : levelsOffered(pool);
  return levels.map((level) => ({ level, check: checkEvBand(bandFor(pack, level), poolAt(pool, level) ?? pool) }));
}

/**
 * Why a pack can't be sold as it stands, or null: the first offered level out of band, else the first
 * whose stored weights don't give exactly the chase chances the pack publishes. Every purchase,
 * activation and pool change goes through this, so advertised chase odds are the real ones or the
 * pack is off sale.
 */
export function firstLevelFailure(pack: Pick<PackRow, 'priceCents' | 'targetEvBps' | 'evBandLowBps' | 'evBandHighBps'> & ChaseTerms, pool: readonly PoolRow[]): { level: Volatility; check: EvCheck & { ok: false } } | null {
  const levels = checkLevels(pack, pool);
  for (const r of levels) if (!r.check.ok) return r as { level: Volatility; check: EvCheck & { ok: false } };
  for (const { level, check } of levels) {
    if (!chaseOddsHold(pack, pool, level)) return { level, check: { ok: false, reason: 'chase_odds', ratioBps: check.ratioBps, evCents: check.evCents, totalWeight: check.totalWeight } };
  }
  return null;
}

/** Whether a level's stored weights give the chase chances the pack publishes for it (true for a level not offered, or with none). */
export function chaseOddsHold(pack: ChaseTerms, pool: readonly PoolRow[], level: Volatility): boolean {
  const groups = packChaseGroups(pack);
  const odds = groups && poolAt(pool, level);
  return !odds || chaseOddsMatch(odds.map((p) => p.weight), odds.map((p) => p.chaseGroup), levelChaseOdds(groups, level));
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
  const failure = firstLevelFailure(pack, pool);
  const check = failure?.check ?? checkEvBand(pack, pool);
  if (!failure || pack.status !== 'active') {
    // After a pull the pool is the one read before the draw, and the purchase already recorded it.
    // An item can have changed since: recording again here would put the old offer back on top.
    if (trigger !== 'pull') await recordOddsRevision(tx, pack, pool, trigger, now);
    return { check, alert: null };
  }
  const reason = describeEvFailure(failure.check, failure.level);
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
  await recordOddsRevision(tx, { ...pack, status: 'paused' }, pool, 'pack.auto_paused', now);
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
  // A rip can be waiting on this (its pre-check): it never waits for the email.
  if (alert) alertInBackground(ctx.alerts, alert);
  return check;
}

// ---------------------------------------------------------------------------
// Odds revisions: the durable history of what each pack offered
// ---------------------------------------------------------------------------

export type OddsRevisionRow = typeof schema.packOddsRevisions.$inferSelect;
export type OddsRevisionEntry = OddsRevisionRow['entries'][number];
/** The pack's fixed chase odds, or null when it has none on any level. */
export function packChaseOdds(pack: Pick<PackRow, 'chaseOneInSteady' | 'chaseOneInClassic' | 'chaseOneInWild'>): ChaseOdds | null {
  const odds = { steady: pack.chaseOneInSteady ?? null, classic: pack.chaseOneInClassic ?? null, wild: pack.chaseOneInWild ?? null };
  return odds.steady === null && odds.classic === null && odds.wild === null ? null : odds;
}

/** The pack's "retro" chase group odds, or null when it has none on any level. */
export function packRetroChaseOdds(pack: Pick<PackRow, 'chaseRetroOneInSteady' | 'chaseRetroOneInClassic' | 'chaseRetroOneInWild'>): ChaseOdds | null {
  const odds = { steady: pack.chaseRetroOneInSteady ?? null, classic: pack.chaseRetroOneInClassic ?? null, wild: pack.chaseRetroOneInWild ?? null };
  return odds.steady === null && odds.classic === null && odds.wild === null ? null : odds;
}

type ChaseTerms = Pick<PackRow, 'chaseOneInSteady' | 'chaseOneInClassic' | 'chaseOneInWild' | 'chaseRetroOneInSteady' | 'chaseRetroOneInClassic' | 'chaseRetroOneInWild'>;

/** Every chase group the pack publishes, with its odds; null when none. */
export function packChaseGroups(pack: ChaseTerms): ChaseGroupOdds | null {
  const groups: ChaseGroupOdds = {};
  const fresh = packChaseOdds(pack);
  const retro = packRetroChaseOdds(pack);
  if (fresh) groups.new = fresh;
  if (retro) groups.retro = retro;
  return fresh || retro ? groups : null;
}

type OfferTerms = Pick<PackRow, 'id' | 'status' | 'priceCents' | 'targetEvBps' | 'evBandLowBps' | 'evBandHighBps' | 'classicShape' | 'wildOffered' | 'chaseOneInSteady' | 'chaseOneInClassic' | 'chaseOneInWild' | 'chaseRetroOneInSteady' | 'chaseRetroOneInClassic' | 'chaseRetroOneInWild'>;

/** JSON with object keys in sorted order, so equal content always hashes the same. */
function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const o = value as Record<string, unknown>;
    return `{${Object.keys(o).sort().map((k) => `${JSON.stringify(k)}:${stableJson(o[k])}`).join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}

/** What a revision records for the pack as it stands, and the hash that says whether it changed. Pure: no reads or writes. */
export function oddsRevisionContent(pack: Omit<OfferTerms, 'id'>, pool: readonly PoolRow[]) {
  const entries: OddsRevisionEntry[] = pool
    .map((p) => ({
      entryId: p.entryId,
      itemId: p.itemId,
      weight: p.weight,
      weightSteady: p.weightSteady,
      weightWild: p.weightWild,
      // A one-group pack's entries read as before; only the second group is named.
      ...(p.chaseGroup ? { chase: true as const } : {}),
      ...(p.chaseGroup === 'retro' ? { chaseGroup: 'retro' as const } : {}),
      fmvCents: p.fmvCents === null ? null : p.fmvCents.toString(),
      fmvSource: p.fmvSource,
      categoryId: p.categoryId,
      title: p.title,
      attributes: p.attributes ?? null,
      photos: p.photos ?? null,
      photoCredit: p.photoCredit ?? null,
    }))
    .sort((a, b) => (a.itemId < b.itemId ? -1 : a.itemId > b.itemId ? 1 : a.entryId < b.entryId ? -1 : 1));
  const terms = {
    status: pack.status,
    priceCents: pack.priceCents.toString(),
    targetEvBps: pack.targetEvBps,
    evBandLowBps: pack.evBandLowBps,
    evBandHighBps: pack.evBandHighBps,
    classicShape: pack.classicShape,
    ...(pack.wildOffered === false ? { wildOffered: false } : {}),
    // Only packs with fixed chase odds carry them, so every other pack's revisions hash as before.
    ...(packChaseOdds(pack) ? { chaseOneIn: packChaseOdds(pack) } : {}),
    ...(packRetroChaseOdds(pack) ? { chaseOneInRetro: packRetroChaseOdds(pack) } : {}),
  };
  const contentHash = createHash('sha256').update(stableJson({ ...terms, entries }), 'utf8').digest('hex');
  return { terms, entries, contentHash };
}

/**
 * Record what the pack offers from now on, if it differs from its latest revision: the pack's terms
 * and status, and every active entry with its weights and the title and value the odds table shows.
 * Call it in the transaction that made the change, with the pack row locked and `pack` and `pool` as
 * they now stand; it rolls back with the change, and a repeat that changed nothing adds nothing.
 * Reads and stores only: the pool, its order and its weights are left exactly as they are.
 */
export async function recordOddsRevision(tx: Tx, pack: OfferTerms, pool: readonly PoolRow[], cause: string, now: Date): Promise<{ id: string; revision: number; created: boolean }> {
  const { terms, entries, contentHash } = oddsRevisionContent(pack, pool);
  const oddsVersions = Object.fromEntries(
    VOLATILITIES.map((level) => {
      const odds = poolAt(entries, level);
      return [level, odds ? oddsVersionOf(odds) : null];
    }),
  ) as OddsRevisionRow['oddsVersions'];
  const t = schema.packOddsRevisions;
  // A change holds the pack lock alone, so the first pass decides. Buyers share the lock and may
  // record the same offer at once: the loser of the insert reads the winner's row and uses it.
  for (let attempt = 0; attempt < 5; attempt++) {
    const [latest] = await tx.select({ id: t.id, revision: t.revision, contentHash: t.contentHash, createdAt: t.createdAt }).from(t).where(eq(t.packId, pack.id)).orderBy(desc(t.revision)).limit(1);
    if (latest?.contentHash === contentHash) return { id: latest.id, revision: latest.revision, created: false };
    // `now` was read before this change waited for the pack lock, so a change that began earlier
    // can commit after a later one: a revision is never dated before the one it replaces.
    const createdAt = latest && latest.createdAt > now ? latest.createdAt : now;
    const [row] = await tx
      .insert(t)
      .values({ packId: pack.id, revision: (latest?.revision ?? 0) + 1, contentHash, ...terms, wildOffered: pack.wildOffered, priceCents: pack.priceCents, oddsVersions, entries, cause, createdAt })
      .onConflictDoNothing({ target: [t.packId, t.revision] })
      .returning({ id: t.id, revision: t.revision });
    if (row) return { ...row, created: true };
  }
  throw new Error(`integrity: could not record the odds revision of pack ${pack.id}`);
}

/** Every recorded revision of a pack, oldest first. */
export function listOddsRevisions(db: DbOrTx, packId: string): Promise<OddsRevisionRow[]> {
  const t = schema.packOddsRevisions;
  return db.select().from(t).where(eq(t.packId, packId)).orderBy(asc(t.revision));
}

/** The revision a pack was on at a moment (the latest recorded at or before it), or null when none had been recorded yet. */
export async function oddsRevisionAt(db: DbOrTx, packId: string, at: Date): Promise<OddsRevisionRow | null> {
  const t = schema.packOddsRevisions;
  const [row] = await db.select().from(t).where(and(eq(t.packId, packId), sql`${t.createdAt} <= ${at.toISOString()}::timestamptz`)).orderBy(desc(t.revision)).limit(1);
  return row ?? null;
}

export interface OfferedOddsRow {
  entryId: string;
  itemId: string;
  title: string;
  fmvCents: string | null;
  fmvSource: string | null;
  categoryId: string;
  attributes: unknown;
  photos: unknown;
  photoCredit: string | null;
  weight: number;
  /** Floored to whole parts per million, as the odds table shows it. */
  probabilityPpm: number;
}

/**
 * One level's odds exactly as a revision offered them, rebuilt from the stored record alone:
 * `entries` in canonical order with that level's weights (the pool a draw of it used), or null
 * when the revision did not offer the level.
 */
export function offeredOdds(revision: Pick<OddsRevisionRow, 'entries'>, level: Volatility = 'classic'): { oddsVersion: string; totalWeight: bigint; entries: OfferedOddsRow[] } | null {
  const odds = poolAt(revision.entries, level);
  if (!odds) return null;
  const totalWeight = odds.reduce((sum, e) => sum + BigInt(e.weight), 0n);
  return {
    oddsVersion: oddsVersionOf(odds),
    totalWeight,
    entries: odds.map((e) => ({
      entryId: e.entryId,
      itemId: e.itemId,
      title: e.title,
      fmvCents: e.fmvCents,
      fmvSource: e.fmvSource,
      categoryId: e.categoryId,
      attributes: e.attributes,
      photos: e.photos,
      photoCredit: e.photoCredit,
      weight: e.weight,
      probabilityPpm: Number((BigInt(e.weight) * 1_000_000n) / totalWeight),
    })),
  };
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
  classicShape?: ClassicShape;
  /** False: Wild is never offered (Wild weights stay null). Default true. */
  wildOffered?: boolean;
  /** Fixed published chase odds per level ("1 in N"); absent: none. */
  chaseOneInSteady?: number | null;
  chaseOneInClassic?: number | null;
  chaseOneInWild?: number | null;
  /** The same for the "retro" chase group. */
  chaseRetroOneInSteady?: number | null;
  chaseRetroOneInClassic?: number | null;
  chaseRetroOneInWild?: number | null;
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
  if (input.evBandHighBps >= MAX_EV_BPS) throw new DomainError('VALIDATION', 'A pack can never pay 100% or more: its band must stay under 100%');
  for (const [group, odds] of Object.entries({
    new: { steady: input.chaseOneInSteady ?? null, classic: input.chaseOneInClassic ?? null, wild: input.chaseOneInWild ?? null },
    retro: { steady: input.chaseRetroOneInSteady ?? null, classic: input.chaseRetroOneInClassic ?? null, wild: input.chaseRetroOneInWild ?? null },
  })) {
    const problems = chaseOddsProblems(odds);
    if (problems.length) throw new DomainError('VALIDATION', `${group} ${problems.join('; ')}`);
  }
  return joinTransaction(ctx.db, async (tx) => {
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
  { beforeSolve = false }: { beforeSolve?: boolean } = {},
): Promise<EvCheck> {
  const { check, alert } = await joinTransaction(ctx.db, async (tx) => {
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
    if (beforeSolve) return { check: firstLevelFailure(pack, after)?.check ?? checkEvBand(pack, after), alert: null };
    return applyEvGuard(tx, pack, after, action, ctx.now());
  });
  if (alert) await ctx.alerts.send(alert);
  return check;
}

/** Classic weight, plus Steady and Wild when solved (a pool offers a level only once every entry has it). */
export interface PoolEntryWeights {
  itemId: string;
  weight: number;
  weightSteady?: number | null;
  weightWild?: number | null;
  /** A chase entry's group (it shares that group's fixed odds); absent or null: everyday. */
  chaseGroup?: ChaseGroup | null;
}

function assertWeights(e: PoolEntryWeights): void {
  for (const w of [e.weight, e.weightSteady ?? 1, e.weightWild ?? 1]) {
    if (!Number.isSafeInteger(w) || w <= 0) throw new DomainError('VALIDATION', 'Weights must be positive integers');
  }
}

/** Items added per statement. */
const ADD_CHUNK = 1000;

/**
 * `beforeSolve`: the weights are placeholders, and the caller's own transaction solves the real ones next
 * (rebalanceWithin, which pauses a pack it can't solve and records what it offers). Nobody is ever offered
 * these, so they pause nothing and leave no odds revision.
 */
export function addToPool(ctx: CoreContext, actor: Actor, packId: string, entries: PoolEntryWeights[], opts: { beforeSolve?: boolean } = {}): Promise<EvCheck> {
  return mutatePool(ctx, actor, packId, 'pool.items_added', async (tx, pack) => {
    // A few statements for any number of items: nobody can buy from the pack while they run.
    for (let at = 0; at < entries.length; at += ADD_CHUNK) {
      const chunk = entries.slice(at, at + ADD_CHUNK);
      const ids = [...new Set(chunk.map((e) => e.itemId))];
      const items = new Map((await tx.select().from(schema.items).where(inArray(schema.items.id, ids)).orderBy(schema.items.id).for('update')).map((i) => [i.id, i]));
      const inPool = new Map(
        (await tx
          .select({ itemId: schema.poolEntries.itemId, packId: schema.poolEntries.packId })
          .from(schema.poolEntries)
          .where(and(inArray(schema.poolEntries.itemId, ids), eq(schema.poolEntries.status, 'active')))).map((r) => [r.itemId, r.packId]),
      );
      for (const e of chunk) {
        assertWeights(e);
        const item = items.get(e.itemId);
        if (!item) throw new DomainError('NOT_FOUND', 'Item not found', { itemId: e.itemId });
        if (item.categoryId !== pack.categoryId) throw new DomainError('VALIDATION', 'Item category does not match pack', { itemId: e.itemId });
        if (item.status !== 'available') throw new DomainError('INVALID_STATE', `Item is ${item.status}, not available`, { itemId: e.itemId });
        const taken = inPool.get(e.itemId);
        if (taken) throw new DomainError('INVALID_STATE', 'Item is already in an active pool', { itemId: e.itemId, packId: taken });
        inPool.set(e.itemId, pack.id); // listed twice is refused too
      }
      await tx.insert(schema.poolEntries).values(chunk.map((e) => ({ packId: pack.id, itemId: e.itemId, weight: e.weight, weightSteady: e.weightSteady ?? null, weightWild: e.weightWild ?? null, chaseGroup: e.chaseGroup ?? null })));
    }
  }, opts);
}

export function setPoolWeights(
  ctx: CoreContext,
  actor: Actor,
  packId: string,
  entries: PoolEntryWeights[],
): Promise<EvCheck> {
  return mutatePool(ctx, actor, packId, 'pool.weights_changed', async (tx) => {
    for (const e of entries) {
      assertWeights(e);
      const res = await tx
        .update(schema.poolEntries)
        .set({ weight: e.weight, ...(e.weightSteady !== undefined ? { weightSteady: e.weightSteady } : {}), ...(e.weightWild !== undefined ? { weightWild: e.weightWild } : {}) })
        .where(and(eq(schema.poolEntries.packId, packId), eq(schema.poolEntries.itemId, e.itemId), eq(schema.poolEntries.status, 'active')))
        .returning({ id: schema.poolEntries.id });
      if (res.length === 0) throw new DomainError('NOT_FOUND', 'Item is not in this pool', { itemId: e.itemId });
    }
  });
}

/** Put a pack on sale. Refuses unless the pool is non-empty, fully priced, in its EV band and at its published chase odds. */
export async function activatePack(ctx: CoreContext, actor: Actor, packId: string): Promise<PackRow> {
  return joinTransaction(ctx.db, async (tx) => {
    const pack = await lockPack(tx, packId);
    return activateLocked(tx, actor, pack, await loadActivePool(tx, packId), ctx.now());
  });
}

/** activatePack inside the caller's transaction; the pack row must already be locked. */
export async function activateLocked(tx: Tx, actor: Actor, pack: PackRow, pool: readonly PoolRow[], now: Date): Promise<PackRow> {
  if (pack.status === 'archived') throw new DomainError('INVALID_STATE', 'Archived packs cannot be activated');
  const failure = firstLevelFailure(pack, pool);
  if (failure) {
    throw new DomainError('INVALID_STATE', `Cannot activate: ${describeEvFailure(failure.check, failure.level)}`, {
      reason: failure.check.reason,
      ratioBps: failure.check.ratioBps,
      volatility: failure.level,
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
    after: { status: 'active', ratioBps: Object.fromEntries(checkLevels(pack, pool).map((l) => [l.level, l.check.ratioBps])) },
  });
  await recordOddsRevision(tx, updated!, pool, 'pack.activated', now);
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
    await recordOddsRevision(tx, updated!, await loadActivePool(tx, packId), 'pack.paused', ctx.now());
    return updated!;
  });
}

/**
 * Take every unit of these products out of every pack (or only `opts.packIds`), for good: a manual
 * removal (null reason), which the rebalance job never restores. Each pack is changed under its lock
 * and paused (its odds are stale); follow with repriceAndRebalance({ feed: null, packIds }) to
 * re-solve and resume them.
 */
export async function removeProductsFromPools(
  ctx: CoreContext,
  actor: Actor,
  productKeys: readonly string[],
  reason: string,
  opts: { packIds?: readonly string[] } = {},
): Promise<{ packIds: string[]; entries: number }> {
  if (!reason.trim()) throw new DomainError('VALIDATION', 'A reason is required');
  const keys = [...new Set(productKeys)];
  if (keys.length === 0 || opts.packIds?.length === 0) return { packIds: [], entries: 0 };
  const rows: Array<{ entryId: string; packId: string; productKey: string | null }> = [];
  for (let i = 0; i < keys.length; i += 400) {
    rows.push(
      ...(await ctx.db
        .select({ entryId: schema.poolEntries.id, packId: schema.poolEntries.packId, productKey: schema.items.productKey })
        .from(schema.poolEntries)
        .innerJoin(schema.items, eq(schema.items.id, schema.poolEntries.itemId))
        .where(
          and(
            inArray(schema.items.productKey, keys.slice(i, i + 400)),
            opts.packIds ? inArray(schema.poolEntries.packId, [...opts.packIds]) : undefined,
            sql`(${schema.poolEntries.status} = 'active' OR (${schema.poolEntries.status} = 'removed' AND ${schema.poolEntries.removedReason} IS NOT NULL))`,
          ),
        )),
    );
  }
  const byPack = new Map<string, typeof rows>();
  for (const r of rows) byPack.set(r.packId, [...(byPack.get(r.packId) ?? []), r]);
  for (const [packId, entries] of byPack) {
    await inTransaction(ctx.db, async (tx) => {
      const pack = await lockPack(tx, packId);
      const now = ctx.now();
      // Odds are stale the moment products leave: pause in the same transaction so nobody rips
      // the old odds; the re-solve (repriceAndRebalance) resumes it.
      if (pack.status === 'active') {
        await tx
          .update(schema.packs)
          .set({ status: 'paused', pausedReason: 'Products removed; re-solving the odds', pausedBy: 'rebalance', pausedAt: now, updatedAt: now })
          .where(eq(schema.packs.id, packId));
      }
      for (let i = 0; i < entries.length; i += 400) {
        await tx
          .update(schema.poolEntries)
          .set({ status: 'removed', removedAt: now, removedReason: null })
          .where(inArray(schema.poolEntries.id, entries.slice(i, i + 400).map((e) => e.entryId)));
      }
      await writeAudit(tx, {
        actor,
        action: 'pool.products_removed',
        entityType: 'pack',
        entityId: packId,
        after: { entries: entries.length, productKeys: [...new Set(entries.map((e) => e.productKey))] },
        reason,
      });
      const [after] = await tx.select().from(schema.packs).where(eq(schema.packs.id, packId));
      await recordOddsRevision(tx, after!, await loadActivePool(tx, packId), 'pool.products_removed', now);
    });
  }
  return { packIds: [...byPack.keys()], entries: rows.length };
}

/**
 * Change a pack's payout target (basis points; its band is ±500 around it, never reaching 100%). Like a price change,
 * the odds were solved for the old target, so an active pack is paused in the same transaction and
 * must be re-solved right after (repriceAndRebalance({ feed: null, packIds: [packId] })).
 */
export async function setPackEvTarget(ctx: CoreContext, actor: Actor, packId: string, targetEvBps: number, reason: string, classicShape?: ClassicShape): Promise<PackRow> {
  if (!reason.trim()) throw new DomainError('VALIDATION', 'A reason is required');
  if (!Number.isInteger(targetEvBps) || targetEvBps < 5_000 || targetEvBps > 9_900) throw new DomainError('VALIDATION', 'The payout target must be 50% to 99%');
  return inTransaction(ctx.db, async (tx) => {
    const pack = await lockPack(tx, packId);
    if (pack.status === 'archived') throw new DomainError('INVALID_STATE', 'Pack is archived');
    const shape = classicShape ?? pack.classicShape;
    if (pack.targetEvBps === targetEvBps && shape === pack.classicShape) return pack;
    const now = ctx.now();
    const pause = pack.status === 'active' ? { status: 'paused' as const, pausedReason: 'Payout target changed; re-solving the odds', pausedBy: 'rebalance', pausedAt: now } : {};
    const band = { classicShape: shape, targetEvBps, evBandLowBps: targetEvBps - 500, evBandHighBps: Math.min(targetEvBps + 500, MAX_EV_BPS - 1) };
    const [updated] = await tx
      .update(schema.packs)
      .set({ ...band, ...pause, updatedAt: now })
      .where(eq(schema.packs.id, packId))
      .returning();
    await writeAudit(tx, {
      actor,
      action: 'pack.ev_target_changed',
      entityType: 'pack',
      entityId: packId,
      before: { classicShape: pack.classicShape, targetEvBps: pack.targetEvBps, evBandLowBps: pack.evBandLowBps, evBandHighBps: pack.evBandHighBps, status: pack.status },
      after: { ...band, status: updated!.status },
      reason,
    });
    await recordOddsRevision(tx, updated!, await loadActivePool(tx, packId), 'pack.ev_target_changed', now);
    return updated!;
  });
}

/**
 * Change a pack's price. Its odds were solved for the old price, so an active pack is paused
 * (as the rebalance job pauses, which the next rebalance lifts once the odds are back in band) in
 * the same transaction: no one buys at the new price on the old odds. Re-solve right after with
 * repriceAndRebalance({ feed: null, packIds: [packId] }). An admin-paused or draft pack keeps its
 * status. Past pulls keep the price they were bought at.
 */
export async function setPackPrice(ctx: CoreContext, actor: Actor, packId: string, priceCents: Cents, reason: string): Promise<PackRow> {
  if (!reason.trim()) throw new DomainError('VALIDATION', 'A reason is required');
  if (priceCents <= 0n || priceCents % 100n !== 0n) throw new DomainError('VALIDATION', 'The price must be a whole number of dollars');
  return inTransaction(ctx.db, async (tx) => {
    const pack = await lockPack(tx, packId);
    if (pack.status === 'archived') throw new DomainError('INVALID_STATE', 'Pack is archived');
    if (pack.priceCents === priceCents) return pack;
    const now = ctx.now();
    const pause = pack.status === 'active' ? { status: 'paused' as const, pausedReason: 'Price changed; re-solving the odds', pausedBy: 'rebalance', pausedAt: now } : {};
    const [updated] = await tx
      .update(schema.packs)
      .set({ priceCents, ...pause, updatedAt: now })
      .where(eq(schema.packs.id, packId))
      .returning();
    await writeAudit(tx, {
      actor,
      action: 'pack.price_changed',
      entityType: 'pack',
      entityId: packId,
      before: { priceCents: pack.priceCents, status: pack.status },
      after: { priceCents, status: updated!.status },
      reason,
    });
    await recordOddsRevision(tx, updated!, await loadActivePool(tx, packId), 'pack.price_changed', now);
    return updated!;
  });
}
