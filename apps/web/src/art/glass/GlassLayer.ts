/**
 * OWNER: art. Draws a bottle photo as glass, on one WebGL2 canvas over the 2D photo.
 *
 * What it adds to the flat cutout, all from the surface maps (maps.ts):
 * - lens: the photo seen through its own glass, bent toward the edges where the glass is thick
 * - rim: the environment's colour (the vault's tier light on stage) caught on the edges, Fresnel
 * - key light: a specular highlight that slides as the device tilts
 * - glint: the reveal's sweep, bending around the curve instead of crossing it as a flat band
 * - liquid: a surface that stays level with the world while the glass leans, with a bright
 *   meniscus and a small wave while it moves; above it the glass is empty
 * - dispersion: the rim and highlights split into colour, for the top tiers only
 *
 * Returns false from `ok` when WebGL2 or the shader isn't available; the 2D photo stays.
 */
import type { SurfaceMaps } from './maps';

export interface GlassInputs {
  /** -1…1 device or pointer tilt. */
  tilt: { x: number; y: number };
  /** 0…1 sweep position, or null for none. */
  glint: number | null;
  /** Liquid surface angle relative to the glass, radians. */
  surface: number;
  /** 0…1 how much the surface ripples (follows the slosh's speed). */
  wave: number;
  /** Environment light colour, 0…1. */
  env: [number, number, number];
  /** 0…1+ how strongly the environment lights the rim. */
  envStrength: number;
  /** 0…1 colour split on highlights. */
  dispersion: number;
  /** Seconds, for the wave. */
  time: number;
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
uniform sampler2D uRegions;
uniform vec2 uTilt;
uniform float uGlint;      // < -1 = none
uniform float uSurface;
uniform float uWave;
uniform vec3 uEnv;
uniform float uEnvStrength;
uniform float uDispersion;
uniform float uTime;
uniform vec2 uBody;        // body top, bottom (0 = top of the photo)
uniform vec3 uJuice;
uniform float uAspect;     // width / height of the photo
uniform float uLiquid;     // 0…1 how visible the juice is (0 = opaque or very dark glass)
out vec4 outColor;

float rimAt(float nz) { return pow(clamp(1.0 - nz, 0.0, 1.0), 3.4); }

void main() {
  vec4 photo = texture(uPhoto, vUv);
  if (photo.a < 0.004) { outColor = vec4(0.0); return; }
  vec4 nm = texture(uNormals, vUv);
  vec3 n = normalize(nm.rgb * 2.0 - 1.0);
  float height = nm.a;
  vec4 reg = texture(uRegions, vUv);
  float body = reg.r;
  float cap = reg.g;

  // Lens: thick glass at the edges bends what's behind it (here, the photo's own interior).
  vec2 bend = n.xy * 0.018 * (1.0 - height) * (1.0 - cap);
  vec4 seen = texture(uPhoto, vUv - bend);
  vec4 base = seen.a > 0.5 ? seen : photo;
  // Un-premultiply for lighting.
  vec3 rgb = base.a > 0.0 ? base.rgb / base.a : base.rgb;

  // Liquid. The fill line sits near the shoulder; the surface pivots round the body's middle
  // and stays level with the world, so relative to the glass it tips by uSurface.
  float bodyH = max(uBody.y - uBody.x, 0.001);
  float fillY = uBody.x + bodyH * 0.1;
  float dx = (vUv.x - 0.5) * uAspect;
  float wave = uWave * 0.006 * sin(dx * 38.0 + uTime * 9.0) * sin(uTime * 3.1);
  float surfaceY = fillY + tan(uSurface) * dx + wave;
  float below = smoothstep(surfaceY - 0.003, surfaceY + 0.003, vUv.y);
  if (body > 0.5 && uLiquid > 0.0) {
    // Above the surface: empty glass, the juice's colour drained out and the light through it.
    vec3 empty = mix(vec3(dot(rgb, vec3(0.299, 0.587, 0.114))), rgb, 0.25) * 1.08 + 0.06;
    rgb = mix(rgb, mix(empty, rgb, below), uLiquid);
    // The meniscus: a thin bright line where the surface meets the glass.
    float line = exp(-pow((vUv.y - surfaceY) / 0.0045, 2.0));
    rgb += mix(uJuice, vec3(1.0), 0.6) * line * 0.55 * uLiquid;
    // Deeper juice reads a little richer.
    rgb = mix(rgb, rgb * (0.82 + 0.3 * uJuice), below * 0.25 * uLiquid);
  }

  // Key light: from the upper left, sliding with the tilt.
  vec3 L = normalize(vec3(-0.35 - uTilt.x * 0.55, -0.45 - uTilt.y * 0.4, 1.0));
  vec3 H = normalize(L + vec3(0.0, 0.0, 1.0));
  float specPow = mix(70.0, 26.0, cap);
  float spec = pow(max(dot(n, H), 0.0), specPow) * mix(0.55, 0.3, cap);

  // Environment on the rim, split into colour when dispersion is on.
  float k = 0.035 * uDispersion;
  vec3 rim = vec3(rimAt(n.z + k), rimAt(n.z), rimAt(n.z - k)) * uEnv * uEnvStrength * 0.45;

  // The glint: a narrow band that bends around the glass (shifted by the normal).
  float glint = 0.0;
  if (uGlint > -1.0) {
    vec2 dir = vec2(cos(radians(18.0)), sin(radians(18.0)));
    float pos = -0.4 + 1.8 * uGlint;
    float d = dot(vec2(vUv.x - pos, (vUv.y - 0.5) / max(uAspect, 0.01) * 0.5), dir) + n.x * 0.06;
    glint = exp(-pow(d / 0.035, 2.0)) * 0.55;
  }
  vec3 glintRgb = vec3(glint);
  if (uDispersion > 0.0 && uGlint > -1.0) {
    vec2 dir = vec2(cos(radians(18.0)), sin(radians(18.0)));
    float pos = -0.4 + 1.8 * uGlint;
    float d = dot(vec2(vUv.x - pos, (vUv.y - 0.5) / max(uAspect, 0.01) * 0.5), dir) + n.x * 0.06;
    float s = 0.012 * uDispersion;
    glintRgb = vec3(exp(-pow((d + s) / 0.035, 2.0)), exp(-pow(d / 0.035, 2.0)), exp(-pow((d - s) / 0.035, 2.0))) * 0.55;
  }

  vec3 lit = rgb + rim + vec3(spec) * (1.0 + 0.6 * uDispersion) + glintRgb;
  float a = photo.a;
  outColor = vec4(clamp(lit, 0.0, 1.0) * a, a);
}`;

/**
 * How visible the juice is, from its median colour: clear or coloured juice in clear glass shows
 * a surface; black, very dark or grey (opaque, lacquered, metal) bottles don't.
 */
export function liquidVisibility([r, g, b]: [number, number, number]): number {
  const luma = 0.299 * r + 0.587 * g + 0.114 * b;
  const max = Math.max(r, g, b);
  const sat = max > 0 ? (max - Math.min(r, g, b)) / max : 0;
  const smooth = (e0: number, e1: number, x: number) => {
    const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
    return t * t * (3 - 2 * t);
  };
  return smooth(0.22, 0.4, luma) * smooth(0.12, 0.28, sat);
}

export class GlassLayer {
  private gl: WebGL2RenderingContext | null;
  private program: WebGLProgram | null = null;
  private u: Record<string, WebGLUniformLocation | null> = {};
  private textures: WebGLTexture[] = [];
  private maps: SurfaceMaps | null = null;
  private aspect = 1;

  constructor(readonly canvas: HTMLCanvasElement) {
    this.gl = canvas.getContext('webgl2', { premultipliedAlpha: true, alpha: true, antialias: true, preserveDrawingBuffer: false });
    if (this.gl) this.build(this.gl);
  }

  get ok(): boolean {
    return this.program !== null && this.maps !== null && !this.gl?.isContextLost();
  }

  private build(gl: WebGL2RenderingContext) {
    const compile = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        console.warn('glass shader:', gl.getShaderInfoLog(s));
        return null;
      }
      return s;
    };
    const vs = compile(gl.VERTEX_SHADER, VERTEX);
    const fs = compile(gl.FRAGMENT_SHADER, FRAGMENT);
    if (!vs || !fs) return;
    const p = gl.createProgram()!;
    gl.attachShader(p, vs);
    gl.attachShader(p, fs);
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      console.warn('glass shader link:', gl.getProgramInfoLog(p));
      return;
    }
    this.program = p;
    for (const name of [
      'uPhoto', 'uNormals', 'uRegions', 'uTilt', 'uGlint', 'uSurface', 'uWave', 'uEnv', 'uEnvStrength',
      'uDispersion', 'uTime', 'uBody', 'uJuice', 'uAspect', 'uLiquid',
    ]) this.u[name] = gl.getUniformLocation(p, name);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  }

  private texture(unit: number, source: TexImageSource | { data: Uint8ClampedArray; w: number; h: number }) {
    const gl = this.gl!;
    const t = this.textures[unit] ?? gl.createTexture()!;
    this.textures[unit] = t;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, unit === 0);
    if ('w' in source) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, source.w, source.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, source.data);
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source);
    }
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  /** Loads a photo and its maps. Call again when the photo changes. */
  load(image: HTMLImageElement, maps: SurfaceMaps) {
    if (!this.gl || !this.program) return;
    this.maps = maps;
    this.aspect = image.naturalWidth / Math.max(1, image.naturalHeight);
    this.texture(0, image);
    this.texture(1, { data: maps.normals, w: maps.width, h: maps.height });
    this.texture(2, { data: maps.regions, w: maps.width, h: maps.height });
  }

  /** Sizes the backing store: `w`×`h` CSS pixels at `scale` device pixels each. */
  resize(w: number, h: number, scale: number) {
    const pw = Math.max(1, Math.round(w * scale));
    const ph = Math.max(1, Math.round(h * scale));
    if (this.canvas.width !== pw || this.canvas.height !== ph) {
      this.canvas.width = pw;
      this.canvas.height = ph;
    }
  }

  draw(f: GlassInputs) {
    const gl = this.gl;
    const maps = this.maps;
    if (!gl || !this.program || !maps) return;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.program);
    for (let i = 0; i < 3; i++) {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, this.textures[i]!);
    }
    gl.uniform1i(this.u.uPhoto!, 0);
    gl.uniform1i(this.u.uNormals!, 1);
    gl.uniform1i(this.u.uRegions!, 2);
    gl.uniform2f(this.u.uTilt!, f.tilt.x, f.tilt.y);
    gl.uniform1f(this.u.uGlint!, f.glint ?? -10);
    gl.uniform1f(this.u.uSurface!, f.surface);
    gl.uniform1f(this.u.uWave!, f.wave);
    gl.uniform3f(this.u.uEnv!, f.env[0], f.env[1], f.env[2]);
    gl.uniform1f(this.u.uEnvStrength!, f.envStrength);
    gl.uniform1f(this.u.uDispersion!, f.dispersion);
    gl.uniform1f(this.u.uTime!, f.time);
    gl.uniform2f(this.u.uBody!, maps.bodyTop, maps.bodyBottom);
    gl.uniform3f(this.u.uJuice!, maps.tint[0], maps.tint[1], maps.tint[2]);
    gl.uniform1f(this.u.uAspect!, this.aspect);
    gl.uniform1f(this.u.uLiquid!, liquidVisibility(maps.tint));
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  /**
   * Frees what this layer made. The context itself is left alive: a canvas hands back the same
   * context on every getContext, so losing it here would break the next layer on this canvas
   * (React StrictMode remounts every effect once in development).
   */
  dispose() {
    const gl = this.gl;
    if (!gl) return;
    this.textures.forEach((t) => gl.deleteTexture(t));
    this.textures = [];
    if (this.program) gl.deleteProgram(this.program);
    this.program = null;
    this.maps = null;
    if (!gl.isContextLost()) {
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
  }
}
