/**
 * The vault, drawn on canvas. Luxury (12/13): graphite and polished steel, one hairline of
 * white-to-champagne light, black-ceramic charges with a single indicator, and a blast that is a
 * white-hot flash, a hairline shockwave and graphite smoke. The sequence is the one it always was
 * (VaultArt.swift / VaultEffects.swift): only the look changed.
 *
 * Every function draws around the origin (the door's center) in points; the caller sets the
 * camera transform. Nothing soft is blurred per frame: glows are pre-rendered sprites
 * (`softSprite`) drawn with `drawImage`, and the door's few glows use the canvas shadow only when
 * the door is repainted (a handful of times per opening), never every frame.
 */
import { strokeWildMark } from '../../art/wildMark';
import { keyframes, SPRING_BOUNCY, SPRING_SNAPPY } from './curves';
import { AMBER, Brand, DANGER, EDGE, FINISHES, rgb, rgba, SeededRandom, STEEL, VaultMetrics, type RGB, type VaultFinish } from './metrics';

type Ctx = CanvasRenderingContext2D;
type Stop = [RGB, number];

const TAU = Math.PI * 2;
const rad = (deg: number) => (deg * Math.PI) / 180;

/**
 * SwiftUI's RadialGradient(colors:center:startRadius:endRadius:): the colors spread evenly from
 * the start radius to the end radius; inside the start radius, the first color.
 */
export function radial(ctx: Ctx, cx: number, cy: number, r0: number, r1: number, stops: Stop[]): CanvasGradient {
  const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(r1, 0.0001));
  const n = stops.length;
  stops.forEach(([c, a], i) => {
    const r = r0 + (n === 1 ? 0 : (i / (n - 1)) * (r1 - r0));
    g.addColorStop(Math.min(1, Math.max(0, r / Math.max(r1, 0.0001))), rgba(c, a));
  });
  return g;
}

/** AngularGradient(colors:center:) from three o'clock, clockwise. */
export function angular(ctx: Ctx, colors: RGB[], rotate = 0): CanvasGradient {
  const g = ctx.createConicGradient(rotate, 0, 0);
  colors.forEach((c, i) => g.addColorStop(i / (colors.length - 1), rgba(c)));
  return g;
}

const circle = (ctx: Ctx, r: number, x = 0, y = 0) => {
  ctx.beginPath();
  ctx.arc(x, y, Math.max(0, r), 0, TAU);
};

/** Circle().strokeBorder: a stroke inside a circle of diameter `diameter`. */
function strokeBorder(ctx: Ctx, diameter: number, width: number, style: string | CanvasGradient) {
  circle(ctx, diameter / 2 - width / 2);
  ctx.lineWidth = width;
  ctx.strokeStyle = style;
  ctx.stroke();
}

/** Capsule: a rounded rect with fully round ends, centered on (x, y). */
function capsule(ctx: Ctx, x: number, y: number, w: number, h: number) {
  const r = Math.min(w, h) / 2;
  ctx.beginPath();
  ctx.roundRect(x - w / 2, y - h / 2, w, h, r);
}

function rrect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x - w / 2, y - h / 2, w, h, r);
}

/** How many device pixels one unit of the current transform is (canvas shadows ignore the transform). */
const deviceScale = (ctx: Ctx) => {
  const m = ctx.getTransform();
  return Math.sqrt(Math.abs(m.a * m.d - m.b * m.c));
};

/** Polished steel across a shape: a light band high up, dark below (a chrome gradient). */
function chrome(ctx: Ctx, y0: number, y1: number, hi: RGB = STEEL.hi, lo: RGB = STEEL.lo): CanvasGradient {
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  g.addColorStop(0, rgba(hi));
  g.addColorStop(0.42, rgba(mix(hi, lo, 0.35)));
  g.addColorStop(0.55, rgba(lo));
  g.addColorStop(1, rgba(mix(hi, lo, 0.6)));
  return g;
}

const mix = (a: RGB, b: RGB, k: number): RGB => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];

/**
 * Brushed metal: a soft sheen that turns round the center (light at about ten and four o'clock),
 * clipped to the current path by the caller.
 */
function brushed(ctx: Ctx, r: number, strength: number) {
  const g = ctx.createConicGradient(rad(-60), 0, 0);
  const W = (a: number) => rgba(C.white, a * strength);
  const B = (a: number) => rgba(C.black, a * strength);
  g.addColorStop(0, W(0.07));
  g.addColorStop(0.12, B(0.05));
  g.addColorStop(0.25, W(0.02));
  g.addColorStop(0.38, B(0.08));
  g.addColorStop(0.5, W(0.06));
  g.addColorStop(0.62, B(0.05));
  g.addColorStop(0.75, W(0.02));
  g.addColorStop(0.88, B(0.08));
  g.addColorStop(1, W(0.07));
  ctx.fillStyle = g;
  ctx.fillRect(-r, -r, r * 2, r * 2);
}

// MARK: - Sprites

const sprites = new Map<string, HTMLCanvasElement>();
const SPRITE = 96;

/**
 * A soft round light in one colour, drawn once and kept: the glows, the blast's fire and smoke,
 * the reveal's bloom. `hard` keeps a bright core (fire); otherwise it falls off like a Gaussian.
 */
export function softSprite(color: RGB, hard = false): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const key = `${color.map((c) => c.toFixed(3)).join(',')}|${hard ? 1 : 0}`;
  const hit = sprites.get(key);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = SPRITE;
  c.height = SPRITE;
  const x = c.getContext('2d');
  if (!x) return null;
  const h = SPRITE / 2;
  const g = x.createRadialGradient(h, h, 0, h, h, h);
  const stops: [number, number][] = hard
    ? [[0, 1], [0.25, 0.85], [0.55, 0.32], [0.8, 0.08], [1, 0]]
    : [[0, 1], [0.2, 0.72], [0.4, 0.36], [0.6, 0.13], [0.8, 0.03], [1, 0]];
  for (const [at, a] of stops) g.addColorStop(at, rgba(color, a));
  x.fillStyle = g;
  x.fillRect(0, 0, SPRITE, SPRITE);
  if (sprites.size > 48) sprites.clear();
  sprites.set(key, c);
  return c;
}

/** A sprite centred on (x, y) with radius r, at `alpha` (multiplied into the current alpha). */
function blot(ctx: Ctx, img: HTMLCanvasElement | null, x: number, y: number, r: number, alpha: number) {
  if (!img || alpha <= 0.002 || r <= 0) return;
  const was = ctx.globalAlpha;
  ctx.globalAlpha = was * Math.min(1, alpha);
  ctx.drawImage(img, x - r, y - r, r * 2, r * 2);
  ctx.globalAlpha = was;
}

/** Makes every sprite the opening uses now, so none is made mid-blast. */
export function warmSprites(tints: RGB[] = []) {
  for (const c of [C.white, X.hot, X.warm, X.smoke, AMBER, Brand.lime, ...tints]) {
    softSprite(c);
    softSprite(c, true);
  }
}

// MARK: - Guilloche

const rosettes = new Map<string, Path2D>();

/** GuillocheRosette in a square of `size` centered on the origin. Cached per size. */
export function rosette(size: number, loops: number, layers: number, inner: number, amplitude: number): Path2D {
  const key = `${size.toFixed(2)}|${loops}|${layers}|${inner}|${amplitude}`;
  const hit = rosettes.get(key);
  if (hit) return hit;
  const path = new Path2D();
  const radius = size / 2;
  const steps = 540;
  for (let layer = 0; layer < layers; layer++) {
    const phase = (layer / layers) * (TAU / loops);
    const base = radius * (inner + ((1 - inner - amplitude) * layer) / Math.max(layers - 1, 1));
    for (let i = 0; i <= steps; i++) {
      const t = (i / steps) * TAU;
      const r = base + radius * amplitude * (0.5 + 0.5 * Math.sin(loops * t + phase));
      const x = r * Math.cos(t);
      const y = r * Math.sin(t);
      if (i === 0) path.moveTo(x, y);
      else path.lineTo(x, y);
    }
    path.closePath();
  }
  if (rosettes.size > 24) rosettes.clear();
  rosettes.set(key, path);
  return path;
}

// MARK: - Frame

const C = {
  interiorA: rgb(0x0b0b0c),
  interiorB: rgb(0x010101),
  black: rgb(0x000000),
  white: rgb(0xffffff),
};

/**
 * The tier's light washing over the stage behind the vault (TintWash), as a small sprite the
 * caller scales up: it's a soft gradient, so 64 pixels of it look the same as a screenful.
 * Drawn at full strength; the caller sets its opacity.
 */
export function drawWash(ctx: Ctx, px: number, tint: RGB) {
  const h = px / 2;
  ctx.clearRect(0, 0, px, px);
  const g = ctx.createRadialGradient(h, h, 0, h, h, h);
  g.addColorStop(0, rgba(tint, 0.3));
  g.addColorStop(0.14, rgba(tint, 0.3));
  g.addColorStop(0.55, rgba(tint, 0.1));
  g.addColorStop(1, rgba(tint, 0));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, px, px);
}

/** VaultFrameBody: engraved graphite, its hairlines, soot once the door's gone, and two hinges. */
export function drawFrameBody(ctx: Ctx, d: number, hinges: number, scorch: number, reduced: boolean, base?: CanvasImageSource, finish: VaultFinish = FINISHES.steel) {
  const outer = d * VaultMetrics.frame;
  if (base) {
    ctx.drawImage(base, -outer / 2, -outer / 2, outer, outer);
  } else {
    drawFrameBase(ctx, d, finish);
  }
  if (scorch > 0) {
    ctx.save();
    ctx.globalAlpha = scorch;
    circle(ctx, outer / 2);
    ctx.fillStyle = radial(ctx, 0, 0, d * 0.5, outer * 0.5, [
      [C.black, 0.7],
      [C.black, 0.35],
      [C.black, 0],
    ]);
    ctx.fill();
    ctx.restore();
  }
  strokeBorder(ctx, outer, 1, rgba(finish.edge, Math.min(1, 0.16 * finish.edgeBoost)));
  ctx.save();
  ctx.globalAlpha = Math.max(0, 0.5 - 0.25 * scorch);
  strokeBorder(ctx, outer - d * 0.07, Math.max(0.75, d * 0.0035), angular(ctx, finish.inlay ?? EDGE));
  ctx.restore();

  // Hinges: polished metal.
  for (const side of [-1, 1]) {
    const flung = reduced ? 0 : hinges;
    const opacity = 1 - hinges;
    if (opacity <= 0) continue;
    const w = d * 0.06;
    const h = d * 0.17;
    ctx.save();
    ctx.globalAlpha = opacity;
    ctx.translate(-outer / 2 + d * 0.01 - d * 0.45 * flung, side * d * 0.26 + side * d * 0.5 * flung);
    ctx.rotate(rad(side * 160 * flung));
    rrect(ctx, 0, 0, w, h, d * 0.014);
    const g = ctx.createLinearGradient(-w / 2, 0, w / 2, 0);
    g.addColorStop(0, rgba(finish.hingeB));
    g.addColorStop(0.45, rgba(finish.hingeA));
    g.addColorStop(1, rgba(finish.hingeB));
    ctx.fillStyle = g;
    ctx.fill();
    rrect(ctx, 0, 0, w - 1, h - 1, Math.max(0, d * 0.014 - 0.5));
    ctx.lineWidth = 0.75;
    ctx.strokeStyle = rgba(C.black, 0.5);
    ctx.stroke();
    ctx.restore();
  }
}

/** The frame's graphite and engraving: everything about it that never changes. */
export function drawFrameBase(ctx: Ctx, d: number, finish: VaultFinish = FINISHES.steel) {
  const outer = d * VaultMetrics.frame;
  circle(ctx, outer / 2);
  const g = ctx.createRadialGradient(outer * (0.35 - 0.5), outer * (0.22 - 0.5), 0, outer * (0.35 - 0.5), outer * (0.22 - 0.5), outer * 0.8);
  g.addColorStop(0, rgba(finish.frameA));
  g.addColorStop(1, rgba(finish.frameB));
  ctx.fillStyle = g;
  ctx.fill();
  ctx.save();
  circle(ctx, outer / 2);
  ctx.clip();
  brushed(ctx, outer / 2, 1);
  ctx.restore();
  ctx.lineWidth = 0.5;
  ctx.strokeStyle = rgba(finish.engrave, finish.engraveAlpha);
  ctx.stroke(rosette(outer, 28, 4, 0.82, 0.06));
  // A catch of light along the top of the frame's edge.
  ctx.save();
  circle(ctx, outer / 2 - 0.75);
  ctx.lineWidth = 1.5;
  const rim = ctx.createLinearGradient(0, -outer / 2, 0, outer / 2);
  rim.addColorStop(0, rgba(C.white, 0.16));
  rim.addColorStop(0.5, rgba(C.white, 0.02));
  rim.addColorStop(1, rgba(C.white, 0.06));
  ctx.strokeStyle = rim;
  ctx.stroke();
  ctx.restore();
}

/** VaultInterior: black, with walls that recede, catching the tier's light. */
export function drawInterior(ctx: Ctx, d: number, light: number, tint: RGB) {
  ctx.save();
  circle(ctx, d / 2);
  ctx.clip();
  ctx.fillStyle = radial(ctx, 0, 0, 0, d * 0.5, [
    [C.interiorA, 1],
    [C.interiorB, 1],
  ]);
  ctx.fillRect(-d / 2, -d / 2, d, d);
  const a = 0.025 + 0.07 * Math.min(light, 1);
  for (let i = 1; i < 5; i++) strokeBorder(ctx, d * (1 - i * 0.18), 0.75, rgba(tint, a));
  ctx.restore();
}

/** VaultFrameLip: the opening's lip and the sockets the bolts lock into. */
export function drawLip(ctx: Ctx, d: number) {
  strokeBorder(ctx, d * 1.025, d * 0.025, rgba(C.black, 0.85));
  for (let i = 0; i < VaultMetrics.bolts; i++) {
    ctx.save();
    ctx.rotate(rad(VaultMetrics.boltAngle(i)));
    const w = d * 0.1;
    const h = d * 0.056;
    capsule(ctx, d * 0.545, 0, w, h);
    ctx.fillStyle = rgba(C.black, 0.92);
    ctx.fill();
    capsule(ctx, d * 0.545, 0, w - 1, h - 1);
    ctx.lineWidth = 0.75;
    ctx.strokeStyle = rgba(C.white, 0.07);
    ctx.stroke();
    ctx.restore();
  }
}

// MARK: - Door

export interface DoorState {
  /** How far each rim arc has swept (0…1). */
  arcs: [number, number, number];
  /** 0 cool … 1 running warm (the countdown). The door is painted at both ends and crossfaded. */
  heat: number;
  /** `lit` as a number (the hub's light). */
  lit: number;
  /** Seconds since `lit` last stepped up (the dial's index pops), or null. */
  popAge: number | null;
  /** The vault's metal (steel when absent). */
  finish?: VaultFinish;
  /** The tell (VaultFlags.tell): 0…1, and the pull's tier colour. */
  tell?: number;
  tellColor?: RGB;
}

/** The door's bolts, face and engraving: the part that never changes. */
export function drawDoorBase(ctx: Ctx, d: number, finish: VaultFinish = FINISHES.steel) {
  for (let i = 0; i < VaultMetrics.bolts; i++) {
    ctx.save();
    ctx.rotate(rad(VaultMetrics.boltAngle(i)));
    const w = d * 0.13;
    const h = d * 0.04;
    capsule(ctx, d * 0.5, 0, w, h);
    ctx.fillStyle = chrome(ctx, -h / 2, h / 2, finish.boltA, finish.boltB);
    ctx.fill();
    capsule(ctx, d * 0.5, 0, w - 0.75, h - 0.75);
    ctx.lineWidth = 0.6;
    ctx.strokeStyle = rgba(C.black, 0.45);
    ctx.stroke();
    ctx.restore();
  }
  circle(ctx, d / 2);
  const g = ctx.createRadialGradient(d * (0.36 - 0.5), d * (0.28 - 0.5), 0, d * (0.36 - 0.5), d * (0.28 - 0.5), d * 0.7);
  g.addColorStop(0, rgba(finish.faceA));
  g.addColorStop(1, rgba(finish.faceB));
  ctx.fillStyle = g;
  ctx.fill();
  ctx.save();
  circle(ctx, d / 2);
  ctx.clip();
  brushed(ctx, d / 2, 1.2);
  ctx.restore();
  ctx.lineWidth = 0.5;
  ctx.strokeStyle = rgba(finish.engrave, finish.engraveAlpha * 0.9);
  ctx.stroke(rosette(d - d * 0.14, 14, 8, 0.5, 0.12));
  if (finish.guilloche) {
    // The better vaults are engraved twice: a finer band between the rim and the dial.
    ctx.lineWidth = 0.4;
    ctx.strokeStyle = rgba(finish.engrave, finish.engraveAlpha * 0.8);
    ctx.stroke(rosette(d * 0.8, 36, 3, 0.86, 0.035));
  }
  // The face's edge catches the light along the top.
  const rim = ctx.createLinearGradient(0, -d / 2, 0, d / 2);
  rim.addColorStop(0, rgba(C.white, 0.22));
  rim.addColorStop(0.5, rgba(C.white, 0.03));
  rim.addColorStop(1, rgba(C.white, 0.08));
  strokeBorder(ctx, d, 1, rim);
}

/** The rim's three arcs (RimArcs): a hairline of light with a soft glow. Each sweeps clockwise from twelve. */
function rimArcs(ctx: Ctx, d: number, arcs: number[], colors: RGB[], glow: RGB, alpha: number) {
  if (alpha <= 0.002) return;
  const r = (d - d * 0.045) / 2;
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.lineCap = 'round';
  ctx.lineWidth = Math.max(0.75, d * 0.0075);
  ctx.strokeStyle = angular(ctx, colors, -Math.PI / 2);
  ctx.shadowColor = rgba(glow, 0.75);
  ctx.shadowBlur = d * 0.03 * deviceScale(ctx);
  for (let i = 0; i < 3; i++) {
    const span = (1 / 3 - 0.016) * arcs[i]!;
    if (span <= 0) continue;
    const from = i / 3 + 0.008;
    ctx.beginPath();
    ctx.arc(0, 0, r, -Math.PI / 2 + from * TAU, -Math.PI / 2 + (from + span) * TAU);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * The whole door at one heat (0 cool, 1 warm): the face, the rim's light, the dial, the index,
 * the handle and the hub. The caller paints it at both ends and fades between them, so the
 * countdown's warming is an opacity change, not a repaint.
 */
export function drawDoor(ctx: Ctx, d: number, s: DoorState, base?: CanvasImageSource) {
  const fin = s.finish ?? FINISHES.steel;
  const heat = Math.min(Math.max(s.heat, 0), 1);
  if (base) {
    const e = d * 0.6;
    ctx.drawImage(base, -e, -e, e * 2, e * 2);
  } else {
    drawDoorBase(ctx, d, fin);
  }
  // The warmth soaking in from the charges.
  if (heat > 0) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    circle(ctx, d / 2);
    ctx.fillStyle = radial(ctx, 0, 0, 0, d * 0.5, [
      [AMBER, 0.05 * heat],
      [AMBER, 0.07 * heat],
      [AMBER, 0.14 * heat],
    ]);
    ctx.fill();
    ctx.restore();
  }
  // The rim's groove, then its light.
  strokeBorder(ctx, d, d * 0.045, rgba(C.black, 0.5));
  strokeBorder(ctx, d - d * 0.045, 0.6, rgba(fin.edge, Math.min(1, 0.12 * fin.edgeBoost)));
  rimArcs(ctx, d, s.arcs, EDGE, Brand.lime, 1 - heat);
  rimArcs(ctx, d, s.arcs, DANGER, AMBER, heat);

  // The dial.
  const ds = d * 0.62;
  circle(ctx, ds / 2);
  ctx.fillStyle = rgba(fin.dial);
  ctx.fill();
  strokeBorder(ctx, ds, Math.max(0.75, d * 0.005), rgba(mix(C.white, AMBER, heat), 0.42));
  strokeBorder(ctx, ds - d * 0.03, 0.5, rgba(C.white, 0.1));
  const tr = (ds - ds * 0.14) / 2;
  for (const major of [false, true]) {
    ctx.beginPath();
    for (let i = 0; i < 60; i++) {
      if ((i % 5 === 0) !== major) continue;
      const a = (i / 60) * TAU - Math.PI / 2;
      const r0 = tr * (major ? 0.84 : 0.91);
      ctx.moveTo(r0 * Math.cos(a), r0 * Math.sin(a));
      ctx.lineTo(tr * Math.cos(a), tr * Math.sin(a));
    }
    ctx.lineWidth = Math.max(0.6, d * (major ? 0.004 : 0.0028));
    ctx.lineCap = 'butt';
    ctx.strokeStyle = rgba(C.white, major ? 0.55 : 0.26);
    ctx.stroke();
  }

  // The index at twelve: a small champagne chevron. Pops each time a charge bites.
  const pop =
    s.popAge === null
      ? 1
      : keyframes(1, [
          { kind: 'spring', to: 1.35, duration: 0.1, ...SPRING_SNAPPY },
          { kind: 'spring', to: 1, duration: 0.28, ...SPRING_BOUNCY },
        ], s.popAge);
  const tw = d * 0.034;
  const th = d * 0.026;
  const top = -ds / 2 - d * 0.004 - th / 2;
  ctx.save();
  ctx.translate(0, top);
  ctx.scale(pop, pop);
  ctx.beginPath();
  ctx.moveTo(-tw / 2, 0);
  ctx.lineTo(tw / 2, 0);
  ctx.lineTo(0, th);
  ctx.closePath();
  ctx.fillStyle = rgba(mix(Brand.lime, AMBER, heat));
  ctx.fill();
  ctx.restore();

  // The handle: three polished spokes with knobs.
  const reach = d * VaultMetrics.knobReach;
  for (const a of VaultMetrics.knobAngles) {
    ctx.save();
    ctx.rotate(rad(a));
    const sh = d * 0.022;
    ctx.shadowColor = rgba(C.black, 0.6);
    ctx.shadowBlur = d * 0.02 * deviceScale(ctx);
    capsule(ctx, reach / 2, 0, reach, sh);
    ctx.fillStyle = chrome(ctx, -sh / 2, sh / 2, fin.boltA, fin.boltB);
    ctx.fill();
    const k = d * 0.058;
    circle(ctx, k / 2, reach, 0);
    const kg = ctx.createRadialGradient(reach - k * 0.16, -k * 0.2, 0, reach, 0, k * 0.62);
    kg.addColorStop(0, rgba(C.white));
    kg.addColorStop(0.35, rgba(fin.boltA));
    kg.addColorStop(1, rgba(fin.boltB));
    ctx.fillStyle = kg;
    ctx.fill();
    ctx.restore();
  }

  // The hub, with the W.
  const hs = d * 0.16;
  circle(ctx, hs / 2);
  ctx.fillStyle = rgba(fin.hub);
  ctx.fill();
  strokeBorder(ctx, hs, Math.max(0.75, d * 0.006), chrome(ctx, -hs / 2, hs / 2, fin.boltA, fin.boltB));
  if (s.lit > 0) {
    // The hub warms a little as each charge bites.
    blot(ctx, softSprite(mix(Brand.lime, AMBER, heat)), 0, 0, hs * 0.6, 0.06 * s.lit);
  }
  drawWildMark(ctx, hs * 0.5, rgba(fin.mark, 0.92));

  if (s.tell && s.tellColor) drawTell(ctx, d, s.tell, s.tellColor);
}

/** The kit's W (art/wildMark.ts): one stroke with round caps and joins, centered on the origin. */
export function drawWildMark(ctx: Ctx, width: number, style: string) {
  strokeWildMark(ctx, 0, 0, width, style);
}

// MARK: - Charges (the mines)

const M = {
  bodyA: rgb(0x2c2d30),
  bodyB: rgb(0x050506),
  off: rgb(0x1c1c1e),
};

/**
 * A charge (LandMine), centered on the origin: black ceramic with three steel clamps, a fine
 * knurl and one small indicator. `led` 0…1 lights the indicator: white while it counts, warm when
 * it's `hot` (the held breath). Its glow is drawn separately, on the light pass.
 */
export function drawMine(ctx: Ctx, size: number, led: number, hot: boolean) {
  for (let i = 0; i < 3; i++) {
    ctx.save();
    ctx.rotate(rad(i * 120 + 60));
    const w = size * 0.15;
    const h = size * 0.12;
    rrect(ctx, 0, -size * 0.49, w, h, size * 0.025);
    ctx.fillStyle = chrome(ctx, -size * 0.49 - h / 2, -size * 0.49 + h / 2);
    ctx.fill();
    ctx.restore();
  }
  circle(ctx, size / 2);
  const g = ctx.createRadialGradient(-size * 0.17, -size * 0.2, 0, 0, 0, size * 0.62);
  g.addColorStop(0, rgba(M.bodyA));
  g.addColorStop(1, rgba(M.bodyB));
  ctx.fillStyle = g;
  ctx.fill();
  // The glaze catching the light: a soft crescent, top left.
  ctx.save();
  circle(ctx, size / 2);
  ctx.clip();
  const sheen = ctx.createRadialGradient(-size * 0.2, -size * 0.26, 0, -size * 0.2, -size * 0.26, size * 0.4);
  sheen.addColorStop(0, rgba(C.white, 0.2));
  sheen.addColorStop(1, rgba(C.white, 0));
  ctx.fillStyle = sheen;
  ctx.fillRect(-size / 2, -size / 2, size, size);
  ctx.restore();
  // Knurl and edge.
  ctx.save();
  circle(ctx, size * 0.41);
  ctx.setLineDash([size * 0.012, size * 0.02]);
  ctx.lineWidth = Math.max(0.5, size * 0.03);
  ctx.strokeStyle = rgba(C.white, 0.12);
  ctx.stroke();
  ctx.restore();
  strokeBorder(ctx, size, 0.75, rgba(C.white, 0.2));
  // The indicator, in a steel bezel.
  circle(ctx, size * 0.13);
  ctx.fillStyle = angular(ctx, [STEEL.hi, STEEL.lo, STEEL.mid, STEEL.lo, STEEL.hi], rad(-45));
  ctx.fill();
  circle(ctx, size * 0.1);
  ctx.fillStyle = rgba(C.black);
  ctx.fill();
  const r = size * 0.06;
  circle(ctx, r);
  ctx.fillStyle = rgba(M.off);
  ctx.fill();
  if (led > 0) {
    ctx.save();
    ctx.globalAlpha *= led;
    circle(ctx, r);
    ctx.fillStyle = rgba(hot ? mix(C.white, AMBER, 0.7) : C.white);
    ctx.fill();
    ctx.restore();
  }
}

/** The indicator's glow (the light pass). */
export function drawMineGlow(ctx: Ctx, size: number, led: number, hot: boolean) {
  if (led <= 0) return;
  blot(ctx, softSprite(hot ? AMBER : C.white), 0, 0, size * (hot ? 0.62 : 0.34), (hot ? 0.75 : 0.6) * led);
}

/** The charge gathering before the blast: a hairline of light closing in on each charge. */
export function drawChargeRing(ctx: Ctx, size: number, progress: number) {
  const p = Math.min(Math.max(progress, 0), 1);
  if (p <= 0 || p >= 1) return;
  const k = 2.4 - 1.9 * p;
  ctx.save();
  ctx.scale(k, k);
  strokeBorder(ctx, size, Math.max(0.5, size * 0.012) / k, rgba(mix(C.white, AMBER, p), 0.75 * p));
  ctx.restore();
}

/** The shockwave (FlashRing): a crisp hairline that races out, with a faint halo. */
export function drawFlashRing(ctx: Ctx, size: number, color: RGB, progress: number) {
  const p = progress;
  if (p >= 1 || p < 0) return;
  const e = 1 - (1 - p) ** 3;
  const r = (size / 2) * (0.25 + 2.1 * e);
  ctx.save();
  circle(ctx, r);
  ctx.globalAlpha = (1 - p) ** 2 * 0.22;
  ctx.lineWidth = size * 0.05 * (1 - p) + 1;
  ctx.strokeStyle = rgba(color);
  ctx.stroke();
  ctx.globalAlpha = (1 - p) ** 1.4 * 0.95;
  ctx.lineWidth = Math.max(0.6, size * 0.005);
  ctx.strokeStyle = rgba(mix(color, C.white, 0.5));
  ctx.stroke();
  ctx.restore();
}

// MARK: - The blast

interface Puff {
  angle: number;
  travel: number;
  size: number;
  life: number;
  delay: number;
  rise: number;
}
interface BlastSpark {
  angle: number;
  speed: number;
  life: number;
  width: number;
}

const charges = (() =>
  [0, 1, 2].map((i) => {
    const rng = new SeededRandom(17 + i * 31);
    const fire: Puff[] = Array.from({ length: 7 }, () => ({
      angle: rng.next(0, 6.283),
      travel: rng.next(0.04, 0.2),
      size: rng.next(0.1, 0.18),
      life: rng.next(0.28, 0.5),
      delay: rng.next(0, 0.05),
      rise: 0,
    }));
    const smoke: Puff[] = Array.from({ length: 8 }, () => ({
      angle: rng.next(0, 6.283),
      travel: rng.next(0.1, 0.3),
      size: rng.next(0.16, 0.26),
      life: rng.next(1.1, 1.8),
      delay: rng.next(0.04, 0.16),
      rise: rng.next(0.1, 0.24),
    }));
    const sparks: BlastSpark[] = Array.from({ length: 16 }, () => ({
      angle: rng.next(0, 6.283),
      speed: rng.next(1.0, 2.6),
      life: rng.next(0.3, 0.7),
      width: rng.next(0.9, 1.8),
    }));
    return { fire, smoke, sparks };
  }))();

const X = {
  smoke: rgb(0x2c2d30),
  hot: rgb(0xfff8ec),
  warm: rgb(0xffd9a6),
  spark: rgb(0xfff4e0),
  sparkWarm: rgb(0xf2e3c6),
};

/** The blast's graphite smoke (normal blending): drawn under everything bright. */
export function drawExplosionSmoke(ctx: Ctx, d: number, elapsed: number, stagger: number) {
  const img = softSprite(X.smoke);
  charges.forEach((charge, i) => {
    const t = elapsed - i * stagger;
    if (t < 0) return;
    const [ox, oy] = VaultMetrics.knob(i, d);
    for (const p of charge.smoke) {
      const e = t - p.delay;
      if (e < 0 || e >= p.life) continue;
      const k = e / p.life;
      const ease = 1 - (1 - k) ** 3;
      const x = ox + Math.cos(p.angle) * d * p.travel * ease;
      const y = oy + Math.sin(p.angle) * d * p.travel * ease - d * p.rise * k;
      const r = d * p.size * (0.6 + 1.0 * ease);
      blot(ctx, img, x, y, r, 0.6 * (1 - k) * Math.min(1, k * 6));
    }
  });
}

/** The blast's light (additive): a white-hot core, a brief warm bloom and fine sparks. */
export function drawExplosionFire(ctx: Ctx, d: number, elapsed: number, stagger: number) {
  const core = softSprite(X.hot, true);
  const hot = softSprite(X.hot);
  const warm = softSprite(X.warm);
  charges.forEach((charge, i) => {
    const t = elapsed - i * stagger;
    if (t < 0) return;
    const [ox, oy] = VaultMetrics.knob(i, d);
    // White-hot core: blooms in 0.1 s, gone by 0.32 s.
    if (t < 0.32) {
      const k = t / 0.32;
      blot(ctx, core, ox, oy, d * (0.08 + 0.26 * Math.min(t / 0.1, 1)), (1 - k) ** 1.6);
    }
    for (const p of charge.fire) {
      const e = t - p.delay;
      if (e < 0 || e >= p.life) continue;
      const k = e / p.life;
      const ease = 1 - (1 - k) ** 3;
      const x = ox + Math.cos(p.angle) * d * p.travel * ease;
      const y = oy + Math.sin(p.angle) * d * p.travel * ease;
      const r = d * p.size * (0.5 + 0.7 * ease);
      const a = 0.7 * (1 - k) ** 1.8;
      blot(ctx, hot, x, y, r, a * (1 - k));
      blot(ctx, warm, x, y, r, a * k);
    }
    const gravity = 1.4 * d;
    ctx.lineCap = 'round';
    for (const s of charge.sparks) {
      if (t >= s.life) continue;
      const k = t / s.life;
      const vx = Math.cos(s.angle) * s.speed * d;
      const vy = Math.sin(s.angle) * s.speed * d;
      const drag = 1 - k * 0.55;
      const x = ox + vx * t * drag;
      const y = oy + vy * t * drag + 0.5 * gravity * t * t;
      const tail = 0.03;
      const tx = x - vx * tail * drag;
      const ty = y - (vy * drag + gravity * t) * tail;
      ctx.globalAlpha = (1 - k) ** 1.2;
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(x, y);
      ctx.lineWidth = (s.width * d) / 420;
      ctx.strokeStyle = rgba(k < 0.45 ? X.spark : X.sparkWarm);
      ctx.stroke();
    }
  });
  ctx.globalAlpha = 1;
}

// MARK: - Particles

interface ContactSpark {
  angle: number;
  speed: number;
  life: number;
  width: number;
}
interface Glint {
  x: number;
  y: number;
  size: number;
  delay: number;
  life: number;
  period: number;
}
interface Mote {
  angle: number;
  speed: number;
  phase: number;
  size: number;
  wobble: number;
}
interface Streak {
  angle: number;
  length: number;
  delay: number;
}

const contact: ContactSpark[][] = [0, 1, 2].map((i) => {
  const rng = new SeededRandom(101 + i * 13);
  return Array.from({ length: 8 }, () => ({ angle: rng.next(0, 6.283), speed: rng.next(0.5, 1.3), life: rng.next(0.14, 0.28), width: rng.next(0.7, 1.3) }));
});

const glints: Glint[] = (() => {
  const rng = new SeededRandom(71);
  return Array.from({ length: 12 }, () => {
    const a = rng.next(0, 6.283);
    const k = rng.next(0.6, 1.2);
    return {
      x: Math.cos(a) * 0.42 * k,
      y: Math.sin(a) * 0.58 * k,
      size: rng.next(0.012, 0.026),
      delay: rng.next(0.1, 1.4),
      life: rng.next(0.7, 1.2),
      period: rng.next(2.6, 4.8),
    };
  });
})();

const motes: Mote[] = (() => {
  const rng = new SeededRandom(11);
  return Array.from({ length: 24 }, () => ({
    angle: rng.next(0, 6.283),
    speed: rng.next(0.03, 0.08),
    phase: rng.next(0, 1),
    size: rng.next(0.5, 1.3),
    wobble: rng.next(0, 6.283),
  }));
})();

const streaks: Streak[] = (() => {
  const rng = new SeededRandom(97);
  return Array.from({ length: 20 }, () => ({ angle: rng.next(0, 6.283), length: rng.next(0.18, 0.5), delay: rng.next(0, 0.06) }));
})();

/** A hairline ring with a faint halo. */
function ring(ctx: Ctx, x: number, y: number, radius: number, color: RGB, alpha: number, width: number) {
  if (alpha <= 0 || radius <= 0) return;
  circle(ctx, radius, x, y);
  ctx.globalAlpha = alpha * 0.18;
  ctx.lineWidth = width * 4;
  ctx.strokeStyle = rgba(color);
  ctx.stroke();
  ctx.globalAlpha = alpha;
  ctx.lineWidth = width;
  ctx.stroke();
}

export interface ParticleState {
  /** Seconds since each charge clamped on (null = hasn't). */
  hitAges: (number | null)[];
  pings: { age: number; color: RGB }[];
  /** Seconds since the reveal, or null. */
  revealAge: number | null;
  revealColor: RGB;
  rank: number;
  /** Apple reference-date seconds (the dust drifts on wall time). */
  wall: number;
}

/** VaultParticles: a few sparks where a charge bites, the tier hairlines, and the reveal's bloom (additive). */
export function drawParticles(ctx: Ctx, d: number, s: ParticleState) {
  const unit = d / 290;
  s.hitAges.forEach((t, i) => {
    if (t === null || t < 0 || t >= 0.3) return;
    const [ox, oy] = VaultMetrics.knob(i, d);
    ctx.lineCap = 'round';
    for (const sp of contact[i]!) {
      if (t >= sp.life) continue;
      const k = t / sp.life;
      const reach = d * 0.15 * sp.speed * (1 - (1 - k) ** 2);
      const tail = d * 0.03 * sp.speed * (1 - k);
      ctx.globalAlpha = (1 - k) * 0.9;
      ctx.beginPath();
      ctx.moveTo(ox + Math.cos(sp.angle) * (reach - tail), oy + Math.sin(sp.angle) * (reach - tail));
      ctx.lineTo(ox + Math.cos(sp.angle) * reach, oy + Math.sin(sp.angle) * reach);
      ctx.lineWidth = sp.width * unit;
      ctx.strokeStyle = rgba(X.spark);
      ctx.stroke();
    }
    if (t < 0.2) {
      const k = t / 0.2;
      ring(ctx, ox, oy, d * (0.06 + 0.08 * k), C.white, (1 - k) * 0.55, 0.9 * unit);
    }
  });

  for (const p of s.pings) {
    if (p.age < 0 || p.age >= 0.55) continue;
    const k = p.age / 0.55;
    const ease = 1 - (1 - k) ** 3;
    // Each tier's colour, softened towards white: a hairline, not a neon ring.
    ring(ctx, 0, 0, d * (0.52 + 0.4 * ease), mix(p.color, C.white, 0.45), (1 - k) ** 1.6 * 0.38, 1 * unit);
  }

  if (s.revealAge !== null && s.revealAge >= 0) {
    const t = s.revealAge;
    const color = s.revealColor;
    const rank = s.rank;
    if (t < 0.7) {
      const k = t / 0.7;
      const ease = 1 - (1 - k) ** 3;
      blot(ctx, softSprite(color), 0, 0, d * (0.45 + (0.5 + 0.08 * rank) * ease), 0.32 * (1 - k) ** 1.5);
      ring(ctx, 0, 0, d * (0.42 + (0.5 + 0.1 * rank) * ease), color, (1 - k) ** 1.5 * 0.7, 1.2 * unit);
    }
    if (rank >= 2) {
      const count = Math.min(streaks.length, 4 + rank * 4);
      ctx.lineCap = 'round';
      for (const st of streaks.slice(0, count)) {
        const a = t - st.delay;
        if (a < 0 || a >= 0.45) continue;
        const k = a / 0.45;
        const ease = 1 - (1 - k) ** 3;
        const r0 = d * (0.42 + 0.26 * ease);
        const r1 = r0 + d * st.length * (0.25 + 0.75 * ease) * (1 - 0.5 * k);
        ctx.globalAlpha = (1 - k) ** 1.3 * 0.4;
        ctx.beginPath();
        ctx.moveTo(Math.cos(st.angle) * r0, Math.sin(st.angle) * r0);
        ctx.lineTo(Math.cos(st.angle) * r1, Math.sin(st.angle) * r1);
        ctx.lineWidth = 0.8 * unit;
        ctx.strokeStyle = rgba(color);
        ctx.stroke();
      }
    }
    if (rank >= 4) {
      // Legendary: a few points of light catching in the air, coming and going.
      const img = softSprite(C.white, true);
      for (const g of glints) {
        let a = t - g.delay;
        if (a < 0) continue;
        if (a > g.life) {
          a = a % g.period;
          if (a >= g.life) continue;
        }
        const k = a / g.life;
        const swell = Math.sin(Math.PI * k);
        blot(ctx, img, d * g.x, d * g.y, d * g.size * (0.6 + 0.8 * swell), swell * 0.8);
      }
    }
    // Dust caught in the light, drifting out of the vault.
    const rise = Math.min(1, t / 1.2);
    const wall = s.wall;
    ctx.fillStyle = rgba(mix(color, C.white, 0.5));
    for (const m of motes) {
      const k = (((wall * m.speed + m.phase) % 1) + 1) % 1;
      const r = d * (0.12 + 0.62 * k);
      const a = m.angle + Math.sin(wall * 0.5 + m.wobble) * 0.16;
      const sz = m.size * (0.6 + k) * unit;
      ctx.globalAlpha = rise * Math.sin(Math.PI * k) * 0.35;
      circle(ctx, sz, r * Math.cos(a), r * Math.sin(a));
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
}

// MARK: - The legendary second vault

export interface InnerDoorState {
  /** 0…1 there at all. */
  appear: number;
  /** 0…1 how far the dial has spun. */
  dial: number;
  /** 0…4 bolts drawn back. */
  bolts: number;
  /** 0…1 the light breaking round its opening edge. */
  seam: number;
  /** 0…1 swung open on its left hinge (1 = edge-on, gone). */
  swing: number;
  /** The light behind it. */
  light: RGB;
}

/**
 * The inner door legendary pulls open: smaller than the vault's mouth, in the King's champagne,
 * hinged on the left. Drawn over the bottle (it hides it until it swings), under the outer door.
 */
export function drawInnerDoor(ctx: Ctx, d: number, s: InnerDoorState) {
  if (s.appear <= 0.001 || s.swing >= 0.999) return;
  const f = FINISHES.gold;
  const r = d * 0.39;
  ctx.save();
  ctx.globalAlpha = Math.min(1, s.appear);

  // The swing: hinged at its left edge, it turns away from the camera; its face foreshortens
  // and darkens as it turns.
  const angle = s.swing * (Math.PI / 2) * 0.96;
  const squash = Math.cos(angle);
  ctx.translate(-r, 0);
  ctx.scale(squash, 1);
  ctx.translate(r, 0);

  // Bolts, under the face: they slide in from the rim as they're drawn.
  for (let i = 0; i < 4; i++) {
    const drawn = Math.max(0, Math.min(1, s.bolts - i));
    const a = rad(45 + i * 90);
    ctx.save();
    ctx.rotate(a);
    const w = d * 0.065;
    const h = d * 0.042;
    capsule(ctx, r + d * 0.012 - drawn * w, 0, w, h);
    ctx.fillStyle = chrome(ctx, -h / 2, h / 2, f.boltA, f.boltB);
    ctx.fill();
    ctx.restore();
  }

  // Face.
  circle(ctx, r);
  const g = ctx.createRadialGradient(-r * 0.3, -r * 0.4, 0, -r * 0.3, -r * 0.4, r * 1.3);
  g.addColorStop(0, rgba(f.frameA));
  g.addColorStop(1, rgba(f.faceB));
  ctx.fillStyle = g;
  ctx.fill();
  ctx.save();
  circle(ctx, r);
  ctx.clip();
  brushed(ctx, r, 1.2);
  ctx.restore();
  ctx.lineWidth = 0.45;
  ctx.strokeStyle = rgba(f.engrave, 0.2);
  ctx.stroke(rosette(r * 2 * 0.92, 24, 5, 0.7, 0.08));
  strokeBorder(ctx, r * 2, Math.max(0.75, d * 0.007), chrome(ctx, -r, r, f.boltA, f.boltB));
  strokeBorder(ctx, r * 2 * 0.86, 0.6, rgba(f.edge, 0.4));

  // The dial: two and a half turns, ticks at the rim of a dark ring.
  const dr = r * 0.46;
  circle(ctx, dr);
  ctx.fillStyle = rgba(f.dial);
  ctx.fill();
  ctx.save();
  ctx.rotate(s.dial * TAU * 2.5);
  ctx.beginPath();
  for (let i = 0; i < 40; i++) {
    const a = (i / 40) * TAU;
    const r0 = dr * (i % 5 === 0 ? 0.76 : 0.86);
    ctx.moveTo(r0 * Math.cos(a), r0 * Math.sin(a));
    ctx.lineTo(dr * 0.95 * Math.cos(a), dr * 0.95 * Math.sin(a));
  }
  ctx.lineWidth = Math.max(0.6, d * 0.003);
  ctx.strokeStyle = rgba(f.edge, 0.7);
  ctx.stroke();
  ctx.restore();
  drawWildMark(ctx, dr * 0.66, rgba(f.mark, 0.92));

  // Turning away, the face loses the light.
  if (s.swing > 0) {
    circle(ctx, r * 1.02);
    ctx.fillStyle = rgba(C.black, 0.7 * s.swing);
    ctx.fill();
  }
  ctx.restore();

  // The seam: light breaking round the opening (right) edge, brighter as it parts. Drawn
  // without the swing's squash: the gap is in the vault, not on the door.
  if (s.seam > 0) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const open = s.swing;
    const edgeX = -r + 2 * r * Math.cos(open * (Math.PI / 2) * 0.96);
    ctx.lineCap = 'round';
    for (const [width, alpha] of [[d * 0.04, 0.16], [d * 0.012, 0.45], [d * 0.004, 0.95]] as const) {
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.005, -Math.PI * 0.42, Math.PI * 0.42);
      ctx.lineWidth = width;
      ctx.strokeStyle = rgba(s.light, alpha * s.seam * (1 - open));
      ctx.stroke();
    }
    if (open > 0) {
      // The wedge of light pouring out of the opening.
      const grad = ctx.createLinearGradient(edgeX, 0, r, 0);
      grad.addColorStop(0, rgba(s.light, 0.5 * s.seam * (1 - open * 0.6)));
      grad.addColorStop(1, rgba(s.light, 0));
      ctx.fillStyle = grad;
      circle(ctx, r);
      ctx.fill();
    }
    ctx.restore();
  }
}

/** The tell: the door's seams, between its bolts, lit from inside in the pull's tier colour. */
export function drawTell(ctx: Ctx, d: number, amount: number, color: RGB) {
  if (amount <= 0) return;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.shadowColor = rgba(color, 0.8 * amount);
  ctx.shadowBlur = d * 0.02 * deviceScale(ctx);
  for (let i = 0; i < VaultMetrics.bolts; i++) {
    const a = rad(VaultMetrics.boltAngle(i) + 360 / VaultMetrics.bolts / 2);
    const r0 = d * 0.33;
    const r1 = d * 0.48;
    ctx.beginPath();
    ctx.moveTo(r0 * Math.cos(a), r0 * Math.sin(a));
    ctx.lineTo(r1 * Math.cos(a), r1 * Math.sin(a));
    ctx.lineWidth = d * 0.008;
    ctx.strokeStyle = rgba(color, amount);
    ctx.stroke();
  }
  ctx.restore();
}

// MARK: - First Light

/**
 * What the player's light finds on the door: its engraving, bright, and the edges that catch.
 * Drawn once; the stage shows only the part the light is on (cutToLight).
 */
export function drawDoorGlints(ctx: Ctx, d: number, finish: VaultFinish) {
  ctx.lineWidth = 0.6;
  ctx.strokeStyle = rgba(finish.engrave, 0.42);
  ctx.stroke(rosette(d - d * 0.14, 14, 8, 0.5, 0.12));
  if (finish.guilloche) ctx.stroke(rosette(d * 0.8, 36, 3, 0.86, 0.035));
  // The dial's plate isn't engraved: its ticks and rim stand on black.
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  circle(ctx, d * 0.31);
  ctx.fill();
  ctx.restore();
  strokeBorder(ctx, d, Math.max(1, d * 0.006), rgba(finish.edge, 0.85));
  strokeBorder(ctx, d * 0.62, Math.max(1, d * 0.006), rgba(finish.edge, 0.7));
  ctx.lineWidth = Math.max(0.8, d * 0.004);
  ctx.strokeStyle = rgba(C.white, 0.7);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU;
    const r = d * 0.267;
    ctx.beginPath();
    ctx.moveTo(r * 0.84 * Math.cos(a), r * 0.84 * Math.sin(a));
    ctx.lineTo(r * Math.cos(a), r * Math.sin(a));
    ctx.stroke();
  }
}

/**
 * The sheen of metal turned on a lathe: two opposite lobes of light, on the line through the
 * center to the light. Drawn once pointing right; the stage turns it to face the light.
 */
export function drawSheen(ctx: Ctx, d: number) {
  const g = ctx.createConicGradient(-Math.PI / 2, 0, 0);
  for (const [at, a] of [[0, 0], [0.12, 0], [0.2, 0.12], [0.25, 0.46], [0.3, 0.12], [0.38, 0], [0.63, 0], [0.7, 0.07], [0.75, 0.24], [0.8, 0.07], [0.87, 0], [1, 0]] as const) g.addColorStop(at, rgba(C.white, a));
  ctx.fillStyle = g;
  circle(ctx, d * 0.478);
  ctx.fill();
  ctx.globalCompositeOperation = 'destination-out';
  circle(ctx, d * 0.31);
  ctx.fill();
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 0.5;
  ctx.fillStyle = g;
  circle(ctx, d * 0.3);
  ctx.fill();
  ctx.globalAlpha = 1;
}

/** Keeps only what the light at (x, y) reaches. */
export function cutToLight(ctx: Ctx, x: number, y: number, r: number) {
  ctx.globalCompositeOperation = 'destination-in';
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  for (const [at, a] of [[0, 1], [0.25, 0.8], [0.5, 0.4], [0.75, 0.11], [1, 0]] as const) g.addColorStop(at, rgba(C.black, a));
  ctx.fillStyle = g;
  const t = ctx.getTransform();
  ctx.fillRect(-t.e / t.a, -t.f / t.d, ctx.canvas.width / t.a, ctx.canvas.height / t.d);
  ctx.globalCompositeOperation = 'source-over';
}

/** How many of its own light's radii the veil reaches (it must cover the stage wherever the light is). */
export const VEIL_SPAN = 9;

/** The dark, with the hole the light makes in it: black everywhere, clear at the center. */
export function drawVeil(ctx: Ctx, px: number) {
  const h = px / 2;
  ctx.clearRect(0, 0, px, px);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, px, px);
  ctx.globalCompositeOperation = 'destination-out';
  const r = (h / VEIL_SPAN) * 2.6;
  const g = ctx.createRadialGradient(h, h, 0, h, h, r);
  for (let i = 0; i <= 12; i++) {
    const k = i / 12;
    const at = k * 2.6;
    g.addColorStop(k, rgba(C.black, Math.max(0, Math.exp(-at * at * 0.9) - Math.exp(-6.08) * k)));
  }
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, px, px);
  ctx.globalCompositeOperation = 'source-over';
}

/** Which of the eight bolts each pair is, top first: the pairs mirror, so the vault never looks lopsided. */
const BOLT_PAIRS = [[0, 7], [3, 4], [1, 6], [2, 5]] as const;
/** How far the bolts' canvas reaches from the vault's center, in door diameters. */
export const BOLT_SPAN = 4.4;
const SHAFT_W = 48;
const SHAFT_L = 160;
const shafts = new Map<string, HTMLCanvasElement>();

/** One shaft of light, drawn once per colour: narrow at the bolt, spreading and fading as it goes. */
function shaft(color: RGB): HTMLCanvasElement | null {
  const key = color.map((c) => c.toFixed(3)).join(',');
  const hit = shafts.get(key);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = SHAFT_L;
  c.height = SHAFT_W;
  const x = c.getContext('2d');
  if (!x) return null;
  const img = x.createImageData(SHAFT_L, SHAFT_W);
  for (let i = 0; i < SHAFT_L; i++) {
    const k = i / (SHAFT_L - 1);
    const half = 0.16 + 0.62 * k;
    const along = (1 - k) ** 1.7 * Math.min(1, k * 14);
    // Paler at the source, the rarity's own colour as it spreads.
    const pale = 0.6 * (1 - k) ** 3;
    for (let j = 0; j < SHAFT_W; j++) {
      const y = ((j + 0.5) / SHAFT_W) * 2 - 1;
      const o = (j * SHAFT_L + i) * 4;
      const across = Math.exp(-((y / half) ** 2) * 3.2) * (1 - y * y);
      for (let n = 0; n < 3; n++) img.data[o + n] = 255 * (color[n]! + (1 - color[n]!) * pale);
      img.data[o + 3] = 255 * along * across;
    }
  }
  x.putImageData(img, 0, 0);
  if (shafts.size > 8) shafts.clear();
  shafts.set(key, c);
  return c;
}

/**
 * The vault's own answer to a pull: its bolts, lit in pairs, a pair for every tier above common.
 * Each bolt glows in its socket and throws a shaft of light out over the stage. `lit` is how far
 * each pair has come on (0…1).
 */
export function drawBolts(ctx: Ctx, d: number, lit: readonly number[], color: RGB) {
  const img = shaft(color);
  const glow = softSprite(color);
  ctx.globalCompositeOperation = 'lighter';
  lit.forEach((k, pair) => {
    if (k <= 0.004) return;
    for (const i of BOLT_PAIRS[pair]!) {
      ctx.save();
      ctx.rotate(rad(VaultMetrics.boltAngle(i)));
      const at = d * 0.545;
      if (img) {
        // It strikes out from the bolt, then holds.
        const reach = d * (0.5 + 1.0 * k);
        const wide = d * 0.62;
        ctx.globalAlpha = 0.5 * Math.min(1, k);
        ctx.drawImage(img, at, -wide / 2, reach, wide);
      }
      ctx.globalAlpha = 1;
      blot(ctx, glow, at, 0, d * 0.17, 0.9 * k);
      capsule(ctx, at, 0, d * 0.088, d * 0.044);
      ctx.fillStyle = rgba(mix(color, C.white, 0.35), k);
      ctx.fill();
      // The filament: the hottest of it is a line, not a pill.
      capsule(ctx, at, 0, d * 0.06, d * 0.016);
      ctx.fillStyle = rgba(C.white, k);
      ctx.fill();
      ctx.restore();
    }
  });
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
}
