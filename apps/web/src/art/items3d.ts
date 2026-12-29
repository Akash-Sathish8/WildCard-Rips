/**
 * OWNER: art. The one way from an item to what is seen of it: its 3D model, or that model's still
 * (scripts/three-stills.mjs). Never the shop's photo: nothing else in the app reads `imageUrl`
 * (test/items3d.test.ts), which is used here only as the item's name, `…/<id>.<hash>.webp`.
 * A new model needs no code: its JSON and a line in _passes.json (vite.config.ts threeItems).
 */
import models from 'virtual:models';

type Pictured = { imageUrl?: string | null };

/** Model id → the hash of its still, and whether it comes in a box of its own (LEGO). */
const drawn = new Map(models.split(' ').map((m) => {
  const [id, hash, box] = m.split('.');
  return [id!, { hash: hash!, box: box === 'b' }];
}));

/** The item's 3D model, or null when it has none yet. */
export function modelOf(item: Pictured | null | undefined): string | null {
  const id = item?.imageUrl?.split('/').pop()!.split('.')[0];
  return id && drawn.has(id) ? id : null;
}

/**
 * The still of the item's model, cut out, standing on its foot. `small`: for tiles in lists.
 * `boxed`: as it comes out of a rip, a LEGO set in its shut box; everything else looks the same.
 */
export function stillOf(item: Pictured | null | undefined, as?: 'small' | 'boxed'): string | null {
  const id = modelOf(item);
  if (!id) return null;
  const { hash, box } = drawn.get(id)!;
  return `/assets/stills/${id}.${hash}${as === 'small' ? '.s' : as === 'boxed' && box ? '.b' : ''}.webp`;
}

/** The item a pack's box shows: its best one with a model. */
export const frontOf = <T extends Pictured>(best: readonly T[]): T | null => best.find((i) => modelOf(i)) ?? null;

/** What `imageUrl` holds for an item the app itself makes up from a model (How it works). */
export const pictured = (id: string): Required<Pictured> => ({ imageUrl: `${id}.webp` });
