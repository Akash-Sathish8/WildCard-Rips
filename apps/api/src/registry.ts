import { createFixtureFragrancePlugin, parseFragranceCatalog } from '@rip/category-fragrances';
import { CategoryRegistry, type CategoryCatalog, type CategoryPlugin } from '@rip/core';
import type { Env } from './env';
import { createMakeupPlugin, parseMakeupCatalog } from '@rip/category-makeup';
import { createBagsPlugin, parseBagsCatalog } from '@rip/category-bags';
// new:category adds imports above this line

/** What the registry needs from the environment. Add a category's own settings here. */
export type CategoryEnv = Pick<Env, 'FRAGRANCE_BATCH_VERIFIER'>;

export interface InstalledCategory {
  id: string;
  /** The plug-in, or null when this environment can't run it (e.g. no verifier configured). */
  plugin(env: CategoryEnv): CategoryPlugin | null;
  /** Its starting stock for `pnpm db:seed`. Loaded lazily: the server never needs it. */
  catalog?(): Promise<CategoryCatalog>;
}

/**
 * Every category this app ships: the ONE place a category is added (see
 * packages/categories/README.md). The core, the seed, the ops tools and both apps read
 * categories only through this list, the registry it builds, and the manifests it serves.
 */
export const INSTALLED_CATEGORIES: InstalledCategory[] = [
  {
    id: 'fragrances',
    // Only the fixture batch-code verifier exists so far; a live decoding service plugs in here.
    plugin: (env) => (env.FRAGRANCE_BATCH_VERIFIER === 'fixture' ? (createFixtureFragrancePlugin() as CategoryPlugin) : null),
    catalog: async () => parseFragranceCatalog((await import('../../../docs/fragrance-catalog.json', { with: { type: 'json' } })).default),
  },
  {
    id: 'makeup',
    plugin: () => createMakeupPlugin() as CategoryPlugin,
    catalog: async () => parseMakeupCatalog((await import('@rip/category-makeup/catalog.json', { with: { type: 'json' } })).default),
  },
  {
    id: 'bags',
    plugin: () => createBagsPlugin() as CategoryPlugin,
    catalog: async () => parseBagsCatalog((await import('@rip/category-bags/catalog.json', { with: { type: 'json' } })).default),
  },
  // new:category adds entries above this line
];

/** The registry the core runs on: every installed category this environment can run. */
export function buildRegistry(env: CategoryEnv, installed: readonly InstalledCategory[] = INSTALLED_CATEGORIES): CategoryRegistry {
  const registry = new CategoryRegistry();
  for (const c of installed) {
    const plugin = c.plugin(env);
    if (!plugin) continue;
    if (plugin.id !== c.id) throw new Error(`Installed category "${c.id}" built a plug-in with id "${plugin.id}"`);
    registry.register(plugin);
  }
  return registry;
}
