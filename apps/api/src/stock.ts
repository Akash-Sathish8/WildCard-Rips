/**
 * Stock every installed category's catalog packs that the database doesn't have yet: intake each
 * pool's units (cost from docs/catalog-prices.csv, photos from docs/bottle-images.json), solve the
 * odds to the configured target inside its band, create the pack and put it on sale. A pack whose slug
 * already exists is skipped, so it is safe to run again after adding a category or a pack. Each pack is
 * stocked whole or not at all, by one run at a time.
 *
 * Used by the seed (`pnpm db:seed`) and, in production, by `ops catalog:stock`.
 */
import { readFileSync } from 'node:fs';
import {
  addToPool,
  bookIntake,
  createPack,
  feedPricesMoved,
  formatUsd,
  getItem,
  inTransaction,
  levelChaseOdds,
  lockPack,
  prepareIntake,
  rebalanceWithin,
  removeProductsFromPools,
  repriceAndRebalance,
  setPriceOverrides,
  solveLevel,
  withPriceLock,
  writeAudit,
  type Actor,
  type Alert,
  type CatalogPackSpec,
  type CatalogProduct,
  type ChaseGroup,
  type CoreContext,
  type PreparedIntake,
  type Volatility,
} from '@rip/core';
import { and, eq, inArray } from 'drizzle-orm';
import { DbUnavailable, schema, type DbOrTx, type Tx } from '@rip/db';
import { loadCatalogs } from './catalog';

export interface StockOptions {
  /** Where photos are served from (e.g. https://img.ripwildcard.com/bottles). Unset: no photos. */
  imageBaseUrl?: string;
  /** Drop the "Placeholder image, not licensed" credit (production). */
  hidePlaceholderCredit: boolean;
  /** Only these categories. Absent: every one that is on by default (one that is off is stocked only when named). */
  categories?: readonly string[];
  /** Only report what would be stocked. */
  dryRun?: boolean;
  /** The guarded local seed includes Joker alongside regular packs. Ops only prepares drafts. */
  joker?: 'local-preview' | 'draft-only';
  log: (line: string) => void;
}

export interface StockReport {
  created: Array<{ categoryId: string; slug: string; name: string; priceCents: bigint; units: number; evBps: number | null }>;
  skipped: number;
}

/** key -> what we pay for one unit, from docs/catalog-prices.csv. Server-side only. */
export function loadCosts(csv: string = readFileSync(new URL('../../../docs/catalog-prices.csv', import.meta.url), 'utf8')): Map<string, bigint> {
  const [header, ...lines] = csv.split(/\r?\n/).filter((l) => l.trim() !== '');
  const cols = header!.split(',');
  const keyAt = cols.indexOf('key');
  const costAt = cols.indexOf('cost_cents');
  const costs = new Map<string, bigint>();
  for (const line of lines) {
    const cells = csvCells(line);
    const cost = cells[costAt]?.trim();
    if (cells[keyAt] && cost && /^\d+$/.test(cost)) costs.set(cells[keyAt]!, BigInt(cost));
  }
  return costs;
}

/** One CSV line into cells (quoted cells may hold commas and "" for a quote). */
function csvCells(line: string): string[] {
  const cells: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { cells.push(cell); cell = ''; }
    else cell += ch;
  }
  cells.push(cell);
  return cells;
}

/**
 * Product photos by product key (docs/bottle-images.json, built by tools/images/manifest.py), served
 * from `base`. 'dev/' entries are placeholders; their credit shows in development only.
 */
export function loadPhotos(base: string | undefined, hidePlaceholderCredit: boolean): Map<string, { url: string; credit: string | null }> {
  const photos = new Map<string, { url: string; credit: string | null }>();
  if (!base) return photos;
  const root = base.replace(/\/+$/, '');
  const manifest = JSON.parse(readFileSync(new URL('../../../docs/bottle-images.json', import.meta.url), 'utf8')) as {
    images: Record<string, { path: string; credit: string }>;
  };
  for (const [key, img] of Object.entries(manifest.images)) {
    const placeholder = img.path.startsWith('dev/');
    photos.set(key, { url: `${root}/${img.path}`, credit: placeholder && hidePlaceholderCredit ? null : img.credit });
  }
  return photos;
}

type Photo = { url: string; credit: string | null };

/**
 * An item's picture. A gaming product has no shop photo: its address is that of our own render, named
 * by the product's key, which is how the apps find its 3D model (apps/web/src/art/items3d.ts).
 */
export function pictureOf(photos: Map<string, Photo>, categoryId: string, key: string, base: string | undefined): Photo | null {
  const photo = photos.get(key);
  if (photo) return photo;
  return categoryId === 'gaming' && base ? { url: `${base.replace(/\/+$/, '')}/gaming/${key}.webp`, credit: null } : null;
}

/**
 * The picture a product goes into a pack with. It names the product's 3D model (test/picture.test.ts: every one has
 * its model), so with somewhere to serve pictures from, a product without one isn't stocked: it would be a gift box.
 */
const pictureFor = (photos: Map<string, Photo>, categoryId: string, base: string | undefined) => (key: string): Photo | null => {
  const picture = pictureOf(photos, categoryId, key, base);
  if (base && !picture) throw new Error(`${key} has no picture, so players would see a gift box instead of its 3D model. Nothing was stocked with it: add its picture and model first.`);
  return picture;
};

const offByDefault = (ctx: CoreContext, categoryId: string) => ctx.registry.get(categoryId).defaultEnabled === false;

const bandOf = (spec: CatalogPackSpec) => {
  const target = spec.targetEvBps ?? 9000;
  return { priceCents: spec.priceCents, targetEvBps: target, evBandLowBps: target - 500, evBandHighBps: target + 500 };
};

/**
 * Each level's odds for a new pack; throws when it can't be sold as the catalog has it. Steady or Wild
 * out of reach is left unsolved (not offered), unless the pack publishes chase odds for that level.
 */
function solvePack(spec: CatalogPackSpec, values: readonly bigint[], chase: readonly (ChaseGroup | null)[]) {
  const band = bandOf(spec);
  const solve = (level: Volatility) => {
    const odds = levelChaseOdds(spec.chaseOneIn, level);
    const solved = solveLevel(values, chase, band, level, level === 'wild' ? 'standard' : spec.classicShape, odds);
    if (!solved.ok && level === 'classic') throw new Error(`pack ${spec.slug}: its pool can't reach ${band.targetEvBps / 100}% EV (${solved.reason})`);
    if (!solved.ok && odds && Object.values(odds).some((n) => n != null)) throw new Error(`pack ${spec.slug}: its pool can't carry the chase odds published on ${level} (${solved.reason})`);
    return solved;
  };
  return { classic: solve('classic'), steady: solve('steady'), wild: spec.offerWild === false ? null : solve('wild') };
}

/** Every unit of these products checked and priced as intake does, before anything is saved. `slot` numbers its place in the vault. */
async function prepareUnits(ctx: CoreContext, categoryId: string, products: readonly CatalogProduct[], costs: Map<string, bigint>, photo: (key: string) => Photo | null, slot: (n: number) => string) {
  const units: Array<{ product: CatalogProduct; intake: PreparedIntake }> = [];
  for (const c of products) {
    const picture = photo(c.key);
    for (let u = 0; u < c.units; u++) {
      const intake = await prepareIntake(ctx, {
        categoryId,
        title: c.title,
        attributes: c.unitAttributes(u),
        costBasisCents: costs.get(c.key) ?? c.costCents ?? (c.valueCents * 85n) / 100n,
        photos: picture ? [picture.url] : [],
        photoCredit: picture?.credit ?? null,
        productKey: c.key,
        storageLocation: slot(units.length + 1),
      });
      if (!intake.auth.ok) throw new Error(`stock item failed auth: ${c.title}: ${intake.auth.reasons.join('; ')}`);
      units.push({ product: c, intake });
    }
  }
  return units;
}

type Units = Awaited<ReturnType<typeof prepareUnits>>;

/** How often a pack is prepared before we give up because the price feed keeps changing its prices. */
const PREPARE_TRIES = 3;

/** The price feed changed these products after they were priced. */
class PricesMoved extends Error {
  constructor(slug: string, keys: readonly string[]) {
    super(`${slug}: the price feed changed ${keys.length} of its prices while it was being prepared, ${PREPARE_TRIES} times in a row (${keys.slice(0, 5).join(', ')}${keys.length > 5 ? ', …' : ''}). Nothing was saved for this pack: run it again.`);
  }
}

/** `wholePack`, prepared again (outside the transaction) when the price feed changed a price it was prepared with. */
async function wholePackOnFeedPrices<P extends { units: Units }, T>(
  ctx: CoreContext, slug: string, first: P, prepareAgain: () => Promise<P>, log: (line: string) => void,
  work: (prepared: P, within: CoreContext, tx: Tx, alerts: Alert[]) => Promise<T>,
): Promise<{ prepared: P; done: T }> {
  let prepared = first;
  for (let attempt = 1; ; attempt++) {
    const p = prepared;
    try {
      const done = await wholePack(ctx, slug, async (within, tx, alerts) => {
        const out = await work(p, within, tx, alerts);
        const moved = await feedPricesMoved(tx, p.units.map((u) => ({ productKey: u.product.key, fedCents: u.intake.quote!.fedCents })));
        if (moved.length) throw new PricesMoved(slug, moved);
        return out;
      });
      return { prepared, done };
    } catch (err) {
      if (!(err instanceof PricesMoved) || attempt >= PREPARE_TRIES) throw err;
      log(`${slug.padEnd(24)} the price feed changed its prices meanwhile: preparing it again`);
      prepared = await prepareAgain();
    }
  }
}

/**
 * One pack's stocking or restocking: all of it is saved, or none of it, and no price moves meanwhile (withPriceLock;
 * then the pack, then product_prices: the order every price command takes them in). Alerts wait until it is saved.
 * A connection that drops during the COMMIT leaves it unknown whether it was: then the error says so.
 */
async function wholePack<T>(ctx: CoreContext, slug: string, work: (within: CoreContext, tx: Tx, alerts: Alert[]) => Promise<T>): Promise<T> {
  let alerts: Alert[] = [];
  let saving = false;
  const done = await withPriceLock(ctx, () => inTransaction(ctx.db, async (tx) => {
    const kept: Alert[] = [];
    alerts = kept; // a retried transaction starts over
    saving = false;
    const out = await work({ ...ctx, alerts: { send: (a) => void kept.push(a) } }, tx, kept);
    saving = true;
    return out;
  })).catch((err: unknown) => {
    if (saving && err instanceof DbUnavailable) throw new Error(`${slug}: the database connection dropped while this pack was being saved, so it may or may not be saved. Run it again: it adds only what is missing.`, { cause: err });
    throw err;
  });
  for (const a of alerts) await ctx.alerts.send(a);
  return done;
}

export async function stockCatalogPacks(ctx: CoreContext, actor: Actor, opts: StockOptions): Promise<StockReport> {
  const costs = loadCosts();
  const photos = loadPhotos(opts.imageBaseUrl, opts.hidePlaceholderCredit);
  // Only what is stocked is read: a hidden category's catalog can't stop the others.
  const hidden = opts.categories ? [] : ctx.registry.list().filter((c) => offByDefault(ctx, c.id)).map((c) => c.id);
  for (const id of hidden) opts.log(`${id} is off by default: not stocked (name it with --category ${id})`);
  let catalogs = await loadCatalogs(ctx.registry, undefined, (id) => (opts.categories ? opts.categories.includes(id) : !hidden.includes(id)));
  const unknown = opts.categories?.filter((id) => !catalogs.some((c) => c.categoryId === id)) ?? [];
  if (unknown.length) throw new Error(`No category with a catalog is called ${unknown.join(', ')}`);
  const draftOnly = opts.joker === 'draft-only';
  if (opts.joker) {
    const { jokerCatalogs } = await import('./joker');
    const joker = jokerCatalogs(catalogs);
    catalogs = draftOnly ? joker : [...catalogs, ...joker];
    if (draftOnly && !opts.imageBaseUrl) throw Error('Joker drafts require an image origin');
    if (opts.imageBaseUrl) {
      // The API deployment does not contain the web build directory.
      const hashes: Record<string, string> = (await import('./joker-stills.json', { with: { type: 'json' } })).default;
      for (const catalog of joker) {
        for (const { key } of Object.values(catalog.pools).flat()) {
          const hash = hashes[key];
          if (!hash) throw Error('Missing Joker still for ' + key);
          const url = new URL(`/assets/stills/${key}.${hash}.webp`, opts.imageBaseUrl);
          photos.set(key, { url: url.href, credit: null });
        }
      }
    }
  }
  const existing = new Set((await ctx.db.select({ slug: schema.packs.slug }).from(schema.packs)).map((p) => p.slug));
  const report: StockReport = { created: [], skipped: 0 };
  // Every new pack's units are priced and its odds solved before any pack is booked, in a dry run too.
  const plans = [];
  for (const catalog of catalogs) {
    for (const spec of catalog.packs) {
      if (existing.has(spec.slug)) {
        report.skipped += 1;
        continue;
      }
      const pool = catalog.pools[spec.pool]!;
      const prepare = async () => {
        const units = await prepareUnits(ctx, catalog.categoryId, pool, costs, pictureFor(photos, catalog.categoryId, opts.imageBaseUrl), (n) => `VAULT-A/${spec.slug.toUpperCase()}/${String(n).padStart(3, '0')}`);
        // The normal feed rounds prices up to dollars and omits standalone vials: Joker units are pinned to the exact values its odds use.
        const values = units.map((u) => (spec.tier === 'joker' ? u.product.valueCents : u.intake.quote!.cents));
        const chase = units.map((u) => u.product.chase ?? null);
        const solved = solvePack(spec, values, chase);
        if (spec.tier === 'joker' && (!solved.steady.ok || !solved.wild?.ok)) throw Error('Missing Joker odds for ' + spec.slug);
        return { units, values, chase, solved };
      };
      plans.push({ catalog, spec, pool, prepare, first: await prepare() });
    }
  }

  for (const { catalog, spec, pool, prepare, first } of plans) {
    if (opts.dryRun) {
      const { units } = first;
      const missingPhotos = pool.filter((c) => !pictureOf(photos, catalog.categoryId, c.key, opts.imageBaseUrl)).length;
      report.created.push({ categoryId: catalog.categoryId, slug: spec.slug, name: spec.name, priceCents: spec.priceCents, units: units.length, evBps: null });
      opts.log(`${catalog.categoryId.padEnd(12)} ${spec.slug.padEnd(24)} ${formatUsd(spec.priceCents).padStart(8)}  ${String(units.length).padStart(3)} items  ${missingPhotos ? `${missingPhotos} without a photo` : 'all photos'}  (dry run)`);
      continue;
    }
    const { done } = await wholePackOnFeedPrices(ctx, spec.slug, first, prepare, opts.log, async ({ units, values, chase, solved }, within, tx) => {
      const [taken] = await tx.select({ id: schema.packs.id }).from(schema.packs).where(eq(schema.packs.slug, spec.slug));
      if (taken) return null; // another run stocked it meanwhile
      const itemIds: string[] = [];
      for (const { product: c, intake } of units) {
        // A Joker draft attempt from before packs were stocked whole can have booked inventory without its pack.
        // Reuse only its authenticated, available, unpooled template in the same slot.
        const prior = draftOnly ? await priorJokerUnit(tx, catalog.categoryId, c, intake) : null;
        if (prior) {
          itemIds.push(prior);
          continue;
        }
        const { item } = await bookIntake(within, actor, intake);
        if (spec.tier === 'joker') await setPriceOverrides(within, actor, [item.id], c.valueCents, 'Joker published unit value in exact cents');
        itemIds.push(item.id);
      }
      if (spec.tier === 'joker') {
        for (const [i, id] of itemIds.entries()) if ((await getItem(tx, id)).fmvCents !== values[i]) throw Error('Joker intake values differ from the scored pool for ' + spec.slug);
      }
      const odds = spec.chaseOneIn ?? null;
      const { classic, steady, wild } = solved;
      const pack = await createPack(within, actor, {
        slug: spec.slug,
        name: spec.name,
        description: spec.description,
        categoryId: catalog.categoryId,
        tier: spec.tier,
        shelf: spec.shelf,
        ...bandOf(spec),
        classicShape: spec.classicShape ?? 'standard',
        wildOffered: spec.offerWild !== false,
        chaseOneInSteady: odds?.new?.steady ?? null,
        chaseOneInClassic: odds?.new?.classic ?? null,
        chaseOneInWild: odds?.new?.wild ?? null,
        chaseRetroOneInSteady: odds?.retro?.steady ?? null,
        chaseRetroOneInClassic: odds?.retro?.classic ?? null,
        chaseRetroOneInWild: odds?.retro?.wild ?? null,
      });
      const added = await addToPool(
        within,
        actor,
        pack.id,
        itemIds.map((itemId, i) => ({ itemId, weight: classic.weights![i]!, weightSteady: steady.ok ? steady.weights[i]! : null, weightWild: wild?.ok ? wild.weights[i]! : null, chaseGroup: chase[i]! })),
      );
      // On the prices we hold now: a product held for review, or too old, waits outside as in the other packs.
      if (ctx.registry.get(catalog.categoryId).soldOutLeaves) {
        // Only what its stores have: off sale, as if the rebalance had paused it, until their readings say what that is. Then it opens by itself.
        await tx.update(schema.packs).set({ status: 'paused', pausedBy: 'rebalance', pausedReason: 'Waiting for its first store check', pausedAt: ctx.now() }).where(eq(schema.packs.id, pack.id));
        const { packReport } = await rebalanceWithin(tx, within, actor, pack.id);
        const waits = packReport.statusAfter !== 'active';
        return { evBps: waits ? (added.ok ? added.ratioBps : null) : packReport.ratioBpsAfter, active: waits ? units.length : packReport.poolSizeAfter, out: waits ? [] : packReport.pulled, waits };
      }
      if (!draftOnly) {
        const { packReport } = await rebalanceWithin(tx, within, actor, pack.id, true);
        if (packReport.statusAfter !== 'active') throw new Error(`${spec.slug}: its odds can't be solved (${packReport.note ?? packReport.statusAfter}). Nothing was saved for this pack.`);
        return { evBps: packReport.ratioBpsAfter, active: packReport.poolSizeAfter, out: packReport.pulled, waits: false };
      }
      return { evBps: added.ok ? added.ratioBps : null, active: units.length, out: [], waits: false };
    });
    if (!done) {
      report.skipped += 1;
      continue;
    }
    const { evBps, active, out, waits } = done;
    report.created.push({ categoryId: catalog.categoryId, slug: spec.slug, name: spec.name, priceCents: spec.priceCents, units: active, evBps });
    opts.log(`${catalog.categoryId.padEnd(12)} ${spec.name.padEnd(15)} ${formatUsd(spec.priceCents).padStart(8)}  ${String(active).padStart(3)} items  EV ${evBps !== null ? (evBps / 100).toFixed(2) : '?'}%`);
    if (waits) opts.log(`${spec.slug.padEnd(24)} off sale until a store check finds its prizes in stock (docs/stock-check.md)`);
    if (out.length) opts.log(`${spec.slug.padEnd(24)} left out until priced or reviewed: ${[...new Set(out.map((o) => `${o.productKey} (${o.reason})`))].join(', ')}`);
  }
  return report;
}

async function priorJokerUnit(tx: Tx, categoryId: string, c: CatalogProduct, { input }: PreparedIntake): Promise<string | null> {
  const i = schema.items;
  const prior = await tx.select().from(i).where(and(eq(i.storageLocation, input.storageLocation!), eq(i.status, 'available')));
  if (!prior.length) return null;
  const row = prior[0]!;
  const [entry] = await tx.select({ id: schema.poolEntries.id }).from(schema.poolEntries).where(eq(schema.poolEntries.itemId, row.id)).limit(1);
  if (prior.length !== 1 || entry || row.ownerUserId || !row.authenticatedAt || row.categoryId !== categoryId ||
      row.productKey !== c.key || row.title !== c.title || row.costBasisCents !== input.costBasisCents ||
      row.photos[0] !== input.photos?.[0] || row.fmvOverrideCents !== c.valueCents || row.fmvCents !== c.valueCents) {
    throw Error('Unexpected Joker inventory at ' + input.storageLocation);
  }
  return row.id;
}

export interface RestockReport {
  packs: Array<{ slug: string; added: number; products: string[] }>;
}

/**
 * Bring packs on sale up to the catalog: their description, and catalog products a pack doesn't have yet (in any state: a product taken out by
 * hand or by the price job is never added back here). Each new product is taken in like
 * stockCatalogPacks does, added to the pool, and the pack's odds are re-solved, all at once: a pack on sale
 * whose odds can't be solved with them is left as it was. `keys`: only these products.
 */
export async function restockCatalogPacks(ctx: CoreContext, actor: Actor, opts: StockOptions & { slugs?: readonly string[]; keys?: readonly string[] }): Promise<RestockReport> {
  const costs = loadCosts();
  const photos = loadPhotos(opts.imageBaseUrl, opts.hidePlaceholderCredit);
  // A category off by default is read only when one of its packs is named.
  const named = opts.slugs?.length ? (await ctx.db.select({ id: schema.packs.categoryId }).from(schema.packs).where(inArray(schema.packs.slug, [...opts.slugs]))).map((p) => p.id) : [];
  const catalogs = await loadCatalogs(ctx.registry, undefined, (id) => !offByDefault(ctx, id) || named.includes(id));
  for (const { id } of ctx.registry.list()) if (offByDefault(ctx, id) && !named.includes(id)) opts.log(`${id} is off by default: left alone (name its packs with --packs)`);
  const only = opts.keys && new Set(opts.keys);
  if (only) {
    const listed = new Set(catalogs.flatMap((c) => c.packs.flatMap((p) => c.pools[p.pool]!.map((i) => i.key))));
    const unknown = [...only].filter((k) => !listed.has(k));
    if (unknown.length) throw new Error(`No pack's catalog lists ${unknown.join(', ')}`);
  }
  const report: RestockReport = { packs: [] };
  const ours = new Set((await ctx.db.select({ slug: schema.packs.slug, status: schema.packs.status }).from(schema.packs)).filter((p) => p.status !== 'archived' && p.status !== 'draft').map((p) => p.slug));
  const queue = catalogs.flatMap((c) => c.packs.map((p) => p.slug)).filter((s) => ours.has(s) && (!opts.slugs?.length || opts.slugs.includes(s)));
  const saved: string[] = [];
  /** What stopped the run, with where that leaves the other packs. */
  const stopped = (err: unknown, slug: string) => {
    const left = queue.slice(queue.indexOf(slug) + 1);
    if (err instanceof Error && queue.length > 1) err.message += ` Changed before it: ${saved.join(', ') || 'none'}. Not tried: ${left.join(', ') || 'none'}.`;
    return err;
  };
  for (const catalog of catalogs) {
    for (const spec of catalog.packs) {
      if (opts.slugs?.length && !opts.slugs.includes(spec.slug)) continue;
      const [pack] = await ctx.db.select().from(schema.packs).where(eq(schema.packs.slug, spec.slug));
      if (!pack || pack.status === 'archived' || pack.status === 'draft') continue;
      const newText = pack.description !== spec.description;
      if (newText) opts.log(`${spec.slug.padEnd(24)} description: ${spec.description}${opts.dryRun ? ' (dry run)' : ''}`);
      const pool = catalog.pools[spec.pool]!;
      const had = await productsOf(ctx.db, pack.id);
      const missing = pool.filter((c) => !had.has(c.key) && (!only || only.has(c.key)));
      if (only) {
        const listed = new Set(pool.map((c) => c.key));
        const skip = (why: string, keys: string[]) => keys.length && opts.log(`${spec.slug.padEnd(24)} not added, ${why}: ${keys.join(', ')}`);
        skip("not in this pack's catalog", [...only].filter((k) => !listed.has(k)));
        skip('it has or had them already', [...only].filter((k) => listed.has(k) && had.has(k)));
      }
      if (missing.length) opts.log(`${spec.slug.padEnd(24)} +${missing.length} products${opts.dryRun ? ' (dry run)' : ''}`);
      if (!missing.length && !newText) continue;
      const prepare = async () => ({ units: await prepareUnits(ctx, catalog.categoryId, missing, costs, pictureFor(photos, catalog.categoryId, opts.imageBaseUrl), (n) => `VAULT-A/${spec.slug.toUpperCase()}/R${String(n).padStart(3, '0')}`) });
      const first = await prepare().catch((err: unknown) => {
        throw stopped(err, spec.slug);
      });
      if (opts.dryRun) {
        if (missing.length) report.packs.push({ slug: spec.slug, added: first.units.length, products: missing.map((c) => c.key) });
        continue;
      }
      const { done } = await wholePackOnFeedPrices(ctx, spec.slug, first, prepare, opts.log, async ({ units }, within, tx, alerts) => {
        // Everything slow comes before the pack is locked, so buyers wait only while the odds are solved. No
        // other run can be stocking it (wholePack), and booking units locks nothing a purchase needs.
        const have = await productsOf(tx, pack.id); // another run may have added some meanwhile
        const adding = units.filter((u) => !have.has(u.product.key));
        const entries: Array<Parameters<typeof addToPool>[3][number]> = [];
        for (const { product, intake } of adding) {
          const { item } = await bookIntake(within, actor, intake);
          entries.push({ itemId: item.id, weight: 1, weightSteady: 1, weightWild: 1, chaseGroup: product.chase ?? null });
        }
        const now = await lockPack(tx, pack.id);
        // A person can have changed the pack by hand until now.
        const has = await productsOf(tx, pack.id);
        if (now.status !== pack.status || adding.some((u) => has.has(u.product.key))) throw new Error(`${spec.slug}: it was changed by hand while it was being restocked. Nothing was saved for this pack: run it again.`);
        if (now.description !== spec.description) {
          await tx.update(schema.packs).set({ description: spec.description }).where(eq(schema.packs.id, pack.id));
          await writeAudit(tx, {
            actor,
            action: 'pack.description_changed',
            entityType: 'pack',
            entityId: pack.id,
            before: { description: now.description },
            after: { description: spec.description },
          });
        }
        if (!adding.length) return null;
        await addToPool(within, actor, pack.id, entries);
        const { packReport, packAlerts } = await rebalanceWithin(tx, within, actor, pack.id);
        if (now.status === 'active' && packReport.statusAfter !== 'active') throw new Error(`${spec.slug}: its odds can't be solved with these products (${packReport.note ?? packReport.statusAfter}). Nothing was added.`);
        // The pause while its odds were being solved was never seen by anyone.
        if (packReport.statusAfter === 'active') alerts.length = 0;
        alerts.push(...packAlerts);
        return { adding, packReport };
      }).catch((err: unknown) => {
        throw stopped(err, spec.slug);
      });
      saved.push(spec.slug);
      if (!done) continue;
      const p = done.packReport;
      report.packs.push({ slug: spec.slug, added: done.adding.length, products: [...new Set(done.adding.map((u) => u.product.key))] });
      if (p.outcome === 'skipped') {
        opts.log(`${p.slug.padEnd(24)} ${p.note ?? p.statusAfter}. ${done.adding.length} units added, with no odds yet: they are solved when it goes back on sale`);
        continue;
      }
      opts.log(`${p.slug.padEnd(24)} ${p.statusAfter}, payout ${p.ratioBpsAfter !== null ? (p.ratioBpsAfter / 100).toFixed(2) : '?'}%, ${p.poolSizeAfter} in pool`);
    }
  }
  return report;
}

/** Every product a pack has or ever had. */
async function productsOf(db: DbOrTx, packId: string): Promise<Set<string | null>> {
  const rows = await db.select({ key: schema.items.productKey }).from(schema.poolEntries).innerJoin(schema.items, eq(schema.items.id, schema.poolEntries.itemId)).where(eq(schema.poolEntries.packId, packId));
  return new Set(rows.map((r) => r.key));
}

export interface PruneReport {
  packs: Array<{ slug: string; products: string[] }>;
}

/**
 * The other half of restockCatalogPacks: take out of each catalog pack (of `categories`) the
 * products its catalog pool no longer lists, for good (removeProductsFromPools, scoped to that
 * pack), then re-solve. A product that moved from one pack to another leaves only the old one.
 * Units without a product key are left alone (and logged).
 */
export async function pruneCatalogPacks(
  ctx: CoreContext,
  actor: Actor,
  opts: { categories: readonly string[]; reason: string; dryRun?: boolean; log: (line: string) => void },
): Promise<PruneReport> {
  const report: PruneReport = { packs: [] };
  const touched: string[] = [];
  for (const catalog of await loadCatalogs(ctx.registry)) {
    if (!opts.categories.includes(catalog.categoryId)) continue;
    for (const spec of catalog.packs) {
      const [pack] = await ctx.db.select().from(schema.packs).where(eq(schema.packs.slug, spec.slug));
      if (!pack || pack.status === 'archived') continue;
      const listed = new Set(catalog.pools[spec.pool]!.map((c) => c.key));
      const rows = await ctx.db
        .select({ key: schema.items.productKey })
        .from(schema.poolEntries)
        .innerJoin(schema.items, eq(schema.items.id, schema.poolEntries.itemId))
        .where(and(eq(schema.poolEntries.packId, pack.id), eq(schema.poolEntries.status, 'active')));
      const unkeyed = rows.filter((r) => !r.key).length;
      if (unkeyed) opts.log(`${spec.slug.padEnd(24)} ${unkeyed} unit(s) without a product key, left in (run catalog:link)`);
      const extra = [...new Set(rows.map((r) => r.key).filter((k): k is string => !!k && !listed.has(k)))].sort();
      if (extra.length === 0) continue;
      report.packs.push({ slug: spec.slug, products: extra });
      opts.log(`${spec.slug.padEnd(24)} -${extra.length} products${opts.dryRun ? ' (dry run)' : ''}: ${extra.join(', ')}`);
      if (opts.dryRun) continue;
      await removeProductsFromPools(ctx, actor, extra, opts.reason, { packIds: [pack.id] });
      touched.push(pack.id);
    }
  }
  if (touched.length) {
    const r = await repriceAndRebalance(ctx, actor, { feed: null, packIds: touched });
    for (const p of r.packs) opts.log(`${p.slug.padEnd(24)} ${p.statusAfter}, payout ${p.ratioBpsAfter !== null ? (p.ratioBpsAfter / 100).toFixed(2) : '?'}%, ${p.poolSizeAfter} in pool`);
  }
  return report;
}

/** May the seed say everything is in stock where only a store check should? Only where this is plainly development or a test: not set means no. */
export const seedMayAssumeStock = (nodeEnv: string | undefined) => nodeEnv === 'development' || nodeEnv === 'test';
