/**
 * Shapes shared by the drawn art: SwiftUI's continuous ("squircle") rounded rectangles,
 * and canvas helpers that mirror SwiftUI's gradients.
 */
import { css, type RGBA } from './color';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A corner's radius along x and along y (equal for round corners). */
export type Corner = number | { rx: number; ry: number };

/** Apple's continuous corner: three cubics per corner (UIBezierPath roundedRect, iOS 7+). */
const SMOOTH: [number, number][] = [
  [1.52866483, 0],
  [1.08849323, 0],
  [0.86840689, 0],
  [0.63149399, 0.074911],
  [0.37282392, 0.16905899],
  [0.16905899, 0.37282392],
  [0.074911, 0.63149399],
  [0, 0.86840689],
  [0, 1.08849323],
  [0, 1.52866483],
];
const K = 0.5522847498;

/** What a path is built into: a Path2D for canvas, or an SvgPath for CSS clip-path. */
export interface PathSink {
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  bezierCurveTo(c1x: number, c1y: number, c2x: number, c2y: number, x: number, y: number): void;
  closePath(): void;
}

/** Builds an SVG path string (`d`), e.g. for `clip-path: path(...)`. */
export class SvgPath implements PathSink {
  d = '';
  private n = (v: number) => Math.round(v * 1000) / 1000;
  moveTo(x: number, y: number) {
    this.d += `M${this.n(x)} ${this.n(y)}`;
  }
  lineTo(x: number, y: number) {
    this.d += `L${this.n(x)} ${this.n(y)}`;
  }
  bezierCurveTo(a: number, b: number, c: number, d: number, x: number, y: number) {
    this.d += `C${this.n(a)} ${this.n(b)} ${this.n(c)} ${this.n(d)} ${this.n(x)} ${this.n(y)}`;
  }
  closePath() {
    this.d += 'Z';
  }
}

/**
 * A corner too tight for Apple's full smoothing (1.528 r along each edge): Figma's squircle
 * construction with the smoothing cut down to the room the corner has, which is what SwiftUI
 * draws for big radii (e.g. the pack's arched plate). Unit radius, in corner-local coordinates
 * (u back along the incoming edge, v along the outgoing one), as a start point and cubics.
 */
function tightCorner(smoothing: number): { start: [number, number]; curves: [number, number][][] } {
  const s = Math.max(0, smoothing);
  const rad = (d: number) => (d * Math.PI) / 180;
  const p = 1 + s;
  const arcMeasure = 90 * (1 - s);
  const L = Math.sin(rad(arcMeasure / 2)) * Math.SQRT2;
  const alpha = (90 - arcMeasure) / 2;
  const p3p4 = Math.tan(rad(alpha / 2));
  const beta = 45 * s;
  const c = p3p4 * Math.cos(rad(beta));
  const d = c * Math.tan(rad(beta));
  const b = (p - L - c - d) / 3;
  const a = 2 * b;
  const e1: [number, number] = [p - a - b - c, d];
  const e2: [number, number] = [d, p - a - b - c];
  // The arc between e1 and e2 on the unit circle centred at (1, 1), as one cubic.
  const theta = rad(arcMeasure);
  const k = (4 / 3) * Math.tan(theta / 4);
  const tangent = (q: [number, number]): [number, number] => {
    const rx = q[0] - 1;
    const ry = q[1] - 1;
    // Perpendicular to the radius, pointing from e1 toward e2 (u falling, v rising).
    const t: [number, number] = [ry, -rx];
    return t[0] * (e2[0] - e1[0]) + t[1] * (e2[1] - e1[1]) >= 0 ? t : [-t[0], -t[1]];
  };
  const t1 = tangent(e1);
  const t2 = tangent(e2);
  return {
    start: [p, 0],
    curves: [
      [[p - a, 0], [p - a - b, 0], e1],
      [[e1[0] + t1[0] * k, e1[1] + t1[1] * k], [e2[0] - t2[0] * k, e2[1] - t2[1] * k], e2],
      [[0, e2[1] + c], [0, e2[1] + b + c], [0, p]],
    ],
  };
}

/**
 * Adds a rounded rectangle to `p`, corners clockwise from top-left. `continuous` is SwiftUI's
 * `.continuous` style. Each corner gets a share of each side in proportion to its radius (so
 * a big corner next to a small one keeps its size); a corner with less room than Apple's
 * smoothing needs is drawn with less smoothing (tightCorner).
 */
export function roundedRect<P extends PathSink>(p: P, r: Rect, corners: [Corner, Corner, Corner, Corner], continuous = true): P {
  const raw = corners.map((c) => ({ rx: Math.max(0, typeof c === 'number' ? c : c.rx), ry: Math.max(0, typeof c === 'number' ? c : c.ry) }));
  // Corner points and the two edge directions out of each corner: a = back along the edge
  // we arrive on, b = forward along the edge we leave on.
  const pts = [
    { c: [r.x, r.y], a: [0, 1], b: [1, 0] },
    { c: [r.x + r.w, r.y], a: [-1, 0], b: [0, 1] },
    { c: [r.x + r.w, r.y + r.h], a: [0, -1], b: [-1, 0] },
    { c: [r.x, r.y + r.h], a: [1, 0], b: [0, -1] },
  ] as const;
  // The room each corner has along x and along y: its share of the two sides it touches.
  const share = (mine: number, other: number, side: number) => (mine + other > 0 ? (side * mine) / (mine + other) : side / 2);
  const room = raw.map((c, i) => {
    // Horizontal neighbour: TL<->TR (0,1), BR<->BL (2,3). Vertical: TL<->BL (0,3), TR<->BR (1,2).
    const h = raw[[1, 0, 3, 2][i]!]!;
    const v = raw[[3, 2, 1, 0][i]!]!;
    return { x: share(c.rx, h.rx, r.w), y: share(c.ry, v.ry, r.h) };
  });
  pts.forEach(({ c, a, b }, i) => {
    const rx = Math.min(raw[i]!.rx, room[i]!.x);
    const ry = Math.min(raw[i]!.ry, room[i]!.y);
    // Radius along a and along b: horizontal directions take rx, vertical ry.
    const ra = a[0] !== 0 ? rx : ry;
    const rb = b[0] !== 0 ? rx : ry;
    const at = (ka: number, kb: number): [number, number] => [c[0] + a[0] * ka * ra + b[0] * kb * rb, c[1] + a[1] * ka * ra + b[1] * kb * rb];
    const go = (q: [number, number]) => (i === 0 ? p.moveTo(...q) : p.lineTo(...q));
    if (ra === 0 || rb === 0) {
      go([c[0], c[1]]);
      return;
    }
    const slack = Math.min(rx > 0 ? room[i]!.x / rx : Infinity, ry > 0 ? room[i]!.y / ry : Infinity) - 1;
    if (continuous && slack >= SMOOTH[0]![0] - 1) {
      go(at(SMOOTH[0]![0], SMOOTH[0]![1]));
      for (let k = 1; k < SMOOTH.length; k += 3) {
        p.bezierCurveTo(...at(...SMOOTH[k]!), ...at(...SMOOTH[k + 1]!), ...at(...SMOOTH[k + 2]!));
      }
    } else if (continuous && slack > 0) {
      const t = tightCorner(slack);
      go(at(...t.start));
      for (const [c1, c2, e] of t.curves) p.bezierCurveTo(...at(...c1!), ...at(...c2!), ...at(...e!));
    } else {
      go(at(1, 0));
      p.bezierCurveTo(...at(1 - K, 0), ...at(0, 1 - K), ...at(0, 1));
    }
  });
  p.closePath();
  return p;
}

export const rrect = (r: Rect, radius: Corner, continuous = true) => roundedRect(new Path2D(), r, [radius, radius, radius, radius], continuous);

export const rectPath = (r: Rect) => {
  const p = new Path2D();
  p.rect(r.x, r.y, r.w, r.h);
  return p;
};

export const polygon = (pts: [number, number][]) => {
  const p = new Path2D();
  pts.forEach(([x, y], i) => (i === 0 ? p.moveTo(x, y) : p.lineTo(x, y)));
  p.closePath();
  return p;
};

export type Stop = [RGBA, number];

/** Evenly spaced stops, like `Gradient(colors:)`. */
export const even = (colors: RGBA[]): Stop[] => colors.map((c, i) => [c, colors.length === 1 ? 0 : i / (colors.length - 1)]);

/** A linear gradient between two points (`.linearGradient(_, startPoint:, endPoint:)`). */
export function linear(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, stops: Stop[]): CanvasGradient {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  addStops(g, stops);
  return g;
}

/** LinearGradient across a frame between unit points (SwiftUI's startPoint/endPoint). */
export function linearIn(ctx: CanvasRenderingContext2D, r: Rect, from: [number, number], to: [number, number], stops: Stop[]): CanvasGradient {
  return linear(ctx, r.x + r.w * from[0], r.y + r.h * from[1], r.x + r.w * to[0], r.y + r.h * to[1], stops);
}

export function radial(ctx: CanvasRenderingContext2D, cx: number, cy: number, radius: number, stops: Stop[]): CanvasGradient {
  const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(radius, 0.0001));
  addStops(g, stops);
  return g;
}

function addStops(g: CanvasGradient, stops: Stop[]) {
  // SwiftUI sorts stops and clamps locations to 0…1.
  const sorted = stops.map(([c, l]) => [c, Math.min(1, Math.max(0, l))] as Stop).sort((a, b) => a[1] - b[1]);
  for (const [c, l] of sorted) g.addColorStop(l, css(c));
}

/** A canvas sized for the screen: `w`×`h` points at the device pixel ratio, drawn in points. */
export function prepare(canvas: HTMLCanvasElement, w: number, h: number): CanvasRenderingContext2D | null {
  const dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, 3));
  const pw = Math.max(1, Math.round(w * dpr));
  const ph = Math.max(1, Math.round(h * dpr));
  if (canvas.width !== pw) canvas.width = pw;
  if (canvas.height !== ph) canvas.height = ph;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, pw, ph);
  ctx.setTransform(pw / w, 0, 0, ph / h, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  return ctx;
}

/** The one offscreen canvas `layer()` hands out (allocating one per draw churns the GC). */
let scratch: HTMLCanvasElement | null = null;

/**
 * An offscreen canvas at the same scale as `ctx`, for drawing masked layers. It's shared: draw it
 * back onto `ctx` before asking for another.
 */
export function layer(ctx: CanvasRenderingContext2D, w: number, h: number): CanvasRenderingContext2D | null {
  const t = ctx.getTransform();
  const c = (scratch ??= document.createElement('canvas'));
  const pw = Math.max(1, Math.round(w * t.a));
  const ph = Math.max(1, Math.round(h * t.d));
  if (c.width !== pw || c.height !== ph) {
    c.width = pw;
    c.height = ph;
  }
  const l = c.getContext('2d');
  if (!l) return null;
  l.setTransform(1, 0, 0, 1, 0, 0);
  l.globalAlpha = 1;
  l.globalCompositeOperation = 'source-over';
  l.clearRect(0, 0, pw, ph);
  l.setTransform(t.a, 0, 0, t.d, 0, 0);
  l.imageSmoothingEnabled = true;
  l.imageSmoothingQuality = 'high';
  return l;
}

/** Draws a layer made with `layer()` back onto `ctx` at the origin, with a composite op. */
export function composite(ctx: CanvasRenderingContext2D, l: CanvasRenderingContext2D, w: number, h: number, op: GlobalCompositeOperation = 'source-over', opacity = 1) {
  ctx.save();
  ctx.globalCompositeOperation = op;
  ctx.globalAlpha = opacity;
  ctx.drawImage(l.canvas, 0, 0, w, h);
  ctx.restore();
}

/** Stroke drawn inside the shape's edge (SwiftUI `strokeBorder`) for a path inset by lw/2. */
export function strokeInside(ctx: CanvasRenderingContext2D, inset: (by: number) => Path2D, lw: number, style: string | CanvasGradient) {
  ctx.save();
  ctx.lineWidth = lw;
  ctx.strokeStyle = style;
  ctx.stroke(inset(lw / 2));
  ctx.restore();
}
