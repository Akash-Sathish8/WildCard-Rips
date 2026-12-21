/**
 * OWNER: art. One set of surface maps per bottle photo, built once in a worker and shared.
 * Falls back to building on the main thread when workers aren't available (tests, old browsers).
 */
import { drawPhoto } from '../images';
import { buildSurfaceMaps, type SurfaceMaps } from './maps';

/** Maps are built at this many pixels on the photo's long side: enough for smooth normals. */
const MAP_SIZE = 256;

const cache = new Map<string, Promise<SurfaceMaps | null>>();
let worker: Worker | null | undefined;
let nextId = 0;
const waiting = new Map<number, (maps: SurfaceMaps) => void>();

function getWorker(): Worker | null {
  if (worker !== undefined) return worker;
  try {
    worker = new Worker(new URL('./maps.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<{ id: number; maps: SurfaceMaps }>) => {
      waiting.get(e.data.id)?.(e.data.maps);
      waiting.delete(e.data.id);
    };
  } catch {
    worker = null;
  }
  return worker;
}

function pixels(image: HTMLImageElement): { rgba: Uint8ClampedArray; w: number; h: number } | null {
  const k = MAP_SIZE / Math.max(image.naturalWidth, image.naturalHeight);
  const w = Math.max(1, Math.round(image.naturalWidth * k));
  const h = Math.max(1, Math.round(image.naturalHeight * k));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.imageSmoothingQuality = 'high';
  drawPhoto(() => ctx.drawImage(image, 0, 0, w, h));
  try {
    return { rgba: ctx.getImageData(0, 0, w, h).data, w, h };
  } catch {
    // A cross-origin photo without CORS: can't read its pixels, so no glass for it.
    return null;
  }
}

function readable(image: HTMLImageElement): boolean {
  const c = document.createElement('canvas');
  c.width = 1;
  c.height = 1;
  const ctx = c.getContext('2d');
  if (!ctx) return false;
  try {
    ctx.drawImage(image, 0, 0, 1, 1);
    ctx.getImageData(0, 0, 1, 1);
    return true;
  } catch {
    return false;
  }
}

const copies = new Map<string, Promise<HTMLImageElement | null>>();

/**
 * The same photo at its own URL (`?cors=1`) for the CORS read. The plain URL is shown by `<img>`
 * without CORS, so both the browser cache and Cloudflare's edge cache (which ignores
 * `Vary: Origin`) can hold a copy with no Access-Control-Allow-Origin; a CORS read of that copy
 * fails. The variant is only ever fetched with CORS, so its cached copies always carry the header
 * (R2 bucket wildcard-images allows any origin, GET/HEAD).
 */
export function corsUrl(url: string): string {
  if (!/^https?:/i.test(url)) return url;
  try {
    const u = new URL(url);
    if (typeof location !== 'undefined' && u.origin === location.origin) return url;
    u.searchParams.set('cors', '1');
    return u.toString();
  } catch {
    return url;
  }
}

/**
 * The photo in a form whose pixels can be read (for the glass maps and the AR model). The app
 * loads photos without CORS (so a CDN without CORS headers still shows them); when that leaves
 * the pixels locked (a photo from another origin), this fetches a CORS copy just for reading.
 * Null if the CDN doesn't allow it: callers fall back to the flat photo.
 */
export function readableImage(image: HTMLImageElement): Promise<HTMLImageElement | null> {
  if (readable(image)) return Promise.resolve(image);
  const url = image.currentSrc || image.src;
  const hit = copies.get(url);
  if (hit) return hit;
  const job = fetch(corsUrl(url), { mode: 'cors', credentials: 'omit' })
    .then((r) => (r.ok ? r.blob() : null))
    .then(async (blob) => {
      if (!blob) return null;
      const copy = new Image();
      copy.src = URL.createObjectURL(blob);
      await copy.decode();
      return copy;
    })
    .catch(() => null);
  copies.set(url, job);
  return job;
}

export function surfaceMaps(image: HTMLImageElement): Promise<SurfaceMaps | null> {
  const key = image.currentSrc || image.src;
  const hit = cache.get(key);
  if (hit) return hit;
  const job = readableImage(image).then((source) => new Promise<SurfaceMaps | null>((resolve) => {
    if (!source) return resolve(null);
    const px = pixels(source);
    if (!px) return resolve(null);
    const w = getWorker();
    if (!w) return resolve(buildSurfaceMaps(px.rgba, px.w, px.h));
    const id = nextId++;
    waiting.set(id, resolve);
    w.postMessage({ id, rgba: px.rgba, w: px.w, h: px.h }, [px.rgba.buffer]);
  }));
  cache.set(key, job);
  return job;
}
