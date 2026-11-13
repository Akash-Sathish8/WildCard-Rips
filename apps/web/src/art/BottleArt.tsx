/**
 * Port of BottleArt.swift's view: the procedural bottle, at aspect 0.72, fitted into its box.
 * Like SwiftUI's `.aspectRatio(0.72, contentMode: .fit)` inside ItemVisual's bottom-aligned
 * ZStack, the bottle stands on the box's bottom edge, centred across it.
 */
import { useLayoutEffect, useRef, type CSSProperties } from 'react';
import type { BottleSpec } from './bottle';
import { BOTTLE_ASPECT, drawBottle, type Tilt } from './drawBottle';
import { prepare } from './paths';
import { cx, useSize } from './images';
import './art.css';

export interface BottleArtProps {
  spec: BottleSpec;
  /** -1…1 device tilt; moves highlights and tips the liquid. */
  tilt?: Tilt;
  /** Extra liquid lean, -1…1, on top of tilt (the swing after a flip). */
  slosh?: number;
  /** Where the bottle sits in a box that isn't 0.72: on the bottom edge (default) or centred. */
  align?: 'bottom' | 'center';
  className?: string;
  style?: CSSProperties;
}

const ZERO: Tilt = { x: 0, y: 0 };

export function BottleArt({ spec, tilt = ZERO, slosh = 0, align = 'bottom', className, style }: BottleArtProps) {
  const [box, size] = useSize<HTMLDivElement>();
  const canvas = useRef<HTMLCanvasElement>(null);
  // With no height to fit into (a width-only box), the bottle takes its natural height.
  const fit = size.h > 0 ? fitAspect(size.w, size.h, BOTTLE_ASPECT) : { w: size.w, h: size.w / BOTTLE_ASPECT };

  useLayoutEffect(() => {
    const el = canvas.current;
    if (!el || fit.w <= 0 || fit.h <= 0) return;
    const ctx = prepare(el, fit.w, fit.h);
    if (ctx) drawBottle(ctx, spec, fit.w, fit.h, tilt, slosh);
  }, [spec, tilt.x, tilt.y, slosh, fit.w, fit.h]);

  return (
    <div ref={box} className={cx('art-bottle', className)} style={{ minHeight: size.h > 0 ? undefined : fit.h, ...style }} aria-hidden="true">
      <canvas
        ref={canvas}
        style={{
          position: 'absolute',
          left: (size.w - fit.w) / 2,
          top: align === 'bottom' ? size.h - fit.h : (size.h - fit.h) / 2,
          width: fit.w,
          height: fit.h,
        }}
      />
    </div>
  );
}

/** The largest w×h with w/h = aspect inside the box (contentMode .fit). */
export function fitAspect(w: number, h: number, aspect: number): { w: number; h: number } {
  if (w <= 0 || h <= 0) return { w: 0, h: 0 };
  return w / h > aspect ? { w: h * aspect, h } : { w, h: w / aspect };
}
