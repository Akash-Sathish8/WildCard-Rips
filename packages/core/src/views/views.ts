/**
 * Read models in the exact JSON shape of docs/api-contract.md.
 * Money leaves this module as integer-cent strings.
 */
import { and, desc, eq, getTableColumns, inArray, sql } from 'drizzle-orm';
import { schema, type DbOrTx } from '@rip/db';
import { isDemoAccount } from '../accounts/demo';
import { buybackOfferAt } from '../buyback/policy';
import { categoryManifest, itemDisplay } from '../categories/manifest';
import type { BuybackPolicy, CategoryManifest, ItemDisplay, ItemPresentation } from '../categories/plugin';
import { enabledCategoriesFor } from '../compliance/regions';
import type { CoreContext } from '../context';
import { DomainError } from '../errors';
import { offerVersionOf, oddsVersionOf, type PoolSnapshotEntry, type PullProofScope, type PullProvenanceProof } from '../fairness/fairness';
import { getActiveSeed, type PublicSeedState } from '../fairness/seeds';
import { getUserCashBalance, getUserCashHistory } from '../ledger/ledger';
import type { Cents } from '../money';
import { chanceAtLeastPpm, expectedValue, oddsFor, type EvEntry } from '../packs/ev';
import { CHASE_GROUPS, levelChaseOdds, type ChaseGroup } from '../packs/chase';
import { chaseOddsHold, packChaseGroups, type PoolRow } from '../packs/pool';
import { poolAt, VOLATILITIES, VOLATILITY_LABEL, type Volatility } from '../packs/volatility';

export type Rarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary';
export const RARITIES: readonly Rarity[] = ['common', 'uncommon', 'rare', 'epic', 'legendary'];

/** < 0.5x common, < 1x uncommon, < 2x rare, < 5x epic, >= 5x legendary (of the pack price). */
export function rarityFor(fmv: Cents, price: Cents): Rarity {
  if (fmv * 2n < price) return 'common';
  if (fmv < price) return 'uncommon';
  if (fmv < price * 2n) return 'rare';
  if (fmv < price * 5n) return 'epic';
  return 'legendary';
}

export interface ItemCardDto {
  id: string;
  categoryId: string;
  title: string;
  subtitle: string;
  badges: string[];
  facts: { label: string; value: string }[];
  /** How to lay the card out and draw the item, the same shape for every category. */
  display: ItemDisplay;
  imageUrl: string | null;
  /** Credit for imageUrl (license attribution, or a placeholder notice). */
  imageCredit: string | null;
  fmvCents: string;
}

/** An item in a pack's Top pulls: its card and its chance at the pack's own odds (Classic). */
export interface TopItemDto extends ItemCardDto {
  /** The N of "1 in N", rounded to the nearest whole number; every unit of the product counts. Null when it can't be drawn. */
  oneIn: number | null;
}

export interface BuybackOfferDto {
  available: boolean;
  offerCents: string;
  bps: number;
  nextChangeAt: string | null;
  nextBps: number | null;
}

export interface FairnessStateDto {
  serverSeedHash: string;
  clientSeed: string;
  nextNonce: number;
}

export interface FairnessProofDto {
  serverSeedHash: string;
  clientSeed: string;
  nonce: number;
  hmacHex: string;
  roll: string;
  totalWeight: string;
  selectedIndex: number;
  serverSeed: string | null;
  poolSize: number;
  /**
   * The pool the pull was drawn from (canonical order). Present on a single pull (`GET /pulls/:id`,
   * purchase/sell/ship responses) and on lists asked with `include=pool`; left out of lists by default,
   * where it would be ~25 KB per pull.
   */
  poolSnapshot?: { itemId: string; weight: number }[];
  /** The pool unit the draw picked. The buyer receives a new unit of the same product (`awardedItemId`). */
  selectedItemId: string;
  /** The unit the buyer received: the pull's own item. */
  awardedItemId: string;
  /**
   * `award-and-odds` when the pull recorded `provenance`; `draw` for pulls made before that, whose
   * proof shows the draw was fair and which pool unit it picked, and nothing more.
   */
  scope: PullProofScope;
  /** What the pull recorded about the source unit, the awarded unit and the odds shown. Null on older pulls. */
  provenance: PullProvenanceProof | null;
}

export type PullStatus = (typeof schema.pullStatus.enumValues)[number];

export interface PullViewDto {
  id: string;
  packId: string;
  packName: string;
  status: PullStatus;
  priceCents: string;
  fmvAtRevealCents: string;
  rarity: Rarity;
  item: ItemCardDto;
  buyback: BuybackOfferDto;
  fairness: FairnessProofDto;
  createdAt: string;
  soldForCents: string | null;
  /** The odds the pull was drawn with ('steady' | 'classic' | 'wild'); fairness.poolSnapshot holds those weights. */
  volatility: Volatility;
}

export interface PackSummaryDto {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  categoryId: string;
  tier: string;
  /** The Packs-screen tab: a shelf id from the category's manifest, or '' for a one-shelf category. */
  shelf: string;
  /** That shelf's label ("Perfumes"), or the category's name for a one-shelf category ("Watches"). */
  shelfLabel: string;
  /** Pack box colours, from the shelf: 'standard' unless the manifest says otherwise ('rose'). */
  palette: string;
  /**
   * @deprecated Use `shelf`. Kept for app builds from before categories had shelves: 'her' when
   * shelf is 'her', else 'him' (those builds fail to decode any other value).
   */
  audience: 'him' | 'her';
  priceCents: string;
  imageUrl: string | null;
  status: 'active' | 'paused';
  evCents: string;
  evRatioBps: number;
  poolSize: number;
  chanceAtLeastPricePpm: number;
  topItems: TopItemDto[];
  /** Steady / Classic / Wild, always all three; `available` false until a level is solved. The top-level EV fields are Classic's. */
  volatilities: VolatilityDto[];
}

export interface VolatilityDto {
  id: Volatility;
  label: string;
  available: boolean;
  evRatioBps: number;
  chanceAtLeastPricePpm: number;
  /** sha256 of this level's `itemId:weight` lines (oddsVersionOf); null when not offered. Send it back with a purchase. */
  oddsVersion: string | null;
  /** sha256 of the price and this level's `itemId:weight:value` lines (offerVersionOf): what the player is shown; null when not offered. Send it back with a purchase. */
  offerVersion: string | null;
  /** The pack's fixed published chances at this level, one per chase group ("Any new console: 1 in 500"), each split equally between its items; empty when it has none. */
  chaseGroups: ChaseGroupDto[];
}

export interface ChaseGroupDto {
  group: ChaseGroup;
  /** "1 in N" for any item of the group. */
  oneIn: number;
  /** Items sharing it equally (each: 1 in oneIn * items). */
  items: number;
}

export interface OddsRowDto {
  item: ItemCardDto;
  rarity: Rarity;
  weight: number;
  probabilityPpm: number;
  /** This item's chance at each level (null where the level isn't offered). */
  probabilityPpmBy: Record<Volatility, number | null>;
  /** The chase group whose fixed odds (VolatilityDto.chaseGroups) it shares equally; null: an everyday item. */
  chaseGroup: ChaseGroup | null;
}

export interface RarityOddsDto {
  rarity: Rarity;
  /** Floored to whole parts per million, so 0 covers both "none" and "under 1 in a million". */
  probabilityPpm: number;
  /** The tier can be drawn, but its chance is under 1 in a million (`probabilityPpm` is 0). */
  belowOnePpm: boolean;
}

export interface PackDetailDto extends PackSummaryDto {
  totalWeight: string;
  evBand: { targetBps: number; lowBps: number; highBps: number };
  /** Every unit, dearest first; with `oddsPartial`, only the ones a page opens on. */
  odds: OddsRowDto[];
  /** `odds` is cut short (GET /packs/:id?odds=first): the rest come without the parameter. */
  oddsPartial?: true;
  /** Products in the whole pool: units of one product at one value count once. */
  products: number;
  /** The cheapest and dearest item of each tier in the whole pool, for the tiers it holds. */
  tierValues: Array<{ rarity: Rarity; lowCents: string; highCents: string }>;
  rarityOdds: RarityOddsDto[];
  /** Tier odds at each level (null where the level isn't offered). `rarityOdds` is Classic. */
  rarityOddsBy: Record<Volatility, RarityOddsDto[] | null>;
  fairness: FairnessStateDto | null;
}

type ItemRow = typeof schema.items.$inferSelect;
type PackRow = typeof schema.packs.$inferSelect;

export function fairnessStateDto(s: PublicSeedState): FairnessStateDto {
  return { serverSeedHash: s.serverSeedHash, clientSeed: s.clientSeed, nextNonce: s.nextNonce };
}

/** Build an item card through the category's presentItem hook. Never throws on bad attributes. */
export function itemCard(
  ctx: CoreContext,
  item: Pick<ItemRow, 'id' | 'categoryId' | 'title' | 'attributes' | 'photos' | 'photoCredit'> & { fmvCents: Cents | null },
  fallbackFmv: Cents = 0n,
): ItemCardDto {
  let presentation: ItemPresentation = { subtitle: '', badges: [], facts: [] };
  let art: ItemDisplay['art']['kind'] = 'object';
  if (ctx.registry.has(item.categoryId)) {
    const plugin = ctx.registry.get(item.categoryId);
    art = categoryManifest(plugin).art;
    const parsed = plugin.itemSchema.safeParse(item.attributes);
    if (parsed.success && plugin.presentItem) presentation = plugin.presentItem(parsed.data);
  }
  return {
    id: item.id,
    categoryId: item.categoryId,
    title: item.title,
    subtitle: presentation.subtitle,
    badges: presentation.badges,
    facts: presentation.facts,
    display: itemDisplay(item.title, presentation, art),
    imageUrl: item.photos[0] ?? null,
    imageCredit: item.photos[0] ? item.photoCredit : null,
    fmvCents: (item.fmvCents ?? fallbackFmv).toString(),
  };
}

// ---------------------------------------------------------------------------
// Packs
// ---------------------------------------------------------------------------

/**
 * Which product a card is, whatever its stock unit or price. The web builds the same string
 * (features/packs/pool.ts `productKey`), and want lists are kept by it: change one, change both.
 */
export function productKeyOf(card: Pick<ItemCardDto, 'categoryId' | 'title' | 'subtitle' | 'badges'>): string {
  return JSON.stringify([card.categoryId, card.title, card.subtitle, card.badges]);
}

/** A top item with its chance: all units of the same product at the same value, as the odds list groups them. */
function topItem(ctx: CoreContext, row: PoolRow, pool: readonly PoolRow[]): TopItemDto {
  const card = poolRowCard(ctx, row);
  const key = productKeyOf(card);
  let weight = 0n;
  let total = 0n;
  for (const p of pool) {
    total += BigInt(p.weight);
    if (p.title === row.title && p.fmvCents === row.fmvCents && (p === row || productKeyOf(poolRowCard(ctx, p)) === key)) weight += BigInt(p.weight);
  }
  return { ...card, oneIn: weight > 0n ? Number((2n * total + weight) / (2n * weight)) : null };
}

function poolRowCard(ctx: CoreContext, p: PoolRow): ItemCardDto {
  return itemCard(ctx, { id: p.itemId, categoryId: p.categoryId, title: p.title, attributes: p.attributes, photos: p.photos, photoCredit: p.photoCredit, fmvCents: p.fmvCents });
}

function shelfOf(ctx: CoreContext, pack: Pick<PackRow, 'categoryId' | 'shelf'>): Pick<PackSummaryDto, 'shelf' | 'shelfLabel' | 'palette'> {
  const manifest = ctx.registry.has(pack.categoryId) ? categoryManifest(ctx.registry.get(pack.categoryId)) : null;
  const shelf = manifest?.shelves.find((s) => s.id === pack.shelf);
  return { shelf: pack.shelf, shelfLabel: shelf?.label ?? manifest?.displayName ?? '', palette: shelf?.palette ?? 'standard' };
}

function chaseGroupsAt(pack: PackRow, pool: readonly PoolRow[], level: Volatility): ChaseGroupDto[] {
  const odds = levelChaseOdds(packChaseGroups(pack), level);
  return CHASE_GROUPS.flatMap((group) => {
    const oneIn = odds?.[group];
    const items = pool.filter((p) => p.chaseGroup === group).length;
    return oneIn && items > 0 ? [{ group, oneIn, items }] : [];
  });
}

/** A level's pool as shown: null when not offered, or when its weights don't give the chase odds it publishes (it can't be bought either). */
function shownPoolAt(pack: PackRow, pool: PoolRow[], level: Volatility): PoolRow[] | null {
  return chaseOddsHold(pack, pool, level) ? poolAt(pool, level) : null;
}

function volatilityDto(pack: PackRow, pool: PoolRow[], level: Volatility): VolatilityDto {
  const odds = shownPoolAt(pack, pool, level);
  const entries: EvEntry[] = (odds ?? []).map((p) => ({ itemId: p.itemId, weight: p.weight, fmvCents: p.fmvCents }));
  const ev = odds ? expectedValue(entries) : null;
  return {
    id: level,
    label: VOLATILITY_LABEL[level],
    available: ev !== null,
    evRatioBps: ev ? Number((ev.weightedSum * 10_000n) / (ev.totalWeight * pack.priceCents)) : 0,
    chanceAtLeastPricePpm: ev ? chanceAtLeastPpm(entries, pack.priceCents) : 0,
    oddsVersion: ev ? oddsVersionOf(entries) : null,
    offerVersion: ev ? offerVersionOf(pack.priceCents, entries) : null,
    chaseGroups: ev ? chaseGroupsAt(pack, pool, level) : [],
  };
}

function rarityOddsOf(pack: PackRow, pool: readonly PoolRow[]): RarityOddsDto[] {
  const byRarity = new Map<Rarity, bigint>(RARITIES.map((r) => [r, 0n]));
  let total = 0n;
  for (const p of pool) {
    const r = rarityFor(p.fmvCents ?? 0n, pack.priceCents);
    byRarity.set(r, byRarity.get(r)! + BigInt(p.weight));
    total += BigInt(p.weight);
  }
  return RARITIES.map((rarity) => {
    const weight = byRarity.get(rarity)!;
    const probabilityPpm = total === 0n ? 0 : Number((weight * 1_000_000n) / total);
    return { rarity, probabilityPpm, belowOnePpm: weight > 0n && probabilityPpm === 0 };
  });
}

/**
 * The pack's showcase ("Top pulls" and the bottle on the box): its most valuable items, one per
 * product (a pool holds several copies of a bottle), led by the items only this shelf has, so
 * Colognes and Perfumes don't show the same unisex bottles side by side.
 * `elsewhere` holds the titles found on the category's other shelves.
 *
 * However rare: the chase items are what a pack is sold on (Akash, 2026-12-28, in place of the
 * 13 Dec rule that left out anything rarer than 1 in 10,000). The pack page's odds list gives each one's chance.
 *
 * "One per product" is by the name a player reads (`nameOf`: brand and name, without the size or
 * concentration): two sizes of one fragrance are two titles but showed as the same name twice
 * (12/12 user test: "Acqua Di Gio Profondo" listed twice under Deuce). The most valuable one stays.
 */
export function showcase(
  pool: PoolRow[],
  elsewhere: ReadonlySet<string> = new Set(),
  count = 3,
  nameOf: (row: PoolRow) => string = (row) => row.title,
): PoolRow[] {
  const byValue = [...pool].sort((a, b) => ((b.fmvCents ?? 0n) > (a.fmvCents ?? 0n) ? 1 : (b.fmvCents ?? 0n) < (a.fmvCents ?? 0n) ? -1 : 0));
  const own: PoolRow[] = [];
  const shared: PoolRow[] = [];
  const seen = new Set<string>();
  for (const row of byValue) {
    // Enough of this shelf's own: nothing further down can change the answer.
    if (own.length >= count) break;
    const name = nameOf(row);
    if (seen.has(name)) continue;
    seen.add(name);
    (elsewhere.has(row.title) ? shared : own).push(row);
  }
  return [...own, ...shared].slice(0, count);
}

/** What a player reads as "which product this is": the category's brand and name, else the title. */
function productName(ctx: CoreContext, row: PoolRow): string {
  if (!ctx.registry.has(row.categoryId)) return row.title;
  const plugin = ctx.registry.get(row.categoryId);
  const parsed = plugin.itemSchema.safeParse(row.attributes);
  const display = parsed.success && plugin.presentItem ? plugin.presentItem(parsed.data).display : undefined;
  return display?.name ? `${display.brand ?? ''}|${display.name}`.toLowerCase() : row.title;
}

function summarize(ctx: CoreContext, pack: PackRow, pool: PoolRow[], elsewhere?: ReadonlySet<string>): PackSummaryDto {
  const entries: EvEntry[] = pool.map((p) => ({ itemId: p.itemId, weight: p.weight, fmvCents: p.fmvCents }));
  const ev = expectedValue(entries);
  const evRatioBps = ev ? Number((ev.weightedSum * 10_000n) / (ev.totalWeight * pack.priceCents)) : 0;
  // Fixed-odds chase items (consoles) stay off the pack card, which has no room for their odds.
  const top = showcase(pool.filter((p) => !p.chaseGroup), elsewhere, 3, (row) => productName(ctx, row));
  return {
    id: pack.id,
    slug: pack.slug,
    name: pack.name,
    description: pack.description,
    categoryId: pack.categoryId,
    tier: pack.tier,
    ...shelfOf(ctx, pack),
    audience: pack.shelf === 'her' ? 'her' : 'him',
    priceCents: pack.priceCents.toString(),
    imageUrl: pack.imageUrl,
    // Off its published chase odds at any level: every purchase of it is refused, so it isn't on sale.
    status: pack.status === 'active' && VOLATILITIES.every((level) => chaseOddsHold(pack, pool, level)) ? 'active' : 'paused',
    evCents: (ev?.evCents ?? 0n).toString(),
    evRatioBps,
    poolSize: pool.length,
    chanceAtLeastPricePpm: chanceAtLeastPpm(entries, pack.priceCents),
    topItems: top.map((p) => topItem(ctx, p, pool)),
    volatilities: VOLATILITIES.map((level) => volatilityDto(pack, pool, level)),
  };
}

async function loadPools(db: DbOrTx, packIds: string[]): Promise<Map<string, PoolRow[]>> {
  const byPack = new Map<string, PoolRow[]>(packIds.map((id) => [id, []]));
  if (packIds.length === 0) return byPack;
  const pe = schema.poolEntries;
  const i = schema.items;
  const rows = await db
    .select({
      packId: pe.packId,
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
      fmvSource: i.oracleFmvSource,
      costBasisCents: i.costBasisCents,
      attributes: i.attributes,
      photos: i.photos,
      photoCredit: i.photoCredit,
    })
    .from(pe)
    .innerJoin(i, eq(i.id, pe.itemId))
    .where(and(inArray(pe.packId, packIds), eq(pe.status, 'active')));
  for (const { packId, ...row } of rows) byPack.get(packId)!.push(row);
  return byPack;
}

/** Manifests of the categories enabled in `region`, in registration order. A demo account may rip every one. */
export async function listCategories(ctx: CoreContext, region: string | null, userId?: string | null): Promise<CategoryManifest[]> {
  const [enabled, demo] = await Promise.all([enabledCategoriesFor(ctx, region, userId), userId ? isDemoAccount(ctx.db, userId) : false]);
  return enabled.map((p) => (demo ? { ...categoryManifest(p), rippable: true } : categoryManifest(p)));
}

/** Packs on sale (or paused) for categories enabled in `region`. */
export async function listPacks(
  ctx: CoreContext,
  opts: { categoryId?: string; region: string | null; userId?: string | null },
): Promise<PackSummaryDto[]> {
  const enabled = new Set((await enabledCategoriesFor(ctx, opts.region, opts.userId)).map((c) => c.id));
  const all = await allPackSummaries(ctx);
  return all.filter((s) => enabled.has(s.pack.categoryId) && (!opts.categoryId || s.pack.categoryId === opts.categoryId)).map((s) => s.summary);
}

type CatalogEntry = { pack: { categoryId: string }; summary: PackSummaryDto };
const catalogCache = new WeakMap<object, { expires: number; value: Promise<CatalogEntry[]> }>();

/**
 * Every active or paused pack's summary. A summary depends only on its pack and the other shelves of
 * its own category (never on the viewer), so one computation serves everyone; viewers then filter
 * whole categories. Single-flight: concurrent misses share one promise.
 */
async function allPackSummaries(ctx: CoreContext): Promise<CatalogEntry[]> {
  const ttl = ctx.catalogCacheMs ?? 0;
  if (ttl <= 0) return computePackSummaries(ctx);
  const now = Date.now();
  const hit = catalogCache.get(ctx.db);
  if (hit && hit.expires > now) return hit.value;
  const value = computePackSummaries(ctx);
  catalogCache.set(ctx.db, { expires: now + ttl, value });
  value.catch(() => catalogCache.delete(ctx.db));
  return value;
}

async function computePackSummaries(ctx: CoreContext): Promise<CatalogEntry[]> {
  const packs = await ctx.db
    .select()
    .from(schema.packs)
    .where(inArray(schema.packs.status, ['active', 'paused']))
    .orderBy(schema.packs.priceCents);
  const pools = await loadPools(ctx.db, packs.map((p) => p.id));
  // Titles per category shelf, so each pack's showcase can lead with what only its shelf has.
  const titlesByShelf = new Map<string, Set<string>>();
  for (const p of packs) {
    const key = `${p.categoryId}:${p.shelf}`;
    const set = titlesByShelf.get(key) ?? new Set<string>();
    for (const row of pools.get(p.id) ?? []) set.add(row.title);
    titlesByShelf.set(key, set);
  }
  return packs.map((p) => {
    const elsewhere = new Set<string>();
    for (const [key, titles] of titlesByShelf) {
      if (key.startsWith(`${p.categoryId}:`) && key !== `${p.categoryId}:${p.shelf}`) for (const t of titles) elsewhere.add(t);
    }
    return { pack: p, summary: summarize(ctx, p, pools.get(p.id) ?? [], elsewhere) };
  });
}

/**
 * Drop the cached shelves and this pack's cached page, so the next read builds them from the
 * database. For a purchase refused because the pack moved (price, odds, paused): the player is sent
 * back to the pack to see it as it is now, and a cached copy would show them the old one again.
 */
export function forgetCatalog(ctx: Pick<CoreContext, 'db'>, packId: string): void {
  catalogCache.delete(ctx.db);
  detailCache.get(ctx.db)?.delete(packId.toLowerCase());
}

type PackDetailBase = { categoryId: string; detail: Omit<PackDetailDto, 'fairness'>; first: Omit<PackDetailDto, 'fairness'> } | null;
const detailCache = new WeakMap<object, Map<string, { expires: number; value: Promise<PackDetailBase> }>>();

/**
 * A pack page minus the viewer's own fairness state: the same for everyone, so (like the shelves)
 * one build serves every viewer for catalogCacheMs. A pool can be 400+ products; building its cards
 * and odds on every view was the API's most expensive read. Single-flight per pack.
 */
async function packDetailBase(ctx: CoreContext, id: string): Promise<PackDetailBase> {
  // One copy per pack, however its id is spelled (Postgres reads an upper-case uuid as the same pack).
  const packId = id.toLowerCase();
  const ttl = ctx.catalogCacheMs ?? 0;
  if (ttl <= 0) return computePackDetailBase(ctx, packId);
  let byPack = detailCache.get(ctx.db);
  if (!byPack) detailCache.set(ctx.db, (byPack = new Map()));
  const now = Date.now();
  const hit = byPack.get(packId);
  if (hit && hit.expires > now) return hit.value;
  if (byPack.size > 500) for (const [k, v] of byPack) if (v.expires <= now) byPack.delete(k);
  const value = computePackDetailBase(ctx, packId);
  byPack.set(packId, { expires: now + ttl, value });
  value.catch(() => byPack.delete(packId));
  return value;
}

export async function getPackDetail(ctx: CoreContext, packId: string, userId: string | null, opts: { region?: string | null; odds?: 'first' } = {}): Promise<PackDetailDto> {
  const base = await packDetailBase(ctx, packId);
  if (!base) throw new DomainError('NOT_FOUND', 'Pack not found');
  // A hidden category's packs don't exist for this viewer, even by a direct link.
  const enabled = await enabledCategoriesFor(ctx, opts.region ?? null, userId);
  if (!enabled.some((c) => c.id === base.categoryId)) throw new DomainError('NOT_FOUND', 'Pack not found');
  return { ...(opts.odds === 'first' ? base.first : base.detail), fairness: userId ? fairnessStateDto(await getActiveSeed(ctx, userId)) : null };
}

async function computePackDetailBase(ctx: CoreContext, packId: string): Promise<PackDetailBase> {
  const [pack] = await ctx.db.select().from(schema.packs).where(eq(schema.packs.id, packId));
  if (!pack || (pack.status !== 'active' && pack.status !== 'paused')) return null;
  const pool = (await loadPools(ctx.db, [pack.id])).get(pack.id) ?? [];
  // The shelf's showcase, not one worked out again here: which bottles lead depends on the
  // category's other shelves, which only the list has loaded. Built separately, the page's top
  // bottles (and the bottle in the box) differed from the shelf's in 7 of 8 packs (12/12 user
  // test, speed-09): the box changed bottle as the page arrived.
  const listed = (await allPackSummaries(ctx)).find((s) => s.summary.id === pack.id)?.summary;
  const summary = { ...summarize(ctx, pack, pool), ...(listed ? { topItems: listed.topItems } : {}) };
  const { totalWeight, rows } = oddsFor(pool);
  const levelPools = Object.fromEntries(VOLATILITIES.map((level) => [level, shownPoolAt(pack, pool, level)])) as Record<Volatility, PoolRow[] | null>;
  const levelRows = Object.fromEntries(VOLATILITIES.map((level) => [level, levelPools[level] ? oddsFor(levelPools[level]).rows : null])) as Record<Volatility, { probabilityPpm: number }[] | null>;
  const odds: OddsRowDto[] = pool
    .map((p, idx) => ({
      item: poolRowCard(ctx, p),
      rarity: rarityFor(p.fmvCents ?? 0n, pack.priceCents),
      weight: p.weight,
      probabilityPpm: rows[idx]!.probabilityPpm,
      probabilityPpmBy: Object.fromEntries(VOLATILITIES.map((level) => [level, levelRows[level]?.[idx]?.probabilityPpm ?? null])) as Record<Volatility, number | null>,
      chaseGroup: p.chaseGroup,
      fmv: p.fmvCents ?? 0n,
    }))
    .sort((a, b) => (b.fmv > a.fmv ? 1 : b.fmv < a.fmv ? -1 : 0))
    .map(({ fmv: _fmv, ...row }) => row);
  const groups = productGroups(odds);
  const detail: Omit<PackDetailDto, 'fairness'> = {
    ...summary,
    totalWeight: totalWeight.toString(),
    evBand: { targetBps: pack.targetEvBps, lowBps: pack.evBandLowBps, highBps: pack.evBandHighBps },
    odds,
    products: groups.length,
    tierValues: tierValuesOf(odds),
    rarityOdds: rarityOddsOf(pack, pool),
    rarityOddsBy: Object.fromEntries(VOLATILITIES.map((level) => [level, levelPools[level] ? rarityOddsOf(pack, levelPools[level]) : null])) as Record<Volatility, RarityOddsDto[] | null>,
  };
  const shown = firstRows(groups);
  return { categoryId: pack.categoryId, detail, first: shown.size < odds.length ? { ...detail, odds: odds.filter((r) => shown.has(r)), oddsPartial: true } : detail };
}

/** The list's rows a page opens on: the six it shows and the twelve whose pictures it fetches ahead (web PackExplorer.tsx). */
const FIRST_LISTED = 18;
/** "What could be inside" shows eight (web pool.ts crossSection); twice that, as one without a 3D model is passed over. */
const FIRST_LIKELIEST = 16;

/** Units of one product at one value, together, in the list's order. As the web groups them (pool.ts groupOdds): change one, change both. */
function productGroups(odds: readonly OddsRowDto[]): OddsRowDto[][] {
  const by = new Map<string, OddsRowDto[]>();
  for (const row of odds) {
    const key = `${productKeyOf(row.item)}\0${row.item.fmvCents}`;
    const group = by.get(key);
    if (group) group.push(row);
    else by.set(key, [row]);
  }
  return [...by.values()];
}

/** What a pack's page needs before anyone asks for more: the top of its list, and the likeliest of each tier in turn. */
function firstRows(groups: readonly OddsRowDto[][]): Set<OddsRowDto> {
  const weight = (g: OddsRowDto[]) => g.reduce((sum, r) => sum + r.weight, 0);
  const tiers = [...RARITIES].reverse().map((rarity) => groups.filter((g) => g[0]!.rarity === rarity && weight(g) > 0).sort((a, b) => weight(b) - weight(a)));
  const likeliest: OddsRowDto[][] = [];
  for (let i = 0; likeliest.length < FIRST_LIKELIEST && tiers.some((t) => t.length > i); i++) likeliest.push(...tiers.flatMap((t) => t.slice(i, i + 1)));
  return new Set([...groups.slice(0, FIRST_LISTED), ...likeliest].flat());
}

function tierValuesOf(odds: readonly OddsRowDto[]): PackDetailDto['tierValues'] {
  const span = new Map<Rarity, { lowCents: string; highCents: string }>();
  // Dearest first.
  for (const { rarity, item } of odds) span.set(rarity, { highCents: span.get(rarity)?.highCents ?? item.fmvCents, lowCents: item.fmvCents });
  return [...span].map(([rarity, values]) => ({ rarity, ...values }));
}

// ---------------------------------------------------------------------------
// Pulls, vault, wallet
// ---------------------------------------------------------------------------

const LIVE_STATUSES: PullStatus[] = ['revealed', 'vaulted'];

async function pullViews(ctx: CoreContext, where: ReturnType<typeof and>, limit: number, includePool: boolean): Promise<PullViewDto[]> {
  const p = schema.pulls;
  const s = schema.poolSnapshots;
  const { poolSnapshot: _pool, ...pullColumns } = getTableColumns(p);
  // Newer pulls keep their pool in pool_snapshots; older ones still carry it inline.
  const poolJson = sql`coalesce(${s.entries}, ${p.poolSnapshot})`;
  const rows = await ctx.db
    .select({
      pull: pullColumns,
      pool: includePool ? sql<string>`${poolJson}` : sql<null>`null`,
      poolSize: sql<number>`jsonb_array_length(${poolJson})`,
      // The drawn entry's item, which the proof re-derives. Since draws are with replacement the
      // pull's own item is a copy of it.
      drawnItemId: sql<string>`${poolJson} -> ${p.selectedIndex} ->> 'itemId'`,
      // The odds version the pull's stored revision holds for the level drawn, read from the
      // revision row itself (not from the pull), so the proof can compare the two.
      revisionOddsVersion: sql<string | null>`${schema.packOddsRevisions.oddsVersions} ->> ${p.volatility}`,
      packName: schema.packs.name,
      item: schema.items,
      serverSeed: schema.fairnessSeeds.serverSeedRevealed,
    })
    .from(p)
    .leftJoin(s, eq(s.hash, p.poolSnapshotHash))
    .leftJoin(schema.packOddsRevisions, eq(schema.packOddsRevisions.id, p.oddsRevisionId))
    .innerJoin(schema.packs, eq(schema.packs.id, p.packId))
    .innerJoin(schema.items, eq(schema.items.id, p.itemId))
    .innerJoin(schema.fairnessSeeds, eq(schema.fairnessSeeds.id, p.seedId))
    .where(where)
    .orderBy(desc(p.createdAt), desc(p.id))
    .limit(limit);
  const now = ctx.now();
  return rows.map(({ pull, pool, poolSize, drawnItemId, revisionOddsVersion, packName, item, serverSeed }) => {
    const live = LIVE_STATUSES.includes(pull.status);
    const offer = live ? buybackOfferAt(pull.buybackPolicy as BuybackPolicy, pull.fmvAtRevealCents, pull.createdAt, now) : null;
    const snapshot = pool == null ? null : ((typeof pool === 'string' ? JSON.parse(pool) : pool) as PoolSnapshotEntry[]);
    return {
      id: pull.id,
      packId: pull.packId,
      packName,
      status: pull.status,
      priceCents: pull.priceCents.toString(),
      fmvAtRevealCents: pull.fmvAtRevealCents.toString(),
      rarity: rarityFor(pull.fmvAtRevealCents, pull.priceCents),
      item: itemCard(ctx, item, pull.fmvAtRevealCents),
      buyback: offer
        ? {
            available: true,
            offerCents: offer.cents.toString(),
            bps: offer.bps,
            nextChangeAt: offer.nextChangeAt?.toISOString() ?? null,
            nextBps: offer.nextBps,
          }
        : { available: false, offerCents: '0', bps: 0, nextChangeAt: null, nextBps: null },
      fairness: {
        serverSeedHash: pull.serverSeedHash,
        clientSeed: pull.clientSeed,
        nonce: pull.nonce,
        hmacHex: pull.hmacHex,
        roll: pull.roll,
        totalWeight: pull.totalWeight.toString(),
        selectedIndex: pull.selectedIndex,
        serverSeed: serverSeed ?? null,
        poolSize: Number(poolSize),
        ...(snapshot ? { poolSnapshot: snapshot.map((e) => ({ itemId: e.itemId, weight: e.weight })) } : {}),
        selectedItemId: drawnItemId ?? pull.itemId,
        awardedItemId: pull.itemId,
        scope: pull.proofProvenance ? 'award-and-odds' : 'draw',
        provenance: pull.proofProvenance
          ? { ...pull.proofProvenance, display: { ...pull.proofProvenance.display, revisionOddsVersion: revisionOddsVersion ?? null } }
          : null,
      },
      createdAt: pull.createdAt.toISOString(),
      soldForCents: pull.soldForCents?.toString() ?? null,
      volatility: (VOLATILITIES as readonly string[]).includes(pull.volatility) ? (pull.volatility as Volatility) : 'classic',
    };
  });
}

export async function getPullView(ctx: CoreContext, pullId: string, userId: string): Promise<PullViewDto> {
  const [view] = await pullViews(ctx, and(eq(schema.pulls.id, pullId), eq(schema.pulls.userId, userId)), 1, true);
  if (!view) throw new DomainError('NOT_FOUND', 'Pull not found');
  return view;
}

export function listPulls(ctx: CoreContext, userId: string, limit = 50, opts: { includePool?: boolean } = {}): Promise<PullViewDto[]> {
  return pullViews(ctx, and(eq(schema.pulls.userId, userId)), Math.min(Math.max(limit, 1), 100), opts.includePool ?? false);
}

export async function getVault(
  ctx: CoreContext,
  userId: string,
  opts: { includePool?: boolean; categoryIds?: readonly string[] } = {},
): Promise<{ items: PullViewDto[]; totalValueCents: string }> {
  if (opts.categoryIds?.length === 0) return { items: [], totalValueCents: '0' };
  const only = opts.categoryIds ? inArray(schema.packs.categoryId, [...opts.categoryIds]) : undefined;
  const items = await pullViews(ctx, and(eq(schema.pulls.userId, userId), inArray(schema.pulls.status, LIVE_STATUSES), only), 1000, opts.includePool ?? false);
  const total = items.reduce((s, v) => s + BigInt(v.item.fmvCents), 0n);
  return { items, totalValueCents: total.toString() };
}

/** What a wallet row says: the pack by name ("Jack pack"), and "Added funds" as the button says. */
export function walletRowTitle(kind: string, description: string | null, packName: string | undefined): string | null {
  if (kind === 'pack_purchase' && packName) return `${packName} pack`;
  if (kind === 'deposit') return 'Added funds';
  return description;
}

/** What a wallet row points at, so the apps can name it and link to it. Ids only for what exists. */
export interface WalletRowDetail {
  packName?: string;
  itemTitle?: string;
  pullId?: string;
  shipmentId?: string;
  depositId?: string;
  withdrawalId?: string;
}

const str = (v: unknown): string | undefined => (typeof v === 'string' && v.length > 0 ? v : undefined);

export async function getWallet(ctx: CoreContext, userId: string, limit = 50) {
  const [balance, page] = await Promise.all([getUserCashBalance(ctx.db, userId), listWalletTransactions(ctx, userId, { limit })]);
  return { balanceCents: balance.toString(), ...page };
}

/** One page of wallet activity, newest first. `nextCursor` is null on the last page. */
export async function listWalletTransactions(ctx: CoreContext, userId: string, { limit = 50, cursor }: { limit?: number; cursor?: string } = {}) {
  const rows = await getUserCashHistory(ctx.db, userId, limit + 1, cursor);
  const history = rows.slice(0, limit);
  const packIds = [...new Set(history.map((h) => str(h.metadata?.packId)).filter((id): id is string => !!id))];
  const itemIds = [...new Set(history.map((h) => str(h.metadata?.itemId)).filter((id): id is string => !!id))];
  const [packRows, itemRows] = await Promise.all([
    packIds.length ? ctx.db.select({ id: schema.packs.id, name: schema.packs.name }).from(schema.packs).where(inArray(schema.packs.id, packIds)) : [],
    itemIds.length ? ctx.db.select({ id: schema.items.id, title: schema.items.title }).from(schema.items).where(inArray(schema.items.id, itemIds)) : [],
  ]);
  const names = new Map(packRows.map((p) => [p.id, p.name]));
  const titles = new Map(itemRows.map((i) => [i.id, i.title]));
  // A shipping fee (and its refund) names its shipment only: find the bottle through it.
  const shipmentIds = [...new Set(history.filter((h) => !str(h.metadata?.itemId)).map((h) => str(h.metadata?.shipmentId)).filter((id): id is string => !!id))];
  const shipped = shipmentIds.length
    ? await ctx.db
        .select({ id: schema.shipments.id, pullId: schema.shipments.pullId, title: schema.items.title })
        .from(schema.shipments)
        .innerJoin(schema.items, eq(schema.items.id, schema.shipments.itemId))
        .where(inArray(schema.shipments.id, shipmentIds))
    : [];
  const byShipment = new Map(shipped.map((s) => [s.id, s]));
  return {
    nextCursor: rows.length > limit ? history.at(-1)!.transactionId : null,
    transactions: history.map((h) => {
      const m = h.metadata ?? {};
      const packName = str(m.packId) ? names.get(m.packId as string) : undefined;
      const viaShipment = str(m.shipmentId) ? byShipment.get(m.shipmentId as string) : undefined;
      const itemTitle = str(m.itemId) ? titles.get(m.itemId as string) : viaShipment?.title;
      const detail: WalletRowDetail = {};
      if (packName) detail.packName = packName;
      if (itemTitle) detail.itemTitle = itemTitle;
      if (viaShipment && !str(m.pullId)) detail.pullId = viaShipment.pullId;
      for (const k of ['pullId', 'shipmentId', 'depositId', 'withdrawalId'] as const) {
        const v = str(m[k]);
        if (v) detail[k] = v;
      }
      return {
        id: h.transactionId,
        kind: h.kind,
        description: walletRowTitle(h.kind, h.description, packName),
        amountCents: h.amount.toString(),
        createdAt: h.createdAt.toISOString(),
        detail,
      };
    }),
  };
}
