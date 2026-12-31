/**
 * Stock every installed category's catalog packs that the database doesn't have yet: intake each
 * pool's units (cost from docs/catalog-prices.csv, photos from docs/bottle-images.json), solve the
 * odds to the configured target inside its band, create the pack and put it on sale. A pack whose slug
 * already exists is skipped, so it is safe to run again after adding a category or a pack.
 *
 * Used by the seed (`pnpm db:seed`) and, in production, by `ops catalog:stock`. Run one at a time:
 * two runs at once could both bring in the same pack's items (the second then stops at the slug).
 */
import { readFileSync } from 'node:fs';
import {
  activatePack,
  addToPool,
  repriceAndRebalance,
  createPack,
  formatUsd,
  getItem,
  intakeItem,
  removeProductsFromPools,
  setPriceOverrides,
  levelChaseOdds,
  solveLevel,
  writeAudit,
  type Actor,
  type ChaseGroup,
  type CoreContext,
} from '@rip/core';
import { and, eq } from 'drizzle-orm';
import { schema } from '@rip/db';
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

const offByDefault = (ctx: CoreContext, categoryId: string) => ctx.registry.get(categoryId).defaultEnabled === false;

export async function stockCatalogPacks(ctx: CoreContext, actor: Actor, opts: StockOptions): Promise<StockReport> {
  const costs = loadCosts();
  const photos = loadPhotos(opts.imageBaseUrl, opts.hidePlaceholderCredit);
  let catalogs = await loadCatalogs(ctx.registry);
  const unknown = opts.categories?.filter((id) => !catalogs.some((c) => c.categoryId === id)) ?? [];
  if (unknown.length) throw new Error(`No category with a catalog is called ${unknown.join(', ')}`);
  catalogs = catalogs.filter((c) => {
    if (opts.categories) return opts.categories.includes(c.categoryId);
    if (!offByDefault(ctx, c.categoryId)) return true;
    opts.log(`${c.categoryId} is off by default: not stocked (name it with --category ${c.categoryId})`);
    return false;
  });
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

  for (const catalog of catalogs) {
    for (const spec of catalog.packs) {
      if (existing.has(spec.slug)) {
        report.skipped += 1;
        continue;
      }
      const pool = catalog.pools[spec.pool]!;
      const unitCount = pool.reduce((n, c) => n + c.units, 0);
      if (opts.dryRun) {
        const missingPhotos = pool.filter((c) => !pictureOf(photos, catalog.categoryId, c.key, opts.imageBaseUrl)).length;
        report.created.push({ categoryId: catalog.categoryId, slug: spec.slug, name: spec.name, priceCents: spec.priceCents, units: unitCount, evBps: null });
        opts.log(`${catalog.categoryId.padEnd(12)} ${spec.slug.padEnd(24)} ${formatUsd(spec.priceCents).padStart(8)}  ${String(unitCount).padStart(3)} items  ${missingPhotos ? `${missingPhotos} without a photo` : 'all photos'}  (dry run)`);
        continue;
      }
      const units: Array<{ id: string; fmv: bigint; chase: ChaseGroup | null }> = [];
      for (const c of pool) {
        const picture = pictureOf(photos, catalog.categoryId, c.key, opts.imageBaseUrl);
        for (let u = 0; u < c.units; u++) {
          const storageLocation = `VAULT-A/${spec.slug.toUpperCase()}/${String(units.length + 1).padStart(3, '0')}`;
          // A previous draft attempt can have booked inventory before creating its pack.
          // Reuse only its authenticated, available, unpooled template in the same slot.
          if (draftOnly) {
            const i = schema.items;
            const prior = await ctx.db.select().from(i).where(and(eq(i.storageLocation, storageLocation), eq(i.status, 'available')));
            if (prior.length) {
              const row = prior[0]!;
              const [entry] = await ctx.db.select({ id: schema.poolEntries.id }).from(schema.poolEntries).where(eq(schema.poolEntries.itemId, row.id)).limit(1);
              if (prior.length !== 1 || entry || row.ownerUserId || !row.authenticatedAt || row.categoryId !== catalog.categoryId ||
                  row.productKey !== c.key || row.title !== c.title || row.costBasisCents !== (costs.get(c.key) ?? c.costCents) ||
                  row.photos[0] !== photos.get(c.key)?.url || row.fmvOverrideCents !== c.valueCents || row.fmvCents !== c.valueCents) {
                throw Error('Unexpected Joker inventory at ' + storageLocation);
              }
              units.push({ id: row.id, fmv: row.fmvCents, chase: c.chase ?? null });
              continue;
            }
          }
          const { item, authenticated, reasons } = await intakeItem(ctx, actor, {
            categoryId: catalog.categoryId,
            title: c.title,
            attributes: c.unitAttributes(u),
            costBasisCents: costs.get(c.key) ?? c.costCents ?? (c.valueCents * 85n) / 100n,
            photos: picture ? [picture.url] : [],
            photoCredit: picture?.credit ?? null,
            productKey: c.key,
            storageLocation,
          });
          if (!authenticated) throw new Error(`stock item failed auth: ${c.title}: ${reasons.join('; ')}`);
          // The normal feed rounds prices up to dollars and omits standalone vials.
          // Pin only these new pool units to the exact values used for the $5 odds.
          if (spec.tier === 'joker') {
            await setPriceOverrides(ctx, actor, [item.id], c.valueCents, 'Joker published unit value in exact cents');
          }
          // Intake can quote the rounded feed price. Check the persisted value after the override.
          const priced = spec.tier === 'joker' ? await getItem(ctx.db, item.id) : item;
          units.push({ id: priced.id, fmv: priced.fmvCents!, chase: c.chase ?? null });
        }
      }
      if (spec.tier === 'joker' && units.some((unit, index) => unit.fmv !== pool[index]?.valueCents)) {
        throw Error('Joker intake values differ from the scored pool for ' + spec.slug);
      }
      const target = spec.targetEvBps ?? 9000;
      const band = { priceCents: spec.priceCents, targetEvBps: target, evBandLowBps: target - 500, evBandHighBps: target + 500 };
      const values = units.map((u) => u.fmv);
      const chase = units.map((u) => u.chase);
      const odds = spec.chaseOneIn ?? null;
      const solved = solveLevel(values, chase, band, 'classic', spec.classicShape, levelChaseOdds(odds, 'classic'));
      if (!solved.ok) throw new Error(`pack ${spec.slug}: its pool can't reach ${target / 100}% EV (${solved.reason})`);
      const weights = solved.weights;
      // Steady and Wild odds; a level that can't reach its target is left unsolved (not offered).
      const steady = solveLevel(values, chase, band, 'steady', spec.classicShape, levelChaseOdds(odds, 'steady'));
      const wild = spec.offerWild === false ? null : solveLevel(values, chase, band, 'wild', 'standard', levelChaseOdds(odds, 'wild'));
      if (spec.tier === 'joker' && (!steady.ok || !wild?.ok)) throw Error('Missing Joker odds for ' + spec.slug);
      const pack = await createPack(ctx, actor, {
        slug: spec.slug,
        name: spec.name,
        description: spec.description,
        categoryId: catalog.categoryId,
        tier: spec.tier,
        shelf: spec.shelf,
        priceCents: spec.priceCents,
        targetEvBps: band.targetEvBps,
        classicShape: spec.classicShape ?? 'standard',
        wildOffered: spec.offerWild !== false,
        chaseOneInSteady: odds?.new?.steady ?? null,
        chaseOneInClassic: odds?.new?.classic ?? null,
        chaseOneInWild: odds?.new?.wild ?? null,
        chaseRetroOneInSteady: odds?.retro?.steady ?? null,
        chaseRetroOneInClassic: odds?.retro?.classic ?? null,
        chaseRetroOneInWild: odds?.retro?.wild ?? null,
        evBandLowBps: band.evBandLowBps,
        evBandHighBps: band.evBandHighBps,
      });
      const check = await addToPool(
        ctx,
        actor,
        pack.id,
        units.map((u, i) => ({ itemId: u.id, weight: weights[i]!, weightSteady: steady.ok ? steady.weights[i]! : null, weightWild: wild?.ok ? wild.weights[i]! : null, chaseGroup: u.chase })),
      );
      if (!draftOnly) await activatePack(ctx, actor, pack.id);
      const evBps = check.ok ? check.ratioBps : null;
      report.created.push({ categoryId: catalog.categoryId, slug: spec.slug, name: spec.name, priceCents: spec.priceCents, units: units.length, evBps });
      opts.log(`${catalog.categoryId.padEnd(12)} ${spec.name.padEnd(15)} ${formatUsd(spec.priceCents).padStart(8)}  ${String(units.length).padStart(3)} items  EV ${evBps !== null ? (evBps / 100).toFixed(2) : '?'}%`);
    }
  }
  return report;
}

export interface RestockReport {
  packs: Array<{ slug: string; added: number; products: string[] }>;
}

/**
 * Bring packs on sale up to the catalog: their description, and catalog products a pack doesn't have yet (in any state: a product taken out by
 * hand or by the price job is never added back here). Each new product is taken in like
 * stockCatalogPacks does, added to the pool, and the pack's odds are re-solved; until then the EV
 * guard may pause it, which the re-solve lifts. `keys`: only these products (the catalog also lists
 * some with no 3D model yet, which no pack on sale should get).
 */
export async function restockCatalogPacks(ctx: CoreContext, actor: Actor, opts: StockOptions & { slugs?: readonly string[]; keys?: readonly string[] }): Promise<RestockReport> {
  const costs = loadCosts();
  const photos = loadPhotos(opts.imageBaseUrl, opts.hidePlaceholderCredit);
  const catalogs = await loadCatalogs(ctx.registry);
  const only = opts.keys && new Set(opts.keys);
  if (only) {
    const listed = new Set(catalogs.flatMap((c) => c.packs.flatMap((p) => c.pools[p.pool]!.map((i) => i.key))));
    const unknown = [...only].filter((k) => !listed.has(k));
    if (unknown.length) throw new Error(`No pack's catalog lists ${unknown.join(', ')}`);
  }
  const report: RestockReport = { packs: [] };
  const touched: string[] = [];
  for (const catalog of catalogs) {
    for (const spec of catalog.packs) {
      if (opts.slugs?.length && !opts.slugs.includes(spec.slug)) continue;
      const [pack] = await ctx.db.select().from(schema.packs).where(eq(schema.packs.slug, spec.slug));
      if (!pack || pack.status === 'archived' || pack.status === 'draft') continue;
      if (offByDefault(ctx, catalog.categoryId) && !opts.slugs?.includes(spec.slug)) {
        opts.log(`${spec.slug.padEnd(24)} ${catalog.categoryId} is off by default: left alone (name it with --packs ${spec.slug})`);
        continue;
      }
      if (pack.description !== spec.description) {
        opts.log(`${spec.slug.padEnd(24)} description: ${spec.description}${opts.dryRun ? ' (dry run)' : ''}`);
        if (!opts.dryRun) {
          await ctx.db.update(schema.packs).set({ description: spec.description }).where(eq(schema.packs.id, pack.id));
          await writeAudit(ctx.db, {
            actor,
            action: 'pack.description_changed',
            entityType: 'pack',
            entityId: pack.id,
            before: { description: pack.description },
            after: { description: spec.description },
          });
        }
      }
      const have = new Set(
        (
          await ctx.db
            .select({ key: schema.items.productKey })
            .from(schema.poolEntries)
            .innerJoin(schema.items, eq(schema.items.id, schema.poolEntries.itemId))
            .where(eq(schema.poolEntries.packId, pack.id))
        ).map((r) => r.key),
      );
      const missing = catalog.pools[spec.pool]!.filter((c) => !have.has(c.key) && (!only || only.has(c.key)));
      if (only) {
        const pool = new Set(catalog.pools[spec.pool]!.map((c) => c.key));
        const skip = (why: string, keys: string[]) => keys.length && opts.log(`${spec.slug.padEnd(24)} not added, ${why}: ${keys.join(', ')}`);
        skip("not in this pack's catalog", [...only].filter((k) => !pool.has(k)));
        skip('it has or had them already', [...only].filter((k) => pool.has(k) && have.has(k)));
      }
      if (missing.length === 0) continue;
      report.packs.push({ slug: spec.slug, added: missing.reduce((n, c) => n + c.units, 0), products: missing.map((c) => c.key) });
      opts.log(`${spec.slug.padEnd(24)} +${missing.length} products${opts.dryRun ? ' (dry run)' : ''}`);
      if (opts.dryRun) continue;
      const entries: Array<{ itemId: string; weight: number; weightSteady: number; weightWild: number; chaseGroup: ChaseGroup | null }> = [];
      for (const c of missing) {
        const picture = pictureOf(photos, catalog.categoryId, c.key, opts.imageBaseUrl);
        for (let u = 0; u < c.units; u++) {
          const { item, authenticated, reasons } = await intakeItem(ctx, actor, {
            categoryId: catalog.categoryId,
            title: c.title,
            attributes: c.unitAttributes(u),
            costBasisCents: costs.get(c.key) ?? c.costCents ?? (c.valueCents * 85n) / 100n,
            photos: picture ? [picture.url] : [],
            photoCredit: picture?.credit ?? null,
            productKey: c.key,
            storageLocation: `VAULT-A/${spec.slug.toUpperCase()}/R${String(entries.length + 1).padStart(3, '0')}`,
          });
          if (!authenticated) throw new Error(`restock item failed auth: ${c.title}: ${reasons.join('; ')}`);
          entries.push({ itemId: item.id, weight: 1, weightSteady: 1, weightWild: 1, chaseGroup: c.chase ?? null });
        }
      }
      await addToPool(ctx, actor, pack.id, entries);
      touched.push(pack.id);
    }
  }
  if (touched.length) {
    const r = await repriceAndRebalance(ctx, actor, { feed: null, packIds: touched });
    for (const p of r.packs) opts.log(`${p.slug.padEnd(24)} ${p.statusAfter}, payout ${p.ratioBpsAfter !== null ? (p.ratioBpsAfter / 100).toFixed(2) : '?'}%, ${p.poolSizeAfter} in pool`);
  }
  return report;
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
