/**
 * The shelves' materials. Port of apps/ios/Rip/Features/Collection/ShelfArt.swift, in the
 * Wildcard Brand Kit v1's colours (no brown, no gold): boards in Surface and Line tones on a
 * near-black wall, under a Mint light (the app is dark only).
 */
import { useLayoutEffect, useRef } from 'react';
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

// Minimal (12/11): graphite shelves on a black wall, lit in plain white.
export const SHELF_DARK: ShelfPalette = {
  wallTop: hex(0x111112),
  wallBottom: hex(0x000000),
  wallLight: '255 255 255',
  topBack: hex(0x1c1c1e),
  topFront: hex(0x2c2c2e),
  gloss: hex(0xffffff, 0.12),
  glossClear: hex(0xffffff, 0),
  edgeTop: hex(0x2c2c2e),
  edgeBottom: hex(0x1c1c1e),
  edgeHighlight: hex(0xffffff, 0.22),
  underShelf: 'rgb(0 0 0 / 0.6)',
  grainDark: hex(0x000000, 0.22),
  grainLight: hex(0xffffff, 0.03),
  seam: hex(0x000000, 0.6),
  contact: 'rgb(0 0 0 / 0.55)',
  reflection: 0.2,
};

/** The wall the shelves hang on. It stays put (fixed) while the shelves scroll past. */
export function ShelfWall() {
  return <div className="shelf-wall" aria-hidden="true" />;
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
