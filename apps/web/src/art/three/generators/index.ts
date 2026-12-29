/** OWNER: art. A fitted item (three-items/<id>.json) to something to hold. */
import type { ThreeItem } from '../../../../scripts/three-fit/schema';
import type { Item, StageHost } from '../stage';
import { bottle } from './bottle';
import { cardHolder } from './cardHolder';
import { foldingWallet } from './folding';
import { meshItem, type MeshItem } from './mesh';

export type Kind = 'round bottle' | 'bottle' | 'card holder' | 'folding wallet' | 'money clip' | 'mesh';

/** Which generator builds it, or null: none does it justice, so it keeps its photo. */
export function kindOf(item: ThreeItem): Kind | null {
  if ((item as Partial<MeshItem>).mesh?.parts) return 'mesh';
  if (item.category === 'fragrances') {
    if (!item.parts.some((p) => p.kind === 'cap') || !item.parts.some((p) => p.kind === 'body') || item.footprint.value === 'other') return null;
    return item.footprint.value === 'round' ? 'round bottle' : 'bottle';
  }
  const { type, fold, texture } = item.wallet;
  // A pattern is the product; plain leather in its place would be another wallet.
  // A skin carries the pattern itself, so only an unskinned item needs plain leather.
  if (!('skin' in item) && (texture.value === 'monogram' || texture.value === 'weave' || texture.value === 'other')) return null;
  // Metal cases that push the cards out are no leather and have no slots.
  if (/ekster|secrid|slimwallet|aluminium|aluminum|magsafe|carbon/i.test(item.title)) return null;
  if (type.value === 'other' || item.flags.includes('shown open')) return null;
  if ('zip' in item.wallet || (type.value === 'trifold' && fold.value !== 'none')) return 'folding wallet';
  if (/zip/i.test(item.title)) return null;
  if (type.value === 'card holder') return fold.value === 'none' ? 'card holder' : 'folding wallet';
  if (fold.value === 'none') return null;
  return type.value === 'money clip' ? 'money clip' : 'folding wallet';
}

export function generatorFor(item: ThreeItem): ((host: StageHost) => Item) | null {
  const kind = kindOf(item);
  if (!kind) return null;
  if (kind === 'mesh') return (host) => meshItem(host, item as MeshItem);
  if (item.category === 'fragrances') return (host) => bottle(host, item);
  return kind === 'card holder' ? (host) => cardHolder(host, item) : (host) => foldingWallet(host, item);
}
