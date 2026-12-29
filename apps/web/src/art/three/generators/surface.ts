/** Fine cuts below the scale of a loft segment. Pattern coordinates follow the
 * part as it moves. Heights and pitch are in the item's 4000-unit system. */
import * as THREE from 'three';
import type { Guess, Part } from '../../../../scripts/three-fit/schema';

interface Finish extends Guess<'flutes' | 'cross' | 'chevron' | 'scales' | 'grain' | 'mesh' | 'brush' | 'shoulder' | 'crystal'> {
  bottom?: number;
  top?: number;
  pitch?: number;
  strength?: number;
  wrap?: number;
  drop?: number;
  slope?: number;
  opacity?: number;
  color?: string;
}

const patterns: Record<Finish['value'], string> = {
  flutes: `
    float a = 6.2831853 * cell.x;
    shade = (sin(a) * 0.65 - pow(0.5 + 0.5 * cos(a), 5.0) + 0.23)
      * (1.0 - smoothstep(0.25, 0.75, fwidth(cell.x)));`,
  cross: `
    vec2 d = abs(fract(vec2(cell.x + cell.y, cell.x - cell.y)) - 0.5);
    float groove = min(d.x, d.y);
    shade = smoothstep(0.03, 0.15, groove) - 0.78 + 0.38 * sin(18.0 * groove);`,
  chevron: `
    float stripe = cell.y + abs(fract(cell.x / 10.0) - 0.5) * 8.0;
    shade = sin(stripe * 6.2831853) * (1.0 - smoothstep(0.43, 0.95, fwidth(stripe)));`,
  scales: `
    cell.y *= 1.55;
    cell += 0.042 * sin(cell.yx * vec2(2.9, 3.5));
    vec2 q = abs(fract(cell) - 0.5);
    float r = length(max(q - vec2(0.27, 0.22), 0.0));
    shade = 0.32 - smoothstep(0.155, 0.23, r) + 0.65 * exp(-800.0 * (r-0.16)*(r-0.16)) * sin(6.283 * cell.y);`,
  grain: `
    float fleck = fract(sin(dot(floor(cell * vec2(0.5, 3.0)), vec2(12.9898,78.233))) * 43758.54);
    shade = 0.48 * sin(6.28 * cell.y + sin(1.6 * cell.x + cell.y * 0.33) + fleck) + fleck - 0.5;`,
  mesh: `
    vec2 q = fract(cell) - 0.5;
    float stitch = q.y - abs(q.x) * 0.76;
    shade = sin(6.283 * stitch) * (0.72 + 0.28 * cos(6.283 * q.x))
      * (1.0 - smoothstep(0.31, 0.78, fwidth(cell.x)));`,
  brush: `
    shade = fract(sin(dot(floor(cell * vec2(1.0, 0.03)), vec2(12.9898,78.233))) * 43758.54) - 0.5;`,
  shoulder: `
    float x = abs(2.0 * vSeen.x - 1.0);
    float seam = height - bounds.y + bounds.z * x * x * (1.45 - 0.45 * x);
    float aa = max(fwidth(seam), 1.0);
    cover = smoothstep(-aa, aa, seam);
    vec3 silver = trimColor * (0.96 + 0.15 * cos(9.0 * x) - 0.22 * pow(x, 12.0));
    want = mix(want, silver, cover * smoothstep(0.005, 0.043, vSeen.y));
    shade = -0.72 * (1.0 - smoothstep(0.0, aa + 9.0, abs(seam)))
      + 0.39 * (1.0 - smoothstep(0.0, aa + 7.0, abs(seam + 16.0))); `,
  crystal: `
    vec2 q = fract(cell);
    vec2 face = floor(cell) + step(1.0, q.x + q.y) * 0.41;
    float fire = fract(sin(dot(face, vec2(15.78,37.33))) * 4352.64);
    shade = fire - 0.37 + 0.45 * sin(dot(normalize(vNormal), vec3(7.0, 11.0, 4.0)) + 8.0 * fire);`,
};

export function surface(m: THREE.MeshPhysicalMaterial, part: Part, k: number): THREE.MeshPhysicalMaterial {
  const f = (part as Part & { finish?: Finish }).finish;
  if (!f) return m;
  const previous = m.onBeforeCompile;
  const key = m.customProgramCacheKey();
  m.customProgramCacheKey = () => key + ' surface ' + f.value;
  m.onBeforeCompile = (s, renderer) => {
    previous.call(m, s, renderer);
    s.uniforms.stockScale = { value: new THREE.Vector2(k, f.slope ?? 0) };
    s.uniforms.bounds = { value: new THREE.Vector4(f.bottom ?? part.foot, f.top ?? part.top, f.drop ?? 0, f.strength ?? 1) };
    s.uniforms.etch = { value: new THREE.Vector4(part.top, part.top - part.foot, (f.pitch ?? 50) * k, f.wrap ?? 0) };
    s.uniforms.coating = { value: f.opacity ?? 1 };
    s.uniforms.trimColor = { value: new THREE.Color(f.color ?? '#ffffff') };
    s.vertexShader = 'varying vec2 stock;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nstock = position.xz;');
    s.fragmentShader = 'varying vec2 stock; uniform vec4 bounds, etch; uniform vec2 stockScale; uniform vec3 trimColor; uniform float coating;\n' + s.fragmentShader
      .replace('vec3 want = unTone(seenAt.rgb);', `
        vec3 want = unTone(seenAt.rgb);
        float height = etch.x - vSeen.y * etch.y;
        float margin = min(height - bounds.x, bounds.y - height);
        float cover = smoothstep(0.0, max(fwidth(height), 1.0), margin);
        float along = etch.w > 0.0 ? atan(stock.x, stock.y) * etch.w / 6.2831853 : (stock.x + stock.y) / etch.z;
        vec2 cell = vec2(along, (height - bounds.x) / etch.z * stockScale.x);
        cell.x += cell.y * stockScale.y;
        float shade = 0.0;
        ${patterns[f.value]}
        want *= max(0.05, 1.0 + shade * bounds.w * ${f.value === 'shoulder' ? '1.0' : 'cover'});
      `)
      // A sleeve occludes the dip tube, even on clear glass.
      .replace('diffuseColor.a = mix(seenVeil, 0.92, seenEdge * seenEdge);', 'diffuseColor.a = max(cover * coating, mix(seenVeil, 0.92, seenEdge * seenEdge));');
  };
  return m;
}
