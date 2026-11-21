/**
 * Port of apps/ios/Rip/Features/Auth/BottleTurntable.swift. First-run hero: bottles turning
 * slowly on a lit turntable, standing right on the page under a warm spotlight (no box, so it sits
 * the same in light and dark). Flick it and it spins with your momentum, then eases back to its
 * idle drift. Reduced motion holds it still (a drag still turns it).
 */
import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import type { ItemCard } from '../../api/types';
import { loadImage } from '../../art/images';
import { ItemVisual } from '../../art/ItemVisual';
import { pickShowcase, useShowcase } from '../onboarding/showcase';

/** Recognizable bottles, men's and women's: the same six, in the same order, as the iOS app. */
const PHOTO_KEYS = [
  'creed-aventus-edp-100',
  'dior-sauvage-edp-100',
  'maison-francis-kurkdjian-baccarat-rouge-540-edp-70',
  'chanel-bleu-de-chanel-edp-100',
  'parfums-de-marly-layton-edp-125',
  'jean-paul-gaultier-le-male-edt-75',
] as const;

/** Drawn bottles until the photos are in (iOS `bottles`: one per scent family). */
const DRAWN: ItemCard[] = ['woody', 'amber', 'citrus', 'leather', 'aquatic', 'floral'].map((family, i) => ({
  id: `turntable-${i}`,
  categoryId: 'fragrances',
  title: `Turntable ${family}`,
  subtitle: '',
  badges: [],
  facts: [{ label: 'Family', value: family[0]!.toUpperCase() + family.slice(1) }],
  display: { brand: null, name: `Turntable ${family}`, detail: null, highlight: null, scale: 0.9, heightCm: null, art: { kind: 'bottle', hints: { seed: `Turntable ${family}|`, family } } },
  imageUrl: null,
  imageCredit: null,
  fmvCents: '0',
}));

/** Apple's momentum projection (Motion.project): where a flick would come to rest, in px. */
const project = (velocity: number, rate = 0.994) => ((velocity / 1000) * rate) / (1 - rate);

/** spring(response: 1.1, dampingFraction: 1): critically damped. */
const SPRING_OMEGA = (2 * Math.PI) / 1.1;

/**
 * The photos once they're in (decoded), with each one's width over height: kept for the session,
 * so coming back to this screen starts on them instead of swapping again.
 */
let ready: { items: ItemCard[]; aspects: number[] } | null = null;

/** Writes a style only when it changed (most hold still most frames). */
const written = new WeakMap<HTMLElement, Map<string, string>>();
function put(el: HTMLElement, prop: string, value: string) {
  let last = written.get(el);
  if (!last) written.set(el, (last = new Map()));
  if (last.get(prop) === value) return;
  last.set(prop, value);
  el.style.setProperty(prop, value);
}

function usePrefersDark(): boolean {
  const [dark, setDark] = useState(() => matchMedia('(prefers-color-scheme: dark)').matches);
  useEffect(() => {
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const on = () => setDark(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return dark;
}

function usePrefersReducedMotion(): boolean {
  const [reduce, setReduce] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    const mq = matchMedia('(prefers-reduced-motion: reduce)');
    const on = () => setReduce(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return reduce;
}

export function BottleTurntable({ className }: { className?: string }) {
  const stage = useRef<HTMLDivElement>(null);
  /** The bottles' boxes: the drawn ring's and, once they're in, the photos'. Index i of each turns together. */
  const slots = useRef(new Map<string, { el: HTMLDivElement; i: number; aspect: number; ring: 'drawn' | 'photos' }>());
  /** Per-bottle brightness filters (SwiftUI's .brightness adds to each channel; CSS brightness() multiplies). */
  const shades = useRef<(SVGFEComponentTransferElement | null)[]>([]);
  const filterId = useId().replace(/:/g, '');
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const dark = usePrefersDark();
  const reduceMotion = usePrefersReducedMotion();

  // Real cutouts once they've all loaded and decoded; the drawn bottles until then. The photos
  // fade in over the drawn ring, which goes once they're in.
  const showcase = useShowcase();
  const [photos, setPhotos] = useState(ready);
  const [drawnGone, setDrawnGone] = useState(ready !== null);
  useEffect(() => {
    if (photos) return;
    const items = pickShowcase(showcase.data, PHOTO_KEYS);
    if (!items) return;
    let live = true;
    void Promise.all(items.map((i) => loadImage(i.imageUrl!))).then((images) => {
      ready = { items, aspects: images.map((img) => (img ? img.naturalWidth / img.naturalHeight : 1)) };
      if (live) setPhotos(ready);
    });
    return () => {
      live = false;
    };
  }, [showcase.data, photos]);

  // Rotation from the user's flicks, in radians, and the spring carrying a release to rest.
  const flick = useRef(0);
  const spring = useRef<{ to: number; c1: number; c2: number; start: number } | null>(null);
  const drag = useRef<{ id: number; x0: number; start: number; samples: { x: number; t: number }[] } | null>(null);

  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      const r = entry!.contentRect;
      setSize({ w: r.width, h: r.height });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const geometry = useMemo(() => {
    if (!size) return null;
    const { w, h } = size;
    return { w, h, rx: w * 0.35, ry: h * 0.1, cy: h * 0.8, unitH: Math.min(h * 0.5, w * 0.32) };
  }, [size]);

  useEffect(() => {
    if (!geometry) return;
    let raf = 0;
    const n = PHOTO_KEYS.length;
    const order: number[] = Array.from({ length: n }, (_, i) => i);
    const depths = new Array<number>(n).fill(0);
    const frame = (ts: number) => {
      const s = spring.current;
      if (s) {
        // Critically damped, from where the release left the ring and at the speed it was going.
        const t = Math.max(0, (ts - s.start) / 1000);
        const decay = Math.exp(-SPRING_OMEGA * t);
        flick.current = s.to + (s.c1 + s.c2 * t) * decay;
        if (decay < 1e-4) {
          flick.current = s.to;
          spring.current = null;
        }
      }
      // About one revolution every 28 seconds when idle. The clock is seconds since 2001-01-01
      // (SwiftUI's TimelineView date), so the ring is at the same phase as iOS at the same moment.
      const seconds = (performance.timeOrigin + ts) / 1000 - 978_307_200;
      const base = (reduceMotion ? 0 : seconds * 0.22) + flick.current;
      const { w: width, rx, ry, cy, unitH } = geometry;
      const still = reduceMotion && !spring.current && !drag.current;
      const dpr = window.devicePixelRatio || 1;
      const snap = (v: number) => Math.round(v * dpr) / dpr;
      for (let i = 0; i < n; i++) depths[i] = (Math.sin(base + (i / n) * Math.PI * 2) + 1) / 2; // 0 far … 1 near
      // Paint order by depth: rewritten only when two bottles change places.
      order.sort((a, b) => depths[a]! - depths[b]!);
      for (const { el, i, aspect } of slots.current.values()) {
        const theta = base + (i / n) * Math.PI * 2;
        const depth = depths[i]!;
        const scale = 0.6 + 0.4 * depth;
        // Stand on the track: the bottle's base sits on the ellipse. The box is laid out once at
        // full size (a photo's frame is the photo, scaledToFit at that height); the turn only
        // moves and scales it, which the compositor does without a layout or a repaint.
        const x = width / 2 + Math.cos(theta) * rx;
        const y = cy + Math.sin(theta) * ry;
        if (still) {
          // Not turning (Reduce Motion): laid out at its size, snapped to device pixels the way
          // SwiftUI places it, as there's nothing to keep smooth.
          const h = unitH * scale;
          const w = h * aspect;
          const left = snap(x - w / 2);
          const top = snap(y - h);
          put(el, 'width', `${snap(x + w / 2) - left}px`);
          put(el, 'height', `${snap(y) - top}px`);
          el.style.transform = `translate(${left}px, ${top}px)`;
        } else {
          const h = unitH;
          const w = h * aspect;
          put(el, 'width', `${w}px`);
          put(el, 'height', `${h}px`);
          el.style.transform = `translate3d(${x - (w * scale) / 2}px, ${y - h * scale}px, 0) scale(${scale})`;
        }
        put(el, 'z-index', String(order.indexOf(i)));
        // Far bottles sink into shadow on dark, and fade toward the page on light.
        el.style.opacity = String(dark ? 0.6 + 0.4 * depth : 0.45 + 0.55 * depth);
        const shade = shades.current[i];
        if (dark && shade) {
          // An SVG filter runs in software: its brightness moves in steps too small to see, so it
          // is recomputed every few frames, not every frame.
          const intercept = String(Math.round(-0.32 * (1 - depth) * 200) / 200);
          if (shade.getAttribute('data-intercept') !== intercept) {
            shade.setAttribute('data-intercept', intercept);
            for (const fn of Array.from(shade.children)) fn.setAttribute('intercept', intercept);
          }
          put(el, 'filter', `url(#${filterId}-${i})`);
        } else {
          put(el, 'filter', '');
        }
      }
      if (!reduceMotion || spring.current || drag.current) raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    const restart = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(frame);
    };
    const el = stage.current;
    el?.addEventListener('turntable:kick', restart);
    return () => {
      cancelAnimationFrame(raf);
      el?.removeEventListener('turntable:kick', restart);
    };
  }, [geometry, dark, reduceMotion, photos, drawnGone, filterId]);

  const perTurn = () => (geometry ? geometry.w * 0.38 : 150);

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    spring.current = null;
    drag.current = { id: e.pointerId, x0: e.clientX, start: flick.current, samples: [{ x: e.clientX, t: e.timeStamp }] };
    stage.current?.dispatchEvent(new Event('turntable:kick'));
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const dx = e.clientX - d.x0;
    if (!stage.current?.hasPointerCapture(e.pointerId)) {
      if (Math.abs(dx) < 2) return;
      stage.current?.setPointerCapture(e.pointerId);
    }
    // 1:1: a finger-width of drag turns the ring about a finger-width.
    flick.current = d.start + dx / perTurn();
    d.samples.push({ x: e.clientX, t: e.timeStamp });
    while (d.samples.length > 2 && e.timeStamp - d.samples[0]!.t > 100) d.samples.shift();
  };
  const onPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    const first = d.samples[0]!;
    const last = d.samples[d.samples.length - 1]!;
    const dt = (last.t - first.t) / 1000;
    const velocity = dt > 0 && e.timeStamp - last.t < 80 ? (last.x - first.x) / dt : 0;
    const momentum = project(velocity) / perTurn();
    // The spring takes the ring on at the speed the finger left it, so it never stops to restart.
    const to = flick.current + momentum;
    const c1 = flick.current - to;
    spring.current = { to, c1, c2: velocity / perTurn() + SPRING_OMEGA * c1, start: performance.now() };
    stage.current?.dispatchEvent(new Event('turntable:kick'));
  };

  return (
    <div
      ref={stage}
      className={`turntable ${className ?? ''}`}
      role="img"
      aria-label="A turntable of fragrance bottles"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      style={geometry ? ({ '--tt-spot': `${Math.max(geometry.w, geometry.h) * 0.85}px`, '--tt-plinth': `${geometry.w * 0.45}px` } as CSSProperties) : undefined}
    >
      <div className="turntable-spot" aria-hidden="true" />
      <div className="turntable-plinth" aria-hidden="true" />
      <svg className="turntable-rim" aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none">
        <defs>
          <linearGradient id="turntable-rim" x1="0" x2="1" y1="0" y2="0">
            <stop offset="0" stopColor="var(--tt-rim)" stopOpacity="0" />
            <stop offset="0.5" stopColor="var(--tt-rim)" stopOpacity="1" />
            <stop offset="1" stopColor="var(--tt-rim)" stopOpacity="0" />
          </linearGradient>
        </defs>
        <ellipse cx="50" cy="50" rx="49.6" ry="49.4" fill="none" stroke="url(#turntable-rim)" strokeWidth="0.75" vectorEffect="non-scaling-stroke" />
      </svg>
      <svg className="turntable-filters" aria-hidden="true" width="0" height="0">
        {PHOTO_KEYS.map((key, i) => (
          <filter key={key} id={`${filterId}-${i}`} colorInterpolationFilters="sRGB">
            <feComponentTransfer
              ref={(el) => {
                shades.current[i] = el;
              }}
            >
              <feFuncR type="linear" slope="1" intercept="0" />
              <feFuncG type="linear" slope="1" intercept="0" />
              <feFuncB type="linear" slope="1" intercept="0" />
            </feComponentTransfer>
          </filter>
        ))}
      </svg>
      {geometry && !drawnGone && (
        <div className="turntable-ring" aria-hidden="true">
          {DRAWN.map((item, i) => (
            <div key={item.id} ref={slot(slots, `drawn-${i}`, i, 1, 'drawn')} className="turntable-slot">
              <ItemVisual item={item} style={{ width: '100%', height: '100%' }} />
            </div>
          ))}
        </div>
      )}
      {geometry && photos && (
        <div
          className="turntable-ring"
          aria-hidden="true"
          onAnimationEnd={(e) => {
            if (e.target === e.currentTarget) setDrawnGone(true);
          }}
        >
          {photos.items.map((item, i) => (
            <div key={item.id} ref={slot(slots, `photos-${i}`, i, photos.aspects[i] ?? 1, 'photos')} className="turntable-slot">
              {/*
                Photos are the plain cutouts, as iOS draws them here (Image, not ItemVisual: no glass
                sheen). No reflection either: BottleTurntable.swift draws one, but it offsets the
                flipped copy twice (scaleEffect anchored at the bottom, then .offset(y: h)), so it
                falls outside its own mask and never shows on iOS.
              */}
              <img className="turntable-photo" src={item.imageUrl!} alt="" draggable={false} decoding="async" />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** A ref callback that files a bottle's box under `key` while it's mounted. */
function slot(
  slots: { current: Map<string, { el: HTMLDivElement; i: number; aspect: number; ring: 'drawn' | 'photos' }> },
  key: string,
  i: number,
  aspect: number,
  ring: 'drawn' | 'photos',
) {
  return (el: HTMLDivElement | null) => {
    if (el) slots.current.set(key, { el, i, aspect, ring });
    else slots.current.delete(key);
  };
}
