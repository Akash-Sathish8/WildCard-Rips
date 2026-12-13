/**
 * Every installed category's catalog (its packs, pools and products), in the generic shape from
 * @rip/core. Shared by the seed and the ops tools that link items to products.
 */
import { catalogProblems, categoryManifest, type CategoryCatalog, type CategoryRegistry } from '@rip/core';
import { INSTALLED_CATEGORIES, type InstalledCategory } from './registry';

/** Catalogs of the installed categories the registry runs, each checked against its manifest. */
export async function loadCatalogs(registry: CategoryRegistry, installed: readonly InstalledCategory[] = INSTALLED_CATEGORIES): Promise<CategoryCatalog[]> {
  const catalogs: CategoryCatalog[] = [];
  for (const c of installed) {
    if (!c.catalog || !registry.has(c.id)) continue;
    const catalog = await c.catalog();
    const problems = catalogProblems(catalog, categoryManifest(registry.get(c.id)));
    if (problems.length) throw new Error(`The ${c.id} catalog has problems:\n  - ${problems.join('\n  - ')}`);
    catalogs.push(catalog);
  }
  return catalogs;
}

/** Every catalog product by the title its items carry (titles are unique per product). */
export function productKeysByTitle(catalogs: readonly CategoryCatalog[]): Map<string, string> {
  const byTitle = new Map<string, string>();
  for (const catalog of catalogs) {
    for (const pool of Object.values(catalog.pools)) {
      for (const c of pool) {
        const existing = byTitle.get(c.title);
        if (existing && existing !== c.key) throw new Error(`Two catalog products share the title "${c.title}": ${existing}, ${c.key}`);
        byTitle.set(c.title, c.key);
        // Databases seeded before the fragrance catalog showed "J'adore" (tools/catalog/build.py DISPLAY) carry the feed's spelling.
        if (c.title.includes("J'adore")) byTitle.set(c.title.replace("J'adore", 'Jadore'), c.key);
      }
    }
  }
  return byTitle;
}

/** Every catalog product key by its supplier SKU (CatalogProduct.supplierSku), for SKU-keyed price feeds. */
export function productKeysBySku(catalogs: readonly CategoryCatalog[]): Map<string, string[]> {
  const bySku = new Map<string, string[]>();
  for (const catalog of catalogs) {
    for (const pool of Object.values(catalog.pools)) {
      for (const c of pool) {
        if (!c.supplierSku) continue;
        const keys = bySku.get(c.supplierSku) ?? [];
        if (!keys.includes(c.key)) keys.push(c.key);
        bySku.set(c.supplierSku, keys);
      }
    }
  }
  return bySku;
}

/** FragranceNet's search for an item number opens that product's page. */
export const fragranceNetLink = (sku: string) => `https://www.fragrancenet.com/search?search=${encodeURIComponent(sku)}`;

/** Each product's page at its supplier, by product key: only products with a supplier SKU (FragranceNet's item number). */
export function supplierLinks(catalogs: readonly CategoryCatalog[]): Map<string, string> {
  const links = new Map<string, string>();
  for (const [sku, keys] of productKeysBySku(catalogs)) for (const key of keys) links.set(key, fragranceNetLink(sku));
  return links;
}
