/**
 * The gift box from PackArt.swift, drawn on a canvas: its three faces, the lid with the W mark,
 * the satin band, the security print, the stamped type, the arched plate with the pack's best
 * bottle, and the foil seal. Everything follows from the W×H frame (aspect 0.80), in points.
 */
import { alpha, BLACK, css, mix, WHITE, type RGBA } from './color';
import { guillocheRosette } from './Guilloche';
import { even, linear, polygon, radial, rectPath, roundedRect, type PathSink, type Rect } from './paths';
import { HOLO, type PackTheme } from './packTheme';

export const PACK_ASPECT = 0.8;

/** A rigid lidded box seen from the front and a little above and to the left. */
export class BoxGeometry {
  constructor(
    readonly w: number,
    readonly h: number,
  ) {}
  /** How far the top and side recede, right and up. */
  get dx() {
    return this.w * 0.105;
  }
  get dy() {
    return this.h * 0.068;
  }
  /** The face you read. */
  get front(): Rect {
    return { x: 0, y: this.dy, w: this.w - this.dx, h: this.h - this.dy };
  }
  /** The lid covers the top of the box down to here. */
  get lid() {
    return this.front.h * 0.19;
  }
  get seam() {
    return this.front.y + this.lid;
  }
  get top() {
    const f = this.front;
    return polygon([
      [0, this.dy],
      [f.x + f.w, this.dy],
      [this.w, 0],
      [this.dx, 0],
    ]);
  }
  get side() {
    const fx = this.front.w;
    return polygon([
      [fx, this.dy],
      [this.w, 0],
      [this.w, this.h - this.dy],
      [fx, this.h],
    ]);
  }
  /** The outline of the whole box, as points (for canvas and CSS clip-path). */
  get silhouettePoints(): [number, number][] {
    const fx = this.front.w;
    return [
      [0, this.dy],
      [this.dx, 0],
      [this.w, 0],
      [this.w, this.h - this.dy],
      [fx, this.h],
      [0, this.h],
    ];
  }
  get silhouette() {
    return polygon(this.silhouettePoints);
  }
  /** A horizontal band on the front between two heights, and the same band carried round onto the side. */
  band(y0: number, y1: number): { front: Path2D; side: Path2D } {
    const fx = this.front.w;
    return {
      front: rectPath({ x: 0, y: y0, w: fx, h: y1 - y0 }),
      side: polygon([
        [fx, y0],
        [this.w, y0 - this.dy],
        [this.w, y1 - this.dy],
        [fx, y1],
      ]),
    };
  }
}

/** CSS `clip-path` for the box outline (the sheen's mask). */
export const BOX_CLIP = (() => {
  const b = new BoxGeometry(100, 100);
  return `polygon(${b.silhouettePoints.map(([x, y]) => `${x}% ${y}%`).join(', ')})`;
})();

/** The plate's frame on the box, its arch and line width. Shared with the turning bottle. */
export function heroPlate(front: Rect, lid: number): { rect: Rect; topRadius: number; bottomRadius: number; line: number } {
  const plateW = front.w * 0.62;
  const top = front.y + lid + front.h * 0.04;
  const plateH = front.y + front.h * 0.648 - top;
  return { rect: { x: front.x + front.w / 2 - plateW / 2, y: top, w: plateW, h: plateH }, topRadius: plateW * 0.47, bottomRadius: plateW * 0.05, line: Math.max(front.w / 170, 0.6) };
}

/** The plate's arch inset by `by` (InsettableShape: radii shrink with it). */
export function archPath<P extends PathSink = Path2D>(r: Rect, top: number, bottom: number, by = 0, into?: P): P {
  const inner = { x: r.x + by, y: r.y + by, w: r.w - by * 2, h: r.h - by * 2 };
  const t = Math.max(0, top - by);
  const b = Math.max(0, bottom - by);
  return roundedRect((into ?? new Path2D()) as P, inner, [t, t, b, b]);
}

/** The bottle photo's rect in the plate: fitted into 72%×80%, standing at 96% of its height. */
export function heroImageRect(plate: Rect, iw: number, ih: number): Rect {
  const k = Math.min((plate.w * 0.72) / iw, (plate.h * 0.8) / ih);
  const w = iw * k;
  const h = ih * k;
  return { x: plate.x + plate.w / 2 - w / 2, y: plate.y + plate.h * 0.96 - h, w, h };
}

const TEXT_NUDGE = 1 / 3;

/** Draws text the way a SwiftUI `Text` sits when `.position`ed: its line box centred on (cx, cy). */
function centredText(ctx: CanvasRenderingContext2D, text: string, cx: number, cy: number, font: string, size: number, tracking: number, maxWidth?: number, minScale = 1) {
  let s = size;
  let track = tracking;
  const chars = Array.from(text);
  // Tracking trails every glyph, the last included (as in SwiftUI), so the run is measured with it.
  const width = () => ctx.measureText(text).width + track * chars.length;
  ctx.font = font.replace('{size}', `${s}px`);
  if (maxWidth !== undefined && width() > maxWidth) {
    // minimumScaleFactor: shrink to fit, but no further than minScale.
    const w = width();
    s = Math.max(size * minScale, (size * maxWidth) / w);
    track = (tracking * s) / size;
    ctx.font = font.replace('{size}', `${s}px`);
  }
  const m = ctx.measureText(text);
  const ascent = m.fontBoundingBoxAscent ?? s * 0.95;
  const descent = m.fontBoundingBoxDescent ?? s * 0.24;
  const x0 = cx - width() / 2;
  // Core Text sets the line a device pixel higher than the font box centring gives (measured
  // on the iOS references at 3x, the same for every size): one pixel up.
  const y = cy - (ascent + descent) / 2 + ascent - TEXT_NUDGE;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  if (track === 0) {
    ctx.fillText(text, x0, y);
    return;
  }
  // Glyph by glyph, each at its kerned offset plus the tracking so far.
  let prefix = '';
  chars.forEach((ch, i) => {
    ctx.fillText(ch, x0 + ctx.measureText(prefix).width + track * i, y);
    prefix += ch;
  });
}

const SANS_FAMILY = 'system-ui, -apple-system, "SF Pro Text", Inter, sans-serif';
export const SANS = `{size} ${SANS_FAMILY}`;
export const SERIF = '{size} ui-serif, "New York", "Source Serif 4", Georgia, serif';
/** The brand's display face (site .disp), self-hosted in public/fonts. */
export const DISPLAY = '{size} Archivo, "Arial Black", system-ui, sans-serif';

/** A stamped foil medallion: scalloped edge, raised rim, serif tier numeral pressed into it. */
export function drawFoilSeal(ctx: CanvasRenderingContext2D, numeral: string, foil: RGBA, foilLight: RGBA, stamp: RGBA, cx: number, cy: number, d: number) {
  const lift = Math.max(d / 90, 0.5);
  const box: Rect = { x: cx - d / 2, y: cy - d / 2, w: d, h: d };
  const disc = guillocheRosette(box, { loops: 22, layers: 1, inner: 0.9, amplitude: 0.1 });
  // Embossing: the same shape pressed a hair down-right in shadow, up-left in light.
  ctx.save();
  ctx.translate(lift, lift * 1.4);
  ctx.fillStyle = css(alpha(BLACK, 0.45));
  ctx.fill(disc);
  ctx.restore();
  ctx.save();
  ctx.translate(-lift * 0.6, -lift * 0.6);
  ctx.fillStyle = css(alpha(WHITE, 0.5));
  ctx.fill(disc);
  ctx.restore();
  const metal = ctx.createConicGradient((-35 * Math.PI) / 180, cx, cy);
  [foil, foilLight, foil, alpha(foilLight, 0.9), foil, foilLight, foil].forEach((c, i) => metal.addColorStop(i / 6, css(c)));
  ctx.fillStyle = metal;
  ctx.fill(disc);

  const ring = (pad: number, lw: number, color: RGBA) => {
    const r = d / 2 - pad - lw / 2;
    if (r <= 0) return;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.lineWidth = lw;
    ctx.strokeStyle = css(color);
    ctx.stroke();
  };
  ring(d * 0.13, Math.max(d / 110, 0.5), alpha(stamp, 0.55));
  ring(d * 0.13 + Math.max(d / 110, 0.5), Math.max(d / 220, 0.35), alpha(WHITE, 0.5));
  ring(d * 0.19, Math.max(d / 260, 0.35), alpha(stamp, 0.35));

  // Pressed in: a sliver of light shows under the numeral's lower edge.
  const font = `600 ${SERIF}`;
  ctx.fillStyle = css(alpha(WHITE, 0.45));
  centredText(ctx, numeral, cx, cy + lift * 0.9, font, d * 0.3, d * 0.01);
  ctx.fillStyle = css(alpha(stamp, 0.88));
  centredText(ctx, numeral, cx, cy, font, d * 0.3, d * 0.01);
}

/** The box itself: front, top and side, the lid's seam and the satin band. */
function drawBoxBody(ctx: CanvasRenderingContext2D, t: PackTheme, box: BoxGeometry, bandY: number) {
  const f = box.front;
  const fMaxX = f.x + f.w;
  const fMaxY = f.y + f.h;
  const line = Math.max(box.w / 200, 0.6);
  const fill = (p: Path2D, style: string | CanvasGradient) => {
    ctx.fillStyle = style;
    ctx.fill(p);
  };
  const frontPath = rectPath(f);

  // Front: colour falling into shade toward the foot, with a soft roll of light across it.
  fill(frontPath, linear(ctx, 0, f.y, 0, fMaxY, even([t.base, t.deep])));
  fill(
    frontPath,
    linear(ctx, f.x, 0, fMaxX, 0, [
      [alpha(BLACK, 0.22), 0],
      [alpha(t.light, 0), 0.14],
      [alpha(t.light, 0.34), 0.4],
      [alpha(t.light, 0.03), 0.62],
      [alpha(BLACK, 0.2), 1],
    ]),
  );

  // Top: the lid, facing the light.
  fill(box.top, linear(ctx, box.dx, 0, fMaxX, box.dy, even([t.light, mix(t.base, t.light, 0.45)])));
  fill(box.top, css(alpha(WHITE, 0.1)));
  // Side: turned away from it.
  fill(box.side, linear(ctx, 0, f.y, 0, fMaxY, even([t.deep, mix(t.deep, BLACK, 0.45)])));

  // The lid: a shade lighter, its lower edge catching light, its shadow on the base.
  const lid = box.band(f.y, box.seam);
  fill(lid.front, css(alpha(WHITE, 0.07)));
  fill(lid.side, css(alpha(WHITE, 0.05)));
  const shadow = box.band(box.seam, box.seam + f.h * 0.045);
  const shade = linear(ctx, 0, box.seam, 0, box.seam + f.h * 0.045, even([alpha(BLACK, 0.36), alpha(BLACK, 0)]));
  fill(shadow.front, shade);
  fill(shadow.side, shade);
  const lip = box.band(box.seam - line, box.seam);
  fill(lip.front, css(alpha(WHITE, 0.3)));
  fill(lip.side, css(alpha(WHITE, 0.12)));
  const cut = box.band(box.seam, box.seam + line);
  fill(cut.front, css(alpha(BLACK, 0.5)));
  fill(cut.side, css(alpha(BLACK, 0.5)));

  // Satin band round the box: bright along its crown, darker at the edges.
  const half = f.h * 0.036;
  const band = box.band(bandY - half, bandY + half);
  const satin = linear(ctx, 0, bandY - half, 0, bandY + half, [
    [mix(t.band, BLACK, 0.3), 0],
    [t.band, 0.22],
    [t.bandLight, 0.46],
    [t.band, 0.72],
    [mix(t.band, BLACK, 0.38), 1],
  ]);
  fill(band.front, satin);
  fill(band.side, satin);
  fill(band.side, css(alpha(BLACK, 0.38)));
  // Its shadow on the box, just under it.
  const under = box.band(bandY + half, bandY + half + line * 2);
  fill(under.front, css(alpha(BLACK, 0.28)));
  fill(under.side, css(alpha(BLACK, 0.28)));

  // Edges glow the brand green: the lid's front edge brightest, the near corner fading down,
  // and a fine rim round the whole box.
  const g = t.glowStrength;
  fill(rectPath({ x: f.x, y: f.y - line * 0.5, w: f.w, h: line }), css(alpha(mix(t.glow, WHITE, 0.35), 0.5 + 0.35 * g)));
  fill(rectPath({ x: fMaxX - line * 0.5, y: f.y, w: line, h: f.h }), linear(ctx, 0, f.y, 0, fMaxY, even([alpha(t.glow, 0.25 + 0.4 * g), alpha(t.glow, 0.04)])));
  ctx.lineWidth = line * 0.8;
  ctx.strokeStyle = css(alpha(t.glow, 0.12 + 0.2 * g));
  ctx.stroke(box.silhouette);
}

/** The W from the app icon (VaultArt.swift WildMark): one stroke, round caps and joins, centred on (cx, cy). */
export function drawWildMark(ctx: CanvasRenderingContext2D, cx: number, cy: number, width: number, style: string | CanvasGradient) {
  const pts: [number, number][] = [
    [0.075, 0.079],
    [0.237, 0.568],
    [0.5, 0.22],
    [0.763, 0.568],
    [0.925, 0.079],
  ];
  const h = width * 0.647;
  ctx.beginPath();
  pts.forEach(([x, y], i) => {
    const px = cx - width / 2 + x * width;
    const py = cy - h / 2 + y * width;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  });
  ctx.lineWidth = width * 0.158;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = style;
  ctx.stroke();
}

/** The holo gradient (green, cyan, lime) across a span, as the site's .holo-tx. */
function holo(ctx: CanvasRenderingContext2D, x0: number, x1: number, a = 1): CanvasGradient {
  return linear(ctx, x0, 0, x1, 0, even(HOLO.map((c) => alpha(c, a))));
}

/** The lid's mark: the W, then WILDCARD, in the holo gradient. */
function drawLidMark(ctx: CanvasRenderingContext2D, f: Rect, cy: number) {
  const size = f.w * 0.05;
  const tracking = f.w * 0.02;
  const text = 'WILDCARD';
  ctx.font = `700 ${size}px ${SANS_FAMILY}`;
  const textW = ctx.measureText(text).width + tracking * text.length;
  const markW = size * 1.5;
  const gap = size * 0.7;
  const x0 = f.x + f.w / 2 - (markW + gap + textW) / 2;
  const fill = holo(ctx, x0, x0 + markW + gap + textW);
  drawWildMark(ctx, x0 + markW / 2, cy, markW, fill);
  ctx.fillStyle = fill;
  centredText(ctx, text, x0 + markW + gap + textW / 2, cy, `700 ${SANS}`, size, tracking);
}

/** The pack's best bottle, printed on the front in an arched plate. `image` null keeps the empty plate. */
function drawHeroPlate(ctx: CanvasRenderingContext2D, t: PackTheme, image: CanvasImageSource | null, iw: number, ih: number, box: BoxGeometry) {
  const { rect: r, topRadius, bottomRadius, line } = heroPlate(box.front, box.lid);
  const arch = archPath(r, topRadius, bottomRadius);
  // Pressed in: shadow on the upper-left lip, light on the lower-right.
  ctx.save();
  ctx.translate(line, line);
  ctx.fillStyle = css(alpha(WHITE, 0.28));
  ctx.fill(arch);
  ctx.restore();
  ctx.save();
  ctx.translate(-line * 0.7, -line * 0.7);
  ctx.fillStyle = css(alpha(BLACK, 0.45));
  ctx.fill(arch);
  ctx.restore();
  ctx.fillStyle = linear(ctx, 0, r.y, 0, r.y + r.h, even([t.plate, mix(t.plate, BLACK, 0.35)]));
  ctx.fill(arch);
  ctx.save();
  ctx.clip(arch);
  ctx.fillStyle = radial(ctx, r.x + r.w * 0.5, r.y + r.h * 0.62, r.w * 0.62, even([alpha(t.glow, 0.1 + 0.12 * t.glowStrength), alpha(t.glow, 0.04), alpha(t.glow, 0)]));
  ctx.fillRect(r.x, r.y, r.w, r.h);
  ctx.restore();
  ctx.lineWidth = line;
  ctx.strokeStyle = linear(ctx, r.x, r.y, r.x + r.w, r.y + r.h, even([alpha(t.foil, 0.9), t.foilLight, alpha(t.foil, 0.7)]));
  ctx.stroke(archPath(r, topRadius, bottomRadius, line / 2));
  ctx.lineWidth = line * 0.6;
  ctx.strokeStyle = css(alpha(t.foil, 0.35));
  ctx.stroke(archPath(r, topRadius, bottomRadius, line * 3 + line * 0.3));
  if (image) {
    const ir = heroImageRect(r, iw, ih);
    ctx.drawImage(image, ir.x, ir.y, ir.w, ir.h);
  }
}

export interface PackFaceOptions {
  theme: PackTheme;
  name: string;
  /** The photo on the front; null = the seal is the centrepiece. */
  hero: HTMLImageElement | null;
  /** False while the bottle is drawn turning on a layer above (the plate stays). */
  drawsHero?: boolean;
}

/** Everything about the box that stays still: its three faces, the lid, the band, the print and the seal. */
export function drawPackFace(ctx: CanvasRenderingContext2D, W: number, H: number, { theme: t, name, hero, drawsHero = true }: PackFaceOptions) {
  const box = new BoxGeometry(W, H);
  const f = box.front;
  const midX = f.x + f.w / 2;
  // The band sits low under the bottle when there is one, and across the middle behind the
  // big seal when there isn't.
  const bandY = f.y + f.h * (hero ? 0.872 : 0.47);
  drawBoxBody(ctx, t, box, bandY);

  // Security print pressed into the front, below the lid.
  {
    const s = f.w * 1.15;
    const cy = f.y + f.h * 0.5;
    ctx.save();
    ctx.beginPath();
    ctx.rect(f.x, box.seam, f.w, f.h - box.lid);
    ctx.clip();
    ctx.lineWidth = Math.max(f.w / 240, 0.5);
    ctx.strokeStyle = css(alpha(t.glow, 0.07));
    ctx.stroke(guillocheRosette({ x: midX - s / 2, y: cy - s / 2, w: s, h: s }, { loops: 11, layers: 6, inner: 0.3, amplitude: 0.16 }));
    ctx.restore();
  }

  drawLidMark(ctx, f, f.y + box.lid * 0.5);

  if (hero) drawHeroPlate(ctx, t, drawsHero ? hero : null, hero.naturalWidth, hero.naturalHeight, box);

  ctx.fillStyle = css(t.ink);
  withStretch(ctx, 'semi-expanded', () =>
    centredText(ctx, name.toUpperCase(), midX, f.y + f.h * (hero ? 0.716 : 0.8), `900 ${DISPLAY}`, f.w * (hero ? 0.088 : 0.1), f.w * 0.004, f.w * 0.88, 0.6),
  );

  const d = f.w * (hero ? 0.22 : 0.46);
  drawSealRing(ctx, midX, bandY, d, t.glowStrength);
  drawFoilSeal(ctx, t.numeral, t.foil, t.foilLight, mix(t.deep, BLACK, 0.2), midX, bandY, d);
}

/** A holo ring round the seal, glowing green: the brand's edge light. */
function drawSealRing(ctx: CanvasRenderingContext2D, cx: number, cy: number, d: number, strength: number) {
  const r = d * 0.54;
  const ring = ctx.createConicGradient(0, cx, cy);
  [HOLO[2]!, HOLO[0]!, HOLO[1]!, HOLO[0]!, HOLO[2]!].forEach((c, i) => ring.addColorStop(i / 4, css(c)));
  ctx.save();
  ctx.shadowColor = css(alpha(HOLO[0]!, 0.6 * strength));
  ctx.shadowBlur = d * 0.12;
  ctx.globalAlpha = 0.55 + 0.4 * strength;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.lineWidth = Math.max(d * 0.022, 0.75);
  ctx.strokeStyle = ring;
  ctx.stroke();
  ctx.restore();
}

/** Canvas font-stretch where the browser has it (the brand's type is Archivo at 112%). */
function withStretch(ctx: CanvasRenderingContext2D, stretch: CanvasFontStretch, draw: () => void) {
  const had = 'fontStretch' in ctx ? ctx.fontStretch : null;
  if (had !== null) ctx.fontStretch = stretch;
  draw();
  if (had !== null) ctx.fontStretch = had;
}
