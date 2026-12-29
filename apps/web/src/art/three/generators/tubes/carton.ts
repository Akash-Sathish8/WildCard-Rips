/** OWNER: art. A closed carton whose eight corners are given (photo pixels, y down, z toward the eye), so one that was
 * photographed turned stands turned; each printed face wears its own straightened picture, the rest its plain board. */
import * as T from 'three';

export interface Block {
  /** Front TL TR BR BL, then the same four behind: x, y, z each. */
  corners: number[];
  /** Pictures of the faces in the skin: left, top, right, bottom. */
  front?: number[]; left?: number[]; right?: number[]; top?: number[]; back?: number[];
  /** The board's colours from top to bottom. */
  tones: string[];
}

export function carton(b: Block, vw: number, vh: number, k: number, film: T.Texture, sheet: [number, number]) {
  const p = Array.from({ length: 8 }, (_, i) => new T.Vector3((b.corners[3 * i]! - vw / 2) * k, (vh - b.corners[3 * i + 1]!) * k, b.corners[3 * i + 2]! * k));
  const data = new Uint8Array(b.tones.flatMap(c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)).concat(255)));
  const tint = new T.DataTexture(data, 1, b.tones.length);
  tint.colorSpace = T.SRGBColorSpace;
  tint.magFilter = tint.minFilter = T.LinearFilter;
  tint.needsUpdate = true;
  const group = new T.Group();
  const face = (q: [number, number, number, number], rect?: number[], flat = false) => {
    const paint = new T.ShaderMaterial({
      uniforms: { stock: { value: rect ? film : tint }, box: { value: rect ? new T.Vector4(rect[0]! / sheet[0], 1 - rect[1]! / sheet[1], (rect[2]! - rect[0]!) / sheet[0], (rect[3]! - rect[1]!) / sheet[1]) : new T.Vector4(.5, 0, 0, -1) }, print: { value: rect ? 1 : 0 } },
      vertexShader: 'varying vec2 at; varying vec3 seen; void main() { at = uv; seen = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: `uniform sampler2D stock; uniform vec4 box; uniform float print; varying vec2 at; varying vec3 seen;
void main() { vec3 n = normalize(seen); float light = mix(.8 + .22 * max(dot(n, normalize(vec3(.1, .45, .85))), 0.), 1., print);
  gl_FragColor = vec4(texture2D(stock, vec2(box.x + at.x * box.z, box.y - at.y * box.w)).rgb * light, 1.);
  #include <colorspace_fragment>
}` });
    // A grid, so a face that narrows a little keeps its print even.
    const N = 8, position: number[] = [], uv: number[] = [], index: number[] = [], [a, c, d, e] = q.map(i => p[i]!) as [T.Vector3, T.Vector3, T.Vector3, T.Vector3];
    for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
      const u = i / N, v = j / N, s = a.clone().lerp(c, u).lerp(e.clone().lerp(d, u), v);
      position.push(s.x, s.y, s.z); uv.push(u, flat ? 0 : v);
    }
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const o = j * (N + 1) + i; index.push(o, o + N + 1, o + 1, o + 1, o + N + 1, o + N + 2); }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(position, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.setIndex(index); g.computeVertexNormals();
    group.add(new T.Mesh(g, paint));
  };
  face([0, 1, 2, 3], b.front); face([5, 4, 7, 6], b.back); face([4, 0, 3, 7], b.left); face([1, 5, 6, 2], b.right); face([4, 5, 1, 0], b.top, !b.top); face([3, 2, 6, 7], undefined, true);
  return { object: group, tint };
}
