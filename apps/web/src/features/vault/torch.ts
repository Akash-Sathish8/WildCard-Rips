/**
 * First Light: the light in the player's hand. Where it is (it follows the finger on a tight
 * spring, so it has weight), and what it has been over: the pull is a coarse grid of cells that
 * take exposure while the light is on them, like film. Enough of them exposed, and it is found.
 * Left alone, the light searches by itself, so the opening never waits on anybody.
 *
 * No DOM and no clock of its own: stepped by the frame loop, tested as numbers.
 */
import { springState } from './curves';

export const COLS = 8;
export const ROWS = 12;
/** Share of the pull that has to have been in the light. Its corners and the last of its foot don't matter. */
export const FOUND_AT = 0.66;
/** A finger that hasn't touched the dark for this long isn't going to: the light goes by itself. */
export const LOOK_IDLE = 0.75;
/** However it is held, the search is over by then (the full sell-back price is on a clock). */
export const LOOK_LIMIT = 7;
/** How far above a fingertip the light sits, in CSS px: a finger must not cover what it is lighting. */
export const LIFT = 58;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export class Torch {
  x = 0;
  y = 0;
  private vx = 0;
  private vy = 0;
  /** Each cell's exposure, 0…1, row by row from the top left. */
  readonly exposure = new Float32Array(COLS * ROWS);
  /** How much of the pull is in each cell (its cutout), or null: every cell counts the same. */
  private weights: Float32Array | null = null;
  /** How much of the light is on the pull right now (0…1): what it is heard by. */
  onto = 0;
  private placed = false;

  /** Puts the light down somewhere, at rest. */
  place(x: number, y: number): void {
    this.x = x;
    this.y = y;
    this.vx = 0;
    this.vy = 0;
    this.placed = true;
  }

  /** Follows (tx, ty) for dt seconds: critically damped, `response` seconds behind. */
  follow(tx: number, ty: number, dt: number, response = 0.16): void {
    if (!this.placed) return this.place(tx, ty);
    const sx = springState(response, 1, this.x - tx, this.vx, dt);
    const sy = springState(response, 1, this.y - ty, this.vy, dt);
    this.x = tx + sx.x;
    this.vx = sx.v;
    this.y = ty + sy.x;
    this.vy = sy.v;
  }

  /** The pull's own shape: cells it isn't in never have to be lit. */
  weigh(alphaAt: (u: number, v: number) => number): void {
    const w = new Float32Array(COLS * ROWS);
    let sum = 0;
    for (let r = 0; r < ROWS; r++)
      for (let c = 0; c < COLS; c++) {
        const a = alphaAt((c + 0.5) / COLS, (r + 0.5) / ROWS);
        w[r * COLS + c] = a;
        sum += a;
      }
    this.weights = sum > 0 ? w : null;
  }

  /** Exposes what the light is on for dt seconds. `reach` is the light's radius in px, `rate` in exposures a second. */
  expose(item: Rect, dt: number, reach: number, rate: number): void {
    this.onto = 0;
    if (item.w <= 0 || item.h <= 0) return;
    for (let r = 0; r < ROWS; r++) {
      const dy = item.y + ((r + 0.5) / ROWS) * item.h - this.y;
      for (let c = 0; c < COLS; c++) {
        const dx = item.x + ((c + 0.5) / COLS) * item.w - this.x;
        const g = Math.exp(-(dx * dx + dy * dy) / (reach * reach));
        if (g < 0.02) continue;
        const i = r * COLS + c;
        this.onto = Math.max(this.onto, g * (this.weights ? this.weights[i]! : 1));
        this.exposure[i] = Math.min(1, this.exposure[i]! + g * rate * dt);
      }
    }
  }

  /** 0…1: how much of the pull has been in the light. */
  get found(): number {
    let sum = 0;
    let of = 0;
    for (let i = 0; i < this.exposure.length; i++) {
      const w = this.weights ? this.weights[i]! : 1;
      sum += this.exposure[i]! * w;
      of += w;
    }
    return of > 0 ? sum / of : 0;
  }

  reset(): void {
    this.exposure.fill(0);
    this.weights = null;
    this.onto = 0;
  }
}

/**
 * Where the light goes when nobody is holding it, `age` seconds into searching: in from the side,
 * low, and up over the pull in one slow S, then back down. Always the same, whatever was pulled.
 */
export function searchPath(item: Rect, age: number): { x: number; y: number } {
  const u = Math.max(0, age) / 1.9;
  const down = Math.floor(u) % 2 === 1;
  const k = u % 1;
  const e = k * k * (3 - 2 * k);
  const v = down ? 0.1 + 0.8 * e : 0.92 - 0.84 * e;
  const wide = 0.62 - 0.16 * Math.min(1, u);
  return { x: item.x + item.w * (0.5 - wide * Math.cos(u * Math.PI * 2.5)), y: item.y + item.h * v };
}
