/**
 * OWNER: art. What a photo says about a part's colour, worn by a real 3D surface. A fitted item
 * (three-items/<id>.json) gives a few colour stops down each part and nine strips across it; here
 * they become a small texture and a patch for three's materials, tuned so that the part looks from
 * the front, in the studio's light, as it does in its photo.
 */
import * as THREE from 'three';
import type { Fill, Hex, Lab } from '../../../../scripts/three-fit/schema';

const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const encoded = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
const g = (t: number) => (t ** 3 > 0.008856 ? t ** 3 : (t - 16 / 116) / 7.787);

export function labOf(hex: Hex): Lab {
  const [r, g_, b] = [1, 3, 5].map((i) => linear(parseInt(hex.slice(i, i + 2), 16) / 255)) as Lab;
  const x = f((0.4124 * r + 0.3576 * g_ + 0.1805 * b) / 0.95047);
  const y = f(0.2126 * r + 0.7152 * g_ + 0.0722 * b);
  const z = f((0.0193 * r + 0.1192 * g_ + 0.9505 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

const byte = (v: number) => Math.round(encoded(Math.min(1, Math.max(0, v))) * 255);
/** Lab to sRGB bytes, into a picture. */
function put(data: Uint8Array, at: number, L: number, a: number, b: number): void {
  const y = (L + 16) / 116;
  const [X, Y, Z] = [0.95047 * g(y + a / 500), g(y), 1.08883 * g(y - b / 200)];
  data[at] = byte(3.2406 * X - 1.5372 * Y - 0.4986 * Z);
  data[at + 1] = byte(-0.9689 * X + 1.8758 * Y + 0.0415 * Z);
  data[at + 2] = byte(0.0557 * X - 0.204 * Y + 1.057 * Z);
}

const mix = (a: Lab, b: Lab, t: number) => a.map((v, i) => v + (b[i]! - v) * t) as Lab;

type Stop = [at: number, L: number, a: number, b: number];
/** `last`: the columns at the strip's foot, when they change on the way down. */
type Band = [end: number, across: Stop[], down: Stop[], last?: Stop[]];

function atStop(stops: Stop[], t: number): Lab {
  let i = 0;
  while (i + 1 < stops.length && stops[i + 1]![0] <= t) i++;
  const a = stops[i]!;
  const b = stops[i + 1] ?? a;
  const u = THREE.MathUtils.clamp((t - a[0]) / Math.max(1, b[0] - a[0]), 0, 1);
  return [1, 2, 3].map((j) => a[j]! + u * (b[j]! - a[j]!)) as Lab;
}

/** Independent gradients on different sections keep a strong highlight
 * on a shoulder from washing out the side of the bottle. */
/** `sharp`: joins as clean as in the photo, for the straight edges inside thick glass. */
function bandTexture(bands: Band[], sharp = false): THREE.DataTexture {
  const w = sharp ? 320 : 128;
  const h = sharp ? 640 : 256;
  const data = new Uint8Array(w * h * 4);
  let start = 0;
  for (const [end, across, down, last] of bands) {
    const strips = Array.from({ length: w }, (_, i) => atStop(across, (i + 0.5) * 1000 / w));
    const lower = last && Array.from({ length: w }, (_, i) => atStop(last, (i + 0.5) * 1000 / w));
    for (let j = Math.round(start * h / 1000); j < Math.round(end * h / 1000); j++) {
      const t = ((j + 0.5) * 1000 / h - start) / (end - start);
      const [L, a, b] = atStop(down, ((j + 0.5) * 1000 / h - start) * 1000 / (end - start));
      for (let i = 0; i < w; i++) {
        const c = lower ? mix(strips[i]!, lower[i]!, t) : strips[i]!;
        const offset = (j * w + i) * 4;
        put(data, offset, THREE.MathUtils.clamp(c[0] + L, 0, 100), c[1] + a, c[2] + b);
        data[offset + 3] = 255;
      }
    }
    start = end;
  }
  // Blend only at joins. A wide zone on a curved bottle needs a gradual
  // transition, while thin stripes on a cap must retain their sharp edges.
  for (let i = 1; i < bands.length; i++) {
    const end = bands[i - 1]![0];
    const span = Math.min(end - (bands[i - 2]?.[0] ?? 0), bands[i]![0] - end);
    const r = Math.min(sharp ? 2 : 21, Math.floor(span * h * 0.36 / 1000));
    const y = Math.round(end * h / 1000);
    for (let j = 1 - r; j < r; j++) {
      const t = THREE.MathUtils.smoothstep(j, -r, r);
      for (let x = 0; x < w * 4; x++) {
        const at = (y + j) * w * 4 + x;
        const a = data[(y - r) * w * 4 + x]!;
        const b = data[(y + r) * w * 4 + x]!;
        data[at] = Math.round(THREE.MathUtils.lerp(a, b, t));
      }
    }
  }
  const t = new THREE.DataTexture(data, w, h);
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.userData.banded = true;
  t.needsUpdate = true;
  return t;
}

/** A part's colours: top row first, left column first. `only`: the columns that are looked at; the others stay empty. */
export function fillTexture(fill: Fill, across = 1, glass = false, only?: number[]): THREE.DataTexture {
  const bands = (fill as Fill & { bands?: Band[] }).bands;
  if (bands) return bandTexture(bands, (fill as { sharp?: boolean }).sharp);
  const [W, H] = [36, 160];
  const data = new Uint8Array(W * H * 4);
  const sets = fill.levels ?? [fill.across];
  const down = fill.down.map(([t, c]) => [t, labOf(c)] as const);
  // Keep a bright horizontal band from bleeding into the dark glass above
  // and below it, especially where the band stops short of the edge.
  const centers = sets.map((_, i) => {
    const t = ((i + 0.5) / sets.length) * 1000;
    return down.reduce((a, b) => (Math.abs(b[0] - t) < Math.abs(a[0] - t) ? b : a))[1][0];
  });
  const columns = (only ?? Array.from({ length: W }, (_, i) => i)).map((i) => {
    const u = Math.min(8, Math.max(0, ((i + 0.5) / W) * 9 - 0.5));
    const q = Math.floor(u);
    return { i, strips: sets.map((set) => mix(set[q]!, set[q + 1] ?? set[q]!, u - q)) };
  });
  for (let j = 0; j < H; j++) {
    const t = ((j + 0.5) / H) * 1000;
    const k = Math.max(0, down.filter(([at]) => at <= t).length - 1);
    const [t0, c0] = down[k]!;
    const [t1, c1] = down[k + 1] ?? down[k]!;
    const row = mix(c0, c1, t1 > t0 ? Math.min(1, Math.max(0, (t - t0) / (t1 - t0))) : 0);
    const v = Math.min(sets.length - 1, Math.max(0, ((j + 0.5) / H) * sets.length - 0.5));
    const level = Math.floor(v);
    const next = Math.min(level + 1, sets.length - 1);
    let fraction = v - level;
    if (glass && Math.abs(centers[level]! - centers[next]!) > 40) {
      fraction = THREE.MathUtils.clamp((row[0] - centers[level]!) / (centers[next]! - centers[level]!), 0, 1);
    }
    for (const { i, strips } of columns) {
      const [a, b] = [strips[level]!, strips[next]!];
      const c = (z: 0 | 1 | 2) => row[z] + (a[z] + (b[z] - a[z]) * fraction) * across;
      const at = (j * W + i) * 4;
      put(data, at, Math.min(100, Math.max(0, c(0))), c(1), c(2));
      data[at + 3] = 255;
    }
  }
  const t = new THREE.DataTexture(data, W, H);
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

/** The colour in the middle of a part, 0 top to 1000 foot. */
export function colorAt(fill: Fill, t = 500): THREE.Color {
  const c = fill.down.reduce((a, b) => (Math.abs(b[0] - t) < Math.abs(a[0] - t) ? b : a))[1];
  return new THREE.Color(c);
}

export interface Look {
  seen: THREE.Texture;
  /** A round part shows the photo's strips where it turns from the viewer; a flat one where they are on it. */
  round?: boolean;
  /** Share of the colour that does not depend on the studio's light. */
  glow?: number;
  /** What the material throws back from the front: light for its colour, and the shine on top of it. */
  lit?: number;
  shine?: number;
  /** Glass: how much of it is seen from the front; more towards its edges. */
  veil?: number;
  /** Solid glass below the cavity. */
  heel?: boolean;
}

/** GLSL: the light that the stage's tone curve turns into this colour, and where on the photo we are. */
export const SEEN_GLSL = /* glsl */ `
  uniform sampler2D seenMap; varying vec2 vSeen;
  vec3 unTone(vec3 c) { vec3 o = clamp((c - 0.68) / 0.32, 0.0, 0.9); return min(c, 0.68) + 0.32 * o / (1.0 - o); }
  float seenAcross(vec3 n, float round_) { return mix(vSeen.x, 0.5 + 0.5 * n.x / max(length(n.xz), 0.001), round_); }`;

/** What a dark surface that is not metal or glass gives up of its sheen, and how much tighter the rest is. */
const DARK = { sheen: 0.75, tight: 0.5 };

/** Dresses a material in a part's photo colours. The geometry needs a `seen` attribute: across, down. */
export function paint<M extends THREE.MeshPhysicalMaterial>(m: M, look: Look): M {
  const banded = !!look.seen.userData.banded;
  const veil = look.veil ?? -1;
  // Print is averaged as the eye sees it, not as light: thin dark letters stay dark when they are small.
  const drawn = look.seen instanceof THREE.CanvasTexture;
  if (drawn && look.seen.userData.bump) {
    m.bumpMap = look.seen.userData.bump;
    m.bumpScale = 0.9;
  }
  const uniforms = {
    seenMap: { value: look.seen },
    seenHow: { value: new THREE.Vector4(look.glow ?? 0.25, 1 / (look.lit ?? 1), look.shine ?? 0, look.round ? 1 : 0) },
    seenVeil: { value: Math.max(0, veil) },
  };
  if (veil >= 0) Object.assign(m, { transparent: true, premultipliedAlpha: true, depthWrite: false });
  m.userData.seen = look.seen;
  const deep = veil < 0 && m.metalness < 0.5;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 seen; varying vec2 vSeen;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvSeen = seen;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform vec4 seenHow; uniform float seenVeil;${SEEN_GLSL}`)
      .replace(
        '#include <map_fragment>',
        /* glsl */ `#include <map_fragment>
        vec3 seenN = normalize(vNormal);
        vec4 seenAt = texture2D(seenMap, vec2(seenAcross(seenN, seenHow.w), vSeen.y));
        ${drawn ? 'seenAt.rgb = sRGBTransferEOTF(vec4(seenAt.rgb / max(seenAt.a, 0.004), 1.0)).rgb;' : ''}
        vec3 want = unTone(seenAt.rgb);
        // A dark surface: less of the wide pale sheen that turns black to grey, and what is left in a tighter light.
        float seenDark = ${deep ? '1.0 - smoothstep(0.015, 0.14, dot(want, vec3(0.2126, 0.7152, 0.0722)))' : '0.0'};
        want = max(want - seenHow.z * (1.0 - ${DARK.sheen} * seenDark), 0.0);
        vec3 bare = diffuseColor.rgb;
        diffuseColor.rgb = bare * want * (1.0 - seenHow.x) * seenHow.y;
        ${drawn ? 'diffuseColor.a *= seenAt.a;' : ''}
        ${veil >= 0 ? 'float seenEdge = 1.0 - abs(dot(seenN, normalize(vViewPosition))); diffuseColor.a = mix(seenVeil, 0.92, seenEdge * seenEdge);' : ''}`,
      )
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += bare * want * seenHow.x;');
    if (deep)
      s.fragmentShader = s.fragmentShader.replace(
        '#include <lights_physical_fragment>',
        /* glsl */ `#include <lights_physical_fragment>
        float seenLess = 1.0 - ${DARK.sheen} * seenDark;
        material.specularColor *= seenLess; material.specularColorBlended *= seenLess; material.specularF90 *= seenLess;
        material.roughness = max(0.0525, material.roughness * (1.0 - ${DARK.tight} * seenDark));`,
      );
    if (banded && veil < 0)
      // Narrow highlights are already in the fitted gradient. Keep a moving
      // highlight on top, attenuated where the finish is dark.
      s.fragmentShader = s.fragmentShader.replace(
        '#include <opaque_fragment>',
        'outgoingLight = mix(totalDiffuse + totalEmissiveRadiance, outgoingLight, 0.38);\n#include <opaque_fragment>',
      );
    if (look.heel)
      // The curved floor reflects a second, inverted strip of light in the foot.
      s.fragmentShader = s.fragmentShader.replace(
        '#include <opaque_fragment>',
        /* glsl */ `float face = abs(dot(seenN, normalize(vViewPosition)));
        float x = 2.0 * seenAcross(seenN, seenHow.w) - 1.0;
        float bowl = vSeen.y - (0.25 - 0.18 * x * x) - seenN.y * 0.12;
        float width = max(fwidth(bowl), 0.04);
        float light = 1.0 - smoothstep(0.0, width * 1.5, abs(bowl - 0.11));
        float shade = 1.0 - smoothstep(0.0, width + 0.07, abs(bowl));
        outgoingLight *= (0.7 + 0.3 * smoothstep(0.05, 0.6, face)) * (1.0 - 0.41 * shade);
        outgoingLight += (0.055 + want * 0.48) * light;
        #include <opaque_fragment>`,
      );
    if (veil >= 0)
      // The shine stays whole however thin the glass is. Mixed as the screen mixes: after the tone curve.
      s.fragmentShader = s.fragmentShader
        .replace('#include <opaque_fragment>', 'vec3 seenBody = totalDiffuse + totalEmissiveRadiance;\n#include <opaque_fragment>')
        .replace(
          '#include <premultiplied_alpha_fragment>',
          /* glsl */ `
          #ifdef TONE_MAPPING
            seenBody = toneMapping(seenBody);
          #endif
          vec3 body = linearToOutputTexel(vec4(seenBody, 1.0)).rgb;
          vec3 reflection = max(gl_FragColor.rgb - body, 0.0);
          // At grazing incidence the outer edge reflects first a dark strip of
          // the room and then the narrow white edge of a softbox.
          float edge = smoothstep(0.43, 0.94, seenEdge);
          float glint = 1.0 - smoothstep(0.0, 0.105, abs(seenEdge - 0.72));
          body *= 1.0 - 0.32 * edge;
          float transmission = min(body.r, min(body.g, body.b));
          gl_FragColor.rgb = (body + glint * 0.16) * diffuseColor.a + reflection * ${banded ? '(0.065 + 0.3 * transmission)' : '(0.12 + 0.66 * transmission)'};`,
        );
  };
  m.customProgramCacheKey = () => `seen ${veil >= 0} ${drawn} ${deep} ${!!look.heel} ${banded}`;
  return m;
}
