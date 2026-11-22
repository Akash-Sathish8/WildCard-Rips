/**
 * OWNER: art. Port of apps/ios/Rip/Features/Rip/Art/PackArt.swift: a pack is a cologne gift box in
 * its tier's colour (PackTheme by tier and palette), banded with satin and closed with a foil
 * seal (2/J/K/A), the pack's best bottle printed on the front. The box is still; light moves over it.
 * Width over height is 0.80 (depth included): give it a width.
 */
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import type { ItemCard, PackSummary } from '../api/types';
import { alpha, css, WHITE } from './color';
import { archPath, BOX_CLIP, BoxGeometry, drawPackFace, heroImageRect, heroPlate, PACK_ASPECT, packArtIsReady, packArtReady } from './drawPack';
import { cachedImage, cx, loadImage, useImage, useReducedMotion, useSize } from './images';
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
   * -1…1 tilt for the light on the box; 'css' reads it from the `--tilt-x` / `--tilt-y` custom
   * properties an ancestor sets each frame (no render per frame).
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
  className?: string;
  style?: CSSProperties;
}

const ZERO = { x: 0, y: 0 };

export function PackBox({ pack, front, tilt = ZERO, sheen = 'still', heroes, rotatesHero = false, className, style }: PackBoxProps) {
  const theme = packTheme(pack.tier, pack.palette);
  const [box, size] = useSize<HTMLDivElement>();
  const W = size.w;
  const H = size.w / PACK_ASPECT;
  const { image: hero, instant } = useImage(front?.imageUrl ?? null);
  const heroUrls = (heroes ?? []).map((i) => i.imageUrl).filter((u): u is string => !!u);
  // Showing several bottles in turn: asked for, more than one to show, and the first one in.
  const cycling = rotatesHero && heroUrls.length > 1 && hero !== null;

  return (
    <div
      ref={box}
      className={cx('art-box', className)}
      style={style}
      role="img"
      aria-label={`${pack.name} pack`}
    >
      {W > 0 ? (
        <>
          {theme.cartoonInk ? (
            // The ivory look's hard offset shadow, like a sticker lifted off the page.
            <div
              aria-hidden="true"
              style={{ position: 'absolute', left: 0, top: 0, width: W, height: H, clipPath: BOX_CLIP, background: css(alpha(theme.cartoonInk, 0.88)), transform: `translate(${W * 0.028}px, ${W * 0.034}px)` }}
            />
          ) : null}
          {/* The photo arriving: the box with it fades in over the box without it (Motion.fade). */}
          {hero && !instant ? <PackFace key="plain" theme={theme} name={pack.name} hero={null} drawsHero w={W} h={H} fade={false} /> : null}
          <PackFace key={hero ? 'hero' : 'plain'} theme={theme} name={pack.name} hero={hero} drawsHero={!cycling} w={W} h={H} fade={!!hero && !instant} />
          {cycling ? <RotatingHero urls={heroUrls} w={W} h={H} /> : null}
          <Sheen theme={theme} tilt={tilt} sheen={sheen} w={W} h={H} />
        </>
      ) : null}
    </div>
  );
}

function PackFace({ theme, name, hero, drawsHero, w, h, fade }: { theme: PackTheme; name: string; hero: HTMLImageElement | null; drawsHero: boolean; w: number; h: number; fade: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  // The type is the kit's (Russo One, Black Ops One, the wordmark), which a canvas only gets once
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
    const ctx = prepare(el, w, h);
    if (ctx) drawPackFace(ctx, w, h, { theme, name, hero, drawsHero });
  }, [theme, name, hero, drawsHero, w, h, artReady]);
  return <canvas ref={canvas} className={fade ? 'art-fade-in' : undefined} style={{ position: 'absolute', left: 0, top: 0, width: w, height: h }} aria-hidden="true" />;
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
          transform:
            tilt === 'css'
              ? `translate(calc(${w * -0.18}px + var(--tilt-x, 0) * ${w * 0.42}px), calc(var(--tilt-y, 0) * ${h * 0.08}px)) rotate(20deg)`
              : `translate(${w * (-0.18 + tilt.x * 0.42)}px, ${h * tilt.y * 0.08}px) rotate(20deg)`,
          willChange: tilt === 'css' ? 'transform' : undefined,
        }}
      />
      {delay !== null && !reduced ? <div ref={sweep} style={{ ...band, transform: `translateX(${-w * 1.15}px) rotate(20deg)` }} /> : null}
    </div>
  );
}

/**
 * The window showing the pack's best bottles in turn: each holds for a moment, then the next
 * rises into place. Starts on the best one, the same bottle the still box shows.
 */
function RotatingHero({ urls, w, h }: { urls: string[]; w: number; h: number }) {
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

  const frame = (img: HTMLImageElement) => {
    const ir = heroImageRect({ x: 0, y: 0, w: r.w, h: r.h }, img.naturalWidth, img.naturalHeight);
    return { position: 'absolute', left: ir.x, top: ir.y, width: ir.w, height: ir.h, transformOrigin: '50% 100%' } as const;
  };

  return (
    <div style={{ position: 'absolute', left: r.x, top: r.y, width: r.w, height: r.h, clipPath: clip, pointerEvents: 'none' }} aria-hidden="true">
      {previous !== null && images[previous] ? <HeroImage key={`out-${previous}-${index}`} src={images[previous].src} style={frame(images[previous])} mode="out" reduced={reduced} h={r.h} /> : null}
      {images[index] ? <HeroImage key={`in-${index}`} src={images[index].src} style={frame(images[index])} mode={previous === null ? 'still' : 'in'} reduced={reduced} h={r.h} /> : null}
    </div>
  );
}

function HeroImage({ src, style, mode, reduced, h }: { src: string; style: CSSProperties; mode: 'still' | 'in' | 'out'; reduced: boolean; h: number }) {
  const ref = useRef<HTMLImageElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || mode === 'still') return;
    const easing = 'cubic-bezier(0.23, 1, 0.32, 1)';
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

