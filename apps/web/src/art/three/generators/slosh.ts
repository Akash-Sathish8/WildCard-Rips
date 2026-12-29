/**
 * OWNER: art. Liquid in a closed bottle: its surface swings towards up as the liquid feels it, about
 * 3.4 times a second, and stands where the same amount of liquid fits under it at any tilt.
 */
import * as THREE from 'three';
import type { LiquidUniforms } from '../materials';
import type { Feel } from '../stage';

export class Slosh {
  readonly uniforms: LiquidUniforms = { up: { value: new THREE.Vector3(0, 1, 0) }, level: { value: 0 }, swirl: { value: 0 } };
  readonly up = new THREE.Vector3(0, 1, 0);
  private readonly speed = new THREE.Vector3();
  private readonly heights: Float32Array;
  private swirl = 0;

  /** `drops`: points spread evenly through the cavity; `fill`: the share of them under the surface. */
  constructor(
    private readonly drops: THREE.Vector3[],
    public fill: number,
  ) {
    this.heights = new Float32Array(drops.length);
    this.sync();
  }

  step(dt: number, feel: Feel): void {
    const { up, speed } = this;
    const want = feel.g.clone().negate().normalize();
    speed.addScaledVector(want.sub(up), 460 * dt).multiplyScalar(Math.exp(-3.4 * dt));
    up.addScaledVector(speed, dt).normalize();
    this.swirl += (Math.min(1.1, (feel.w.y * feel.w.y) / 196.2) - this.swirl) * Math.min(1, dt * 5);
  }

  sync(): void {
    const { drops, heights, uniforms, up } = this;
    drops.forEach((d, i) => (heights[i] = d.dot(up)));
    heights.sort();
    const at = this.fill * (drops.length - 1);
    const i = Math.floor(at);
    uniforms.level.value = heights[i]! + (heights[Math.min(i + 1, drops.length - 1)]! - heights[i]!) * (at - i);
    uniforms.up.value.copy(up);
    uniforms.swirl.value = this.swirl;
  }

  busy(): boolean {
    return this.speed.length() > 0.02 || this.up.y < 0.99999 || this.swirl > 0.004;
  }
  get tilt(): number {
    return Math.acos(Math.min(1, this.up.y));
  }
}
