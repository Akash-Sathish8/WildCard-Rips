import { validateBuybackPolicy } from '../buyback/policy';
import { DomainError } from '../errors';
import { manifestProblems } from './manifest';
import type { CategoryPlugin } from './plugin';

const ID_RE = /^[a-z][a-z0-9_-]{1,31}$/;
const REGION_RE = /^[A-Z]{2}(-[A-Z0-9]{1,3})?$/;

/** Throws if a plugin is structurally invalid. Shared by the registry and the contract suite. */
export function assertValidPlugin(plugin: CategoryPlugin): void {
  const problems: string[] = [];
  if (!ID_RE.test(plugin.id)) problems.push(`id "${plugin.id}" must match ${ID_RE}`);
  if (!plugin.displayName?.trim()) problems.push('displayName is required');
  if (typeof plugin.itemSchema?.safeParse !== 'function') problems.push('itemSchema must be a zod schema');
  if (typeof plugin.authenticate !== 'function') problems.push('authenticate() is required');
  if (typeof plugin.priceOracle !== 'function') problems.push('priceOracle() is required');
  problems.push(...validateBuybackPolicy(plugin.buybackPolicy).map((p) => `buybackPolicy: ${p}`));
  const sr = plugin.shippingRules;
  if (!sr) problems.push('shippingRules is required');
  else {
    if (sr.signatureRequiredAboveCents !== null && typeof sr.signatureRequiredAboveCents !== 'bigint') {
      problems.push('shippingRules.signatureRequiredAboveCents must be bigint cents or null');
    }
    for (const r of sr.blockedShipRegions ?? []) {
      if (!REGION_RE.test(r)) problems.push(`shippingRules.blockedShipRegions: bad region "${r}"`);
    }
  }
  problems.push(...manifestProblems(plugin));
  for (const r of plugin.restrictedRegions ?? []) {
    if (!REGION_RE.test(r)) problems.push(`restrictedRegions: bad region "${r}"`);
  }
  if (problems.length > 0) {
    throw new Error(`Invalid category plugin "${plugin.id}":\n  - ${problems.join('\n  - ')}`);
  }
}

/**
 * The only way the core reaches a category. Apps build one registry at
 * startup and register each plugin they ship.
 */
export class CategoryRegistry {
  private readonly plugins = new Map<string, CategoryPlugin>();

  constructor(plugins: CategoryPlugin[] = []) {
    for (const p of plugins) this.register(p);
  }

  register(plugin: CategoryPlugin): this {
    assertValidPlugin(plugin);
    if (this.plugins.has(plugin.id)) throw new Error(`Category "${plugin.id}" is already registered`);
    this.plugins.set(plugin.id, plugin);
    return this;
  }

  has(id: string): boolean {
    return this.plugins.has(id);
  }

  get(id: string): CategoryPlugin {
    const plugin = this.plugins.get(id);
    if (!plugin) throw new DomainError('CATEGORY_UNKNOWN', `Unknown category "${id}"`, { categoryId: id });
    return plugin;
  }

  list(): CategoryPlugin[] {
    return [...this.plugins.values()];
  }
}
