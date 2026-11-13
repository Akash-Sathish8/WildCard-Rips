/**
 * Port of VaultArt.swift's constants: the brand's stage palette, the vault's proportions, the
 * tier light, plus Effects.swift's seeded RNG. Everything is a fraction of the door's diameter d.
 */
import type { Rarity } from '../../api/types';
import { RARITIES, RARITY_HEX } from '../../lib/rarity';

export type RGB = [number, number, number];

export const rgb = (hex: number): RGB => [((hex >> 16) & 0xff) / 255, ((hex >> 8) & 0xff) / 255, (hex & 0xff) / 255];
export const rgbOf = (cssHex: string): RGB => rgb(parseInt(cssHex.slice(1), 16));

/** `rgb(… / a)` for canvas. */
export function rgba(c: RGB, a = 1): string {
  return `rgba(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)},${Math.max(0, Math.min(1, a))})`;
}

export const Brand = {
  mint: rgb(0x72ffb8),
  green: rgb(0x40dd9e),
  cyan: rgb(0x5fe2e4),
  lime: rgb(0xe1fd90),
};

/** The icon's edge light, run around a circle (an AngularGradient from three o'clock). */
export const EDGE: RGB[] = [Brand.lime, Brand.mint, Brand.cyan, Brand.green, Brand.lime];
/** The same edge once the mines are counting down: the door running hot. */
export const DANGER: RGB[] = [rgb(0xff8a5c), rgb(0xff3b30), rgb(0xff5a3c), rgb(0xff2d2d), rgb(0xff8a5c)];

export const VaultMetrics = {
  bolts: 8,
  boltAngle: (i: number) => (i / 8) * 360 - 67.5,
  frame: 1.26,
  knobAngles: [-90, 30, 150] as const,
  knobReach: 0.225,
  mine: 0.17,
  bottle: { width: 0.46, height: 0.66 },
  hero: 1.75,
  heroTight: 2.0,
  knob(i: number, d: number): [number, number] {
    const a = (VaultMetrics.knobAngles[i]! * Math.PI) / 180;
    return [d * VaultMetrics.knobReach * Math.cos(a), d * VaultMetrics.knobReach * Math.sin(a)];
  },
};

/** How far out from the door's center the vault's air is drawn, in door diameters. */
export const ATMOSPHERE_SPAN = 3.4;

/** The light inside the vault: a cold white at tier 0, then each rarity's color. */
export function vaultLight(tier: number): RGB {
  if (tier <= 0) {
    const w = rgbOf(RARITY_HEX.common.highlight);
    return [w[0] * 0.82, w[1] * 0.82, w[2] * 0.82];
  }
  return rgbOf(RARITY_HEX[RARITIES[Math.min(tier, RARITIES.length - 1)]!].core);
}

export const rarityCore = (r: Rarity): RGB => rgbOf(RARITY_HEX[r].core);
export const rarityHighlight = (r: Rarity): RGB => rgbOf(RARITY_HEX[r].highlight);

/** How brightly the vault ends up lit, and how much of its color reaches the stage. */
export const glowFor = (rank: number) => [0.7, 0.85, 0.95, 1.0, 1.06][Math.min(Math.max(rank, 0), 4)]!;
export const spillFor = (rank: number) => [0.5, 0.75, 0.9, 1.0, 1.0][Math.min(Math.max(rank, 0), 4)]!;
/** How long the bottle is left alone on the stage before the panel comes for it. */
export const holdFor = (rank: number) => 0.85 + 0.2 * rank;

/** Effects.swift SeededRandom (SplitMix64), so the sparks fly the same way on both platforms. */
export class SeededRandom {
  private state: bigint;
  private static readonly M = (1n << 64n) - 1n;

  constructor(seed: number) {
    this.state = (BigInt(seed) + 0x9e3779b97f4a7c15n) & SeededRandom.M;
  }

  private nextUInt(): bigint {
    const M = SeededRandom.M;
    this.state = (this.state + 0x9e3779b97f4a7c15n) & M;
    let z = this.state;
    z = ((z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n) & M;
    z = ((z ^ (z >> 27n)) * 0x94d049bb133111ebn) & M;
    return z ^ (z >> 31n);
  }

  next(lo: number, hi: number): number {
    const unit = Number(this.nextUInt() >> 11n) / 2 ** 53;
    return lo + unit * (hi - lo);
  }
}
