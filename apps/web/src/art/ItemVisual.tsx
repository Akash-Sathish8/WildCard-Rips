/**
 * OWNER: art. An item, as its own 3D model shows it (art/items3d.ts): the model's still, fitted and
 * standing on the foot of its box, and with `live` the model itself in the same place, to turn and
 * open by hand (LiveItem.tsx, three.js, loaded only then). An item with no model is a gift
 * box, in 3D too. One whose still can't be fetched is that box as well, from the app itself.
 * The still arrives with a short fade from its foot. Bottom-aligned in its box.
 */
import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type CSSProperties, type Ref } from 'react';
import { fullItemLabel } from '../lib/itemLabel';
import type { ItemCard } from '../api/types';
import { alpha, WHITE } from './color';
import { cx, drawPhoto, useImage, useReducedMotion, useSize } from './images';
import { fitPhoto } from './fit';
import { giftHere, modelOf, shownModel, stillOf } from './items3d';
import { liveModule, loadLive, prepareLive } from './live';
import { linear, prepare } from './paths';
import './art.css';

/** Room the live item has round the box, as shares of the box's width and height: a cap comes off, a wallet opens. */
export interface LiveRoom {
  x: number;
  top: number;
  bottom: number;
}

export interface ItemVisualProps {
  item: ItemCard;
  /** -1…1 lean from device or pointer tilt. */
  tilt?: { x: number; y: number };
  /** 0…1: how strongly the surface under the item mirrors it. */
  reflection?: number;
  /** Moves a band of light across the item without a render (the vault sweeps it every frame). */
  glintRef?: Ref<GlintHandle>;
  /** In a list: the small still. */
  small?: boolean;
  /** As it comes out of a rip: a LEGO set in its box, to be swiped away once live. */
  boxed?: boolean;
  /** Small tiles: the least width (px) a thin item is drawn at (see fitPhoto). */
  minWidth?: number;
  /** The item itself, in 3D, in the still's place once it is ready. One at a time on screen. */
  live?: LiveRoom | null;
  /** The live item is there (true), or gone. */
  onLive?: (on: boolean) => void;
  /** Two or three words on what to try with the live item; '' once done. */
  onHint?: (hint: string) => void;
  /** The live item's box is gone and the set is there instead (`boxed`). */
  onUnboxed?: () => void;
  className?: string;
  style?: CSSProperties;
}

/** The glint, driven from outside React (see `glintRef`): 0 off the left edge … 1 off the right; null = none. */
export interface GlintHandle {
  set(glint: number | null): void;
}

const ZERO = { x: 0, y: 0 };

export function ItemVisual({ item, tilt = ZERO, reflection = 0, glintRef, small = false, boxed = false, minWidth = 0, live = null, onLive, onHint, onUnboxed, className, style }: ItemVisualProps) {
  const model = shownModel(item);
  const own = useImage(stillOf(item, small ? 'small' : boxed ? 'boxed' : undefined));
  const gift = useImage(own.missing || !model ? giftHere : null);
  const { image, instant } = own.image ? own : gift;
  // Its model from now on, not from when the still is in.
  const wanted = live ? model : null;
  useEffect(() => {
    if (wanted) prepareLive(wanted);
  }, [wanted]);
  return (
    <div className={cx('art-visual', className)} style={style} data-gift={own.missing || !modelOf(item) || undefined} aria-hidden={live ? undefined : true}>
      {image ? (
        <div className={`art-layer${instant ? '' : ' art-blur-in'}`}>
          <Still image={image} tilt={tilt} reflection={reflection} glintRef={glintRef} minWidth={minWidth} live={live} boxed={boxed} present={boxed && item.categoryId === 'fragrances'} model={model} title={fullItemLabel(item)} onLive={onLive} onHint={onHint} onUnboxed={onUnboxed} />
        </div>
      ) : null}
    </div>
  );
}

/** The still on its stage: fitted, bottom-aligned, leaning slightly with the device. */
function Still({
  image,
  tilt,
  reflection,
  glintRef,
  minWidth,
  live,
  boxed,
  present,
  model,
  title,
  onLive,
  onHint,
  onUnboxed,
}: {
  image: HTMLImageElement;
  tilt: { x: number; y: number };
  reflection: number;
  minWidth: number;
  boxed: boolean;
  present: boolean;
  model: string | null;
  title: string;
} & Pick<ItemVisualProps, 'glintRef' | 'live' | 'onLive' | 'onHint' | 'onUnboxed'>) {
  const [box, size] = useSize<HTMLDivElement>();
  const canvas = useRef<HTMLCanvasElement>(null);
  const mirror = useRef<HTMLCanvasElement>(null);
  const band = useRef<HTMLCanvasElement>(null);
  const [isLive, setLive] = useState(false);
  // Its code, by hand rather than with lazy(): React holds a Suspense reveal back for 300 ms.
  const [code, setCode] = useState(liveModule);
  const asks = !!live && !code;
  useEffect(() => {
    if (!asks) return;
    let here = true;
    void loadLive().then((m) => here && setCode(m), () => {});
    return () => {
      here = false;
    };
  }, [asks]);
  const LiveItem = code?.default;
  const reduced = useReducedMotion();
  // scaledToFit: the largest copy of the still that fits, standing on the bottom edge.
  const { w, h, left, top } = fitPhoto(size, { w: image.naturalWidth, h: image.naturalHeight }, minWidth);
  const said = useRef(onLive);
  said.current = onLive;
  // Not live any more (closed, no WebGL): the still is what is seen.
  const setReady = useRef((on: boolean) => {
    setLive(on);
    said.current?.(on);
  }).current;

  useLayoutEffect(() => {
    const el = canvas.current;
    if (!el || w <= 0 || h <= 0) return;
    const ctx = prepare(el, w, h);
    if (!ctx) return;
    drawPhoto(() => ctx.drawImage(image, 0, 0, w, h));
  }, [image, w, h]);

  // The glint: a hard, narrow highlight travelling across the glass (off the left edge at 0, off
  // the right at 1), on a canvas of its own over the photo, so moving it repaints only the band:
  // the photo's alpha is resampled once per size into `mask`, not every frame.
  const shown = useRef<number | null>(null);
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
  const banded = glintRef !== undefined;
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
  useLayoutEffect(() => paintBand.current(), [image, w, h]);
  useImperativeHandle(
    glintRef,
    () => ({
      set(g: number | null) {
        if (g === shown.current) return;
        shown.current = g;
        paintBand.current();
      },
    }),
    [],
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
          visibility: isLive && live ? 'hidden' : undefined,
        }}
      >
        <canvas ref={canvas} style={{ display: 'block', width: w, height: h }} />
        {banded ? (
          <canvas ref={band} style={{ position: 'absolute', left: 0, top: 0, width: w, height: h, pointerEvents: 'none' }} />
        ) : null}
        {reflection > 0 ? (
          <canvas ref={mirror} style={{ position: 'absolute', left: 0, top: h, width: w, height: h / 2, opacity: reflection, pointerEvents: 'none' }} />
        ) : null}
      </div>
      {live && model && LiveItem && w > 0 ? (
        <LiveItem
          model={model}
          title={title}
          boxed={boxed}
          present={present}
          style={{ left: -size.w * live.x, right: -size.w * live.x, top: -size.h * live.top, bottom: -size.h * live.bottom }}
          spot={{
            x: (left + size.w * live.x) / (size.w * (1 + 2 * live.x)),
            y: (top + size.h * live.top) / (size.h * (1 + live.top + live.bottom)),
            w: w / (size.w * (1 + 2 * live.x)),
            h: h / (size.h * (1 + live.top + live.bottom)),
          }}
          reduced={reduced}
          onReady={setReady}
          onHint={onHint}
          onUnboxed={onUnboxed}
        />
      ) : null}
    </div>
  );
}

