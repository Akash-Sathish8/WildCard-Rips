/**
 * The procedural perfume bottle from BottleArt.swift, drawn on a canvas: thick glass base,
 * juice that stays level as the phone tilts, a collar and a cap in one of five materials.
 * Everything follows from the W×H frame (aspect 0.72), in points.
 */
import { alpha, BLACK, hex, mix, WHITE, css, type RGBA } from './color';
import { even, linear, linearIn, polygon, radial, rectPath, roundedRect, rrect, type Rect } from './paths';
import type { BottleSpec, Cap, Silhouette } from './bottle';

export const BOTTLE_ASPECT = 0.72;

export interface Tilt {
  x: number;
  y: number;
}

/** Proportions for each silhouette, as fractions of the art frame. */
interface Geometry {
  bodyW: number;
  bodyH: number;
  capW: number;
  capH: number;
  /** Corner radius as a fraction of body width. */
  corner: number;
  wall: number;
  base: number;
}

function geometry(s: Silhouette): Geometry {
  const g = (bodyW: number, bodyH: number, capW: number, capH: number, corner: number, extra: Partial<Geometry> = {}): Geometry => ({
    bodyW,
    bodyH,
    capW,
    capH,
    corner,
    wall: 0.07,
    base: 0.14,
    ...extra,
  });
  switch (s) {
    case 'tower':
      return g(0.6, 0.64, 0.34, 0.27, 0.05);
    case 'block':
      return g(0.86, 0.56, 0.42, 0.3, 0.08, { base: 0.18 });
    case 'flask':
      return g(0.8, 0.62, 0.28, 0.27, 0.3);
    case 'orb':
      return g(0.86, 0.66, 0.3, 0.23, 0.5, { base: 0.12 });
    case 'faceted':
      return g(0.74, 0.62, 0.36, 0.27, 0.18);
    case 'travel':
      return g(0.3, 0.66, 0.3, 0.25, 0.22, { wall: 0.1, base: 0.06 });
  }
}

/** The glass body outline for a silhouette, filling its rect. */
function bodyShape(s: Silhouette, corner: number, r: Rect): Path2D {
  switch (s) {
    case 'orb':
      return rrect(r, { rx: r.w * 0.5, ry: r.h * 0.42 });
    case 'faceted': {
      // Chamfered corners: an octagon with a heavier cut at the shoulders.
      const c = r.w * corner;
      const [x0, y0, x1, y1] = [r.x, r.y, r.x + r.w, r.y + r.h];
      return polygon([
        [x0 + c, y0],
        [x1 - c, y0],
        [x1, y0 + c],
        [x1, y1 - c * 0.6],
        [x1 - c * 0.6, y1],
        [x0 + c * 0.6, y1],
        [x0, y1 - c * 0.6],
        [x0, y0 + c],
      ]);
    }
    case 'flask':
      // Rounded shoulders, squarer base.
      return roundedRect(new Path2D(), r, [r.w * corner, r.w * corner, r.w * 0.07, r.w * 0.07]);
    default:
      return rrect(r, r.w * corner);
  }
}

/** Light, mid, dark, rim: shaded across the width like a turned cylinder. */
const CAP_TONES: Record<Cap, [RGBA, RGBA, RGBA, RGBA]> = {
  metal: [hex(0xf4f5f7), hex(0xa9aeb6), hex(0x50555d), hex(0xc9cdd3)],
  gold: [hex(0xfbe6ae), hex(0xd3ae5e), hex(0x6e5018), hex(0xe7c77e)],
  resin: [hex(0x4a4a50), hex(0x141416), hex(0x020203), hex(0x2e2e33)],
  wood: [hex(0xb58459), hex(0x7a4e2c), hex(0x3e2513), hex(0x946640)],
  stone: [hex(0xffffff), hex(0xe8e3d9), hex(0xa79f90), hex(0xf2eee6)],
};

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

function capGradient(ctx: CanvasRenderingContext2D, cap: Cap, tilt: Tilt, r: Rect): CanvasGradient {
  const t = CAP_TONES[cap];
  const shift = tilt.x * 0.15;
  return linear(ctx, r.x, 0, r.x + r.w, 0, [
    [t[3], 0],
    [t[0], clamp(0.22 + shift, 0.05, 0.5)],
    [t[1], clamp(0.5 + shift, 0.3, 0.8)],
    [t[2], 1],
  ]);
}

function capShape(s: Silhouette, r: Rect): Path2D {
  const { x, y, w, h } = r;
  switch (s) {
    case 'orb': {
      // A ball cap seated on a short stem.
      const p = new Path2D();
      const d = Math.min(w, h * 0.86);
      p.ellipse(x + w / 2, y + d / 2, d / 2, d / 2, 0, 0, Math.PI * 2);
      p.rect(x + w * 0.3, y + d * 0.7, w * 0.4, h - d * 0.7);
      return p;
    }
    case 'travel':
      return roundedRect(new Path2D(), r, [w * 0.35, w * 0.35, 1, 1]);
    case 'faceted': {
      const c = w * 0.18;
      return polygon([
        [x + c, y],
        [x + w - c, y],
        [x + w, y + c],
        [x + w, y + h],
        [x, y + h],
        [x, y + c],
      ]);
    }
    case 'block':
      return rrect(r, { rx: w * 0.12, ry: w * 0.06 });
    default:
      return rrect(r, w * 0.04);
  }
}

/** Draws the bottle into the W×H frame at the context's origin. */
export function drawBottle(ctx: CanvasRenderingContext2D, spec: BottleSpec, W: number, H: number, tilt: Tilt = { x: 0, y: 0 }, slosh = 0) {
  const g = geometry(spec.silhouette);
  const detailed = W > 70;
  const body: Rect = { x: (W - W * g.bodyW) / 2, y: H * (1 - g.bodyH), w: W * g.bodyW, h: H * g.bodyH };
  const collarH = Math.max(H * 0.035, 1.5);
  const capR: Rect = { x: (W - W * g.capW) / 2, y: body.y - collarH - H * g.capH, w: W * g.capW, h: H * g.capH };
  const collarR: Rect = { x: (W - W * g.capW * 0.78) / 2, y: body.y - collarH, w: W * g.capW * 0.78, h: collarH + 1 };

  // Cap
  const cap = capShape(spec.silhouette, capR);
  ctx.fillStyle = capGradient(ctx, spec.cap, tilt, capR);
  ctx.fill(cap, 'nonzero');
  if (detailed) {
    // Top face catches the light
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = linearIn(ctx, capR, [0.5, 0], [0.5, 0.25], [
      [alpha(WHITE, 0.35), 0],
      [alpha(WHITE, 0), 1],
    ]);
    ctx.fill(cap);
    ctx.restore();
    ctx.lineWidth = Math.max(capR.w / 120, 0.5);
    ctx.strokeStyle = css(alpha(WHITE, 0.18));
    ctx.stroke(cap);
  }
  // Collar
  ctx.fillStyle = capGradient(ctx, 'metal', tilt, collarR);
  ctx.fill(rectPath(collarR));

  // Glass body
  ctx.save();
  ctx.translate(body.x, body.y);
  drawGlass(ctx, spec, g, body.w, body.h, tilt, slosh, detailed);
  ctx.restore();
}

function drawGlass(ctx: CanvasRenderingContext2D, spec: BottleSpec, g: Geometry, w: number, h: number, tilt: Tilt, slosh: number, detailed: boolean) {
  const frame: Rect = { x: 0, y: 0, w, h };
  const shape = bodyShape(spec.silhouette, g.corner, frame);
  const wall = w * g.wall;
  const baseH = h * g.base;
  const inner: Rect = { x: wall, y: wall * 1.4, w: w - wall * 2, h: h - wall * 1.4 - baseH };
  const innerShape = bodyShape(spec.silhouette, g.corner * 0.92, inner);
  // Liquid stays level with gravity, so it tips against the device's tilt.
  const lean = (-tilt.x * 0.16 + slosh * 0.22) * inner.w;
  const surfaceY = inner.y + inner.h - inner.h * 0.86 * spec.fill;
  const innerMidX = inner.x + inner.w / 2;
  const innerMaxY = inner.y + inner.h;

  // Glass
  ctx.fillStyle = spec.smoked
    ? linear(ctx, 0, 0, 0, h, even([hex(0x2a2a2f, 0.94), hex(0x0d0d10, 0.97)]))
    : linear(ctx, 0, 0, 0, h, even([alpha(WHITE, 0.13), alpha(WHITE, 0.05)]));
  ctx.fill(shape);

  // Juice, clipped to the cavity
  ctx.save();
  ctx.clip(innerShape);
  const liquid = polygon([
    [-2, surfaceY - lean],
    [w + 2, surfaceY + lean],
    [w + 2, h + 2],
    [-2, h + 2],
  ]);
  ctx.fillStyle = linear(ctx, 0, 0, 0, h, even([alpha(spec.juice, spec.smoked ? 0.55 : 0.92), alpha(mix(spec.juice, BLACK, 0.35), spec.smoked ? 0.6 : 0.95)]));
  ctx.fill(liquid);
  // Light pooling low in the juice
  {
    const cx = innerMidX + tilt.x * inner.w * 0.12;
    const cy = innerMaxY - inner.h * 0.12;
    const pool = new Path2D();
    pool.ellipse(cx, cy, (inner.w * 0.9) / 2, (inner.h * 0.35) / 2, 0, 0, Math.PI * 2);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const light = mix(spec.juice, WHITE, 0.5);
    ctx.fillStyle = radial(ctx, cx, cy, inner.w * 0.45, [
      [alpha(light, 0.55), 0],
      [alpha(light, 0), 1],
    ]);
    ctx.fill(pool);
    ctx.restore();
  }
  if (detailed) {
    // Meniscus
    ctx.beginPath();
    ctx.moveTo(0, surfaceY - lean);
    ctx.lineTo(w, surfaceY + lean);
    ctx.lineWidth = Math.max(w / 180, 0.6);
    ctx.strokeStyle = css(alpha(WHITE, 0.45));
    ctx.stroke();
  }
  ctx.restore();

  // Heavy glass base: brighter top edge where light refracts
  ctx.save();
  ctx.clip(shape);
  ctx.fillStyle = linear(ctx, 0, h - baseH, 0, h, even([alpha(WHITE, 0.22), alpha(WHITE, 0.06)]));
  ctx.fillRect(0, h - baseH, w, baseH);
  ctx.restore();
  {
    const lw = inner.w * 0.92;
    const lh = Math.max(h / 220, 0.6);
    ctx.fillStyle = css(alpha(WHITE, 0.35));
    ctx.fillRect(w / 2 - lw / 2, h - baseH - lh / 2, lw, lh);
  }

  // Plaque
  if (detailed && spec.silhouette !== 'travel') {
    const pr: Rect = { x: w / 2 - (w * 0.46) / 2, y: h * 0.47 - (h * 0.15) / 2, w: w * 0.46, h: h * 0.15 };
    ctx.fillStyle = css(alpha(WHITE, spec.smoked ? 0.1 : 0.16));
    ctx.fill(rrect(pr, w * 0.02));
    const bw = Math.max(w / 260, 0.5);
    ctx.lineWidth = bw;
    ctx.strokeStyle = css(alpha(WHITE, 0.32));
    ctx.stroke(rrect({ x: pr.x + bw / 2, y: pr.y + bw / 2, w: pr.w - bw, h: pr.h - bw }, Math.max(0, w * 0.02 - bw / 2)));
    const c1 = { w: w * 0.22, h: Math.max(h / 160, 0.8) };
    const c2 = { w: w * 0.14, h: Math.max(h / 220, 0.6) };
    const gap = h * 0.018;
    const top = pr.y + pr.h / 2 - (c1.h + gap + c2.h) / 2;
    ctx.fillStyle = css(alpha(WHITE, 0.55));
    ctx.fill(rrect({ x: w / 2 - c1.w / 2, y: top, w: c1.w, h: c1.h }, c1.h / 2, false));
    ctx.fillStyle = css(alpha(WHITE, 0.3));
    ctx.fill(rrect({ x: w / 2 - c2.w / 2, y: top + c1.h + gap, w: c2.w, h: c2.h }, c2.h / 2, false));
  }

  // Highlights: a long streak that slides with tilt, and a rim light
  ctx.save();
  ctx.clip(shape);
  ctx.globalCompositeOperation = 'lighter';
  {
    const sw = w * 0.07;
    const sh = h * 0.8;
    const sx = w * (0.2 + tilt.x * 0.1) - sw / 2;
    const sy = h * 0.45 - sh / 2;
    ctx.fillStyle = linear(ctx, 0, sy, 0, sy + sh, even([alpha(WHITE, 0), alpha(WHITE, 0.55), alpha(WHITE, 0.05)]));
    ctx.fillRect(sx, sy, sw, sh);
    const rw = w * 0.025;
    const rh = h * 0.6;
    ctx.fillStyle = css(alpha(WHITE, 0.18));
    ctx.fillRect(w * (0.32 + tilt.x * 0.1) - rw / 2, h * 0.42 - rh / 2, rw, rh);
  }
  ctx.restore();

  ctx.lineWidth = Math.max(w / 110, 0.75);
  ctx.strokeStyle = linear(ctx, 0, 0, w, 0, [
    [alpha(WHITE, 0.55), 0],
    [alpha(WHITE, 0.12), 0.45 + tilt.x * 0.2],
    [alpha(WHITE, 0.4), 1],
  ]);
  ctx.stroke(shape);
}
