/**
 * OWNER: art. Port of apps/ios/Rip/Features/Rip/Art/ItemVisual.swift: an item's real photo (a
 * cutout) when it has one; while it loads or when it doesn't, it is drawn by its art kind: the
 * bottle (BottleArt), a product (ProductArt: watch, bag, lipstick, compact, sneaker, ring), or a
 * neutral block (ObjectArt) for kinds this build doesn't know. Glass and liquid
 * are bottle-only. The photo arrives with a short crossfade from its foot, so the swap reads as one
 * object settling in, not two swapping. Bottom-aligned in its box.
 */
import { useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type Ref } from 'react';
import type { ItemCard } from '../api/types';
import { BottleArt } from './BottleArt';
import { bottleSpec, isBottle } from './bottle';
import { ObjectArt } from './ObjectArt';
import { ProductArt } from './products/ProductArt';
import { isProductKind } from './products/productSpec';
import { alpha, WHITE } from './color';
import type { Tilt } from './drawBottle';
import { cx, drawPhoto, useImage, useReducedMotion, useSize } from './images';
import { fitPhoto } from './fit';
import { useGlass, type GlassStyle } from './glass/useGlass';
import { IS_WEBKIT } from '../lib/webkit';
import { layer, linear, prepare } from './paths';
import './art.css';

export interface ItemVisualProps {
  item: ItemCard;
  /** -1…1 lean from device or pointer tilt. */
  tilt?: { x: number; y: number };
  /** -1…1 extra liquid lean on the drawn bottle (the swing after a flip). Optional, added by the art port. */
  slosh?: number;
  /** 0…1: how strongly the surface under the bottle mirrors it. */
  reflection?: number;
  /** Show the drawn bottle while the photo loads (off on the collection's shelves and in list tiles). */
  drawnWhileLoading?: boolean;
  /**
   * Show the drawn bottle when the photo was asked for and didn't come. Off in list tiles: the
   * tile stays plain rather than show a generic bottle beside a real name. An item with no photo
   * at all is always drawn.
   */
  drawnWhenMissing?: boolean;
  /** 0…1: a band of light crossing the glass; null = none. */
  glint?: number | null;
  /**
   * Moves the glint without a render (the vault sweeps it every frame): `set(g)` repaints only
   * the band's own canvas. Takes over from `glint` once used.
   */
  glintRef?: Ref<GlintHandle>;
  /**
   * Draw the photo as glass (WebGL2): lens, lit rim, key light, a liquid that stays level, and
   * the glint bending around the curve. null/absent = the flat photo. Falls back to the flat
   * photo when WebGL2 isn't there.
   */
  glass?: GlassStyle | null;
  /** Small tiles: the least width (px) a thin cutout is drawn at (see fitPhoto). */
  minWidth?: number;
  className?: string;
  style?: CSSProperties;
}

/** The glint, driven from outside React (see `glintRef`). */
export interface GlintHandle {
  set(glint: number | null): void;
  /** An impulse to the liquid (rad/s) when the bottle itself moves suddenly. Glass only. */
  kick(impulse: number): void;
  /** The light around the glass right now, 0…1 per channel. Glass only. */
  env(color: [number, number, number], strength: number): void;
}

const ZERO: Tilt = { x: 0, y: 0 };
/** Longest the drawing waits for its fade-out's end (--dur-snappy, 280 ms, plus a late start). */
const SWAP_FALLBACK_MS = 600;

export function ItemVisual({ item, tilt = ZERO, slosh = 0, reflection = 0, drawnWhileLoading = true, drawnWhenMissing = true, glint = null, glintRef, glass = null, minWidth = 0, className, style }: ItemVisualProps) {
  const bottle = isBottle(item);
  const spec = useMemo(() => bottleSpec(item), [item]);
  const { image, missing, instant } = useImage(item.imageUrl);
  const drawn = !image && (!item.imageUrl || (missing ? drawnWhenMissing : drawnWhileLoading));

  // Keep the drawing on screen while the photo blurs in over it, then let it go.
  const [leaving, setLeaving] = useState(false);
  const wasDrawn = useRef(drawn);
  useLayoutEffect(() => {
    if (wasDrawn.current && !drawn && image && !instant) {
      setLeaving(true);
      // Gone when its fade ends (onAnimationEnd); this only covers a fade that never runs.
      const t = setTimeout(() => setLeaving(false), SWAP_FALLBACK_MS);
      wasDrawn.current = drawn;
      return () => clearTimeout(t);
    }
    wasDrawn.current = drawn;
  }, [drawn, image, instant]);

  return (
    <div className={cx('art-visual', className)} style={style} aria-hidden="true">
      {drawn || leaving ? (
        <div className={`art-layer${leaving ? ' art-blur-out' : ''}`} onAnimationEnd={leaving ? (e) => e.target === e.currentTarget && setLeaving(false) : undefined}>
          {bottle ? (
            <BottleArt spec={spec} tilt={tilt} slosh={slosh} />
          ) : isProductKind(item.display.art.kind) ? (
            <ProductArt item={item} kind={item.display.art.kind} />
          ) : (
            <ObjectArt item={item} />
          )}
        </div>
      ) : null}
      {image ? (
        <div className={`art-layer${instant ? '' : ' art-blur-in'}`}>
          <PhotoBottle image={image} tilt={tilt} reflection={reflection} glint={glint} glintRef={glintRef} glass={bottle && !IS_WEBKIT ? glass : null} minWidth={minWidth} />
        </div>
      ) : null}
    </div>
  );
}

/**
 * A product cutout standing on the stage: fitted, bottom-aligned, leaning slightly with the
 * device, with a band of light that slides across the glass as it tilts.
 */
function PhotoBottle({
  image,
  tilt,
  reflection,
  glint,
  glintRef,
  glass,
  minWidth,
}: {
  image: HTMLImageElement;
  tilt: Tilt;
  reflection: number;
  glint: number | null;
  glintRef?: Ref<GlintHandle>;
  glass: GlassStyle | null;
  minWidth: number;
}) {
  const [box, size] = useSize<HTMLDivElement>();
  const canvas = useRef<HTMLCanvasElement>(null);
  const mirror = useRef<HTMLCanvasElement>(null);
  const band = useRef<HTMLCanvasElement>(null);
  const glassCanvas = useRef<HTMLCanvasElement>(null);
  const reduced = useReducedMotion();
  // scaledToFit: the largest copy of the photo that fits, standing on the bottom edge.
  const { w, h, left, top } = fitPhoto(size, { w: image.naturalWidth, h: image.naturalHeight }, minWidth);
  const lit = useGlass(glassCanvas, image, { w, h }, glass, tilt, reduced, glint);

  useLayoutEffect(() => {
    const el = canvas.current;
    if (!el || w <= 0 || h <= 0) return;
    const ctx = prepare(el, w, h);
    if (!ctx) return;
    drawPhoto(() => ctx.drawImage(image, 0, 0, w, h));
    // Light on the glass only: drawn on its own layer, cut to the photo's alpha.
    const light = layer(ctx, w, h);
    if (!light) return;
    const o = tilt.x * 0.3;
    // topLeading → bottomTrailing across the photo's frame.
    light.save();
    light.fillStyle = linear(light, 0, 0, w, h, [
      [alpha(WHITE, 0), Math.max(0, 0.25 + o)],
      [alpha(WHITE, 0.22), Math.min(1, 0.42 + o)],
      [alpha(WHITE, 0), Math.min(1, 0.58 + o)],
    ]);
    light.fillRect(0, 0, w, h);
    light.restore();
    light.save();
    light.globalCompositeOperation = 'destination-in';
    drawPhoto(() => light.drawImage(image, 0, 0, w, h));
    light.restore();
    // On the photo these land as plain white over it, not added (.plusLighter inside the
    // overlay's own layer): measured against the iOS card, additive is twice as far off.
    ctx.drawImage(light.canvas, 0, 0, w, h);
  }, [image, w, h, tilt.x]);

  // The glint: a hard, narrow highlight travelling across the glass (off the left edge at 0, off
  // the right at 1), on a canvas of its own over the photo, so moving it repaints only the band:
  // the photo's alpha is resampled once per size into `mask`, not every frame.
  const shown = useRef<number | null>(glint);
  const mask = useRef<{ image: HTMLImageElement; w: number; h: number; canvas: HTMLCanvasElement } | null>(null);
  /** The photo resampled to the band canvas's pixels (its alpha cuts the band to the glass). */
  const maskFor = (pw: number, ph: number) => {
    const m = mask.current;
    if (m && m.image === image && m.w === pw && m.h === ph) return m.canvas;
    const c = document.createElement('canvas');
    c.width = pw;
    c.height = ph;
    const mc = c.getContext('2d');
    if (!mc) return null;
    mc.imageSmoothingEnabled = true;
    mc.imageSmoothingQuality = 'high';
    drawPhoto(() => mc.drawImage(image, 0, 0, pw, ph));
    mask.current = { image, w: pw, h: ph, canvas: c };
    return c;
  };
  const paintBand = useRef<() => void>(() => {});
  paintBand.current = () => {
    const el = band.current;
    if (!el || w <= 0 || h <= 0) return;
    const ctx = prepare(el, w, h);
    const g = shown.current;
    if (!ctx || g === null) return;
    const gw = w * 0.34;
    const gh = h * 1.6;
    ctx.save();
    ctx.translate(w * (-0.4 + 1.8 * g), h / 2);
    ctx.rotate((18 * Math.PI) / 180);
    ctx.fillStyle = linear(ctx, -gw / 2, 0, gw / 2, 0, [
      [alpha(WHITE, 0), 0],
      [alpha(WHITE, 0.85), 0.5],
      [alpha(WHITE, 0), 1],
    ]);
    ctx.fillRect(-gw / 2, -gh / 2, gw, gh);
    ctx.restore();
    const m = maskFor(el.width, el.height);
    if (!m) return;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'destination-in';
    ctx.drawImage(m, 0, 0);
    ctx.restore();
  };
  const banded = glintRef !== undefined || glint !== null;
  // Make the mask ahead of the first glint (the reveal, the busiest frame there is), once idle.
  useEffect(() => {
    if (!banded || w <= 0 || h <= 0) return;
    const make = () => {
      const el = band.current;
      if (el) maskFor(el.width, el.height);
    };
    const idle = typeof requestIdleCallback === 'function' ? requestIdleCallback(make, { timeout: 1000 }) : null;
    const timer = idle === null ? setTimeout(make, 100) : null;
    return () => {
      if (idle !== null) cancelIdleCallback(idle);
      if (timer !== null) clearTimeout(timer);
    };
    // `maskFor` reads the same image and size.
  }, [banded, image, w, h]);
  useLayoutEffect(() => {
    shown.current = glint;
    paintBand.current();
    lit.control.glint(glint);
  }, [glint, lit.control]);
  useLayoutEffect(() => paintBand.current(), [image, w, h]);
  useImperativeHandle(
    glintRef,
    () => ({
      set(g: number | null) {
        lit.control.glint(g);
        if (g === shown.current) return;
        shown.current = g;
        paintBand.current();
      },
      kick(impulse: number) {
        lit.control.kick(impulse);
      },
      env(color: [number, number, number], strength: number) {
        lit.control.env(color, strength);
      },
    }),
    [lit.control],
  );

  useLayoutEffect(() => {
    const el = mirror.current;
    if (!el || reflection <= 0 || w <= 0 || h <= 0) return;
    // The mirror image: the foot of the bottle, flipped under itself and fading out fast, the
    // way polished wood gives back what stands on it. Only the lower half of the photo shows.
    const ctx = prepare(el, w, h / 2);
    if (!ctx) return;
    ctx.save();
    ctx.translate(0, h);
    ctx.scale(1, -1);
    drawPhoto(() => ctx.drawImage(image, 0, 0, w, h));
    ctx.restore();
    ctx.globalCompositeOperation = 'destination-in';
    ctx.fillStyle = linear(ctx, 0, 0, 0, h / 2, [
      [alpha(WHITE, 1), 0],
      [alpha(WHITE, 0), 1],
    ]);
    ctx.fillRect(0, 0, w, h / 2);
  }, [image, w, h, reflection]);

  // rotation3DEffect(tilt.x * 7°, y axis, anchor .bottom, perspective 0.5)
  const lean = reduced ? 0 : tilt.x * 7;
  const transform = lean ? `perspective(${Math.max(w, h) / 0.5}px) rotateY(${lean}deg)` : undefined;

  return (
    <div ref={box} style={{ position: 'absolute', inset: 0 }}>
      <div
        style={{
          position: 'absolute',
          left,
          top,
          width: w,
          height: h,
          transform,
          transformOrigin: '50% 100%',
        }}
      >
        <canvas ref={canvas} style={{ display: 'block', width: w, height: h }} />
        {banded ? (
          <canvas ref={band} style={{ position: 'absolute', left: 0, top: 0, width: w, height: h, pointerEvents: 'none', visibility: lit.active ? 'hidden' : undefined }} />
        ) : null}
        {glass ? (
          // Over the flat photo (which stays underneath until the glass is ready, and if it never is).
          <canvas ref={glassCanvas} style={{ position: 'absolute', left: 0, top: 0, width: w, height: h, pointerEvents: 'none', opacity: lit.active ? 1 : 0 }} />
        ) : null}
        {reflection > 0 ? (
          <canvas ref={mirror} style={{ position: 'absolute', left: 0, top: h, width: w, height: h / 2, opacity: reflection, pointerEvents: 'none' }} />
        ) : null}
      </div>
    </div>
  );
}

