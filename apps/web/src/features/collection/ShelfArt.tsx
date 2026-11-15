/**
 * The shelves' materials. Port of apps/ios/Rip/Features/Collection/ShelfArt.swift. Two rooms, one
 * per appearance: dark walnut under a warm lamp, and pale oak against an ivory wall in daylight.
 */
import { useId, useLayoutEffect, useRef } from 'react';
import type { ShelfMetrics } from './shelfLayout';

export interface ShelfPalette {
  wallTop: string;
  wallBottom: string;
  /** Light falling on the wall, as "r g b". */
  wallLight: string;
  topBack: string;
  topFront: string;
  /** The polish catching the light along a board's top. */
  gloss: string;
  glossClear: string;
  edgeTop: string;
  edgeBottom: string;
  edgeHighlight: string;
  /** The shade a shelf throws on the wall under it. */
  underShelf: string;
  grainDark: string;
  grainLight: string;
  /** The line where a board meets the wall. */
  seam: string;
  /** Shade where a bottle meets the wood. */
  contact: string;
  /** How strongly the polished board mirrors a bottle. */
  reflection: number;
}

const hex = (h: number, a = 1) => `rgb(${(h >> 16) & 255} ${(h >> 8) & 255} ${h & 255} / ${a})`;

export const SHELF_DARK: ShelfPalette = {
  wallTop: hex(0x15110d),
  wallBottom: hex(0x0b0908),
  wallLight: '233 201 143', // Theme.warmLight
  topBack: hex(0x2a1b12),
  topFront: hex(0x4a3020),
  gloss: hex(0x8a6240, 0.35),
  glossClear: hex(0x8a6240, 0),
  edgeTop: hex(0x3a2518),
  edgeBottom: hex(0x24160d),
  edgeHighlight: hex(0xb98a5c, 0.55),
  underShelf: 'rgb(0 0 0 / 0.6)',
  grainDark: hex(0x120a06, 0.26),
  grainLight: hex(0x7a5234, 0.08),
  seam: hex(0x070403, 0.6),
  contact: 'rgb(0 0 0 / 0.55)',
  reflection: 0.24,
};

export const SHELF_LIGHT: ShelfPalette = {
  wallTop: hex(0xf6f1e8),
  wallBottom: hex(0xede6d9),
  wallLight: '255 255 255',
  topBack: hex(0xd9c3a0),
  topFront: hex(0xebd9ba),
  gloss: 'rgb(255 255 255 / 0.26)',
  glossClear: 'rgb(255 255 255 / 0)',
  edgeTop: hex(0xd4bc96),
  edgeBottom: hex(0xc0a57c),
  edgeHighlight: hex(0xfff6e3, 0.9),
  underShelf: hex(0x6b5232, 0.24),
  grainDark: hex(0x9c7f55, 0.13),
  grainLight: hex(0xfff3dc, 0.16),
  seam: hex(0x7a6140, 0.35),
  contact: hex(0x4a3a22, 0.35),
  reflection: 0.14,
};

/** The wall the shelves hang on. It stays put (fixed) while the shelves scroll past. */
export function ShelfWall() {
  const id = useId();
  return (
    <div className="shelf-wall" aria-hidden="true">
      {/* Daylight from a window to the left: SwiftUI's gradient runs from the top-left corner to
          (75%, 70%) in points, which userSpaceOnUse reproduces at any aspect ratio. */}
      <svg>
        <linearGradient id={id} gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="75%" y2="70%">
          <stop offset="0" stopColor="#fff" stopOpacity="0.5" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <rect width="100%" height="100%" fill={`url(#${id})`} />
      </svg>
    </div>
  );
}

/** SplitMix64, as SeededRandom in Effects.swift, so the wood's figure matches the app's. */
class SeededRandom {
  private state: bigint;
  constructor(seed: bigint) {
    this.state = BigInt.asUintN(64, seed + 0x9e3779b97f4a7c15n);
  }
  private nextUInt(): bigint {
    this.state = BigInt.asUintN(64, this.state + 0x9e3779b97f4a7c15n);
    let z = this.state;
    z = BigInt.asUintN(64, (z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n);
    z = BigInt.asUintN(64, (z ^ (z >> 27n)) * 0x94d049bb133111ebn);
    return z ^ (z >> 31n);
  }
  next(lo: number, hi: number): number {
    const unit = Number(this.nextUInt() >> 11n) / 2 ** 53;
    return lo + unit * (hi - lo);
  }
}

/**
 * One floating shelf: a polished board seen from a little above, its front edge, and the shade it
 * throws on the wall beneath. Drawn once per size; nothing here animates.
 */
export function ShelfBoard({ metrics: m, palette: p, seed, top }: { metrics: ShelfMetrics; palette: ShelfPalette; seed: number; top: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  /** How far below the board its shade reaches. */
  const shade = m.edge * 3.2;
  const height = m.topDepth + m.edge + shade;

  // Before the first paint, so a shelf never shows a frame without its board.
  useLayoutEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const dpr = window.devicePixelRatio || 1;
    const pw = Math.round(m.width * dpr);
    const ph = Math.round(height * dpr);
    if (canvas.width !== pw) canvas.width = pw;
    if (canvas.height !== ph) canvas.height = ph;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, m.width, height);
    const x0 = m.inset;
    const x1 = m.inset + m.shelfWidth;

    // The shade on the wall under the board: soft all round, so it reads as a shadow and not as a
    // second, paler board. Drawn as a canvas shadow (filters aren't everywhere yet): the shape sits
    // off-canvas and only its blurred shadow lands.
    ctx.save();
    const away = m.width * 4;
    ctx.shadowColor = p.underShelf;
    ctx.shadowBlur = m.edge * 0.75 * 2 * dpr;
    ctx.shadowOffsetX = away * dpr;
    ctx.fillStyle = '#000';
    roundRect(ctx, x0 + m.slant * 2 - away, m.topDepth + m.edge * 0.4, m.shelfWidth - m.slant * 4, m.edge * 1.5, m.edge * 0.5);
    ctx.fill();
    ctx.restore();

    // Top: darker at the wall, lighter toward you. Its back edge draws in at the ends.
    const top = new Path2D();
    top.moveTo(x0 + m.slant, 0);
    top.lineTo(x1 - m.slant, 0);
    top.lineTo(x1, m.topDepth);
    top.lineTo(x0, m.topDepth);
    top.closePath();
    let g = ctx.createLinearGradient(0, 0, 0, m.topDepth);
    g.addColorStop(0, p.topBack);
    g.addColorStop(1, p.topFront);
    ctx.fillStyle = g;
    ctx.fill(top);
    grain(ctx, { x: x0, y: 0, w: m.shelfWidth, h: m.topDepth }, top, 5, BigInt(11 + seed), p);
    g = ctx.createLinearGradient(0, 0, 0, m.topDepth);
    g.addColorStop(0.25, p.glossClear);
    g.addColorStop(0.75, p.gloss);
    g.addColorStop(1, p.glossClear);
    ctx.fillStyle = g;
    ctx.fill(top);
    // Where the board meets the wall.
    ctx.fillStyle = p.seam;
    ctx.fillRect(x0 + m.slant, 0, m.shelfWidth - m.slant * 2, 1);

    // Front edge.
    const edge = { x: x0, y: m.topDepth, w: m.shelfWidth, h: m.edge };
    g = ctx.createLinearGradient(0, edge.y, 0, edge.y + edge.h);
    g.addColorStop(0, p.edgeTop);
    g.addColorStop(1, p.edgeBottom);
    ctx.fillStyle = g;
    ctx.fillRect(edge.x, edge.y, edge.w, edge.h);
    const edgePath = new Path2D();
    edgePath.rect(edge.x, edge.y, edge.w, edge.h);
    grain(ctx, edge, edgePath, 4, BigInt(53 + seed), p);
    ctx.fillStyle = p.edgeHighlight;
    ctx.fillRect(x0, edge.y, m.shelfWidth, 1);
  }, [m, p, seed, height]);

  return <canvas ref={ref} className="shelf-board" style={{ top, width: m.width, height }} aria-hidden="true" />;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

/** Wood figure: long, barely wavy streaks. Quiet on purpose, so the bottles carry the wall. */
function grain(
  ctx: CanvasRenderingContext2D,
  rect: { x: number; y: number; w: number; h: number },
  clip: Path2D,
  lines: number,
  seed: bigint,
  p: ShelfPalette,
) {
  const rng = new SeededRandom(seed);
  ctx.save();
  ctx.clip(clip);
  for (let i = 0; i < lines; i++) {
    const y0 = rect.y + (rect.h * (i + rng.next(0.15, 0.85))) / lines;
    const amplitude = rng.next(0.2, 0.8);
    const waves = rng.next(0.6, 2.2);
    const phase = rng.next(0, 6.283);
    const lineWidth = rng.next(0.4, 1.0);
    const light = rng.next(0, 1) < 0.35;
    ctx.beginPath();
    const steps = 32;
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const x = rect.x + rect.w * t;
      const y = y0 + amplitude * Math.sin(t * Math.PI * 2 * waves + phase);
      if (s === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = light ? p.grainLight : p.grainDark;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }
  ctx.restore();
}
