/**
 * OWNER: art. What a bag is made of. One material, told by its place on the bag: what faces the front wears the
 * photo, what faces back the cleaned picture of it, and everything between the leather's own colour, grain or patch.
 */
import * as T from 'three';
import type { BagItem, Finish, Mat } from './types';

export interface Pictures { skin?: T.Texture | undefined; under?: T.Texture | undefined; rear?: T.Texture | undefined; tile?: T.Texture | undefined }

const HOW: Record<Finish, T.MeshPhysicalMaterialParameters & { grain: number; size: number }> = {
  leather: { roughness: 0.52, specularIntensity: 0.2, envMapIntensity: 0.55, grain: 0.4, size: 110 },
  smooth: { roughness: 0.4, specularIntensity: 0.42, envMapIntensity: 0.6, grain: 0.04, size: 70 },
  pebble: { roughness: 0.54, specularIntensity: 0.2, envMapIntensity: 0.55, grain: 0.9, size: 150 },
  patent: { roughness: 0.2, clearcoat: 0.8, clearcoatRoughness: 0.08, envMapIntensity: 0.8, grain: 0, size: 70 },
  suede: { roughness: 1, sheen: 0.25, sheenRoughness: 0.6, specularIntensity: 0.08, envMapIntensity: 0.55, grain: 0.35, size: 45 },
  cloth: { roughness: 0.95, specularIntensity: 0.1, envMapIntensity: 0.5, grain: 0.5, size: 40 },
  metal: { roughness: 0.22, metalness: 1, clearcoat: 0.3, clearcoatRoughness: 0.12, grain: 0, size: 70 },
  satin: { roughness: 0.42, metalness: 0.9, grain: 0, size: 70 },
  thread: { roughness: 0.7, sheen: 0.4, specularIntensity: 0.4, grain: 0, size: 70 },
  clear: { roughness: 0.08, clearcoat: 1, transparent: true, opacity: 0.35, grain: 0, size: 70 },
};

/** Soft pebbles with a fine grain over them. Made once, shared. */
let hide: Uint8Array<ArrayBuffer> | undefined;
export function grainTexture(): T.DataTexture {
  const n = 256;
  if (!hide) {
    hide = new Uint8Array(n * n * 4).fill(255);
    const cells = 26;
    const roll = (x: number, y: number) => {
      const v = Math.sin((((x % cells) + cells) % cells) * 127.1 + (((y % cells) + cells) % cells) * 311.7) * 43758.5453;
      return v - Math.floor(v);
    };
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const [u, v] = [(x / n) * cells, (y / n) * cells], [i, j] = [Math.floor(u), Math.floor(v)];
        let [a, b] = [9, 9];
        for (let q = j - 1; q <= j + 1; q++)
          for (let p = i - 1; p <= i + 1; p++) {
            const d = Math.hypot(p + 0.15 + 0.7 * roll(p, q) - u, q + 0.15 + 0.7 * roll(p + 7, q + 13) - v);
            if (d < a) [a, b] = [d, a];
            else if (d < b) b = d;
          }
        const t = Math.min(1, (b - a) / 0.5);
        hide.fill(Math.round(255 * (t * (2 - t) * 0.88 + 0.12 * roll(x * 3, y * 5))), (y * n + x) * 4, (y * n + x) * 4 + 3);
      }
  }
  const t = new T.DataTexture(hide, n, n);
  t.wrapS = t.wrapT = T.RepeatWrapping;
  t.magFilter = T.LinearFilter;
  t.minFilter = T.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

export interface Wear {
  /** The photo on what faces the front (`round`: and the back), and what the body wears instead of it where straps were. */
  photo?: boolean | undefined;
  under?: boolean | undefined;
  round?: boolean | undefined;
  near?: boolean | undefined;
  rear?: boolean | undefined;
  zones?: [number, number, string, number?][] | undefined;
  /** The colour inside an open bag, and where its mouth is. */
  inside?: string | undefined;
  mouth?: [number, number] | undefined;
}

export function lookOf(mat: Mat, wear: Wear, item: BagItem, pictures: Pictures, grain: T.Texture): T.MeshPhysicalMaterial {
  const { grain: rough, size, ...how } = HOW[mat.f ?? 'leather'];
  const color = new T.Color('#' + mat.c);
  const metal = (how.metalness ?? 0) > 0.5;
  const m = new T.MeshPhysicalMaterial({ color, side: T.DoubleSide, ...how });
  if (how.sheen) m.sheenColor = color.clone().lerp(new T.Color(1, 1, 1), 0.3);
  const bump = rough * (mat.grain ?? 1);
  const tile = !!mat.tile && !!pictures.tile;
  const photo = !!wear.photo && !!pictures.skin, rear = !!wear.rear && !!pictures.rear;
  const zones = wear.zones?.length ? wear.zones : undefined;
  const picture = wear.under && pictures.under ? pictures.under : pictures.skin;
  const [w, h] = item.bag.size;
  m.onBeforeCompile = (o) => {
    Object.assign(o.uniforms, {
      bagPhoto: { value: picture ?? null },
      bagRear: { value: pictures.rear ?? null },
      bagTile: { value: pictures.tile ?? null },
      bagTiles: { value: new T.Vector2(...(item.bag.tileSize ?? [100, 100])) },
      bagFrom: { value: new T.Vector2(...(item.bag.tileAt ?? [0, 0])) },
      bagSize: { value: new T.Vector2(w, h) },
      bagGrain: { value: grain },
      bagHow: { value: new T.Vector2(bump, size) },
      bagInside: { value: new T.Color('#' + (wear.inside ?? '1a1512')) },
      bagMouth: { value: new T.Vector2(...(wear.mouth ?? [0, 1])) },
      ...(zones && { bagZone: { value: zones.map(([a, b]) => new T.Vector2(a, b)) }, bagZoneOf: { value: zones.map(([, , c]) => new T.Color('#' + c)) } }),
    });
    o.vertexShader = o.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 bagP; varying vec3 bagN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nbagP = position; bagN = normal;');
    o.fragmentShader = o.fragmentShader
      .replace('#include <common>', /* glsl */ `#include <common>
        varying vec3 bagP; varying vec3 bagN;
        uniform sampler2D bagPhoto; uniform sampler2D bagRear; uniform sampler2D bagTile; uniform sampler2D bagGrain;
        uniform vec2 bagSize; uniform vec2 bagTiles; uniform vec2 bagFrom; uniform vec2 bagHow; uniform vec3 bagInside; uniform vec2 bagMouth;
        ${zones ? `uniform vec2 bagZone[${zones.length}]; uniform vec3 bagZoneOf[${zones.length}];` : ''}
        // Laid on from the three sides, each where the surface faces it.
        vec4 laid(sampler2D t, vec3 p, vec3 n, vec2 s) {
          vec3 w = pow(abs(n), vec3(5.0)); w /= w.x + w.y + w.z;
          return texture2D(t, vec2(p.x, -p.y) / s) * w.z + texture2D(t, vec2(p.z, -p.y) / s) * w.x + texture2D(t, vec2(p.x, p.z) / s) * w.y;
        }`)
      .replace('#include <map_fragment>', /* glsl */ `#include <map_fragment>
        vec3 bagM = normalize(bagN);
        vec3 bagInk = diffuseColor.rgb;
        ${tile ? 'bagInk = laid(bagTile, bagP - vec3(bagFrom.x, -bagFrom.y, 0.0), bagM, bagTiles).rgb;' : ''}
        ${zones ? `for (int i = 0; i < ${zones.length}; i++) bagInk = mix(bagInk, bagZoneOf[i], smoothstep(bagZone[i].x - 1.0, bagZone[i].x + 1.0, -bagP.y) * (1.0 - smoothstep(bagZone[i].y - 1.0, bagZone[i].y + 1.0, -bagP.y)));` : ''}
        vec2 bagAt = vec2(bagP.x, -bagP.y) / bagSize;
        float bagShare = 0.0;
        ${photo ? `bagShare = smoothstep(${wear.round ? '0.5, 0.85, abs(bagM.z)' : wear.under ? '0.2, 0.6, bagM.z' : '0.1, 0.4, bagM.z'}); ${wear.near ? 'bagShare *= smoothstep(0.0, 30.0, bagP.z);' : ''} bagInk = mix(bagInk, texture2D(bagPhoto, bagAt).rgb, bagShare);` : ''}
        ${rear ? 'float bagBack = smoothstep(0.2, 0.6, -bagM.z); bagInk = mix(bagInk, texture2D(bagRear, bagAt).rgb, bagBack); bagShare = max(bagShare, bagBack);' : ''}
        float bagIn = 0.0;
        ${wear.inside ? 'if (!gl_FrontFacing) { bagIn = 1.0; bagShare = 0.0; bagInk = bagInside * mix(1.0, 0.25, smoothstep(bagMouth.x, bagMouth.y, -bagP.y)); }' : ''}
        // The photo brings its own light: it is mostly shown as it is, and the room adds to it.
        diffuseColor.rgb = bagInk * ${metal ? 'mix(1.0, 0.45, bagShare)' : 'mix(0.52, 0.22, bagShare)'};
        vec3 bagGlow = bagInk * ${metal ? 'mix(0.2, 0.62, bagShare)' : `mix(${mat.f === 'thread' ? '0.5' : '0.26'}, 0.81, bagShare)`};`)
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= 1.0 - 0.45 * bagShare;')
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>\nmaterial.specularColor *= 1.0 - ${metal ? '0.3' : '0.84'} * bagShare; material.specularF90 *= 1.0 - ${metal ? '0.3' : '0.84'} * bagShare;`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += bagGlow;')
      .replace('#include <normal_fragment_maps>', /* glsl */ `#include <normal_fragment_maps>
        {
          // The grain, as slopes: how its height changes from one pixel to the next.
          float high = laid(bagGrain, bagP, bagM, vec2(bagHow.y)).g * bagHow.x * (1.0 - 0.75 * bagShare) * (1.0 - smoothstep(3.5, 9.0, length(dFdx(bagP)) + length(dFdy(bagP))));
          ${photo ? `vec3 lum = texture2D(bagPhoto, bagAt).rgb; high += bagShare * ${metal ? '0.4' : '1.6'} * sqrt(dot(lum, vec3(0.3, 0.6, 0.1)));` : ''}
          ${tile ? 'vec3 lit = laid(bagTile, bagP - vec3(bagFrom.x, -bagFrom.y, 0.0), bagM, bagTiles).rgb; high += (1.0 - bagShare) * 2.0 * sqrt(dot(lit, vec3(0.3, 0.6, 0.1)));' : ''}
          vec3 sx = dFdx(bagP), sy = dFdy(bagP);
          float unit = length(sx) + length(sy) + 1e-5;
          vec2 slope = vec2(dFdx(high), dFdy(high)) / unit * 1.6;
          vec3 vx = normalize(dFdx(-vViewPosition)), vy = normalize(dFdy(-vViewPosition));
          normal = normalize(normal - clamp(slope.x, -0.5, 0.5) * vx - clamp(slope.y, -0.5, 0.5) * vy);
        }`);
  };
  m.customProgramCacheKey = () => ['bag', mat.f, tile, photo, rear, !!wear.round, !!wear.under, !!wear.near, zones?.length, !!wear.inside].join(' ');
  return m;
}
