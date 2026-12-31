/** What a pack is of. */
import type { CategoryManifest, PackSummary } from '../../api/types';
import { shelfName } from '../../lib/shelves';

/**
 * "LEGO", or "Colognes" where a category has more than one shelf: the name of the pack's tab. Every
 * category has a Jack, so a pack's name alone doesn't say what is inside.
 */
export function packKind(pack: Pick<PackSummary, 'categoryId' | 'shelfLabel'>, categories: Pick<CategoryManifest, 'id' | 'displayName' | 'shelves'>[] | undefined): string {
  const category = categories?.find((c) => c.id === pack.categoryId);
  return category ? shelfName(category, pack.shelfLabel) : pack.shelfLabel;
}
