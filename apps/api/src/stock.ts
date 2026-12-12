/**
 * Stock every installed category's catalog packs that the database doesn't have yet: intake each
 * pool's units (cost from docs/catalog-prices.csv, photos from docs/bottle-images.json), solve the
 * odds to 90% EV inside an 85-95% band, create the pack and put it on sale. A pack whose slug
 * already exists is skipped, so it is safe to run again after adding a category or a pack.
 *
 * Used by the seed (`pnpm db:seed`) and, in production, by `ops catalog:stock`. Run one at a time:
 * two runs at once could both bring in the same pack's items (the second then stops at the slug).
 */
import { readFileSync } from 'node:fs';
import {
  activatePack,
  addToPool,
  createPack,
  formatUsd,
  intakeItem,
  solveVolatility,
  solveWeights,
  type Actor,
  type CoreContext,
} from '@rip/core';
import { schema } from '@rip/db';
import { loadCatalogs } from './catalog';

export interface StockOptions {
  /** Where photos are served from (e.g. https://img.ripwildcard.com/bottles). Unset: no photos. */
  imageBaseUrl?: string;
  /** Drop the "Placeholder image, not licensed" credit (production). */
  hidePlaceholderCredit: boolean;
  /** Only report what would be stocked. */
  dryRun?: boolean;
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
 * from `base`. 'dev/' entries are unlicensed placeholders: production serves them too (Akash,
 * 2026-11-20) but without their "not licensed" credit, which only development shows.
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

export async function stockCatalogPacks(ctx: CoreContext, actor: Actor, opts: StockOptions): Promise<StockReport> {
  const costs = loadCosts();
  const photos = loadPhotos(opts.imageBaseUrl, opts.hidePlaceholderCredit);
  const catalogs = await loadCatalogs(ctx.registry);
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
        const missingPhotos = pool.filter((c) => !photos.has(c.key)).length;
        report.created.push({ categoryId: catalog.categoryId, slug: spec.slug, name: spec.name, priceCents: spec.priceCents, units: unitCount, evBps: null });
        opts.log(`${catalog.categoryId.padEnd(12)} ${spec.slug.padEnd(24)} ${formatUsd(spec.priceCents).padStart(8)}  ${String(unitCount).padStart(3)} items  ${missingPhotos ? `${missingPhotos} without a photo` : 'all photos'}  (dry run)`);
        continue;
      }
      const units: Array<{ id: string; fmv: bigint }> = [];
      for (const c of pool) {
        for (let u = 0; u < c.units; u++) {
          const { item, authenticated, reasons } = await intakeItem(ctx, actor, {
            categoryId: catalog.categoryId,
            title: c.title,
            attributes: c.unitAttributes(u),
            costBasisCents: costs.get(c.key) ?? c.costCents ?? (c.valueCents * 85n) / 100n,
            photos: photos.has(c.key) ? [photos.get(c.key)!.url] : [],
            photoCredit: photos.get(c.key)?.credit ?? null,
            productKey: c.key,
            storageLocation: `VAULT-A/${spec.slug.toUpperCase()}/${String(units.length + 1).padStart(3, '0')}`,
          });
          if (!authenticated) throw new Error(`stock item failed auth: ${c.title}: ${reasons.join('; ')}`);
          units.push({ id: item.id, fmv: item.fmvCents! });
        }
      }
      const band = { priceCents: spec.priceCents, targetEvBps: 9000, evBandLowBps: 8500, evBandHighBps: 9500 };
      const values = units.map((u) => u.fmv);
      const solved = solveWeights(values, band);
      if (!solved.ok) throw new Error(`pack ${spec.slug}: its pool can't reach 90% EV (${solved.reason})`);
      const weights = solved.weights;
      // Steady and Wild odds; a level that can't reach its target is left unsolved (not offered).
      const steady = solveVolatility(values, band, 'steady');
      const wild = solveVolatility(values, band, 'wild');
      const pack = await createPack(ctx, actor, {
        slug: spec.slug,
        name: spec.name,
        description: spec.description,
        categoryId: catalog.categoryId,
        tier: spec.tier,
        shelf: spec.shelf,
        priceCents: spec.priceCents,
        targetEvBps: 9000,
        evBandLowBps: 8500,
        evBandHighBps: 9500,
      });
      const check = await addToPool(
        ctx,
        actor,
        pack.id,
        units.map((u, i) => ({ itemId: u.id, weight: weights[i]!, weightSteady: steady.ok ? steady.weights[i]! : null, weightWild: wild.ok ? wild.weights[i]! : null })),
      );
      await activatePack(ctx, actor, pack.id);
      const evBps = check.ok ? check.ratioBps : null;
      report.created.push({ categoryId: catalog.categoryId, slug: spec.slug, name: spec.name, priceCents: spec.priceCents, units: units.length, evBps });
      opts.log(`${catalog.categoryId.padEnd(12)} ${spec.name.padEnd(15)} ${formatUsd(spec.priceCents).padStart(8)}  ${String(units.length).padStart(3)} items  EV ${evBps !== null ? (evBps / 100).toFixed(2) : '?'}%`);
    }
  }
  return report;
}
