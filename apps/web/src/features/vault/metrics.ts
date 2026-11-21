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

// MARK: - Finishes

/**
 * The metal a pack's vault is made of. Every pack opens in a vault; the better the pack, the
 * better the vault (Deuce steel, Jack bronze, King gold, Ace obsidian and gold). Only the metal
 * changes: the brand's lights (rim arcs, handle, dial ticks), the mines and the explosion are
 * the same on every finish.
 */
export interface VaultFinish {
  id: 'steel' | 'bronze' | 'gold' | 'obsidian';
  frameA: RGB;
  frameB: RGB;
  hingeA: RGB;
  hingeB: RGB;
  boltA: RGB;
  boltB: RGB;
  faceA: RGB;
  faceB: RGB;
  dial: RGB;
  hub: RGB;
  /** The engraving cut into the frame and the door. */
  engrave: RGB;
  engraveAlpha: number;
  /** A second, finer guilloché band on the door (gold and obsidian). */
  guilloche: boolean;
  /** The W on the hub. */
  mark: RGB;
  /** The thin lines on the frame's and the door's edges (an inlay on the better vaults). */
  edge: RGB;
  edgeBoost: number;
}

export const FINISHES: Record<VaultFinish['id'], VaultFinish> = {
  // Today's vault, value for value.
  steel: {
    id: 'steel',
    frameA: rgb(0x1a2620), frameB: rgb(0x0b110d),
    hingeA: rgb(0x3a4a42), hingeB: rgb(0x141c18),
    boltA: rgb(0xb7c7bf), boltB: rgb(0x56665e),
    faceA: rgb(0x1a2821), faceB: rgb(0x09100c),
    dial: rgb(0x060a08), hub: rgb(0x070b09),
    engrave: rgb(0x40dd9e), engraveAlpha: 0.1,
    guilloche: false,
    mark: rgb(0xffffff),
    edge: rgb(0xffffff), edgeBoost: 1,
  },
  bronze: {
    id: 'bronze',
    frameA: rgb(0x2c2118), frameB: rgb(0x100b07),
    hingeA: rgb(0x5e4834), hingeB: rgb(0x221911),
    boltA: rgb(0xd2ab7f), boltB: rgb(0x6e5137),
    faceA: rgb(0x2e2218), faceB: rgb(0x0e0a06),
    dial: rgb(0x0a0705), hub: rgb(0x0b0806),
    engrave: rgb(0xc98c4c), engraveAlpha: 0.13,
    guilloche: false,
    mark: rgb(0xf4e3cc),
    edge: rgb(0xf0c99a), edgeBoost: 1.4,
  },
  gold: {
    id: 'gold',
    frameA: rgb(0x7a5f26), frameB: rgb(0x231908),
    hingeA: rgb(0xa48236), hingeB: rgb(0x3b2c10),
    boltA: rgb(0xf6e09a), boltB: rgb(0x9d7c34),
    faceA: rgb(0x46361a), faceB: rgb(0x140e05),
    dial: rgb(0x0d0904), hub: rgb(0x0e0a05),
    engrave: rgb(0xf3d27e), engraveAlpha: 0.2,
    guilloche: true,
    mark: rgb(0xfff4d6),
    edge: rgb(0xffe39a), edgeBoost: 2,
  },
  obsidian: {
    id: 'obsidian',
    frameA: rgb(0x18181f), frameB: rgb(0x040406),
    hingeA: rgb(0x2e2e37), hingeB: rgb(0x0d0d11),
    boltA: rgb(0xeccb72), boltB: rgb(0x8c6c2a),
    faceA: rgb(0x14141b), faceB: rgb(0x020203),
    dial: rgb(0x020203), hub: rgb(0x020203),
    engrave: rgb(0xd9b45a), engraveAlpha: 0.22,
    guilloche: true,
    mark: rgb(0xf3d27e),
    edge: rgb(0xe9c46a), edgeBoost: 3,
  },
};

/** The vault a pack opens in: by its tier, or by its price rank when the tier is unknown. */
export function vaultFinishFor(pack: { tier?: string | null; priceCents?: string | number | bigint | null } | null | undefined): VaultFinish {
  switch (pack?.tier) {
    case 'minis':
      return FINISHES.steel;
    case 'starter':
      return FINISHES.bronze;
    case 'core':
      return FINISHES.gold;
    case 'elite':
      return FINISHES.obsidian;
  }
  const price = pack?.priceCents == null ? 0 : Number(pack.priceCents);
  if (price >= 25_000) return FINISHES.obsidian;
  if (price >= 10_000) return FINISHES.gold;
  if (price >= 2_500) return FINISHES.bronze;
  return FINISHES.steel;
}
