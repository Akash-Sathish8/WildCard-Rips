/**
 * The vault's steel, drawn on canvas: VaultArt.swift (frame, interior, lip, door, mines, the W)
 * and the effects canvases of VaultEffects.swift (charge ring, flash ring, explosion, particles).
 * Every function draws around the origin (the door's center) in points; the caller sets the
 * camera transform. Blurred glows that use a gradient go to their own canvases (the CSS blur
 * does them); single-colour ones use the canvas shadow.
 */
import { keyframes, SPRING_BOUNCY, SPRING_SNAPPY } from './curves';
import { Brand, DANGER, EDGE, FINISHES, rgb, rgba, SeededRandom, VaultMetrics, type RGB, type VaultFinish } from './metrics';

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

function linearV(ctx: Ctx, y0: number, y1: number, top: RGB, bottom: RGB): CanvasGradient {
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  g.addColorStop(0, rgba(top));
  g.addColorStop(1, rgba(bottom));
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
  frameA: rgb(0x1a2620),
  frameB: rgb(0x0b110d),
  hingeA: rgb(0x3a4a42),
  hingeB: rgb(0x141c18),
  interiorA: rgb(0x0c1210),
  interiorB: rgb(0x020303),
  black: rgb(0x000000),
  white: rgb(0xffffff),
};

/** The tier's color washing over the stage behind the vault (TintWash). */
export function drawWash(ctx: Ctx, d: number, amount: number, tint: RGB) {
  if (amount <= 0) return;
  const r = d * 2.2;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = radial(ctx, 0, 0, d * 0.3, d * 2.1, [
    [tint, 0.34 * amount],
    [tint, 0.11 * amount],
    [tint, 0],
  ]);
  ctx.fillRect(-r, -r, r * 2, r * 2);
  ctx.restore();
}

/** VaultFrameBody: engraved steel, its edge light, soot once the door's gone, and two hinges. */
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
      [C.black, 0.85],
      [C.black, 0.5],
      [C.black, 0],
    ]);
    ctx.fill();
    ctx.restore();
  }
  strokeBorder(ctx, outer, 1, rgba(finish.edge, Math.min(1, 0.12 * finish.edgeBoost)));
  ctx.save();
  ctx.globalAlpha = Math.max(0, 0.35 - 0.2 * scorch);
  strokeBorder(ctx, outer - d * 0.07, Math.max(1, d * 0.005), angular(ctx, EDGE));
  ctx.restore();

  // Hinges.
  for (const side of [-1, 1]) {
    const flung = reduced ? 0 : hinges;
    const opacity = 1 - hinges;
    if (opacity <= 0) continue;
    const w = d * 0.075;
    const h = d * 0.17;
    ctx.save();
    ctx.globalAlpha = opacity;
    ctx.translate(-outer / 2 + d * 0.01 - d * 0.45 * flung, side * d * 0.26 + side * d * 0.5 * flung);
    ctx.rotate(rad(side * 160 * flung));
    rrect(ctx, 0, 0, w, h, d * 0.02);
    ctx.fillStyle = linearV(ctx, -h / 2, h / 2, finish.hingeA, finish.hingeB);
    ctx.fill();
    rrect(ctx, 0, 0, w - 1, h - 1, Math.max(0, d * 0.02 - 0.5));
    ctx.lineWidth = 1;
    ctx.strokeStyle = rgba(C.white, 0.14);
    ctx.stroke();
    ctx.restore();
  }
}

/** The frame's steel and engraving: everything about it that never changes. */
export function drawFrameBase(ctx: Ctx, d: number, finish: VaultFinish = FINISHES.steel) {
  const outer = d * VaultMetrics.frame;
  circle(ctx, outer / 2);
  const g = ctx.createRadialGradient(outer * (0.35 - 0.5), outer * (0.22 - 0.5), 0, outer * (0.35 - 0.5), outer * (0.22 - 0.5), outer * 0.75);
  g.addColorStop(0, rgba(finish.frameA));
  g.addColorStop(1, rgba(finish.frameB));
  ctx.fillStyle = g;
  ctx.fill();
  ctx.lineWidth = 0.5;
  ctx.strokeStyle = rgba(finish.engrave, finish.engraveAlpha);
  ctx.stroke(rosette(outer, 28, 4, 0.82, 0.06));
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
  const a = 0.03 + 0.1 * Math.min(light, 1);
  for (let i = 1; i < 5; i++) strokeBorder(ctx, d * (1 - i * 0.18), 1, rgba(tint, a));
  ctx.restore();
}

/** VaultFrameLip: the opening's lip and the sockets the bolts lock into. */
export function drawLip(ctx: Ctx, d: number) {
  strokeBorder(ctx, d * 1.025, d * 0.025, rgba(C.black, 0.85));
  for (let i = 0; i < VaultMetrics.bolts; i++) {
    ctx.save();
    ctx.rotate(rad(VaultMetrics.boltAngle(i)));
    const w = d * 0.1;
    const h = d * 0.062;
    capsule(ctx, d * 0.545, 0, w, h);
    ctx.fillStyle = rgba(C.black, 0.9);
    ctx.fill();
    capsule(ctx, d * 0.545, 0, w - 1, h - 1);
    ctx.lineWidth = 1;
    ctx.strokeStyle = rgba(C.white, 0.08);
    ctx.stroke();
    ctx.restore();
  }
}

// MARK: - Door

const D = {
  boltA: rgb(0xb7c7bf),
  boltB: rgb(0x56665e),
  faceA: rgb(0x1a2821),
  faceB: rgb(0x09100c),
  heat: rgb(0xff3b30),
  dial: rgb(0x060a08),
  hub: rgb(0x070b09),
};

export interface DoorState {
  /** How far each rim arc has swept (0…1). */
  arcs: [number, number, number];
  heat: number;
  /** `lit` as a number (the hub glow). */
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
    const h = d * 0.046;
    capsule(ctx, d * 0.5, 0, w, h);
    ctx.fillStyle = linearV(ctx, -h / 2, h / 2, finish.boltA, finish.boltB);
    ctx.fill();
    capsule(ctx, d * 0.5, 0, w - 0.75, h - 0.75);
    ctx.lineWidth = 0.75;
    ctx.strokeStyle = rgba(C.white, 0.3);
    ctx.stroke();
    ctx.restore();
  }
  circle(ctx, d / 2);
  const g = ctx.createRadialGradient(d * (0.36 - 0.5), d * (0.28 - 0.5), 0, d * (0.36 - 0.5), d * (0.28 - 0.5), d * 0.62);
  g.addColorStop(0, rgba(finish.faceA));
  g.addColorStop(1, rgba(finish.faceB));
  ctx.fillStyle = g;
  ctx.fill();
  ctx.lineWidth = 0.6;
  // Steel keeps its exact engraving (0.09 on the door, a hair under the frame's).
  ctx.strokeStyle = rgba(finish.engrave, finish.engraveAlpha * 0.9);
  ctx.stroke(rosette(d - d * 0.14, 14, 8, 0.5, 0.12));
  if (finish.guilloche) {
    // The better vaults are engraved twice: a finer band between the rim and the dial.
    ctx.lineWidth = 0.45;
    ctx.strokeStyle = rgba(finish.engrave, finish.engraveAlpha * 0.8);
    ctx.stroke(rosette(d * 0.8, 36, 3, 0.86, 0.035));
  }
}

/** The rim's three arcs (RimArcs), sharp. Each sweeps clockwise from twelve o'clock as it lights. */
function rimArcs(ctx: Ctx, d: number, arcs: number[], width: number, colors: RGB[]) {
  const r = (d - d * 0.045) / 2;
  const style = angular(ctx, colors, -Math.PI / 2);
  ctx.lineCap = 'round';
  ctx.lineWidth = width;
  ctx.strokeStyle = style;
  for (let i = 0; i < 3; i++) {
    const span = (1 / 3 - 0.016) * arcs[i]!;
    if (span <= 0) continue;
    const from = i / 3 + 0.008;
    ctx.beginPath();
    ctx.arc(0, 0, r, -Math.PI / 2 + from * TAU, -Math.PI / 2 + (from + span) * TAU);
    ctx.stroke();
  }
}

/**
 * The door, in the order VaultDoor stacks it. Its blurred glows sit between the plain layers
 * (a glow under the stroke that follows it, over the one before), so the door is drawn in
 * slices: plain, glow, plain, … `DOOR_LAYERS` lists them; the caller gives each its canvas.
 */
export type DoorLayer =
  | { kind: 'plain'; paint: (ctx: Ctx, d: number, s: DoorState, base?: CanvasImageSource) => void }
  | { kind: 'glow'; blur: number; paint: (ctx: Ctx, d: number, s: DoorState) => void };

const edgeOpacity = (s: DoorState) => 1 - 0.9 * s.heat;

export const DOOR_LAYERS: DoorLayer[] = [
  // Steel, the mines' red soaking in, the rim's groove, and the rim's arcs in the brand's light.
  {
    kind: 'plain',
    paint(ctx, d, s, base) {
      if (base) {
        const e = d * 0.6;
        ctx.drawImage(base, -e, -e, e * 2, e * 2);
      } else {
        drawDoorBase(ctx, d, s.finish);
      }
      if (s.heat > 0) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = s.heat;
        circle(ctx, d / 2);
        ctx.fillStyle = radial(ctx, 0, 0, 0, d * 0.5, [
          [D.heat, 0.34],
          [D.heat, 0.1],
          [D.heat, 0],
        ]);
        ctx.fill();
        ctx.restore();
      }
      const fin = s.finish ?? FINISHES.steel;
      strokeBorder(ctx, d, d * 0.045, rgba(fin.edge, Math.min(1, 0.06 * fin.edgeBoost)));
      ctx.save();
      ctx.globalAlpha = edgeOpacity(s);
      rimArcs(ctx, d, s.arcs, d * 0.018, EDGE);
      ctx.restore();
    },
  },
  // The tell, just over the door's face: light from inside, through the seams between its bolts.
  {
    kind: 'glow',
    blur: 0.02,
    paint(ctx, d, s) {
      if (s.tell && s.tellColor) drawTell(ctx, d, s.tell, s.tellColor);
    },
  },
  {
    kind: 'glow',
    blur: 0.028,
    paint(ctx, d, s) {
      ctx.globalAlpha = 0.7 * edgeOpacity(s);
      rimArcs(ctx, d, s.arcs, d * 0.05, EDGE);
    },
  },
  // The same arcs running hot, the rim's edge, the dial's face.
  {
    kind: 'plain',
    paint(ctx, d, s) {
      if (s.heat > 0) {
        ctx.save();
        ctx.globalAlpha = s.heat;
        rimArcs(ctx, d, s.arcs, d * 0.018, DANGER);
        ctx.restore();
      }
      const fin = s.finish ?? FINISHES.steel;
      strokeBorder(ctx, d, 1, rgba(fin.edge, Math.min(1, 0.16 * fin.edgeBoost)));
      circle(ctx, (d * 0.62) / 2);
      ctx.fillStyle = rgba((s.finish ?? FINISHES.steel).dial);
      ctx.fill();
    },
  },
  {
    kind: 'glow',
    blur: 0.028,
    paint(ctx, d, s) {
      if (s.heat <= 0) return;
      ctx.globalAlpha = 0.7 * s.heat;
      rimArcs(ctx, d, s.arcs, d * 0.05, DANGER);
    },
  },
  {
    kind: 'glow',
    blur: 0.02,
    paint(ctx, d, s) {
      const ds = d * 0.62;
      ctx.globalAlpha = 0.5 * edgeOpacity(s);
      strokeBorder(ctx, ds, d * 0.03, angular(ctx, EDGE));
    },
  },
  // The dial's ring (each style's glow goes under its own stroke), ticks, index, handle, hub.
  {
    kind: 'plain',
    paint(ctx, d, s) {
      const ds = d * 0.62;
      ctx.save();
      ctx.globalAlpha = edgeOpacity(s);
      strokeBorder(ctx, ds, d * 0.012, angular(ctx, EDGE));
      ctx.restore();
    },
  },
  {
    kind: 'glow',
    blur: 0.02,
    paint(ctx, d, s) {
      if (s.heat <= 0) return;
      ctx.globalAlpha = 0.5 * s.heat;
      strokeBorder(ctx, d * 0.62, d * 0.03, angular(ctx, DANGER));
    },
  },
  {
    kind: 'plain',
    paint(ctx, d, s) {
      drawDoorTop(ctx, d, s);
    },
  },
  {
    kind: 'glow',
    blur: 0.028,
    paint(ctx, d) {
      for (const a of VaultMetrics.knobAngles) {
        const r = d * VaultMetrics.knobReach;
        circle(ctx, d * 0.04, r * Math.cos(rad(a)), r * Math.sin(rad(a)));
        ctx.fillStyle = rgba(Brand.lime, 0.6);
        ctx.fill();
      }
    },
  },
  {
    kind: 'glow',
    blur: 0.02,
    paint(ctx, d, s) {
      ctx.globalAlpha = Math.min(1, 0.25 + 0.15 * s.lit);
      strokeBorder(ctx, d * 0.16, d * 0.03, angular(ctx, EDGE));
    },
  },
  {
    kind: 'plain',
    paint(ctx, d, s) {
      const hs = d * 0.16;
      strokeBorder(ctx, hs, d * 0.011, angular(ctx, EDGE));
      drawWildMark(ctx, hs * 0.54, rgba((s.finish ?? FINISHES.steel).mark));
    },
  },
];

/** The dial's danger stroke, ticks, index, the handle and the hub's face. */
function drawDoorTop(ctx: Ctx, d: number, s: DoorState) {
  const ds = d * 0.62;
  if (s.heat > 0) {
    ctx.save();
    ctx.globalAlpha = s.heat;
    strokeBorder(ctx, ds, d * 0.012, angular(ctx, DANGER));
    ctx.restore();
  }
  const tr = (ds - ds * 0.14) / 2;
  ctx.beginPath();
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * TAU - Math.PI / 2;
    const r0 = tr * (i % 5 === 0 ? 0.8 : 0.89);
    ctx.moveTo(r0 * Math.cos(a), r0 * Math.sin(a));
    ctx.lineTo(tr * Math.cos(a), tr * Math.sin(a));
  }
  ctx.lineWidth = Math.max(1, d * 0.0048);
  ctx.lineCap = 'round';
  ctx.strokeStyle = rgba(Brand.mint, 0.6 - 0.35 * s.heat);
  ctx.stroke();
  // Fixed index at twelve o'clock. Pops each time a mine clamps on.
  const pop =
    s.popAge === null
      ? 1
      : keyframes(1, [
          { kind: 'spring', to: 1.5, duration: 0.12, ...SPRING_SNAPPY },
          { kind: 'spring', to: 1, duration: 0.3, ...SPRING_BOUNCY },
        ], s.popAge);
  const tw = d * 0.045;
  const th = d * 0.035;
  const top = -ds / 2 - d * 0.005 - th / 2;
  ctx.save();
  ctx.translate(0, top);
  ctx.scale(pop, pop);
  ctx.beginPath();
  ctx.moveTo(-tw / 2, 0);
  ctx.lineTo(tw / 2, 0);
  ctx.lineTo(0, th);
  ctx.closePath();
  ctx.fillStyle = rgba(Brand.lime);
  ctx.fill();
  ctx.restore();

  // Handle: three spokes with knobs.
  const reach = d * VaultMetrics.knobReach;
  for (const a of VaultMetrics.knobAngles) {
    ctx.save();
    ctx.rotate(rad(a));
    const sh = d * 0.026;
    capsule(ctx, reach / 2, 0, reach, sh);
    const g = ctx.createLinearGradient(0, 0, reach, 0);
    g.addColorStop(0, rgba(Brand.mint));
    g.addColorStop(1, rgba(Brand.lime));
    ctx.fillStyle = g;
    ctx.fill();
    const k = d * 0.064;
    circle(ctx, k / 2, reach, 0);
    const kg = ctx.createRadialGradient(reach - k / 2 + k * 0.35, -k / 2 + k * 0.3, 0, reach - k / 2 + k * 0.35, -k / 2 + k * 0.3, d * 0.04);
    kg.addColorStop(0, rgba(C.white));
    kg.addColorStop(0.5, rgba(Brand.lime));
    kg.addColorStop(1, rgba(Brand.mint));
    ctx.fillStyle = kg;
    ctx.fill();
    ctx.restore();
  }

  // Hub with the W.
  const hs = d * 0.16;
  circle(ctx, hs / 2);
  ctx.fillStyle = rgba((s.finish ?? FINISHES.steel).hub);
  ctx.fill();
}

/** The W from the app icon: one stroke with round caps and joins, centered on the origin. */
export function drawWildMark(ctx: Ctx, width: number, style: string) {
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
    const px = -width / 2 + x * width;
    const py = -h / 2 + y * width;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  });
  ctx.lineWidth = width * 0.158;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = style;
  ctx.stroke();
}

// MARK: - Mines

const M = {
  clampA: rgb(0x8a917c),
  clampB: rgb(0x33382b),
  bodyA: rgb(0x454c3a),
  bodyB: rgb(0x14170f),
  ring: rgb(0x69715c),
  capA: rgb(0x7d8570),
  capB: rgb(0x262b20),
  hot: rgb(0xfff4d6),
  red: rgb(0xff3b30),
  offA: rgb(0x5a1512),
  offB: rgb(0x2a0907),
};

/** A disc mine (LandMine), centered on the origin. `led` 0…1 is the arming light (the glow is drawn separately). */
export function drawMine(ctx: Ctx, size: number, led: number, hot: boolean) {
  for (let i = 0; i < 3; i++) {
    ctx.save();
    ctx.rotate(rad(i * 120 + 60));
    const w = size * 0.2;
    const h = size * 0.16;
    rrect(ctx, 0, -size * 0.5, w, h, size * 0.04);
    ctx.fillStyle = linearV(ctx, -size * 0.5 - h / 2, -size * 0.5 + h / 2, M.clampA, M.clampB);
    ctx.fill();
    ctx.restore();
  }
  // When it runs hot its glow is half again its size, and in SwiftUI the ZStack's flexible
  // circles (body, rims) grow with it: the mine swells as it charges.
  const body = hot ? size * 1.5 : size;
  circle(ctx, body / 2);
  const g = ctx.createRadialGradient(body * (0.35 - 0.5), body * (0.3 - 0.5), 0, body * (0.35 - 0.5), body * (0.3 - 0.5), size * 0.6);
  g.addColorStop(0, rgba(M.bodyA));
  g.addColorStop(1, rgba(M.bodyB));
  ctx.fillStyle = g;
  ctx.fill();
  ctx.save();
  const lw = size * 0.09;
  circle(ctx, body / 2 - lw / 2);
  ctx.setLineDash([size * 0.05, size * 0.04]);
  ctx.lineWidth = lw;
  ctx.strokeStyle = rgba(M.ring);
  ctx.stroke();
  ctx.restore();
  strokeBorder(ctx, body, 1, rgba(C.black, 0.7));
  strokeBorder(ctx, body - size * 0.18, 0.75, rgba(C.white, 0.1));
  // Pressure cap.
  const cap = size * 0.52;
  circle(ctx, cap / 2);
  ctx.fillStyle = linearV(ctx, -cap / 2, cap / 2, M.capA, M.capB);
  ctx.fill();
  strokeBorder(ctx, cap, 0.75, rgba(C.white, 0.22));
  // Lens.
  circle(ctx, size * 0.15);
  ctx.fillStyle = rgba(C.black, 0.85);
  ctx.fill();
  const ledColor = hot ? M.hot : M.red;
  const lr = size * 0.115;
  const lx = -lr + lr * 2 * 0.4;
  const ly = -lr + lr * 2 * 0.35;
  const off = () => {
    circle(ctx, lr);
    const og = ctx.createRadialGradient(lx, ly, 0, lx, ly, size * 0.13);
    og.addColorStop(0, rgba(M.offA));
    og.addColorStop(1, rgba(M.offB));
    ctx.fillStyle = og;
    ctx.fill();
  };
  if (led < 1) off();
  if (led > 0) {
    ctx.save();
    ctx.globalAlpha = led;
    circle(ctx, lr);
    const on = ctx.createRadialGradient(lx, ly, 0, lx, ly, size * 0.13);
    on.addColorStop(0, rgba(C.white));
    on.addColorStop(0.5, rgba(ledColor));
    on.addColorStop(1, rgba(ledColor, 0.85));
    ctx.fillStyle = on;
    ctx.fill();
    ctx.restore();
  }
}

/**
 * A blurred disc of one colour, drawn through the canvas shadow (the only blur WebKit's canvas
 * has): the disc itself is drawn far off to the left in device space and only its shadow lands.
 * `blur` is SwiftUI's blur radius, in the current user space.
 */
export function blurredDisc(ctx: Ctx, x: number, y: number, r: number, color: RGB, alpha: number, blur: number) {
  if (alpha <= 0 || r <= 0) return;
  const m = ctx.getTransform();
  const k = Math.sqrt(Math.abs(m.a * m.d - m.b * m.c));
  const dx = m.a * x + m.c * y + m.e;
  const dy = m.b * x + m.d * y + m.f;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const far = 20_000;
  ctx.shadowColor = rgba(color, alpha * ctx.globalAlpha);
  ctx.shadowBlur = blur * BLUR_TO_SHADOW * k;
  ctx.shadowOffsetX = far;
  ctx.shadowOffsetY = 0;
  ctx.globalAlpha = 1;
  circle(ctx, r * k, dx - far, dy);
  ctx.fillStyle = '#000';
  ctx.fill();
  ctx.restore();
}

/**
 * SwiftUI's blur radius → canvas shadowBlur (in device pixels, which shadows ignore the
 * transform for). Canvas shadowBlur is twice the Gaussian's standard deviation.
 */
export let BLUR_TO_SHADOW = 2 * 1;
/** SwiftUI's blur radius → CSS blur() (the Gaussian's standard deviation). */
export let BLUR_TO_CSS = 1;
export function setBlurScale(k: number) {
  BLUR_TO_CSS = k;
  BLUR_TO_SHADOW = 2 * k;
}

/** The mine's arming light glowing (plus-lighter layer). */
export function drawMineGlow(ctx: Ctx, size: number, led: number, hot: boolean) {
  if (led <= 0) return;
  const r = (size * (hot ? 1.5 : 0.8)) / 2;
  blurredDisc(ctx, 0, 0, r, hot ? M.hot : M.red, 0.95 * led, size * (hot ? 0.36 : 0.22));
}

/** The charge gathering before the blast: a ring of light drawn into each mine. */
export function drawChargeRing(ctx: Ctx, size: number, progress: number) {
  const p = Math.min(Math.max(progress, 0), 1);
  if (p <= 0 || p >= 1) return;
  const k = 3.2 - 2.9 * p;
  const lw = Math.max(1, size * 0.045);
  ctx.save();
  ctx.scale(k, k);
  strokeBorder(ctx, size, lw, rgba(M.hot, 0.9 * p));
  ctx.restore();
}

/** A one-shot flash ring (FlashRing), in a frame of `size`. */
export function drawFlashRing(ctx: Ctx, size: number, color: RGB, progress: number) {
  const p = progress;
  if (p >= 1) return;
  const lw = 2 + 18 * (1 - p);
  const k = 0.3 + p * 2.4;
  const blur = 6 * p;
  const r = Math.max(0, (size / 2 - lw / 2) * k);
  ctx.save();
  if (blur > 0.05) {
    const m = ctx.getTransform();
    const s = Math.sqrt(Math.abs(m.a * m.d - m.b * m.c));
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const far = 20_000;
    ctx.shadowColor = rgba(color, (1 - p) * ctx.globalAlpha);
    ctx.globalAlpha = 1;
    ctx.shadowBlur = blur * BLUR_TO_SHADOW * s;
    ctx.shadowOffsetX = far;
    ctx.lineWidth = lw * k * s;
    ctx.beginPath();
    ctx.arc(m.e - far, m.f, r * s, 0, TAU);
    ctx.strokeStyle = '#000';
  } else {
    ctx.lineWidth = lw * k;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, TAU);
    ctx.strokeStyle = rgba(color, 1 - p);
  }
  ctx.stroke();
  ctx.restore();
}

// MARK: - Explosion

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
    const fire: Puff[] = Array.from({ length: 14 }, () => ({
      angle: rng.next(0, 6.283),
      travel: rng.next(0.05, 0.26),
      size: rng.next(0.14, 0.24),
      life: rng.next(0.55, 0.95),
      delay: rng.next(0, 0.08),
      rise: 0,
    }));
    const smoke: Puff[] = Array.from({ length: 9 }, () => ({
      angle: rng.next(0, 6.283),
      travel: rng.next(0.1, 0.32),
      size: rng.next(0.14, 0.24),
      life: rng.next(1.4, 2.2),
      delay: rng.next(0.08, 0.25),
      rise: rng.next(0.12, 0.3),
    }));
    const sparks: BlastSpark[] = Array.from({ length: 26 }, () => ({
      angle: rng.next(0, 6.283),
      speed: rng.next(0.9, 2.6),
      life: rng.next(0.5, 1.1),
      width: rng.next(1.2, 2.6),
    }));
    return { fire, smoke, sparks };
  }))();

const X = {
  smokeA: rgb(0x252c27),
  smokeB: rgb(0x1a201c),
  coreB: rgb(0xffe9a8),
  orange: rgb(0xffb347),
  fireHot: rgb(0xfff1c2),
  fireRed: rgb(0xd9542a),
  fireEdge: rgb(0xff7a2e),
  sparkHot: rgb(0xfff6d8),
};

/** The blast's dark smoke (normal blending): drawn under everything bright. */
export function drawExplosionSmoke(ctx: Ctx, d: number, elapsed: number, stagger: number) {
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
      const r = d * p.size * (0.5 + 0.9 * ease);
      ctx.globalAlpha = 0.55 * (1 - k) * Math.min(1, k * 5);
      circle(ctx, r, x, y);
      ctx.fillStyle = radial(ctx, x, y, 0, r, [
        [X.smokeA, 1],
        [X.smokeB, 0.5],
        [X.smokeB, 0],
      ]);
      ctx.fill();
    }
  });
  ctx.globalAlpha = 1;
}

/** The blast's fire and sparks (plus-lighter layer). */
export function drawExplosionFire(ctx: Ctx, d: number, elapsed: number, stagger: number) {
  charges.forEach((charge, i) => {
    const t = elapsed - i * stagger;
    if (t < 0) return;
    const [ox, oy] = VaultMetrics.knob(i, d);
    // White-hot core: blooms in 0.15 s, gone by 0.4 s.
    if (t < 0.4) {
      const k = t / 0.4;
      const r = d * (0.06 + 0.3 * Math.min(t / 0.15, 1));
      ctx.globalAlpha = (1 - k) ** 1.5;
      circle(ctx, r, ox, oy);
      ctx.fillStyle = radial(ctx, ox, oy, 0, r, [
        [C.white, 1],
        [X.coreB, 1],
        [X.orange, 0.4],
        [X.orange, 0],
      ]);
      ctx.fill();
    }
    for (const p of charge.fire) {
      const e = t - p.delay;
      if (e < 0 || e >= p.life) continue;
      const k = e / p.life;
      const ease = 1 - (1 - k) ** 3;
      const x = ox + Math.cos(p.angle) * d * p.travel * ease;
      const y = oy + Math.sin(p.angle) * d * p.travel * ease;
      const r = d * p.size * (0.35 + 0.65 * ease);
      const core = k < 0.3 ? X.fireHot : k < 0.6 ? X.orange : X.fireRed;
      ctx.globalAlpha = (1 - k) ** 1.5;
      circle(ctx, r, x, y);
      ctx.fillStyle = radial(ctx, x, y, 0, r, [
        [core, 1],
        [X.fireEdge, 0.55],
        [X.fireEdge, 0],
      ]);
      ctx.fill();
    }
    const gravity = 2.2 * d;
    ctx.lineCap = 'round';
    for (const s of charge.sparks) {
      if (t >= s.life) continue;
      const k = t / s.life;
      const vx = Math.cos(s.angle) * s.speed * d;
      const vy = Math.sin(s.angle) * s.speed * d;
      const drag = 1 - k * 0.5;
      const x = ox + vx * t * drag;
      const y = oy + vy * t * drag + 0.5 * gravity * t * t;
      const tail = 0.035;
      const tx = x - vx * tail * drag;
      const ty = y - (vy * drag + gravity * t) * tail;
      ctx.globalAlpha = 1 - k;
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(x, y);
      ctx.lineWidth = (s.width * d) / 290;
      ctx.strokeStyle = rgba(k < 0.4 ? X.sparkHot : X.orange);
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
  return Array.from({ length: 14 }, () => ({ angle: rng.next(0, 6.283), speed: rng.next(0.5, 1.5), life: rng.next(0.16, 0.34), width: rng.next(1, 2) }));
});

const glints: Glint[] = (() => {
  const rng = new SeededRandom(71);
  return Array.from({ length: 30 }, () => {
    const a = rng.next(0, 6.283);
    const k = rng.next(0.55, 1.25);
    return {
      x: Math.cos(a) * 0.42 * k,
      y: Math.sin(a) * 0.58 * k,
      size: rng.next(0.035, 0.085),
      delay: rng.next(0.05, 1.5),
      life: rng.next(0.55, 1.0),
      period: rng.next(2.4, 4.6),
    };
  });
})();

const motes: Mote[] = (() => {
  const rng = new SeededRandom(11);
  return Array.from({ length: 30 }, () => ({
    angle: rng.next(0, 6.283),
    speed: rng.next(0.035, 0.1),
    phase: rng.next(0, 1),
    size: rng.next(0.6, 1.7),
    wobble: rng.next(0, 6.283),
  }));
})();

const streaks: Streak[] = (() => {
  const rng = new SeededRandom(97);
  return Array.from({ length: 26 }, () => ({ angle: rng.next(0, 6.283), length: rng.next(0.25, 0.85), delay: rng.next(0, 0.08) }));
})();

const SPARK = rgb(0xffe9b8);

function ring(ctx: Ctx, x: number, y: number, radius: number, color: RGB, alpha: number, width: number) {
  if (alpha <= 0 || radius <= 0) return;
  circle(ctx, radius, x, y);
  ctx.globalAlpha = alpha * 0.28;
  ctx.lineWidth = width * 5;
  ctx.strokeStyle = rgba(color);
  ctx.stroke();
  ctx.globalAlpha = alpha;
  ctx.lineWidth = width;
  ctx.stroke();
}

export interface ParticleState {
  /** Seconds since each mine clamped on (null = hasn't). */
  hitAges: (number | null)[];
  pings: { age: number; color: RGB }[];
  /** Seconds since the reveal, or null. */
  revealAge: number | null;
  revealColor: RGB;
  rank: number;
  /** Apple reference-date seconds (the dust drifts on wall time). */
  wall: number;
}

/** VaultParticles: sparks where a mine bites, the tier rings, and the reveal's flare (plus-lighter layer). */
export function drawParticles(ctx: Ctx, d: number, s: ParticleState) {
  const unit = d / 290;
  s.hitAges.forEach((t, i) => {
    if (t === null || t < 0 || t >= 0.4) return;
    const [ox, oy] = VaultMetrics.knob(i, d);
    ctx.lineCap = 'round';
    for (const sp of contact[i]!) {
      if (t >= sp.life) continue;
      const k = t / sp.life;
      const reach = d * 0.2 * sp.speed * (1 - (1 - k) ** 2);
      const tail = d * 0.045 * sp.speed * (1 - k);
      ctx.globalAlpha = 1 - k;
      ctx.beginPath();
      ctx.moveTo(ox + Math.cos(sp.angle) * (reach - tail), oy + Math.sin(sp.angle) * (reach - tail));
      ctx.lineTo(ox + Math.cos(sp.angle) * reach, oy + Math.sin(sp.angle) * reach);
      ctx.lineWidth = sp.width * unit;
      ctx.strokeStyle = rgba(SPARK);
      ctx.stroke();
    }
    if (t < 0.22) {
      const k = t / 0.22;
      ring(ctx, ox, oy, d * (0.06 + 0.12 * k), C.white, (1 - k) * 0.8, 1.6 * unit);
    }
  });

  for (const p of s.pings) {
    if (p.age < 0 || p.age >= 0.6) continue;
    const k = p.age / 0.6;
    const ease = 1 - (1 - k) ** 3;
    ring(ctx, 0, 0, d * (0.5 + 0.5 * ease), p.color, (1 - k) ** 1.6 * 0.9, (3.2 - 2.4 * k) * unit);
  }

  if (s.revealAge !== null && s.revealAge >= 0) {
    const t = s.revealAge;
    const color = s.revealColor;
    const rank = s.rank;
    if (t < 0.75) {
      const k = t / 0.75;
      const ease = 1 - (1 - k) ** 3;
      ring(ctx, 0, 0, d * (0.4 + (0.55 + 0.12 * rank) * ease), color, (1 - k) ** 1.5, (3.6 + 0.5 * rank) * (1 - 0.8 * k) * unit);
    }
    if (rank >= 2) {
      const count = Math.min(streaks.length, 6 + rank * 5);
      ctx.lineCap = 'round';
      for (const st of streaks.slice(0, count)) {
        const a = t - st.delay;
        if (a < 0 || a >= 0.5) continue;
        const k = a / 0.5;
        const ease = 1 - (1 - k) ** 3;
        const r0 = d * (0.4 + 0.28 * ease);
        const r1 = r0 + d * st.length * (0.25 + 0.75 * ease) * (1 - 0.5 * k);
        ctx.globalAlpha = (1 - k) ** 1.3 * 0.85;
        ctx.beginPath();
        ctx.moveTo(Math.cos(st.angle) * r0, Math.sin(st.angle) * r0);
        ctx.lineTo(Math.cos(st.angle) * r1, Math.sin(st.angle) * r1);
        ctx.lineWidth = 1.4 * unit;
        ctx.strokeStyle = rgba(color);
        ctx.stroke();
      }
      const n = Math.min(glints.length, (rank - 1) * 10);
      for (const g of glints.slice(0, n)) {
        let a = t - g.delay;
        if (a < 0) continue;
        if (a > g.life) {
          if (rank < 4) continue;
          a = a % g.period;
          if (a >= g.life) continue;
        }
        const k = a / g.life;
        const swell = Math.sin(Math.PI * k);
        const r = d * g.size * swell;
        const x = d * g.x;
        const y = d * g.y;
        ctx.globalAlpha = swell;
        star(ctx, x, y, r);
        ctx.fillStyle = rgba(color);
        ctx.fill();
        ctx.globalAlpha = swell * 0.9;
        star(ctx, x, y, r * 0.5);
        ctx.fillStyle = rgba(C.white);
        ctx.fill();
      }
    }
    // Dust caught in the light, drifting out of the vault.
    const rise = Math.min(1, t / 1.2);
    const wall = s.wall;
    for (const m of motes) {
      const k = (((wall * m.speed + m.phase) % 1) + 1) % 1;
      const r = d * (0.12 + 0.62 * k);
      const a = m.angle + Math.sin(wall * 0.5 + m.wobble) * 0.16;
      const sz = m.size * (0.6 + k) * unit;
      ctx.globalAlpha = rise * Math.sin(Math.PI * k) * 0.55;
      circle(ctx, sz, r * Math.cos(a), r * Math.sin(a));
      ctx.fillStyle = rgba(color);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
}

/** A four-point glint: long arms, pinched waist. */
function star(ctx: Ctx, x: number, y: number, r: number) {
  const w = r * 0.13;
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.quadraticCurveTo(x + w, y - w, x + r, y);
  ctx.quadraticCurveTo(x + w, y + w, x, y + r);
  ctx.quadraticCurveTo(x - w, y + w, x - r, y);
  ctx.quadraticCurveTo(x - w, y - w, x, y - r);
  ctx.closePath();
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
  /** The tier's light (legendary). */
  light: RGB;
}

/**
 * The inner door legendary pulls open: smaller than the vault's mouth, gold, hinged on the left.
 * Drawn over the bottle (it hides it until it swings), under the outer door's canvases.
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
    const h = d * 0.05;
    capsule(ctx, r + d * 0.012 - drawn * w, 0, w, h);
    ctx.fillStyle = linearV(ctx, -h / 2, h / 2, f.boltA, f.boltB);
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
  ctx.lineWidth = 0.5;
  ctx.strokeStyle = rgba(f.engrave, 0.26);
  ctx.stroke(rosette(r * 2 * 0.92, 24, 5, 0.7, 0.08));
  strokeBorder(ctx, r * 2, Math.max(1, d * 0.012), rgba(f.edge, 0.85));
  strokeBorder(ctx, r * 2 * 0.86, Math.max(0.75, d * 0.004), rgba(f.edge, 0.45));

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
    const r0 = dr * (i % 5 === 0 ? 0.74 : 0.84);
    ctx.moveTo(r0 * Math.cos(a), r0 * Math.sin(a));
    ctx.lineTo(dr * 0.95 * Math.cos(a), dr * 0.95 * Math.sin(a));
  }
  ctx.lineWidth = Math.max(1, d * 0.004);
  ctx.strokeStyle = rgba(f.edge, 0.8);
  ctx.stroke();
  ctx.restore();
  drawWildMark(ctx, dr * 0.7, rgba(f.mark));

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
    for (const [width, alpha] of [[d * 0.05, 0.25], [d * 0.018, 0.6], [d * 0.006, 1]] as const) {
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.005, -Math.PI * 0.42, Math.PI * 0.42);
      ctx.lineWidth = width;
      ctx.strokeStyle = rgba(s.light, alpha * s.seam * (1 - open));
      ctx.stroke();
    }
    if (open > 0) {
      // The wedge of light pouring out of the opening.
      const grad = ctx.createLinearGradient(edgeX, 0, r, 0);
      grad.addColorStop(0, rgba(s.light, 0.55 * s.seam * (1 - open * 0.6)));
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
  for (let i = 0; i < VaultMetrics.bolts; i++) {
    const a = rad(VaultMetrics.boltAngle(i) + 360 / VaultMetrics.bolts / 2);
    const r0 = d * 0.33;
    const r1 = d * 0.48;
    ctx.beginPath();
    ctx.moveTo(r0 * Math.cos(a), r0 * Math.sin(a));
    ctx.lineTo(r1 * Math.cos(a), r1 * Math.sin(a));
    ctx.lineWidth = d * 0.012;
    ctx.strokeStyle = rgba(color, amount);
    ctx.stroke();
  }
  ctx.restore();
}
