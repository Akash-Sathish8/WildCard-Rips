/**
 * OWNER: art. Port of apps/ios/Rip/Features/Rip/Art/PackArt.swift: a pack is a cologne gift box in
 * its tier's colour (PackTheme by tier and palette), banded with satin and closed with a foil
 * seal (2/J/K/A), the pack's best bottle printed on the front. The box is still; light moves over it.
 * Width over height is 0.80 (depth included): give it a width.
 */
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { stillOf } from './items3d';
import type { ItemCard, PackSummary } from '../api/types';
import { alpha, css, WHITE } from './color';
import { archPath, BOX_CLIP, BoxGeometry, drawPackFace, heroImageRect, heroPlate, heroRim, PACK_ASPECT, packArtIsReady, packArtReady } from './drawPack';
import { cachedImage, cx, loadImage, useImage, useReducedMotion, useSize } from './images';
import { cachedFace, cachesFace, drawSoon, storeFace } from './faceCache';
import { EASE_OUT } from '../design/motion';
import { prepare, SvgPath } from './paths';
import { packTheme, type PackTheme } from './packTheme';
import './art.css';

/** How the light on the box behaves: a fixed highlight, or a band sweeping across every few seconds. */
export type PackSheen = 'still' | { idleDelay: number };

export interface PackBoxProps {
  pack: Pick<PackSummary, 'tier' | 'palette' | 'name' | 'slug'>;
  /** The bottle shown on the box front (the pack's best pull), if any. */
  front?: ItemCard | null;
  /**
   * -1…1 tilt for the light on the box; 'css' leaves it to the caller, who moves the band marked
   * `data-tilt-band` with `tiltBandTransform` each frame (no render per frame).
   */
  tilt?: { x: number; y: number } | 'css';
  /**
   * Optional (added by the art port). `{ idleDelay }`: every few seconds a band of light sweeps
   * across; the delay staggers packs that share a screen. Default 'still'.
   */
  sheen?: PackSheen;
  /** Optional (added by the art port): every bottle to show in the window, best first (topItems). */
  heroes?: ItemCard[];
  /** Optional (added by the art port): the window cycles through `heroes` (the pack in the middle of the shelf). */
  rotatesHero?: boolean;
  /**
   * A face not drawn before is drawn over the next frames, not on the mount's (a screen of many
   * boxes: the Vault). Faces drawn ahead with prewarmPackFace show at once.
   */
  deferFace?: boolean;
  className?: string;
  style?: CSSProperties;
}

const ZERO = { x: 0, y: 0 };

export function PackBox({ pack, front, tilt = ZERO, sheen = 'still', heroes, rotatesHero = false, deferFace = false, className, style }: PackBoxProps) {
  const theme = packTheme(pack.tier, pack.palette);
  const [box, size] = useSize<HTMLDivElement>();
  const W = size.w;
  const H = size.w / PACK_ASPECT;
  const url = stillOf(front);
  const { image: hero, missing, instant } = useImage(url);
  const heroUrls = (heroes ?? []).map((i) => stillOf(i)).filter((u): u is string => !!u);
  // The box has its bottle window from the first frame when a photo is coming: the photo
  // arriving changes nothing but the bottle (it used to be a second box, with the seal in the
  // middle and the name lower, cross-fading into this one: 12 Dec 2026 user test, speed-08).
  const windowed = hero !== null || (url !== null && !missing);
  // Showing several bottles in turn: asked for, more than one to show, and the first one in.
  const cycling = rotatesHero && heroUrls.length > 1 && hero !== null;
  // The bottle on a layer above the box: while they turn, and one that arrived after the box
  // was drawn (it fades in alone). A photo already in memory is printed on the box itself.
  const layered = hero !== null && url !== null && (cycling || !instant);

  return (
    <div
      ref={box}
      className={cx('art-box', className)}
      style={style}
      role="img"
      aria-label={`${pack.name} pack`}
      data-front={hero ? 'bottle' : windowed ? 'window' : 'seal'}
    >
      {W > 0 ? (
        <>
          <PackFace theme={theme} name={pack.name} hero={hero} drawsHero={!layered} windowed={windowed} w={W} h={H} defer={deferFace} />
          {layered ? <RotatingHero theme={theme} urls={cycling ? heroUrls : [url]} arrives={!instant} w={W} h={H} /> : null}
          <Sheen theme={theme} tilt={tilt} sheen={sheen} w={W} h={H} />
        </>
      ) : null}
    </div>
  );
}

/** A theme's identity for the face cache (packTheme hands out one object per tier and palette). */
const themeIds = new WeakMap<PackTheme, number>();
let lastThemeId = 0;
const themeId = (t: PackTheme) => {
  let id = themeIds.get(t);
  if (id === undefined) themeIds.set(t, (id = ++lastThemeId));
  return id;
};
const dpr = () => Math.max(1, Math.min(window.devicePixelRatio || 1, 3));

/**
 * Everything a face is drawn from, as one string. The size to the whole point: the same box
 * measures 154.44 one time and 154 the next (the carousel's first layout), and a face a fraction
 * of a point off is shown scaled to fit.
 */
function faceKey(theme: PackTheme, name: string, hero: HTMLImageElement | null, drawsHero: boolean, windowed: boolean, w: number, h: number): string {
  return [themeId(theme), name, hero?.src ?? '', drawsHero ? 1 : 0, windowed ? 1 : 0, Math.round(w), Math.round(h), dpr()].join('|');
}

/** Draws a face offscreen and keeps it. */
function renderFace(key: string, theme: PackTheme, name: string, hero: HTMLImageElement | null, drawsHero: boolean, windowed: boolean, w: number, h: number): HTMLCanvasElement | null {
  const face = document.createElement('canvas');
  const ctx = prepare(face, w, h);
  if (!ctx) return null;
  drawPackFace(ctx, w, h, { theme, name, hero, drawsHero, window: windowed });
  storeFace(key, face);
  return face;
}

/**
 * Draws a small box's face ahead of time, as a PackBox of width `w` would show it with its photo
 * in memory: a box mounted later shows it with one blit. Resolves when it is kept (or can't be).
 */
export async function prewarmPackFace(pack: Pick<PackSummary, 'tier' | 'palette' | 'name'>, front: ItemCard | null | undefined, w: number): Promise<void> {
  if (!cachesFace(w)) return;
  await packArtReady();
  const url = stillOf(front);
  const hero = url ? await loadImage(url) : null;
  // As PackBox derives them for a photo already in memory (or one that failed, or none).
  const windowed = hero !== null;
  const theme = packTheme(pack.tier, pack.palette);
  const h = w / PACK_ASPECT;
  const key = faceKey(theme, pack.name, hero, true, windowed, w, h);
  if (!cachedFace(key)) renderFace(key, theme, pack.name, hero, true, windowed, w, h);
}

function PackFace({ theme, name, hero, drawsHero, windowed, w, h, defer }: { theme: PackTheme; name: string; hero: HTMLImageElement | null; drawsHero: boolean; windowed: boolean; w: number; h: number; defer: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  // The type is the brand's (Inter Tight, the wordmark), which a canvas only gets once
  // they have loaded: the box is drawn then, never with a stand-in face baked into it.
  const [artReady, setArtReady] = useState(packArtIsReady);
  useEffect(() => {
    if (artReady) return;
    let live = true;
    void packArtReady().then(() => live && setArtReady(true));
    return () => {
      live = false;
    };
  }, [artReady]);
  useLayoutEffect(() => {
    const el = canvas.current;
    if (!el || !artReady) return;
    if (!cachesFace(w)) {
      const ctx = prepare(el, w, h);
      if (ctx) drawPackFace(ctx, w, h, { theme, name, hero, drawsHero, window: windowed });
      el.dataset.drawn = '';
      return;
    }
    const key = faceKey(theme, name, hero, drawsHero, windowed, w, h);
    const show = (face: HTMLCanvasElement | null) => {
      const ctx = face && prepare(el, w, h);
      if (!ctx || !face) return;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(face, 0, 0, el.width, el.height);
      el.dataset.drawn = '';
    };
    const kept = cachedFace<HTMLCanvasElement>(key);
    if (kept) return show(kept);
    const draw = () => show(cachedFace<HTMLCanvasElement>(key) ?? renderFace(key, theme, name, hero, drawsHero, windowed, w, h));
    if (defer) return drawSoon(draw);
    draw();
  }, [theme, name, hero, drawsHero, windowed, w, h, artReady, defer]);
  // A photo that came after the box was drawn shows on its own layer; the next time this box
  // mounts the photo is in memory and printed on the face. That face is drawn now, while idle, so
  // coming back to this shelf (from the Vault) is a blit, not a draw.
  useEffect(() => {
    if (drawsHero || !hero || !artReady || !cachesFace(w)) return;
    const key = faceKey(theme, name, hero, true, windowed, w, h);
    if (cachedFace(key)) return;
    const run = () => {
      if (!cachedFace(key)) renderFace(key, theme, name, hero, true, windowed, w, h);
    };
    if (typeof requestIdleCallback !== 'function') {
      const t = window.setTimeout(run, 500);
      return () => clearTimeout(t);
    }
    const id = requestIdleCallback(run, { timeout: 3000 });
    return () => cancelIdleCallback(id);
  }, [theme, name, hero, drawsHero, windowed, w, h, artReady]);
  return <canvas ref={canvas} style={{ position: 'absolute', left: 0, top: 0, width: w, height: h }} aria-hidden="true" />;
}

/** Where the standing highlight sits for a tilt: it slides across the box and a little down. */
export function tiltBandTransform(w: number, h: number, tilt: { x: number; y: number }): string {
  return `translate(${(w * (-0.18 + tilt.x * 0.42)).toFixed(2)}px, ${(h * tilt.y * 0.08).toFixed(2)}px) rotate(20deg)`;
}

/**
 * Light on the box: a soft highlight that follows the tilt, and (when asked) a band that sweeps
 * across every few seconds. Added onto the box (plus-lighter), cut to its outline.
 */
function Sheen({ theme, tilt, sheen, w, h }: { theme: PackTheme; tilt: { x: number; y: number } | 'css'; sheen: PackSheen; w: number; h: number }) {
  const reduced = useReducedMotion();
  const sweep = useRef<HTMLDivElement>(null);
  const fl = theme.foilLight;
  const background = `linear-gradient(to right, ${css(alpha(fl, 0))} 0%, ${css(alpha(fl, 0.14))} 30%, ${css(alpha(WHITE, 0.3))} 50%, ${css(alpha(fl, 0.14))} 70%, ${css(alpha(fl, 0))} 100%)`;
  const band: CSSProperties = { position: 'absolute', left: w * 0.25, top: -h * 0.3, width: w * 0.5, height: h * 1.6, background };
  const delay = sheen === 'still' ? null : sheen.idleDelay;

  useEffect(() => {
    const el = sweep.current;
    if (!el || delay === null || reduced) return;
    // phaseAnimator: rest off the left edge 1.4 s (+ delay), sweep across in 1.3 s (ease in-out),
    // rest out of sight 3.4 s, slip back unseen, and again.
    const wait = 1.4 + delay;
    const total = wait + 1.3 + 3.4 + 0.01;
    const at = (x: number) => `translateX(${x}px) rotate(20deg)`;
    const anim = el.animate(
      [
        { offset: 0, transform: at(-w * 1.15) },
        { offset: wait / total, transform: at(-w * 1.15), easing: 'cubic-bezier(0.42, 0, 0.58, 1)' },
        { offset: (wait + 1.3) / total, transform: at(w * 1.15) },
        { offset: (wait + 1.3 + 3.4) / total, transform: at(w * 1.15) },
        { offset: 1, transform: at(-w * 1.15) },
      ],
      { duration: total * 1000, iterations: Infinity },
    );
    return () => anim.cancel();
  }, [delay, reduced, w]);

  return (
    <div style={{ position: 'absolute', left: 0, top: 0, width: w, height: h, clipPath: BOX_CLIP, mixBlendMode: 'plus-lighter', pointerEvents: 'none', overflow: 'hidden' }} aria-hidden="true">
      {/* The standing highlight. */}
      <div
        style={{
          ...band,
          opacity: 0.45,
          transform: tilt === 'css' ? tiltBandTransform(w, h, ZERO) : tiltBandTransform(w, h, tilt),
          willChange: tilt === 'css' ? 'transform' : undefined,
        }}
        data-tilt-band={tilt === 'css' ? `${w} ${h}` : undefined}
      />
      {delay !== null && !reduced ? <div ref={sweep} style={{ ...band, transform: `translateX(${-w * 1.15}px) rotate(20deg)` }} /> : null}
    </div>
  );
}

/**
 * The window showing the pack's best bottles in turn: each holds for a moment, then the next
 * rises into place. Starts on the best one, the same bottle the still box shows. With one photo
 * it is that bottle alone. `arrives`: the first bottle fades into the empty window (its photo
 * came after the box was drawn); otherwise it is simply there.
 */
function RotatingHero({ theme, urls, arrives, w, h }: { theme: PackTheme; urls: string[]; arrives: boolean; w: number; h: number }) {
  const reduced = useReducedMotion();
  // The bottles already in memory, from the first render: the box is redrawn without its bottle
  // the moment this takes over, so the window is never empty for a frame.
  const [images, setImages] = useState<HTMLImageElement[]>(() => {
    const cached = urls.map((u) => cachedImage(u));
    return cached.every(Boolean) ? (cached as HTMLImageElement[]) : cached[0] ? [cached[0]] : [];
  });
  const [index, setIndex] = useState(0);
  const [previous, setPrevious] = useState<number | null>(null);
  const key = urls.join('\n');
  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setInterval> | undefined;
    void (async () => {
      const loaded: HTMLImageElement[] = [];
      for (const url of key.split('\n')) {
        const img = await loadImage(url);
        if (img) loaded.push(img);
      }
      if (!live) return;
      setImages(loaded);
      setIndex(0);
      setPrevious(null);
      if (loaded.length < 2) return;
      let i = 0;
      timer = setInterval(() => {
        setPrevious(i);
        i = (i + 1) % loaded.length;
        setIndex(i);
      }, 2400);
    })();
    return () => {
      live = false;
      if (timer) clearInterval(timer);
    };
  }, [key]);

  const box = new BoxGeometry(w, h);
  const plate = heroPlate(box.front, box.lid);
  const r = plate.rect;
  const clip = `path('${archPath({ x: 0, y: 0, w: r.w, h: r.h }, plate.topRadius, plate.bottomRadius, plate.line, new SvgPath()).d}')`;

  // The same rim light the box prints round a still bottle.
  const rim = heroRim(theme, r.w);
  const filter = rim ? `drop-shadow(0 0 ${rim.blur.toFixed(2)}px ${rim.color})` : undefined;
  const frame = (img: HTMLImageElement) => {
    const ir = heroImageRect({ x: 0, y: 0, w: r.w, h: r.h }, img.naturalWidth, img.naturalHeight);
    return { position: 'absolute', left: ir.x, top: ir.y, width: ir.w, height: ir.h, transformOrigin: '50% 100%', filter } as const;
  };

  return (
    <div style={{ position: 'absolute', left: r.x, top: r.y, width: r.w, height: r.h, clipPath: clip, pointerEvents: 'none' }} aria-hidden="true">
      {/* One element per photo, keyed by the photo: the one going out is the same element that
          came in (its fade turns around from where it is), never a fresh copy that has to load. */}
      {images.map((img, i) =>
        i === index || i === previous ? (
          <HeroImage
            key={i}
            src={img.src}
            style={{ ...frame(img), zIndex: i === index ? 1 : 0 }}
            mode={i === index ? (previous === null ? (arrives ? 'arrive' : 'still') : 'in') : 'out'}
            reduced={reduced}
            h={r.h}
          />
        ) : null,
      )}
    </div>
  );
}

function HeroImage({ src, style, mode, reduced, h }: { src: string; style: CSSProperties; mode: 'still' | 'arrive' | 'in' | 'out'; reduced: boolean; h: number }) {
  const ref = useRef<HTMLImageElement>(null);
  // Arriving plays once, when the element appears: a resize doesn't fade the bottle again.
  const arriving = useRef(mode === 'arrive');
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || mode === 'still') return;
    if (mode === 'arrive') {
      if (!arriving.current) return;
      arriving.current = false;
      // Motion.fade (200 ms, ease-out): light settling on the bottle, nothing moves.
      el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: 'ease-out' });
      return;
    }
    const easing = EASE_OUT;
    const frames: Keyframe[] =
      mode === 'in'
        ? reduced
          ? [{ opacity: 0 }, { opacity: 1 }]
          : [
              { opacity: 0, transform: `translateY(${h * 0.08}px) scale(0.94)` },
              { opacity: 1, transform: 'none' },
            ]
        : reduced
          ? [{ opacity: 1 }, { opacity: 0 }]
          : [
              { opacity: 1, transform: 'none' },
              { opacity: 0, transform: 'scale(1.04)' },
            ];
    const a = el.animate(frames, { duration: 600, easing, fill: 'forwards' });
    return () => a.cancel();
  }, [mode, reduced, h]);
  return <img ref={ref} src={src} alt="" style={style} draggable={false} />;
}

