/**
 * OWNER: art. Development only (scripts/three-stills.mjs loads it from the dev server; nothing in the
 * app imports it): an item's still, drawn as the live one first shows it, cut to its outline.
 */
import { Stage } from '../stage';
import { makerOf, type CatalogItem } from './catalog';

const canvas = Object.assign(document.createElement('canvas'), { style: 'position:fixed;left:0;top:0' });
document.body.append(canvas);
const stage = new Stage(canvas, true, () => {}, () => {}, { opened: true });

/** The picture at each size (its longer side, pixels), as base64 WebP. `boxed`: a set in its shut box. */
export async function still(id: string, sizes: number[], boxed: boolean): Promise<{ id: string; pictures?: string[]; fault?: string }> {
  try {
    const make = await makerOf((await (await fetch(`/three-items/${id}.json`)).json()) as CatalogItem);
    if (!make) return { id, fault: 'no generator' };
    stage.opened = !boxed;
    stage.show(make);
    await stage.item!.ready;
    const { shape } = stage;
    const long = Math.max(...sizes);
    const [w, h] = shape > 1 ? [long, long / shape] : [long * shape, long];
    // Drawn at twice the size (a test page has one pixel to a point), then brought down.
    Object.assign(canvas.style, { width: `${Math.round(w) * 2}px`, height: `${Math.round(h) * 2}px` });
    stage.standIn({ x: 0, y: 0, w: 1, h: 1 });
    stage.draw();
    const full = await createImageBitmap(canvas);
    const pictures = sizes.map((size) => {
      const c = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round((w * size) / long)), height: Math.max(1, Math.round((h * size) / long)) });
      const g = c.getContext('2d')!;
      g.imageSmoothingQuality = 'high';
      g.drawImage(full, 0, 0, c.width, c.height);
      return c.toDataURL('image/webp', 0.86).split(',')[1]!;
    });
    full.close();
    // A browser that has run out hands back an empty picture, or a clear one, and no error.
    if (stage.renderer.getContext().isContextLost()) return { id, fault: 'the page lost its graphics' };
    if (pictures.some((p) => !p)) return { id, fault: 'an empty picture' };
    return { id, pictures };
  } catch (e) {
    return { id, fault: String((e as Error).stack).slice(0, 300) };
  }
}
