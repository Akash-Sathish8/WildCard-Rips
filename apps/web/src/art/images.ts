/**
 * ImagePipeline from ItemVisual.swift: loads and caches product cutouts (transparent PNG/WebP),
 * decoding off the main thread, with concurrent requests for the same URL sharing one load.
 * A cache hit can be read synchronously during render.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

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
    try {
      await img.decode();
    } catch {
      return null;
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
    if (!url || cachedImage(url)) return;
    let live = true;
    void loadImage(url).then((image) => {
      if (live) setState((s) => (s.url === url ? { url, image, missing: image === null, instant: false } : s));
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
    const set = (w: number, h: number) => setSize((s) => (s.w === w && s.h === h ? s : { w, h }));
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
