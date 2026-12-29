/** What a pack is of. */
import type { CategoryManifest, PackSummary } from '../../api/types';

type Where = Pick<PackSummary, 'categoryId' | 'shelfLabel'>;
type Kinds = Pick<CategoryManifest, 'id' | 'displayName' | 'shelves'>[] | undefined;

/**
 * "LEGO", or "Fragrances · For Him" where a category has more than one shelf. Every category has a
 * Jack, so a pack's name alone, or the shelf it stands on ("Vault"), doesn't say what is inside.
 */
export function packKind(pack: Where, categories: Kinds): string {
  const category = categories?.find((c) => c.id === pack.categoryId);
  if (!category) return pack.shelfLabel;
  return category.shelves.length > 1 ? `${category.displayName} · ${pack.shelfLabel}` : category.displayName;
}

/** The same in one word, for the opening's narrow header. */
export function packKindShort(pack: Where, categories: Kinds): string {
  const category = categories?.find((c) => c.id === pack.categoryId);
  return category && category.shelves.length <= 1 ? category.displayName : pack.shelfLabel;
}
