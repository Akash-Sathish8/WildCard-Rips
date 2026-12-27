/**
 * First Light: the pull's own photo, lit by the light in the player's hand. One small WebGL2
 * canvas the size of the pull. The photo has no depth, so it borrows some from its cutout
 * (art/glass/maps: rounded edges) and from its own print (the label's lines catch the light).
 *
 * What shows, and when, is the point: from a way off only the edge that faces the light; close
 * to, its surface; and what the light has been over stays faintly lit, like film developing.
 * Never a hint of what it is worth: the light is the same white whatever was pulled.
 *
 * Over the stage as its own layer, never inside an element with a CSS filter (iPhone draws WebGL
 * there as a black shape, see lib/webkit.ts).
 */
import { readableImage, surfaceMaps } from '../../art/glass/surfaceCache';
import { loadImage } from '../../art/images';
import { fitPhoto } from '../../art/fit';
import type { SurfaceMaps } from '../../art/glass/maps';
import { releaseContext } from './shaders';
import { COLS, ROWS } from './torch';

/** The pull, ready to be lit: its picture, its maps, and where it sits in its box (0…1). */
export interface Subject {
  image: HTMLImageElement;
  maps: SurfaceMaps;
  box: { x: number; y: number; w: number; h: number };
}

/**
 * The subject for what `el` (the bottle's box) shows: the product's photo, or, with no photo, the
 * drawing standing in for it. Null when its pixels can't be read; the stage then lights the
 * element itself, more simply.
 */
export async function subjectFor(el: HTMLElement, imageUrl: string | null): Promise<Subject | null> {
  const bw = el.clientWidth;
  const bh = el.clientHeight;
  if (bw <= 0 || bh <= 0) return null;
  const photo = imageUrl ? await loadImage(imageUrl) : null;
  const source = photo ? await readableImage(photo) : await drawing(el, bw, bh);
  if (!source) return null;
  const maps = await surfaceMaps(source);
  if (!maps) return null;
  const fit = photo ? fitPhoto({ w: bw, h: bh }, { w: source.naturalWidth, h: source.naturalHeight }) : { left: 0, top: 0, w: bw, h: bh };
  return { image: source, maps, box: { x: fit.left / bw, y: fit.top / bh, w: fit.w / bw, h: fit.h / bh } };
}

/** The drawn stand-in (a canvas or an SVG) as a picture of its whole box. */
async function drawing(el: HTMLElement, bw: number, bh: number): Promise<HTMLImageElement | null> {
  try {
    const c = document.createElement('canvas');
    const k = 640 / Math.max(bw, bh);
    c.width = Math.round(bw * k);
    c.height = Math.round(bh * k);
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    const art = el.querySelector<HTMLCanvasElement | SVGSVGElement>('.art-layer canvas, .art-layer svg');
    if (!art) return null;
    // Laid out inside the box, which the camera scales: measure both and undo it.
    const outer = el.getBoundingClientRect();
    const r = art.getBoundingClientRect();
    const s = c.width / outer.width;
    let picture: CanvasImageSource;
    if (art instanceof HTMLCanvasElement) picture = art;
    else {
      const copy = art.cloneNode(true) as SVGSVGElement;
      copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      copy.setAttribute('width', String(Math.round(r.width * s)));
      copy.setAttribute('height', String(Math.round(r.height * s)));
      picture = await decoded(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(copy))}`);
    }
    ctx.drawImage(picture, (r.left - outer.left) * s, (r.top - outer.top) * s, r.width * s, r.height * s);
    return await decoded(c.toDataURL());
  } catch {
    return null;
  }
}

async function decoded(src: string): Promise<HTMLImageElement> {
  const i = new Image();
  i.src = src;
  await i.decode();
  return i;
}

const VERTEX = `#version 300 es
layout(location = 0) in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = vec2(aPos.x * 0.5 + 0.5, 0.5 - aPos.y * 0.5);
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uPhoto;
uniform sampler2D uNormals;
uniform sampler2D uSeen;    // what the light has been over
uniform float uAspect;      // width / height
uniform vec2 uLight;        // the light, in the photo's space (y down, 1 = its height)
uniform float uHeight;      // how far in front of it, same unit
uniform float uHand;        // how strong the light is
uniform vec3 uTint;
uniform float uIgnite;      // a legendary's outline drawing itself, foot to cap
uniform float uGlow;        // how strong that line is (it goes as the vault lights up)
uniform float uShow;        // 1 in the dark (the photo as this light shows it) … 0 lit by the vault (only the catches of light)
out vec4 outColor;

void main() {
  vec4 photo = texture(uPhoto, vUv);
  if (photo.a < 0.004) { outColor = vec4(0.0); return; }
  vec3 rgb = photo.rgb / photo.a;
  vec4 nm = texture(uNormals, vUv);
  vec3 n = normalize(nm.rgb * 2.0 - 1.0);
  float seen = smoothstep(0.0, 1.0, texture(uSeen, vUv).r);

  // The print stands a hair proud of the surface.
  vec2 px = vec2(dFdx(vUv.x), dFdy(vUv.y));
  const vec3 LUMA = vec3(0.299, 0.587, 0.114);
  float l0 = dot(texture(uPhoto, vUv - vec2(px.x, 0.0)).rgb, LUMA);
  float l1 = dot(texture(uPhoto, vUv + vec2(px.x, 0.0)).rgb, LUMA);
  float l2 = dot(texture(uPhoto, vUv - vec2(0.0, px.y)).rgb, LUMA);
  float l3 = dot(texture(uPhoto, vUv + vec2(0.0, px.y)).rgb, LUMA);
  vec2 relief = vec2(l0 - l1, (l2 - l3) * sign(px.y)) * nm.a;
  vec3 m = normalize(n + vec3(relief * 0.9, 0.0));

  vec2 p = vec2(vUv.x * uAspect, vUv.y);
  vec3 to = vec3(uLight - p, uHeight);
  float d2 = dot(to, to);
  vec3 L = to / sqrt(d2);
  float near = 1.0 / (1.0 + d2 * 26.0);          // on the surface: a small pool
  float far = 1.0 / (1.0 + d2 * 3.2);            // on the edges: seen from much further off

  float lambert = max(dot(m, L), 0.0);
  vec3 H = normalize(L + vec3(0.0, 0.0, 1.0));
  float gloss = pow(max(dot(m, H), 0.0), 54.0) * near;
  float edge = clamp(1.0 - n.z, 0.0, 1.0);
  float facing = max(dot(normalize(n.xy + 1e-4), normalize(L.xy + 1e-4)), 0.0);
  float rim = pow(edge, 1.3) * facing * facing * far;

  // Edge first, then surface: a light that has only just arrived shows little of the photo itself.
  float open = 0.1 + 0.9 * seen;
  vec3 surface = rgb * (lambert * near * 2.1 * open * uHand + 0.2 * seen * seen * min(1.0, uHand * 2.5));
  vec3 catches = uTint * (rim * 1.5 + gloss * (0.16 + 0.34 * open)) * uHand;

  // A legendary needs nobody's light: a line runs up its edge, white where it is being drawn and
  // champagne behind, split a little into colour at the tip.
  if (uIgnite > 0.0) {
    float line = smoothstep(0.42, 0.8, edge) + 0.22 * smoothstep(0.05, 0.6, edge);
    float front = 1.06 - uIgnite * 1.16;
    float drawn = smoothstep(front - 0.012, front + 0.012, vUv.y);
    float ahead = smoothstep(front - 0.09, front - 0.01, vUv.y);
    float tip = exp(-pow((vUv.y - front) / 0.05, 2.0));
    vec3 split = vec3(exp(-pow((vUv.y - front - 0.02) / 0.05, 2.0)), tip, exp(-pow((vUv.y - front + 0.02) / 0.05, 2.0)));
    catches += uGlow * line * (uTint * 0.85 * drawn + mix(split, vec3(max(split.r, max(split.g, split.b))), 0.35) * 1.4 * ahead) + uGlow * rgb * drawn * 0.1 * smoothstep(0.0, 0.5, vUv.y - front);
  }

  vec3 dark = surface + catches;
  dark = dark / (1.0 + max(max(dark.r, max(dark.g, dark.b)) - 0.85, 0.0));
  vec3 c = mix(catches * 0.55, dark, uShow);
  float a = mix(max(catches.r, max(catches.g, catches.b)) * 0.55, 1.0, uShow);
  outColor = vec4(clamp(c, 0.0, 1.0), clamp(a, 0.0, 1.0)) * photo.a;
}`;

export interface RelightFrame {
  /** The light in the photo's own space: 0…1 across and down. */
  u: number;
  v: number;
  hand: number;
  tint: [number, number, number];
  show: number;
  ignite: number;
  exposure: Float32Array;
}

export class Relight {
  private gl: WebGL2RenderingContext | null;
  private program: WebGLProgram | null = null;
  private u: Record<string, WebGLUniformLocation | null> = {};
  private textures: WebGLTexture[] = [];
  private seen = new Uint8Array(COLS * ROWS * 4);
  subject: Subject | null = null;

  constructor(readonly canvas: HTMLCanvasElement) {
    this.gl = canvas.getContext('webgl2', { premultipliedAlpha: true, alpha: true, antialias: false });
    if (this.gl) this.build(this.gl);
  }

  get ok(): boolean {
    return this.program !== null && this.subject !== null && !this.gl?.isContextLost();
  }

  private build(gl: WebGL2RenderingContext) {
    const compile = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (gl.getShaderParameter(s, gl.COMPILE_STATUS)) return s;
      if (!gl.isContextLost()) console.warn('relight shader:', gl.getShaderInfoLog(s));
      return null;
    };
    const vs = compile(gl.VERTEX_SHADER, VERTEX);
    const fs = compile(gl.FRAGMENT_SHADER, FRAGMENT);
    if (!vs || !fs) return;
    const p = gl.createProgram()!;
    gl.attachShader(p, vs);
    gl.attachShader(p, fs);
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) return;
    this.program = p;
    for (const name of ['uPhoto', 'uNormals', 'uSeen', 'uAspect', 'uLight', 'uHeight', 'uHand', 'uTint', 'uShow', 'uIgnite', 'uGlow']) this.u[name] = gl.getUniformLocation(p, name);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  }

  private bind(unit: number) {
    const gl = this.gl!;
    const t = (this.textures[unit] ??= gl.createTexture()!);
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, unit === 0);
    for (const [k, v] of [
      [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
      [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
    ] as const) gl.texParameteri(gl.TEXTURE_2D, k, v);
  }

  /** Takes the pull and draws once at nothing: the upload and the compile happen now, not as the dark falls. */
  load(subject: Subject) {
    const gl = this.gl;
    if (!gl || !this.program) return;
    try {
      this.bind(0);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, subject.image);
      this.bind(1);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, subject.maps.width, subject.maps.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(subject.maps.normals.buffer));
    } catch {
      // A picture WebGL won't take: the stage lights the element instead.
      return;
    }
    this.subject = subject;
    this.draw({ u: 0, v: 0, hand: 0, tint: [1, 1, 1], show: 0, ignite: 0, exposure: new Float32Array(COLS * ROWS) });
  }

  resize(w: number, h: number, scale: number) {
    const pw = Math.max(1, Math.round(w * scale));
    const ph = Math.max(1, Math.round(h * scale));
    if (this.canvas.width === pw && this.canvas.height === ph) return;
    this.canvas.width = pw;
    this.canvas.height = ph;
  }

  draw(f: RelightFrame) {
    const gl = this.gl;
    const s = this.subject;
    if (!gl || !this.program || !s) return;
    const aspect = s.image.naturalWidth / Math.max(1, s.image.naturalHeight);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.program);
    this.bind(0);
    this.bind(1);
    this.bind(2);
    for (let i = 0; i < f.exposure.length; i++) this.seen[i * 4] = Math.round(f.exposure[i]! * 255);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, COLS, ROWS, 0, gl.RGBA, gl.UNSIGNED_BYTE, this.seen);
    gl.uniform1i(this.u.uPhoto!, 0);
    gl.uniform1i(this.u.uNormals!, 1);
    gl.uniform1i(this.u.uSeen!, 2);
    gl.uniform1f(this.u.uAspect!, aspect);
    gl.uniform2f(this.u.uLight!, f.u * aspect, f.v);
    gl.uniform1f(this.u.uHeight!, 0.17);
    gl.uniform1f(this.u.uHand!, f.hand);
    gl.uniform3f(this.u.uTint!, ...f.tint);
    gl.uniform1f(this.u.uShow!, f.show);
    gl.uniform1f(this.u.uIgnite!, f.ignite);
    gl.uniform1f(this.u.uGlow!, f.show);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  /** Lets its textures go; the context stays with the canvas (see GlassLayer.dispose) until the canvas has left the page. */
  dispose() {
    const gl = this.gl;
    if (!gl) return;
    for (const t of this.textures) gl.deleteTexture(t);
    this.textures = [];
    if (this.program) gl.deleteProgram(this.program);
    this.program = null;
    this.subject = null;
    this.canvas.width = 1;
    this.canvas.height = 1;
    releaseContext(this.canvas, gl);
  }
}
