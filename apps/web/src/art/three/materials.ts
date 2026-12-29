/**
 * OWNER: art. What the 3D items are made of (stage.ts draws them): woven and plain leather, glass,
 * liquid, metal. Every texture is computed here, nothing is downloaded. 1 unit = 10 cm.
 */
import * as THREE from 'three';

/** Cells across the weave texture (even, so the over/under pattern repeats). */
const TILE = 6;
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
/** 0 to 1, fixed for a pair of whole numbers. */
export const hash = (x: number, y: number) => {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
};
const mod = (a: number, n: number) => ((a % n) + n) % n;

/** `hash` at every whole pair below `n`: noise asks for each of them thousands of times. */
const tables = new Map<number, Float64Array>();
function tableOf(n: number): Float64Array {
  let t = tables.get(n);
  if (!t) {
    t = new Float64Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) t[j * n + i] = hash(i, j);
    tables.set(n, t);
  }
  return t;
}

/** Smooth noise that repeats every `n` whole numbers. */
function noise(x: number, y: number, n: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const t = tableOf(n);
  const [i, k] = [mod(xi, n), mod(xi + 1, n)];
  const [j, l] = [mod(yi, n) * n, mod(yi + 1, n) * n];
  return (t[j + i]! * (1 - u) + t[j + k]! * u) * (1 - v) + (t[l + i]! * (1 - u) + t[l + k]! * u) * v;
}

/** A strip is this much of its lane: the gap lets each one be seen running on under its neighbour. */
const WIDE = 0.86;

/**
 * The weave at u, v, in cells: strips cross, each going over one and under the next. Its height (0 to
 * 1), which way the strip on top runs, and where on it this is: `across` 0 middle to 1 edge, `along`
 * 0 middle to 1 where it goes under.
 */
function weaveAt(u: number, v: number): { h: number; first: boolean; across: number; along: number } {
  const i = Math.floor(u);
  const j = Math.floor(v);
  const even = mod(i + j, 2) === 0;
  const x = (u - i) * 2 - 1;
  const y = (v - j) * 2 - 1;
  const strip = (a: number, b: number, over: boolean) => {
    const across = Math.abs(a) / WIDE;
    if (across > 1) return -1;
    const c = Math.cos((b * Math.PI) / 2);
    return 0.56 + 0.34 * (over ? c : -c) - 0.09 * across * across - 0.07 * Math.pow(across, 14);
  };
  const p = strip(y, x, even);
  const q = strip(x, y, !even);
  const first = p >= q;
  const [a, b] = first ? [y, x] : [x, y];
  const h = Math.max(p, q);
  return { h: h < 0 ? 0.1 : h, first, across: Math.min(1, Math.abs(a) / WIDE), along: h < 0 ? 1 : (first === even ? Math.abs(b) : 2 - Math.abs(b)) / (2 - WIDE) };
}
export const weaveHeight = (u: number, v: number): number => weaveAt(u, v).h;

interface Relief {
  normalMap: THREE.DataTexture;
  /** AO in red, roughness in green, for aoMap and roughnessMap. */
  surface: THREE.DataTexture;
  tint: THREE.DataTexture;
}

/** Normal, shade and tint textures from a height function over one repeating square. Worked out once, then kept for the next item. */
const kept = new Map<string, Uint8Array<ArrayBuffer>[]>();
function relief(name: string, size: number, height: (x: number, y: number) => number, depth: number, shade: (x: number, y: number, h: number) => [ao: number, rough: number, tint: number]): Relief {
  const texture = (data: Uint8Array<ArrayBuffer>) => {
    const t = new THREE.DataTexture(data, size, size);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 8;
    t.needsUpdate = true;
    return t;
  };
  const textures = ([a, b, c]: Uint8Array<ArrayBuffer>[]): Relief => ({ normalMap: texture(a!), surface: texture(b!), tint: texture(c!) });
  const old = kept.get(name);
  if (old) return textures(old);
  const h = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) h[y * size + x] = height(x / size, y / size);
  const normal = new Uint8Array(size * size * 4);
  const surface = new Uint8Array(size * size * 4);
  const tint = new Uint8Array(size * size * 4);
  const at = (x: number, y: number) => h[((y + size) % size) * size + ((x + size) % size)]!;
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const dx = (at(x + 1, y) - at(x - 1, y)) * depth * size * 0.5;
      const dy = (at(x, y + 1) - at(x, y - 1)) * depth * size * 0.5;
      const l = 1 / Math.hypot(dx, dy, 1);
      normal[i] = 127.5 - dx * l * 127.5;
      normal[i + 1] = 127.5 - dy * l * 127.5;
      normal[i + 2] = 127.5 + l * 127.5;
      const [ao, rough, t] = shade(x / size, y / size, at(x, y));
      surface[i] = ao * 255;
      surface[i + 1] = rough * 255;
      tint[i] = tint[i + 1] = tint[i + 2] = t * 255;
      normal[i + 3] = surface[i + 3] = tint[i + 3] = 255;
    }
  const made = [normal, surface, tint];
  kept.set(name, made);
  return textures(made);
}

let weave: Relief | null = null;
let grain: Relief | null = null;
let pebbles: Relief | null = null;
const grainAt = (x: number, y: number) => noise(x * 60, y * 60, 60) * 0.6 + noise(x * 130, y * 130, 130) * 0.4;

function leatherOf(r: Relief, color: number, roughness: number): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color,
    map: r.tint,
    normalMap: r.normalMap,
    aoMap: r.surface,
    roughnessMap: r.surface,
    roughness,
    sheen: 0.25,
    sheenRoughness: 0.5,
    sheenColor: new THREE.Color(color).lerp(new THREE.Color(1, 1, 1), 0.3),
    specularIntensity: 1,
  });
}

/** Woven leather. UVs are in tiles: use `weaveUv`. */
export function wovenLeather(color: number, roughness = 0.62): THREE.MeshPhysicalMaterial {
  weave ??= relief(
    'weave',
    768,
    (x, y) => {
      const { h, first } = weaveAt(x * TILE, y * TILE);
      // Fine creases run along each strip, so the eye sees which way it goes.
      const crease = first ? noise(x * 18, y * 150, 150) : noise(x * 150, y * 18, 150);
      return h + grainAt(x, y) * 0.012 + crease * 0.018;
    },
    0.024,
    (x, y) => {
      const { first, across, along } = weaveAt(x * TILE, y * TILE);
      // One shade for the whole length of a strip.
      const strip = first ? hash(3, Math.floor(y * TILE)) : hash(Math.floor(x * TILE), 11);
      // A strip lies in shade only where it goes under its neighbour. Its own sides are the high,
      // burnished edge that throws that shade: dark on one side of the line, light on the other.
      const under = clamp01((along - 0.62) / 0.38);
      const ao = 1 - 0.85 * under * under;
      const worn = clamp01((across - 0.7) / 0.2) * clamp01((1 - across) / 0.05) * (1 - under);
      return [ao, 0.8 + strip * 0.12 - worn * 0.12, Math.min(1, (0.76 + strip * 0.08 + (first ? 0 : 0.07) + worn * 0.14) * (0.4 + 0.6 * ao))];
    },
  );
  return leatherOf(weave, color, roughness);
}

/** Smooth leather with a fine grain. UVs: 1 = 5 cm. */
export function plainLeather(color: number, roughness = 0.6): THREE.MeshPhysicalMaterial {
  grain ??= relief('grain', 256, grainAt, 0.0016, (x, y) => [1, 0.9 + 0.1 * noise(x * 20, y * 20, 20), 0.95 + 0.05 * noise(x * 9, y * 9, 9)]);
  return leatherOf(grain, color, roughness);
}

/** How far a point is from the seams between soft pebbles: 0 on a seam, 1 on top. */
const PEBBLES = 34;
/** Where in its cell each pebble's middle is. */
let middles: Float64Array | null = null;
function pebbleAt(x: number, y: number): number {
  const n = PEBBLES;
  middles ??= Float64Array.from({ length: n * n * 2 }, (_, i) => {
    const [k, l] = [(i >> 1) % n, Math.floor((i >> 1) / n)];
    return 0.15 + 0.7 * (i % 2 ? hash(l + 57, k + 23) : hash(k, l));
  });
  const [u, v] = [x * n, y * n];
  const [i, j] = [Math.floor(u), Math.floor(v)];
  let a = 9;
  let b = 9;
  for (let q = j - 1; q <= j + 1; q++)
    for (let p = i - 1; p <= i + 1; p++) {
      const m = (mod(q, n) * n + mod(p, n)) * 2;
      const [dx, dy] = [p + middles[m]! - u, q + middles[m + 1]! - v];
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d < a) {
        b = a;
        a = d;
      } else if (d < b) b = d;
    }
  const t = clamp01((b - a) / 0.55);
  return t * (2 - t);
}

/** Grained leather: small soft pebbles. UVs: 1 = 5 cm. */
export function grainedLeather(color: number, roughness = 0.62): THREE.MeshPhysicalMaterial {
  pebbles ??= relief('pebbles', 512, (x, y) => pebbleAt(x, y) + grainAt(x, y) * 0.12, 0.0042, (_x, _y, h) => [0.7 + 0.3 * clamp01(h), 0.92, 0.86 + 0.14 * clamp01(h)]);
  return leatherOf(pebbles, color, roughness);
}

let crossed: Relief | undefined;
/** Leather pressed with a fine diagonal crosshatch. */
export function crossLeather(color: number, roughness = 0.62): THREE.MeshPhysicalMaterial {
  const wave = (t: number) => 0.5 + 0.5 * Math.cos(2 * Math.PI * t);
  crossed ??= relief('crosshatch', 512, (x, y) => {
    // The press never lies quite even: the lines wander a little and fade in places.
    const turn = (u: number, v: number) => Math.sin(2 * Math.PI * u) * Math.cos(2 * Math.PI * v);
    const off = 0.16 * turn(3 * x + 2 * y, 4 * y) + 0.13 * turn(7 * x, 5 * y - 3 * x) + 0.1 * turn(11 * y + 4 * x, 9 * x);
    const a = wave((x - y) * 30 + off) * (0.9 + 0.1 * turn(5 * x, 6 * y));
    const b = wave((x + y) * 30 - off * 0.8) * (0.66 + 0.2 * turn(4 * y + x, 6 * x));
    return Math.max(a, b) + grainAt(x, y) * 0.22;
  }, 0.0034, (_x, _y, h) => [0.75 + 0.25 * clamp01(h), 0.9, clamp01(0.42 + 0.72 * h)]);
  return leatherOf(crossed, color, roughness);
}

/** A point on the leather (units) to weave cells: strips run at 45 degrees. `cell` is a strip's width. */
export const toCells = (x: number, y: number, cell: number): [number, number] => [((x + y) * Math.SQRT1_2) / cell, ((y - x) * Math.SQRT1_2) / cell];
export const weaveUv = (x: number, y: number, cell: number): [number, number] => {
  const [u, v] = toCells(x, y, cell);
  return [u / TILE, v / TILE];
};

/** Polished gold. */
export const gold = () => new THREE.MeshPhysicalMaterial({ color: 0xe2ae4e, metalness: 1, roughness: 0.16, clearcoat: 0.4, clearcoatRoughness: 0.1 });

/** Lacquered metal, near black. */
export const lacquer = (color: number) => new THREE.MeshPhysicalMaterial({ color, metalness: 0.5, roughness: 0.46, clearcoat: 0.35, clearcoatRoughness: 0.3 });

export const steel = () => new THREE.MeshPhysicalMaterial({ color: 0xb9bcc4, metalness: 1, roughness: 0.24 });

export interface Slug {
  /** Half width and half depth, and the corner radius (all three equal: a round bottle). */
  half: [number, number];
  corner: number;
  bottom: number;
  /** Height of the liquid's floor, and how far in from the wall it starts. */
  floor: number;
  wall: number;
  /** The liquid as seen from under. */
  tint: number;
  /** The photo's colours for it, worn over the light inside (needs the geometry's `seen`). */
  seen?: THREE.Texture;
}

/**
 * The solid glass under the liquid. Each ray is followed through it: bent on the way in, mirrored
 * inside, out to the studio, the table or the liquid's floor. The item must stand upright.
 */
export function clearBase(s: Slug): THREE.MeshPhysicalMaterial {
  const m = new THREE.MeshPhysicalMaterial({ color: 0x000000, roughness: 0.03, ior: 1.5, envMapIntensity: 0.6 });
  const uniforms = {
    slugHalf: { value: new THREE.Vector2(...s.half) },
    slug: { value: new THREE.Vector4(s.corner, s.bottom, s.floor, s.wall) },
    slugTint: { value: new THREE.Color(s.tint) },
    slugSeen: { value: s.seen ?? null },
  };
  m.customProgramCacheKey = () => `slug ${!!s.seen}`;
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 sP; varying vec3 sN; varying vec3 sE;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nsP = position; sN = normal; sE = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <lights_physical_pars_fragment>',
        /* glsl */ `#include <lights_physical_pars_fragment>
        varying vec3 sP; varying vec3 sN; varying vec3 sE;
        uniform vec2 slugHalf; uniform vec4 slug; uniform vec3 slugTint;
        float slugWall(vec2 p, float in_) {
          float r = max(slug.x - in_, 0.001);
          vec2 q = abs(p) - (slugHalf - in_) + r;
          return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
        }
        vec2 slugOutward(vec2 p) {
          vec2 h = vec2(0.002, 0.0);
          return normalize(vec2(slugWall(p + h.xy, 0.0) - slugWall(p - h.xy, 0.0), slugWall(p + h.yx, 0.0) - slugWall(p - h.yx, 0.0)) + 1e-9);
        }
        float slugBowl(vec2 p) {
          float e = clamp(-slugWall(p, slug.w) / (slugHalf.y * 0.55), 0.0, 1.0);
          return slug.z - 0.055 * (1.0 - (1.0 - e) * (1.0 - e));
        }
        vec3 slugOut(vec3 d, vec3 away) {
          vec3 studio = vec3(0.0);
          #ifdef ENVMAP_TYPE_CUBE_UV
            studio = textureCubeUV(envMap, envMapRotation * d, 0.12).rgb;
          #endif
          float behind = smoothstep(-0.1, 0.7, dot(d, away));
          vec3 wall = vec3(0.33, 0.345, 0.385) * (0.75 + 0.5 * smoothstep(-0.5, 0.5, d.y));
          return mix(studio * 0.75, wall + max(studio - 0.12, 0.0) * 0.5, behind);
        }
        vec3 slugLight(vec3 o, vec3 d, vec3 away) {
          vec3 sum = vec3(0.0); vec3 left = vec3(1.0);
          for (int k = 0; k < 4; k++) {
            float t = 0.0; float flat_ = max(length(d.xz), 1e-4);
            // The wall, the flat foot, or the liquid's floor, which hangs down into the glass like a bowl.
            float up = 9.0; float wall_ = 0.0;
            for (int i = 0; i < 24; i++) {
              vec3 p = o + d * t;
              wall_ = -slugWall(p.xz, 0.0);
              up = slugBowl(p.xz) - p.y;
              float by = max(min(wall_ / flat_, up * 0.8), 0.0);
              t += by;
              if (by < 0.00005) break;
            }
            float foot_ = d.y < 0.0 ? (slug.y - o.y) / d.y : 9.0;
            foot_ = max(foot_, 0.0);
            bool cap = foot_ < t || up < wall_;
            t = max(min(t, foot_), 0.0);
            bool above = cap && t < foot_;
            o += d * t;
            left *= exp(-t * vec3(0.22, 0.16, 0.12));
            vec3 n;
            if (above) {
              // The liquid's floor: a bowl with a bright rounded rim.
              float e = slugWall(o.xz, slug.w);
              float rim = smoothstep(-0.055, -0.014, e) * (1.0 - smoothstep(-0.014, 0.024, e));
              sum += left * rim * vec3(0.5, 0.56, 0.68);
              if (e > 0.024) return sum + left * mix(slugTint, vec3(0.3), 0.35) * 0.7;
              vec2 h = vec2(0.004, 0.0);
              n = normalize(vec3(slugBowl(o.xz + h.xy) - slugBowl(o.xz - h.xy), -0.008, slugBowl(o.xz + h.yx) - slugBowl(o.xz - h.yx)));
              float in_ = -dot(d, n);
              // Steep: into the liquid. Shallow: the floor is a mirror.
              float see = smoothstep(0.3, 0.5, in_);
              vec3 deep = mix(slugTint, vec3(0.25, 0.265, 0.3), 0.3) * mix(0.3, 1.35, smoothstep(-slugHalf.y, 0.0, e));
              sum += left * see * deep * (1.0 - rim);
              left *= (1.0 - see) * mix(vec3(1.0), slugTint * 1.6, 0.2);
              if (see > 0.98) return sum;
            } else if (cap) {
              n = normalize(vec3(o.x * 0.35, 1.0, o.z * 0.35));
              vec3 to = refract(d, n, 1.5);
              if (dot(to, to) > 0.0) {
                // The table right under it: dim, with light gathered towards the edge.
                float e = -slugWall(o.xz, 0.0);
                return sum + left * mix(vec3(0.2, 0.21, 0.24), vec3(0.29, 0.305, 0.34) * (0.5 + 0.9 * smoothstep(0.1, 0.0, e) + 0.3 * smoothstep(0.1, 0.3, e)), smoothstep(0.0, 0.4, abs(dot(to, n))));
              }
            } else {
              vec2 g = slugOutward(o.xz);
              // The foot is rounded: that is where the bright line comes from.
              float foot = smoothstep(0.06, 0.0, o.y - slug.y);
              n = -normalize(vec3(g.x, -foot * 0.9, g.y));
              vec3 to = refract(d, n, 1.5);
              if (dot(to, to) > 0.0) return sum + left * mix(vec3(0.2, 0.21, 0.24), slugOut(to, away), smoothstep(0.0, 0.4, abs(dot(to, n))));
            }
            d = reflect(d, n);
            o += n * 0.001;
          }
          return sum + left * 0.16;
        }`,
      )
      .replace(
        '#include <opaque_fragment>',
        /* glsl */ `
        // Eight rays a pixel: the edges inside the glass are sharp, and only this smooths them.
        vec3 sPx = dFdx(sP); vec3 sPy = dFdy(sP); vec3 sNx = dFdx(sN); vec3 sNy = dFdy(sN);
        for (int k = 0; k < 8; k++) {
          vec2 j = vec2(fract(float(k) * 0.625 + 0.3125), (float(k) + 0.5) / 8.0) - 0.5;
          vec3 sQ = sP + sPx * j.x + sPy * j.y;
          vec3 sM = normalize(sN + sNx * j.x + sNy * j.y);
          // The mesh has flat facets; the glass does not. They would show as steps in every inner edge.
          vec2 sG = slugOutward(sQ.xz);
          float sSide = length(sM.xz);
          if (sSide > 0.05) sM.xz = sG * sSide;
          if (sSide > 0.98) sQ.xz -= sG * slugWall(sQ.xz, 0.0);
          vec3 sV = normalize(sQ - sE);
          float sF = pow(1.0 - clamp(-dot(sV, sM), 0.0, 1.0), 5.0);
          outgoingLight += 0.125 * (0.96 - 0.96 * sF) * slugLight(sQ - sM * 0.001, refract(sV, sM, 1.0 / 1.5), normalize(-sE));
        }
        #include <opaque_fragment>`,
      );
    if (!s.seen) return;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 seen; varying vec2 vSlug;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvSlug = seen;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D slugSeen; varying vec2 vSlug;')
      // The rays give the edges and sparkle, the photo how light and which colour they are.
      .replace('#include <opaque_fragment>', 'outgoingLight = mix(vec3(0.3), outgoingLight, 0.75) * texture2D(slugSeen, vSlug).rgb / 0.31;\n#include <opaque_fragment>');
  };
  return m;
}

/** Clear glass, tinted by the geometry's vertex colours. */
export const glass = () =>
  new THREE.MeshPhysicalMaterial({ color: 0xffffff, vertexColors: true, transmission: 1, thickness: 0.3, ior: 1.5, roughness: 0.02, metalness: 0, specularIntensity: 1, envMapIntensity: 0.5 });

export interface LiquidUniforms {
  /** Up, as the liquid feels it, in the bottle's own frame. */
  up: { value: THREE.Vector3 };
  level: { value: number };
  /** How deep the spin digs the middle: height = swirl * r². */
  swirl: { value: number };
}

/**
 * Liquid in a closed vessel: everything above its surface is cut away, and the inside of the far
 * wall, seen over the cut, is painted as the surface.
 */
export function liquid(color: number, surface: number, u: LiquidUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { ...u, color: { value: new THREE.Color(color) }, surface: { value: new THREE.Color(surface) } },
    vertexShader: /* glsl */ `
      varying vec3 p; varying vec3 n; varying vec3 e;
      void main() {
        p = position; n = normalMatrix * normal;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        e = -mv.xyz; gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 up; uniform float level; uniform float swirl; uniform vec3 color; uniform vec3 surface;
      varying vec3 p; varying vec3 n; varying vec3 e;
      void main() {
        float s = dot(p, up) - level - swirl * (dot(p.xz, p.xz) - 0.03);
        if (s > 0.0) discard;
        float f = abs(dot(normalize(n), normalize(e)));
        vec3 c = color * (0.55 + 0.6 * f);
        c = mix(c, surface, smoothstep(-0.035, -0.012, s) * 0.55);
        if (!gl_FrontFacing) c = surface;
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

/** Frees the shared textures; the next item makes them again. */
export function disposeMaterials(): void {
  for (const r of [weave, grain, pebbles, crossed]) if (r) for (const t of Object.values(r) as THREE.Texture[]) t.dispose();
  weave = grain = pebbles = null;
  crossed = undefined;
}
