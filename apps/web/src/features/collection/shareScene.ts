/**
 * What Share makes: a tall picture (9:16) of one pull, and the same picture coming to light for the
 * clip. One function draws both: the picture is the clip's last frame. It shows the item, its pack
 * and its rarity, and nothing else: no value, no balance, no name.
 */
import type { PullView } from '../../api/types';
import { drawPhoto } from '../../art/images';
import { RARITY_LABEL, rarityRank } from '../../lib/rarity';
import { drawBolts, softSprite } from '../vault/draw';
import { boltLight, handGlow, rarityCore, rgba, type RGB } from '../vault/metrics';

/** The scene's own units; the canvas is `SHARE_W * scale` wide. */
export const SHARE_W = 360;
export const SHARE_H = 640;
export const CLIP_SECONDS = 5;

export interface ShareAssets {
  photo: HTMLImageElement;
  mark: HTMLImageElement | null;
}

const clamp = (v: number) => Math.min(1, Math.max(0, v));
const ease = (v: number) => 1 - (1 - clamp(v)) ** 3;

export interface ShareFrame {
  /** The light searching in the dark: where, and how strong. */
  lamp: { x: number; y: number; on: number };
  /** The four pairs of bolts. */
  bolts: [number, number, number, number];
  /** The item fully lit. */
  lit: number;
  /** The words. */
  words: number;
}

/** Where everything is at `t` seconds. Only as many bolts as the pull has earned ever light. */
export function shareFrame(t: number, rank: number): ShareFrame {
  const found = 1.5;
  const step = 0.2;
  const reveal = found + 0.1 + step * rank;
  const lit = ease((t - reveal) / 0.5);
  const u = clamp(t / found);
  return {
    lamp: { x: -0.32 + 0.52 * u + 0.1 * Math.sin(u * 7), y: 0.34 - 0.62 * u, on: clamp(t / 0.35) * (1 - lit) },
    bolts: [1, 2, 3, 4].map((n) => (n <= rank ? ease((t - found - step * (n - 1)) / 0.32) : 0)) as ShareFrame['bolts'],
    lit,
    words: ease((t - reveal - 0.35) / 0.5),
  };
}

const CX = SHARE_W / 2;
const CY = 268;
/** The vault's ring. */
const RING = 268;
const BOX = { w: 214, h: 268 };

/** Rays behind the item, drawn once: soft wedges, never the same width twice. */
function rays(color: RGB): HTMLCanvasElement {
  const c = document.createElement('canvas');
  const S = 512;
  c.width = c.height = S;
  const x = c.getContext('2d')!;
  x.translate(S / 2, S / 2);
  // A fixed sequence: the same pull always makes the same picture.
  let seed = 7;
  const next = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const g = x.createRadialGradient(0, 0, 0, 0, 0, S / 2);
  g.addColorStop(0, rgba(color, 0.55));
  g.addColorStop(0.45, rgba(color, 0.2));
  g.addColorStop(1, rgba(color, 0));
  x.fillStyle = g;
  for (let i = 0; i < 46; i++) {
    const a = next() * Math.PI * 2;
    const w = 0.015 + next() * 0.07;
    x.globalAlpha = 0.12 + next() * 0.3;
    x.beginPath();
    x.moveTo(0, 0);
    x.arc(0, 0, S / 2, a - w, a + w);
    x.fill();
  }
  return c;
}

/** Everything that doesn't move, made once per pull. */
export interface ShareScene {
  draw: (ctx: CanvasRenderingContext2D, scale: number, t: number) => void;
}

export function shareScene(pull: Pick<PullView, 'item' | 'rarity' | 'packName'>, { photo, mark }: ShareAssets): ShareScene {
  const rank = rarityRank(pull.rarity);
  const glow = handGlow(rank);
  const bolt = boltLight(rank);
  const beams = rays(glow);
  const soft = softSprite(glow);
  const r = Math.min(BOX.w / photo.naturalWidth, BOX.h / photo.naturalHeight);
  const [pw, ph] = [photo.naturalWidth * r, photo.naturalHeight * r];

  // The item in the dark: the same picture, a shade above black.
  const work = document.createElement('canvas');
  const K = 3;
  work.width = Math.ceil(pw * K);
  work.height = Math.ceil(ph * K);
  const wx = work.getContext('2d')!;
  const dark = document.createElement('canvas');
  dark.width = work.width;
  dark.height = work.height;
  const dx = dark.getContext('2d')!;
  drawPhoto(() => dx.drawImage(photo, 0, 0, dark.width, dark.height));
  dx.globalCompositeOperation = 'source-atop';
  dx.fillStyle = 'rgb(4 4 6 / 0.88)';
  dx.fillRect(0, 0, dark.width, dark.height);

  const d = pull.item.display;
  const name = d.name ?? pull.item.title;

  const draw: ShareScene['draw'] = (ctx, scale, t) => {
    const f = shareFrame(t, rank);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#040405';
    ctx.fillRect(0, 0, SHARE_W, SHARE_H);

    // The room: the pull's own light.
    ctx.save();
    ctx.translate(CX, CY);
    ctx.globalCompositeOperation = 'lighter';
    if (soft && f.lit > 0) {
      ctx.globalAlpha = 0.42 * f.lit;
      ctx.drawImage(soft, -330, -330, 660, 660);
      ctx.globalAlpha = 0.95 * f.lit;
      const s = 1 + 0.03 * Math.sin(t * 0.9);
      ctx.drawImage(beams, -300 * s, -300 * s, 600 * s, 600 * s);
    }
    ctx.restore();

    // The vault's ring.
    ctx.save();
    ctx.translate(CX, CY);
    const seen = 0.16 + 0.5 * f.lit;
    for (const [q, w, a] of [[1, 1, 1], [0.94, 0.6, 0.6], [1.09, 0.6, 0.45]] as const) {
      ctx.beginPath();
      ctx.arc(0, 0, (RING / 2) * q, 0, Math.PI * 2);
      ctx.lineWidth = w;
      ctx.strokeStyle = rgba(glow, a * seen);
      ctx.stroke();
    }
    drawBolts(ctx, RING, f.bolts, bolt);
    ctx.restore();

    // The item: dark, then what the light finds of it, then all of it.
    const lift = 1 + 0.045 * f.lit;
    ctx.save();
    ctx.translate(CX, CY);
    ctx.scale(lift, lift);
    ctx.drawImage(dark, -pw / 2, -ph / 2, pw, ph);
    if (f.lamp.on > 0.01) {
      const [lx, ly, lr] = [(0.5 + f.lamp.x) * work.width, (0.5 + f.lamp.y) * work.height, work.height * 0.42];
      wx.globalCompositeOperation = 'source-over';
      wx.clearRect(0, 0, work.width, work.height);
      const g = wx.createRadialGradient(lx, ly, 0, lx, ly, lr);
      g.addColorStop(0, 'rgb(0 0 0 / 1)');
      g.addColorStop(0.45, 'rgb(0 0 0 / 0.6)');
      g.addColorStop(1, 'rgb(0 0 0 / 0)');
      wx.fillStyle = g;
      wx.fillRect(0, 0, work.width, work.height);
      wx.globalCompositeOperation = 'source-in';
      drawPhoto(() => wx.drawImage(photo, 0, 0, work.width, work.height));
      ctx.globalAlpha = f.lamp.on;
      ctx.drawImage(work, -pw / 2, -ph / 2, pw, ph);
    }
    if (f.lit > 0) {
      ctx.globalAlpha = f.lit;
      drawPhoto(() => ctx.drawImage(photo, -pw / 2, -ph / 2, pw, ph));
    }
    ctx.restore();

    // The words.
    if (mark) {
      const h = 21;
      const w = (mark.naturalWidth / mark.naturalHeight) * h;
      drawPhoto(() => ctx.drawImage(mark, CX - w / 2, 52, w, h));
    }
    if (f.words > 0) {
      ctx.save();
      ctx.globalAlpha = f.words;
      ctx.translate(CX, 10 * (1 - f.words));
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      const label = RARITY_LABEL[pull.rarity];
      ctx.font = '600 13px Inter, system-ui, sans-serif';
      const lw = ctx.measureText(label).width + 24;
      const core = rarityCore(pull.rarity);
      ctx.beginPath();
      ctx.roundRect(-lw / 2, 452, lw, 26, 13);
      ctx.fillStyle = rgba(core, 0.16);
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = rgba(core, 0.6);
      ctx.stroke();
      ctx.fillStyle = rgba(boltLight(rank));
      ctx.fillText(label, 0, 469.6);
      let y = 506;
      if (d.brand) {
        ctx.font = '600 11.5px Inter, system-ui, sans-serif';
        ctx.fillStyle = 'rgb(255 255 255 / 0.62)';
        ctx.fillText(d.brand.toUpperCase(), 0, y, SHARE_W - 48);
        y += 31;
      }
      ctx.font = '600 28px "Inter Tight", Inter, system-ui, sans-serif';
      ctx.fillStyle = '#fff';
      ctx.fillText(name, 0, y, SHARE_W - 48);
      ctx.font = '500 14px Inter, system-ui, sans-serif';
      ctx.fillStyle = 'rgb(255 255 255 / 0.62)';
      ctx.fillText(`From the ${pull.packName} pack`, 0, y + 25, SHARE_W - 48);
      ctx.fillText('ripwildcard.com', 0, SHARE_H - 38);
      ctx.restore();
    }
  };
  return { draw };
}
