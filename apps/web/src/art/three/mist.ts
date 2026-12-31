/**
 * OWNER: art. A fine spray: up to 1400 droplets drawn in one pass, most of them points of
 * light, a few of them a faint haze. They leave in a tight cone, the air stops them, then they
 * drift down and fade. `spray` once per physics step, `step` once per physics step.
 */
import * as THREE from 'three';
import { feedbackEnabled } from '../../features/profile/settings';

const MAX = 1400;
/** Droplets a second while the nozzle is down. */
const RATE = 1200;

export class Mist {
  readonly points: THREE.Points;
  live = 0;
  private readonly pos = new Float32Array(MAX * 3);
  private readonly vel = new Float32Array(MAX * 3);
  private readonly look = new Float32Array(MAX * 2); // size, opacity
  private readonly age = new Float32Array(MAX).fill(9);
  private readonly life = new Float32Array(MAX).fill(1);
  /** A droplet's size, 0 for haze. */
  private readonly fine = new Float32Array(MAX);
  private readonly drag = new Float32Array(MAX);
  private next = 0;
  private owed = 0;
  private time = 0;
  private readonly material: THREE.ShaderMaterial;

  constructor() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('look', new THREE.BufferAttribute(this.look, 2).setUsage(THREE.DynamicDrawUsage));
    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { scale: { value: 1 } },
      vertexShader: /* glsl */ `
        attribute vec2 look; uniform float scale; varying float a;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          float px = look.x * scale / -mv.z;
          gl_PointSize = max(px, 1.6);
          a = look.y * min(1.0, px * px / 2.56);
        }`,
      fragmentShader: /* glsl */ `
        varying float a;
        void main() {
          float d = length(gl_PointCoord - 0.5) * 2.0;
          float k = max(0.0, 1.0 - d); k = k * k * (3.0 - 2.0 * k);
          gl_FragColor = vec4(0.93, 0.96, 1.0, a * k);
        }`,
    });
    this.points = new THREE.Points(g, this.material);
    this.points.frustumCulled = false;
    this.points.visible = false;
    this.points.renderOrder = 5;
  }

  /** Pixels a unit covers one unit from the camera. */
  setScale(scale: number): void {
    this.material.uniforms.scale!.value = scale;
  }

  /** The nozzle is open for `dt` seconds, at `from`, pointing along `dir` (unit length); `thick` times as many droplets. */
  spray(from: THREE.Vector3, dir: THREE.Vector3, dt: number, soft = false, thick = 1): void {
    this.owed += RATE * dt * (soft ? 0.6 : thick);
    while (this.owed >= 1) {
      this.owed--;
      const i = this.next;
      this.next = (this.next + 1) % MAX;
      const fine = Math.random() < 0.85;
      // A cone, denser in the middle.
      const speed = (soft ? 6 : 11) * (0.3 + Math.random() * 0.9);
      const spread = (fine ? 0.17 : 0.12) * Math.random() * (0.4 + 0.6 * Math.random()) * speed;
      const a = Math.random() * Math.PI * 2;
      const b = Math.random() * 2 - 1;
      const r = Math.sqrt(1 - b * b);
      const back = Math.random() * dt;
      const v = [dir.x * speed + r * Math.cos(a) * spread, dir.y * speed + b * spread, dir.z * speed + r * Math.sin(a) * spread];
      for (let k = 0; k < 3; k++) {
        this.vel[i * 3 + k] = v[k]!;
        this.pos[i * 3 + k] = from.getComponent(k) + v[k]! * back;
      }
      this.fine[i] = fine ? 0.0028 + 0.0042 * Math.random() ** 2 : 0;
      // Small ones stop sooner: the cone thins out with distance instead of piling up at its end.
      this.drag[i] = fine ? 5 + Math.random() * 7 : 6 + Math.random() * 6;
      this.age[i] = 0;
      this.life[i] = fine ? 0.35 + Math.random() * 0.95 : 0.7 + Math.random() * 0.8;
    }
  }

  step(dt: number): void {
    this.time += dt;
    const { pos, vel, look, age, life } = this;
    let live = 0;
    for (let i = 0; i < MAX; i++) {
      const t = (age[i]! += dt) / life[i]!;
      if (t >= 1) {
        look[i * 2 + 1] = 0;
        continue;
      }
      live++;
      const x = i * 3;
      const fine = this.fine[i]! > 0;
      const slow = Math.exp(-this.drag[i]! * dt);
      // Slow swirls in the air, different for each droplet.
      const w = this.time * 1.7 + i * 2.4;
      const air = [Math.sin(w) * 0.16, (fine ? -0.3 : -0.2) + Math.sin(w * 0.7 + 1) * 0.08, Math.cos(w * 0.8) * 0.16];
      for (let k = 0; k < 3; k++) {
        vel[x + k] = air[k]! + (vel[x + k]! - air[k]!) * slow;
        pos[x + k]! += vel[x + k]! * dt;
      }
      if (pos[x + 1]! < 0.01) pos[x + 1] = 0.01;
      const s = Math.sqrt(t);
      look[i * 2] = fine ? this.fine[i]! * 1.6 : 0.03 + 0.42 * s;
      look[i * 2 + 1] = fine ? 0.46 * (1 - t) * (1 - t) : 0.07 * (1 - s) * (1 - s) + 0.018 * (1 - t);
    }
    this.live = live;
    this.points.visible = live > 0;
    this.points.geometry.attributes.position!.needsUpdate = true;
    this.points.geometry.attributes.look!.needsUpdate = true;
  }

  dispose(): void {
    this.points.geometry.dispose();
    this.material.dispose();
  }
}

/** The sound of the spray: filtered noise, made on the first tap. Phones on silent keep it silent. */
export class SprayBreath {
  private ctx: AudioContext | null = null;
  private gain: GainNode | null = null;
  private source: AudioBufferSourceNode | null = null;
  private rest = 0;

  /** Call from a tap: browsers only start sound there. */
  start(): void {
    if (!feedbackEnabled('rip.sound')) return;
    try {
      if (!this.ctx) {
        const session = (navigator as { audioSession?: { type: string } }).audioSession;
        if (session) session.type = 'ambient';
        const ctx = (this.ctx = new AudioContext());
        const band = ctx.createBiquadFilter();
        band.type = 'bandpass';
        band.frequency.value = 6200;
        band.Q.value = 0.5;
        this.gain = ctx.createGain();
        this.gain.gain.value = 0;
        band.connect(this.gain).connect(ctx.destination);
        const buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
        this.source = ctx.createBufferSource();
        this.source.buffer = buffer;
        this.source.loop = true;
        this.source.connect(band);
        this.source.start();
      }
      clearTimeout(this.rest);
      void this.ctx.resume().catch(() => {});
      this.gain!.gain.cancelScheduledValues(this.ctx.currentTime);
      this.gain!.gain.setTargetAtTime(0.09, this.ctx.currentTime, 0.012);
    } catch {
      // No sound here: the spray is silent.
    }
  }

  /** Fades out, `after` seconds from now. */
  stop(after = 0): void {
    const { ctx, gain } = this;
    if (!ctx || !gain) return;
    gain.gain.setTargetAtTime(0, ctx.currentTime + after, 0.045);
    clearTimeout(this.rest);
    this.rest = window.setTimeout(() => void ctx.suspend().catch(() => {}), 400 + after * 1000);
  }

  dispose(): void {
    clearTimeout(this.rest);
    this.source?.stop();
    void this.ctx?.close().catch(() => {});
    this.ctx = null;
  }
}
