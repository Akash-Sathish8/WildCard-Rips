/**
 * Port of apps/ios/Rip/Features/Auth/BottleTurntable.swift. First-run hero: bottles turning
 * slowly on a lit turntable, standing right on the page under a warm spotlight (no box, so it sits
 * the same in light and dark). Flick it and it spins with your momentum, then eases back to its
 * idle drift. Reduced motion holds it still (a drag still turns it).
 */
import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import type { ItemCard } from '../../api/types';
import { ItemVisual } from '../../art/ItemVisual';
import { pickShowcase, preloadImages, useShowcase } from '../onboarding/showcase';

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
  imageUrl: null,
  imageCredit: null,
  fmvCents: '0',
}));

/** Seconds since 2001-01-01, the clock SwiftUI's TimelineView hands the ring: same phase as iOS at the same moment. */
const referenceSeconds = () => (performance.timeOrigin + performance.now()) / 1000 - 978_307_200;

/** Apple's momentum projection (Motion.project): where a flick would come to rest, in px. */
const project = (velocity: number, rate = 0.994) => ((velocity / 1000) * rate) / (1 - rate);

/** spring(response: 1.1, dampingFraction: 1): critically damped, from rest. */
const SPRING_OMEGA = (2 * Math.PI) / 1.1;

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
  const slots = useRef<(HTMLDivElement | null)[]>([]);
  /** Per-bottle brightness filters (SwiftUI's .brightness adds to each channel; CSS brightness() multiplies). */
  const shades = useRef<(SVGFEComponentTransferElement | null)[]>([]);
  const filterId = useId().replace(/:/g, '');
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const dark = usePrefersDark();
  const reduceMotion = usePrefersReducedMotion();

  // Real cutouts once they've all loaded; the drawn bottles until then.
  const showcase = useShowcase();
  const [photos, setPhotos] = useState<ItemCard[] | null>(null);
  useEffect(() => {
    const items = pickShowcase(showcase.data, PHOTO_KEYS);
    if (!items) return;
    let live = true;
    void preloadImages(items.map((i) => i.imageUrl!)).then(() => live && setPhotos(items));
    return () => {
      live = false;
    };
  }, [showcase.data]);
  const items = photos ?? DRAWN;

  // Rotation from the user's flicks, in radians, and the spring carrying a release to rest.
  const flick = useRef(0);
  const spring = useRef<{ from: number; to: number; start: number } | null>(null);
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
    const frame = () => {
      const now = performance.now();
      const s = spring.current;
      if (s) {
        const t = (now - s.start) / 1000;
        const k = (1 + SPRING_OMEGA * t) * Math.exp(-SPRING_OMEGA * t);
        flick.current = s.to + (s.from - s.to) * k;
        if (k < 1e-4) {
          flick.current = s.to;
          spring.current = null;
        }
      }
      // About one revolution every 28 seconds when idle.
      const base = (reduceMotion ? 0 : referenceSeconds() * 0.22) + flick.current;
      const { w: width, rx, ry, cy, unitH } = geometry;
      const dpr = window.devicePixelRatio || 1;
      const n = slots.current.length;
      for (let i = 0; i < n; i++) {
        const el = slots.current[i];
        if (!el) continue;
        const theta = base + (i / n) * Math.PI * 2;
        const depth = (Math.sin(theta) + 1) / 2; // 0 far … 1 near
        const scale = 0.6 + 0.4 * depth;
        const snap = (v: number) => Math.round(v * dpr) / dpr;
        const x = width / 2 + Math.cos(theta) * rx;
        const y = cy + Math.sin(theta) * ry;
        // Stand on the track: the bottle's base sits on the ellipse. A photo's frame is the photo
        // itself (scaledToFit at this height), snapped to device pixels the way SwiftUI places it.
        const h = unitH * scale;
        const img = el.firstElementChild instanceof HTMLImageElement ? el.firstElementChild : null;
        const w = img && img.naturalHeight > 0 ? (h * img.naturalWidth) / img.naturalHeight : h;
        const left = snap(x - w / 2);
        const top = snap(y - h);
        el.style.width = `${snap(x + w / 2) - left}px`;
        el.style.height = `${snap(y) - top}px`;
        el.style.transform = `translate(${left}px, ${top}px)`;
        el.style.zIndex = String(Math.round(depth * 1000));
        // Far bottles sink into shadow on dark, and fade toward the page on light.
        el.style.opacity = String(dark ? 0.6 + 0.4 * depth : 0.45 + 0.55 * depth);
        const shade = shades.current[i];
        if (dark && shade) {
          const intercept = String(-0.32 * (1 - depth));
          for (const fn of Array.from(shade.children)) fn.setAttribute('intercept', intercept);
          el.style.filter = `url(#${filterId}-${i})`;
        } else {
          el.style.filter = '';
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
  }, [geometry, dark, reduceMotion, items]);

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
    spring.current = { from: flick.current, to: flick.current + momentum, start: performance.now() };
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
        {items.map((item, i) => (
          <filter key={item.id} id={`${filterId}-${i}`} colorInterpolationFilters="sRGB">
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
      {geometry && (
        <div className="turntable-ring" key={photos ? 'photos' : 'drawn'} aria-hidden="true">
          {items.map((item, i) => (
            <div
              key={item.id}
              ref={(el) => {
                slots.current[i] = el;
              }}
              className="turntable-slot"
            >
              {/*
                Photos are the plain cutouts, as iOS draws them here (Image, not ItemVisual: no glass
                sheen). No reflection either: BottleTurntable.swift draws one, but it offsets the
                flipped copy twice (scaleEffect anchored at the bottom, then .offset(y: h)), so it
                falls outside its own mask and never shows on iOS.
              */}
              {photos ? (
                <img
                  className="turntable-photo"
                  src={item.imageUrl!}
                  alt=""
                  draggable={false}
                  onLoad={() => stage.current?.dispatchEvent(new Event('turntable:kick'))}
                />
              ) : (
                <ItemVisual item={item} style={{ width: '100%', height: '100%' }} />
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
