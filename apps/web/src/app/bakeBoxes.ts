/** For scripts/early-boxes.mjs only, never in the app: the shelf's first boxes as pictures, drawn by the app's own code. */
import type { CategoryManifest, PackSummary } from '../api/types';
import { drawPackFace, PACK_ASPECT, packArtReady } from '../art/drawPack';
import { loadImage } from '../art/images';
import { frontOf, stillOf } from '../art/items3d';
import { packTheme } from '../art/packTheme';
import { boxKey, firstShelf } from './earlyBox';

export interface BakedBox {
  slug: string;
  name: string;
  /** What it shows (boxKey). */
  key: string;
  /** A data: address. */
  image: string;
}

/** `widths`: pixels across, the first box's and so on. */
export async function bake(catalog: { packs: PackSummary[]; categories: CategoryManifest[] }, widths: number[], quality: number, photos = true): Promise<BakedBox[]> {
  await packArtReady();
  return Promise.all(
    firstShelf(catalog).slice(0, widths.length).map(async (pack, i) => {
      const url = stillOf(frontOf(pack.topItems));
      const hero = url && photos ? await loadImage(url) : null;
      if (url && photos && !hero) throw new Error(`${pack.slug}: ${url} didn't load`);
      const canvas = document.createElement('canvas');
      canvas.width = widths[i]!;
      canvas.height = Math.round(widths[i]! / PACK_ASPECT);
      const ctx = canvas.getContext('2d')!;
      // Drawn at the size it shows at, then scaled: its thinnest lines have a least width in points.
      const w = 231;
      ctx.scale(canvas.width / w, canvas.width / w);
      drawPackFace(ctx, w, w / PACK_ASPECT, { theme: packTheme(pack.tier, pack.palette), name: pack.name, hero, window: !!url });
      return { slug: pack.slug, name: pack.name, key: boxKey(pack), image: canvas.toDataURL('image/webp', quality) };
    }),
  );
}
