/** What a pack is of, and what about the item the player doesn't get to pick. */
import type { CategoryManifest, OddsRow, PackSummary } from '../../api/types';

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

/**
 * Said before paying: the version that comes is the one in the list, and it can't be swapped. Which hand
 * the clubs are for is read from the pack's own list, never assumed. Null where the name says it all.
 */
export function cannotChoose(categoryId: string, odds: readonly Pick<OddsRow, 'item'>[] | null | undefined): string | null {
  switch (categoryId) {
    case 'makeup':
      return 'You can’t choose the shade.';
    case 'wallets':
    case 'bags':
      return 'You can’t choose the color.';
    case 'tech':
      return 'You can’t choose the color or storage.';
    case 'golf': {
      const specs = (odds ?? []).map((row) => row.item.display.detail ?? '');
      const right = specs.some((s) => s.includes('Right-handed'));
      const left = specs.some((s) => s.includes('Left-handed'));
      if (!right && !left) return null;
      return `${right && left ? '' : right ? 'Clubs are right-handed. ' : 'Clubs are left-handed. '}You can’t choose ${right && left ? 'hand, ' : ''}flex or loft.`;
    }
    default:
      return null;
  }
}
