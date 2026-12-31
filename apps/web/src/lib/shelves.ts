/** The Packs screen's tabs, from the server's categories. No imports that run: the first screen uses it too (app/earlyBox.ts). */
import type { CategoryManifest, PackSummary } from '../api/types';

/** One tab on the Packs screen: a category's shelf, or the whole category when it has none. */
export interface Shelf {
  /** `${categoryId}:${shelfId}`, stable for storage and links ("fragrances:her", "watches:"). */
  key: string;
  categoryId: string;
  shelf: string;
  label: string;
  /** The category's name, for the category row on a shared shelf ("Fragrances", "Makeup", "Bags"). */
  category: string;
  /** The shelfKey of its packs: its own key, or the everyone shelf's ("tech:vault") for "tech:him" and "tech:her". */
  packs: string;
}

/**
 * One tab of the top switch: a shelf id (For Him, For Her) and every category on it. Categories
 * share a shelf by naming the same shelf id (makeup and bags sit on fragrance's "her"): the
 * switch shows the shelf once, and a category row under it picks the category. A category with
 * no shelves is a group of its own.
 */
export interface ShelfGroup {
  /** The shelf id ("her"), or the tab key for a one-shelf category. */
  id: string;
  label: string;
  tabs: Shelf[];
}

/** The shelf id of packs for everyone (Tech, Golf, LEGO): in the Vault, and on For Him and For Her too. */
export const EVERYONE = 'vault';
const GENDERED = ['him', 'her'];

export const shelfKey = (p: Pick<PackSummary, 'categoryId' | 'shelf'>) => `${p.categoryId}:${p.shelf}`;

/** The packs on this tab. */
export const packsOn = <P extends Pick<PackSummary, 'categoryId' | 'shelf'>>(packs: readonly P[], tab: Shelf): P[] => packs.filter((p) => shelfKey(p) === tab.packs);

/**
 * The tabs for these packs, in manifest order; shelves with no packs are left out. An open category
 * for everyone is on For Him and For Her as well as the Vault (Robby, 2026-12-31), when those
 * shelves are there; one still coming soon stays in the Vault.
 */
export function shelvesFor(categories: readonly CategoryManifest[], packs: readonly PackSummary[]): Shelf[] {
  const used = new Set(packs.map(shelfKey));
  const tabs: Shelf[] = [];
  const gendered = GENDERED.flatMap((id) => {
    const label = categories.flatMap((c) => c.shelves.filter((s) => s.id === id && used.has(`${c.id}:${id}`)))[0]?.label;
    return label ? [{ shelf: id, label }] : [];
  });
  for (const c of categories) {
    const own = c.shelves.length ? c.shelves.map((s) => ({ shelf: s.id, label: s.label })) : [{ shelf: '', label: c.displayName }];
    for (const s of own) {
      const key = `${c.id}:${s.shelf}`;
      if (!used.has(key)) continue;
      tabs.push({ key, categoryId: c.id, ...s, category: c.displayName, packs: key });
      if (s.shelf !== EVERYONE || c.rippable === false) continue;
      for (const g of gendered) if (!used.has(`${c.id}:${g.shelf}`)) tabs.push({ key: `${c.id}:${g.shelf}`, categoryId: c.id, ...g, category: c.displayName, packs: key });
    }
  }
  return tabs;
}

/** The top switch's groups, in first-seen order; each group's tabs keep manifest order. */
export function shelfGroups(tabs: readonly Shelf[]): ShelfGroup[] {
  const groups: ShelfGroup[] = [];
  for (const t of tabs) {
    const id = t.shelf || t.key;
    const g = groups.find((x) => x.id === id);
    if (g) g.tabs.push(t);
    else groups.push({ id, label: t.label, tabs: [t] });
  }
  return groups;
}
