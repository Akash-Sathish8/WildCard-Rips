/**
 * Pack faces already drawn, kept as offscreen canvases: a small box (the Vault's) that shows a
 * face again costs one blit instead of a full draw. Opening the Vault mounted 28 boxes and drew
 * every face on the tap's frame: 550 ms at 4× CPU, mostly the canvas flush (13 Dec 2026).
 *
 * Boxes up to a phone shelf's (154 px; bigger ones are drawn as before), within a pixel budget, oldest first out.
 */

/** Wider than this (CSS px) and the face isn't kept: a desktop shelf's box, a pack page's box. */
export const FACE_MAX_W = 200;
/** About 48 MB of RGBA: the Vault and a few phone shelves, at dpr 3. */
export const FACE_BUDGET_PX = 12_000_000;

interface Sized {
  width: number;
  height: number;
}

const faces = new Map<string, Sized>();
let pixels = 0;

/** Whether a box this wide keeps its face. */
export const cachesFace = (w: number) => w > 0 && w <= FACE_MAX_W;

export function cachedFace<T extends Sized>(key: string): T | null {
  const face = faces.get(key);
  if (!face) return null;
  // Most recently used last: eviction takes from the front.
  faces.delete(key);
  faces.set(key, face);
  return face as T;
}

export function storeFace(key: string, face: Sized): void {
  const old = faces.get(key);
  if (old) {
    pixels -= old.width * old.height;
    faces.delete(key);
  }
  faces.set(key, face);
  pixels += face.width * face.height;
  for (const [k, f] of faces) {
    if (pixels <= FACE_BUDGET_PX || k === key) break;
    faces.delete(k);
    pixels -= f.width * f.height;
  }
}

/** For tests. */
export function clearFaces(): void {
  faces.clear();
  pixels = 0;
}
export const facePixels = () => pixels;

/**
 * Faces waiting to be drawn, one per frame: a box mounted before its face was kept (the
 * Vault opened before the shelf had time to draw it ahead) never draws on the commit's frame.
 * First mounted, first drawn: the first screen's boxes come first.
 */
const queue: (() => void)[] = [];
let frame = 0;
const PER_FRAME = 1;

export function drawSoon(draw: () => void): () => void {
  queue.push(draw);
  if (!frame) frame = requestAnimationFrame(drain);
  return () => {
    const i = queue.indexOf(draw);
    if (i >= 0) queue.splice(i, 1);
  };
}

function drain() {
  frame = 0;
  for (let n = 0; n < PER_FRAME && queue.length; n++) queue.shift()!();
  if (queue.length) frame = requestAnimationFrame(drain);
}
