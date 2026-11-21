/**
 * The vault's air (VaultShaders.metal) in GLSL ES 3.0: light pouring out of the open vault
 * (vaultGlow, drawn plus-lighter behind the bottle) and the smoke the blast leaves hanging in it
 * (vaultSmoke, over the bottle, under the door). Same noise, same constants.
 */

const COMMON = `#version 300 es
precision highp float;
uniform vec2 uCenter;   // the door's center, in device pixels (top-left origin)
uniform float uRadius;  // the door's radius (the vault's mouth), in device pixels
uniform float uTime;
uniform vec3 uTint;
out vec4 outColor;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm(vec2 p, int octaves) {
  float amp = 0.5;
  float sum = 0.0;
  p = vec2(0.825 * p.x - 0.565 * p.y, 0.565 * p.x + 0.825 * p.y);
  for (int i = 0; i < 5; i++) {
    if (i >= octaves) break;
    sum += amp * vnoise(p);
    p = vec2(1.6 * p.x - 1.2 * p.y, 1.2 * p.x + 1.6 * p.y) + vec2(17.3, 9.1);
    amp *= 0.5;
  }
  return sum;
}

/** Centered coordinates where 1 is the edge of the vault's mouth. */
vec2 mouthSpace() {
  vec2 pos = vec2(gl_FragCoord.x, uViewport.y - gl_FragCoord.y);
  return (pos - uCenter) / uRadius;
}
`;

const GLOW = COMMON.replace('out vec4 outColor;', 'uniform vec2 uViewport;\nuniform float uLight;\nuniform float uCaustic;\nuniform vec3 uJuice;\nuniform float uFloor;\nout vec4 outColor;') + `
void main() {
  vec2 p = mouthSpace();
  float r = length(p);
  vec2 dir = p / max(r, 0.0001);
  float time = uTime;

  float core = exp(-r * r * 2.1);
  float hotspot = exp(-r * r * 8.5);

  float broad = fbm(dir * 2.3 + vec2(time * 0.045, -time * 0.03), 4);
  float fine = fbm(dir * 5.6 - vec2(time * 0.07, time * 0.05) + 3.7, 3);
  float shafts = smoothstep(0.40, 0.74, broad * 0.72 + fine * 0.46);
  float shimmer = 0.72 + 0.28 * vnoise(vec2(r * 5.0 - time * 0.55, broad * 9.0));
  float reach = smoothstep(3.3, 0.15, r);
  float rays = shafts * shimmer * reach * reach;

  float inside = smoothstep(1.05, 0.95, r);
  float spill = mix(0.46, 1.0, inside);

  vec3 c = uTint;
  vec3 hot = mix(c, vec3(1.0), 0.72);
  vec3 col = c * (core * 0.85 + rays * 0.78 * spill) + hot * hotspot * 0.85;
  col = clamp(col * uLight, 0.0, 1.0);

  // Caustics: the vault's light passing through the bottle's juice and pooling on the floor at
  // its foot, rippling as the light shifts. An ellipse (the floor seen at a low angle), with
  // ridged noise for the bright filaments a glass of liquid throws.
  if (uCaustic > 0.0) {
    vec2 f = vec2(p.x, (p.y - uFloor) * 3.2);
    float pool = exp(-dot(f, f) / 0.16);
    // A caustic net: light gathers where two cells of an animated Voronoi pattern meet
    // (F2 - F1 near zero), and the cells between stay dark.
    vec2 cq = vec2(p.x * 4.2, (p.y - uFloor) * 11.0);
    // Warped, so the net's lines bend like light through a curved glass, not a grid.
    cq += (vec2(fbm(cq * 0.55 + vec2(time * 0.09, 0.0), 3), fbm(cq * 0.55 + vec2(3.1, -time * 0.07), 3)) - 0.5) * 1.5;
    vec2 cell = floor(cq);
    float f1 = 8.0;
    float f2 = 8.0;
    for (int j = -1; j <= 1; j++) {
      for (int i = -1; i <= 1; i++) {
        vec2 g = vec2(float(i), float(j));
        float h = hash21(cell + g);
        float k = hash21(cell + g + 17.0);
        vec2 o = 0.5 + 0.42 * sin(time * (0.35 + 0.25 * h) + 6.2831 * vec2(h, k));
        float dd = length(g + o - fract(cq));
        if (dd < f1) { f2 = f1; f1 = dd; } else if (dd < f2) { f2 = dd; }
      }
    }
    float ridge = pow(1.0 - smoothstep(0.0, 0.26, f2 - f1), 2.4);
    // Some filaments burn brighter than others, and that drifts.
    ridge *= 0.45 + 0.75 * vnoise(cq * 0.8 + vec2(time * 0.2, -time * 0.15));
    vec3 juice = mix(uJuice, vec3(1.0), 0.25);
    col += juice * pool * (0.05 + 0.9 * ridge * ridge) * uCaustic;
  }
  col = clamp(col, 0.0, 1.0);
  float a = max(col.r, max(col.g, col.b));
  outColor = vec4(col, a);
}
`;

const SMOKE = COMMON.replace('out vec4 outColor;', 'uniform vec2 uViewport;\nuniform float uBlast;\nuniform float uSmoke;\nuniform float uLight;\nout vec4 outColor;') + `
void main() {
  vec2 p = mouthSpace();
  float r = length(p);
  float time = uTime;
  float t0 = max(uBlast, 0.0);

  float grow = 1.0 - exp(-t0 * 1.8);
  vec2 q = p * 1.05;
  q.y += time * 0.07 + grow * 0.25;
  vec2 warp = vec2(fbm(q * 0.9 + vec2(0.0, time * 0.06), 4),
                   fbm(q * 0.9 + vec2(5.2, -time * 0.045), 4));
  float n = fbm(q + (warp - 0.5) * 2.1 + vec2(time * 0.025, 0.0), 5);
  float body = smoothstep(1.0 + 1.6 * grow, 0.0, length(p + vec2(0.0, 0.3 * grow)));
  float density = smoothstep(0.30, 0.72, n * (0.4 + 1.05 * body)) * smoothstep(0.0, 0.3, body);
  float alpha = clamp(density * uSmoke * 1.5, 0.0, 0.96);

  float thin = 1.0 - density * 0.62;
  vec2 dir = p / max(r, 0.0001);
  float shaft = smoothstep(0.36, 0.80, fbm(dir * 2.3 + vec2(time * 0.045, -time * 0.03), 4) * 0.72
                                     + fbm(dir * 5.6 - vec2(time * 0.07, time * 0.05) + 3.7, 3) * 0.46);
  float reach = smoothstep(3.0, 0.2, r);
  float backlight = uLight * (exp(-r * r * 0.5) + 1.3 * exp(-r * r * 3.5) + shaft * reach * 0.42);
  float ember = exp(-t0 / 0.7) * exp(-r * r * 0.9) * (0.3 + 1.7 * n);
  vec3 cool = mix(vec3(0.50, 0.52, 0.51), uTint, 0.72);
  float grain = mix(0.28, 1.55, smoothstep(0.24, 0.74, n));
  vec3 col = vec3(0.026, 0.032, 0.030)
      + cool * backlight * (0.22 + 0.9 * thin) * grain
      + vec3(1.0, 0.40, 0.11) * ember * (0.3 + 0.7 * thin) * 1.3;

  alpha *= 1.0 - 0.4 * exp(-r * r * 3.0) * clamp(uLight, 0.0, 1.0);

  vec3 rgb = clamp(col, 0.0, 1.0) * alpha;
  outColor = vec4(rgb, alpha);
}
`;

const VERTEX = `#version 300 es
in vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
`;

type Uniforms = Record<string, WebGLUniformLocation | null>;

export interface AirFrame {
  /** Door center in CSS pixels, relative to the canvas. */
  cx: number;
  cy: number;
  /** The door's radius on screen, in CSS pixels (camera scale included). */
  radius: number;
  time: number;
  light: number;
  tint: [number, number, number];
  /** glow only: 0…1 the caustic pool at the bottle's foot, its colour and where the floor is
   * (in mouth radii below the door's center). */
  caustic?: number;
  juice?: [number, number, number];
  floor?: number;
  /** smoke only */
  blast?: number;
  smoke?: number;
}

/** One WebGL2 canvas drawing one of the two effects. */
export class AirLayer {
  private gl: WebGL2RenderingContext | null;
  private program: WebGLProgram | null = null;
  private u: Uniforms = {};
  private cleared = false;

  constructor(
    readonly canvas: HTMLCanvasElement,
    private readonly kind: 'glow' | 'smoke',
  ) {
    this.gl = canvas.getContext('webgl2', { premultipliedAlpha: true, alpha: true, antialias: false, preserveDrawingBuffer: false });
    if (this.gl) this.build(this.gl);
  }

  get ok(): boolean {
    return this.program !== null;
  }

  private build(gl: WebGL2RenderingContext) {
    const compile = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        console.warn('vault shader:', gl.getShaderInfoLog(s));
        return null;
      }
      return s;
    };
    const vs = compile(gl.VERTEX_SHADER, VERTEX);
    const fs = compile(gl.FRAGMENT_SHADER, this.kind === 'glow' ? GLOW : SMOKE);
    if (!vs || !fs) return;
    const p = gl.createProgram()!;
    gl.attachShader(p, vs);
    gl.attachShader(p, fs);
    gl.bindAttribLocation(p, 0, 'aPos');
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      console.warn('vault shader link:', gl.getProgramInfoLog(p));
      return;
    }
    this.program = p;
    for (const name of ['uCenter', 'uRadius', 'uTime', 'uTint', 'uViewport', 'uLight', 'uBlast', 'uSmoke', 'uCaustic', 'uJuice', 'uFloor']) this.u[name] = gl.getUniformLocation(p, name);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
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

  /**
   * Compiles the shader now: drivers put it off to the first draw, which would land mid-blast.
   * Draws one pixel and clears it. Call while nothing much is moving.
   */
  warm() {
    const gl = this.gl;
    if (!gl || !this.program) return;
    gl.viewport(0, 0, 1, 1);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(0, 0, 1, 1);
    gl.useProgram(this.program);
    gl.uniform1f(this.u.uRadius!, 1);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.disable(gl.SCISSOR_TEST);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    this.cleared = true;
  }

  clear() {
    const gl = this.gl;
    if (!gl || this.cleared) return;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    this.cleared = true;
  }

  draw(f: AirFrame, cssWidth: number) {
    const gl = this.gl;
    if (!gl || !this.program) return;
    this.cleared = false;
    const k = this.canvas.width / Math.max(1, cssWidth);
    const W = this.canvas.width;
    const H = this.canvas.height;
    gl.viewport(0, 0, W, H);
    gl.disable(gl.BLEND);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    // Only the square the effect can reach.
    const reach = f.radius * 3.4 * k;
    const x0 = Math.max(0, Math.floor(f.cx * k - reach));
    const x1 = Math.min(W, Math.ceil(f.cx * k + reach));
    const y0 = Math.max(0, Math.floor(f.cy * k - reach));
    const y1 = Math.min(H, Math.ceil(f.cy * k + reach));
    if (x1 <= x0 || y1 <= y0) return;
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(x0, H - y1, x1 - x0, y1 - y0);
    gl.useProgram(this.program);
    gl.uniform2f(this.u.uCenter!, f.cx * k, f.cy * k);
    gl.uniform1f(this.u.uRadius!, f.radius * k);
    gl.uniform1f(this.u.uTime!, f.time);
    gl.uniform3f(this.u.uTint!, f.tint[0], f.tint[1], f.tint[2]);
    gl.uniform2f(this.u.uViewport!, W, H);
    gl.uniform1f(this.u.uLight!, f.light);
    if (this.kind === 'glow') {
      gl.uniform1f(this.u.uCaustic!, f.caustic ?? 0);
      const j = f.juice ?? [1, 1, 1];
      gl.uniform3f(this.u.uJuice!, j[0], j[1], j[2]);
      gl.uniform1f(this.u.uFloor!, f.floor ?? 1.1);
    }
    if (this.kind === 'smoke') {
      gl.uniform1f(this.u.uBlast!, f.blast ?? 30);
      gl.uniform1f(this.u.uSmoke!, f.smoke ?? 0);
    }
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.disable(gl.SCISSOR_TEST);
  }
}
