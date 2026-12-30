/**
 * ImagePipeline from ItemVisual.swift: loads and caches product cutouts (transparent PNG/WebP),
 * decoding off the main thread, with concurrent requests for the same URL sharing one load.
 * A cache hit can be read synchronously during render.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

/**
 * Draws a photo onto a canvas, or nothing when the browser calls it broken (it failed to load or
 * decode). Chrome then draws nothing; Safari throws InvalidStateError, which would break the whole
 * picture (the shop's pack art, on 2026-12-20's sign-in check). Any other error still throws.
 */
export function drawPhoto(draw: () => void): boolean {
  try {
    draw();
    return true;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'InvalidStateError') return false;
    throw err;
  }
}

const memory = new Map<string, HTMLImageElement>();
const inFlight = new Map<string, Promise<HTMLImageElement | null>>();
const LIMIT = 120;

export function cachedImage(url: string | null | undefined): HTMLImageElement | null {
  return url ? (memory.get(url) ?? null) : null;
}

export function loadImage(url: string): Promise<HTMLImageElement | null> {
  const hit = memory.get(url);
  if (hit) return Promise.resolve(hit);
  const running = inFlight.get(url);
  if (running) return running;
  const task = (async () => {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    // Decoded off the main thread: drawn to a canvas before that, WebKit paints nothing for an
    // async-decoding image (a blank tile). If decode() fails, or hasn't answered 3 s after the
    // photo loaded, the photo is used anyway, set to decode when drawn.
    const ok = await Promise.race([img.decode().then(() => true, () => false), loaded(img).then((l) => (l ? wait(GRACE_MS).then(() => null) : false))]);
    if (ok !== true) {
      if (!(await loaded(img))) return null;
      img.decoding = 'sync';
    }
    if (!img.naturalWidth || !img.naturalHeight) return null;
    if (memory.size >= LIMIT) memory.delete(memory.keys().next().value!);
    memory.set(url, img);
    return img;
  })();
  inFlight.set(url, task);
  void task.finally(() => inFlight.delete(url));
  return task;
}

/** How long a loaded photo waits for decode() before it is used undecoded. */
const GRACE_MS = 3000;
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** True once the image has loaded with pixels, false if it failed (or nothing came in 10 s). */
function loaded(img: HTMLImageElement): Promise<boolean> {
  if (img.complete) return Promise.resolve(img.naturalWidth > 0);
  return new Promise((resolve) => {
    const done = (ok: boolean) => {
      clearTimeout(timer);
      img.removeEventListener('load', onLoad);
      img.removeEventListener('error', onError);
      resolve(ok && img.naturalWidth > 0);
    };
    const onLoad = () => done(true);
    const onError = () => done(false);
    const timer = setTimeout(() => done(false), 10_000);
    img.addEventListener('load', onLoad);
    img.addEventListener('error', onError);
  });
}

/**
 * The image for `url`: `image` once loaded (immediately on a cache hit), `missing` when it was
 * asked for and didn't come, `instant` when it was already in memory on the first render.
 */
export function useImage(url: string | null | undefined): { image: HTMLImageElement | null; missing: boolean; instant: boolean } {
  const [state, setState] = useState(() => ({ url, image: cachedImage(url), missing: false, instant: cachedImage(url) !== null }));
  let current = state;
  if (state.url !== url) {
    current = { url, image: cachedImage(url), missing: false, instant: cachedImage(url) !== null };
    setState(current);
  }
  useEffect(() => {
    if (!url) return;
    let live = true;
    // Through loadImage even when it is in memory by now: another loader (a pack page fetching
    // its rows' photos ahead) can finish between this render and this effect, and a photo that
    // arrived in that gap was never picked up: the row stayed empty for good.
    void loadImage(url).then((image) => {
      // Already showing it (it was in memory at the first render): nothing changes.
      if (live) setState((s) => (s.url === url && !(image && s.image === image) ? { url, image, missing: image === null, instant: false } : s));
    });
    return () => {
      live = false;
    };
  }, [url]);
  return { image: current.image, missing: current.missing, instant: current.instant };
}

/** The element's content size in CSS pixels, kept current with a ResizeObserver. */
export function useSize<T extends HTMLElement>(): [React.RefObject<T | null>, { w: number; h: number }] {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const set = (w: number, h: number) => setSize((s) => (Math.abs(s.w - w) < 0.5 && Math.abs(s.h - h) < 0.5 ? s : { w, h }));
    set(el.clientWidth, el.clientHeight);
    // contentRect is fractional and ignores transforms (a scaled carousel card keeps its size).
    const ro = new ResizeObserver((entries) => {
      const r = entries[entries.length - 1]?.contentRect;
      if (r) set(r.width, r.height);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, size];
}

/** Class names, skipping empties. */
export const cx = (...names: (string | undefined | false)[]) => names.filter(Boolean).join(' ');

/** True when the user asked for reduced motion (iOS: Reduce Motion). */
export function useReducedMotion(): boolean {
  const query = '(prefers-reduced-motion: reduce)';
  const [reduced, setReduced] = useState(() => typeof matchMedia !== 'undefined' && matchMedia(query).matches);
  useEffect(() => {
    const m = matchMedia(query);
    const on = () => setReduced(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return reduced;
}
