import { CHASE_GROUPS, chaseOddsProblems, type ChaseGroup, type ChaseGroupOdds } from '../packs/chase';
import type { ClassicShape } from '../packs/volatility';
import type { Cents } from '../money';
import { SHELF_ID_RE } from './manifest';
import type { CategoryManifest } from './plugin';

/**
 * A category's starting stock: the packs it sells and the products in each pack's pool. Each
 * category package builds one from its own data file; the seed and the ops tools read only this
 * shape, so they never change when a category is added.
 */
export interface CategoryCatalog<TAttrs = unknown> {
  categoryId: string;
  packs: CatalogPackSpec[];
  /** Pool name -> products. A product can sit in several pools. */
  pools: Record<string, CatalogProduct<TAttrs>[]>;
}

export interface CatalogPackSpec {
  slug: string;
  name: string;
  /** Price tier; the apps colour the pack box by it ("minis", "starter", "core", "elite"). */
  tier: string;
  /** One of the category manifest's shelf ids, or '' for a one-shelf category. */
  shelf: string;
  priceCents: Cents;
  classicShape?: ClassicShape;
  /** False: the pack doesn't offer Wild (its Wild weights stay null). Default true. */
  offerWild?: boolean;
  /** Key into `pools`. */
  pool: string;
  description: string;
  /** Payout target in basis points (band ±500 around it). 9000 when absent. */
  targetEvBps?: number;
  /** Fixed published chance ("1 in N") per level of any chase product of each group ("new", "retro"); absent: no fixed chase. */
  chaseOneIn?: ChaseGroupOdds;
}

export interface CatalogProduct<TAttrs = unknown> {
  /** Stable product key (prices, photos and repricing are keyed by it). Unique across categories. */
  key: string;
  /** Item title; unique per product within the category. */
  title: string;
  /** Value shown to users, in cents. */
  valueCents: Cents;
  /** What one unit costs us, if known. The seed assumes 85% of value otherwise. */
  costCents?: Cents;
  /** The supplier's SKU for exactly this product: a SKU-keyed price feed (skuFeed) finds it by this. */
  supplierSku?: string;
  /** Physical units to stock. */
  units: number;
  /** A chase product's group: in a pack publishing that group's odds, its products share that chance equally. */
  chase?: ChaseGroup;
  /** Attributes for one physical unit (called once per unit, so each can get its own serial or batch code). */
  unitAttributes(unit: number): TAttrs;
}

/**
 * What is wrong with a pack's fixed chase odds: odds out of range, an unknown group, or a published
 * group its pool can't fill. Checked with the catalog, so before anything is booked (a dry run too).
 */
function chaseProblems(spec: CatalogPackSpec, pool: readonly CatalogProduct[]): string[] {
  const problems: string[] = [];
  const levels = spec.offerWild === false ? (['steady', 'classic'] as const) : (['steady', 'classic', 'wild'] as const);
  const published = new Map<(typeof levels)[number], Set<ChaseGroup>>(levels.map((l) => [l, new Set()]));
  for (const [name, odds] of Object.entries(spec.chaseOneIn ?? {})) {
    const group = CHASE_GROUPS.find((g) => g === name);
    if (!group) {
      problems.push(`unknown chase group "${name}" (${CHASE_GROUPS.join(', ')})`);
      continue;
    }
    // A level left out is a mistake: "no fixed chase here" is written null.
    problems.push(...chaseOddsProblems({ steady: odds.steady, classic: odds.classic, wild: odds.wild }).map((m) => `${group} ${m}`));
    const on = levels.filter((l) => odds[l] !== null);
    if (!on.length) continue;
    for (const l of on) published.get(l)!.add(group);
    if (!pool.some((c) => c.chase === group)) problems.push(`it publishes "${group}" chase odds but its pool has no "${group}" product`);
  }
  // Level by level, as solveLevel does: where a group's odds aren't fixed, its products are everyday ones.
  if ([...published.values()].some((groups) => groups.size && pool.every((c) => c.chase && groups.has(c.chase)))) problems.push('fixed chase odds need at least one everyday product in the pool');
  return problems;
}

/** Problems with a catalog (empty when fine). */
export function catalogProblems(catalog: CategoryCatalog, manifest: CategoryManifest): string[] {
  const problems: string[] = [];
  if (catalog.categoryId !== manifest.id) problems.push(`catalog is for "${catalog.categoryId}", plugin is "${manifest.id}"`);
  const shelves = new Set(manifest.shelves.map((s) => s.id));
  const slugs = new Set<string>();
  for (const p of catalog.packs) {
    if (slugs.has(p.slug)) problems.push(`pack slug "${p.slug}" is used twice`);
    slugs.add(p.slug);
    if (!catalog.pools[p.pool]?.length) problems.push(`pack "${p.slug}" names pool "${p.pool}", which is missing or empty`);
    if (p.priceCents <= 0n) problems.push(`pack "${p.slug}" needs a positive price`);
    if (shelves.size === 0 ? p.shelf !== '' : !shelves.has(p.shelf)) {
      problems.push(`pack "${p.slug}" is on shelf "${p.shelf}", which the manifest doesn't list${shelves.size ? ` (${[...shelves].join(', ')})` : ' (one-shelf category: use "")'}`);
    }
    if (p.shelf !== '' && !SHELF_ID_RE.test(p.shelf)) problems.push(`pack "${p.slug}": bad shelf id "${p.shelf}"`);
    problems.push(...chaseProblems(p, catalog.pools[p.pool] ?? []).map((m) => `pack "${p.slug}": ${m}`));
  }
  const titles = new Map<string, string>();
  for (const products of Object.values(catalog.pools)) {
    for (const c of products) {
      if (!c.key) problems.push(`a product titled "${c.title}" has no key`);
      if (!Number.isInteger(c.units) || c.units < 1) problems.push(`product "${c.key}" needs at least one unit`);
      if (c.valueCents <= 0n) problems.push(`product "${c.key}" needs a positive value`);
      if (c.chase !== undefined && !CHASE_GROUPS.includes(c.chase)) problems.push(`product "${c.key}" is in an unknown chase group "${String(c.chase)}"`);
      const other = titles.get(c.title);
      if (other && other !== c.key) problems.push(`products "${other}" and "${c.key}" share the title "${c.title}"`);
      titles.set(c.title, c.key);
    }
  }
  return problems;
}
