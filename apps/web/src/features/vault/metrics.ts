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

/** The kit's lights (brand/wildcard-kit-v1): Mint, Signal Green, Ice (the cyan) and Volt (the lime). */
export const Brand = {
  mint: rgb(0x7cffc4),
  green: rgb(0x39ff7a),
  cyan: rgb(0x5ce1e6),
  lime: rgb(0xe9ff8a),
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

/**
 * The box the pulled item is drawn in, in door diameters. A bottle (no aspect) keeps the
 * original 0.46 × 0.66; anything else fits its own shape in a box up to 0.62 wide and 0.66 tall,
 * so a lipstick stands as tall as a bottle and a tote comes out wide instead of shrunk.
 */
export function revealBox(aspect: number | null | undefined): { width: number; height: number } {
  if (!aspect || !Number.isFinite(aspect) || aspect <= 0) return VaultMetrics.bottle;
  const maxW = 0.62;
  const maxH = VaultMetrics.bottle.height;
  return aspect * maxH <= maxW ? { width: aspect * maxH, height: maxH } : { width: maxW, height: maxW / aspect };
}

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

/** Whose light the stage is lit in: the kit's, or a For Her pack's (VanityStageLight on iOS). */
export type StageLight = 'kit' | 'vanity';

/** A For Her pack's rip (VanityStageLight on iOS): the same dark stage, lit in the vanity's colours. */
export const VanityStage = {
  /** The ground under the vault. */
  ground: '#0E080B',
  /** The decision panel's face. */
  panel: '#1F161C',
  /** The light up to rare (the kit's mint). */
  rose: '#F2B8C0',
  /** The light for epic and legendary (the kit's volt). */
  champagne: '#F6D7B0',
  /** Sell back and wins (the kit's ice and green): rose gold. */
  roseGold: '#E8B4A0',
};

/**
 * The reveal's light on the stage (the wash, the vault's glow and smoke, the bottle's shadow,
 * the panel's glow): the kit's glow, never the rarity's hue. Mint for common, uncommon and rare;
 * Volt for epic and legendary (a For Her pack: rose, then champagne). Rarity colour stays on the
 * chip, the rim's tier climb and the stamp.
 */
export function kitGlow(rank: number, light: StageLight = 'kit'): RGB {
  // Minimal (12/11): a cool white up to rare, a pale gold for epic and legendary; the vault's
  // animation is unchanged, only its light is no longer brand green (or pink).
  void light;
  return rgbOf(rank >= 3 ? '#F2E3C6' : '#E5E7EB');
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
 * The vault a pack opens in. Every pack opens in a vault; the better the pack, the better the
 * vault: the Wildcard Brand Kit v1 (IMPLEMENTATION.md, Vault finishes; iOS VaultFinish mirrors
 * it). Every finish shares the kit's black body; the bolts, engraving, W and edge inlay take the
 * tier's colour: Deuce, Jack, King (Volt) and Ace (holo: mint bolts, green engraving, the most
 * inlay). The ids are the old metals' (steel, bronze, gold, obsidian): the clank sounds and the
 * canvas caches are keyed by them. The brand's lights (rim arcs, handle, dial ticks), the mines
 * and the explosion are the same on every finish.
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
  /** A second, finer guilloché band on the door (King and Ace). */
  guilloche: boolean;
  /** The W on the hub. */
  mark: RGB;
  /** The thin lines on the frame's and the door's edges (an inlay on the better vaults). */
  edge: RGB;
  edgeBoost: number;
}

/** The black body every finish shares. */
const BODY = {
  frameA: rgb(0x14201a), frameB: rgb(0x070c09),
  hingeA: rgb(0x2a3a31), hingeB: rgb(0x111a15),
  faceA: rgb(0x111a15), faceB: rgb(0x050806),
  dial: rgb(0x050806), hub: rgb(0x060a08),
};

export const FINISHES: Record<VaultFinish['id'], VaultFinish> = {
  // Deuce
  steel: {
    id: 'steel',
    ...BODY,
    boltA: rgb(0x8fa89a), boltB: rgb(0x4a5a52),
    engrave: rgb(0x8fa89a), engraveAlpha: 0.1,
    guilloche: false,
    mark: rgb(0xf2f5f3),
    edge: rgb(0x8fa89a), edgeBoost: 1,
  },
  // Jack
  bronze: {
    id: 'bronze',
    ...BODY,
    boltA: rgb(0x5ce1e6), boltB: rgb(0x2a7f84),
    engrave: rgb(0x5ce1e6), engraveAlpha: 0.13,
    guilloche: false,
    mark: rgb(0xc9f7f8),
    edge: rgb(0x5ce1e6), edgeBoost: 1.4,
  },
  // King (Volt): also the legendary pull's inner door.
  gold: {
    id: 'gold',
    ...BODY,
    boltA: rgb(0xe9ff8a), boltB: rgb(0x8a9a3e),
    engrave: rgb(0xe9ff8a), engraveAlpha: 0.2,
    guilloche: true,
    mark: rgb(0xf7ffd0),
    edge: rgb(0xe9ff8a), edgeBoost: 2,
  },
  // Ace (holo)
  obsidian: {
    id: 'obsidian',
    ...BODY,
    boltA: rgb(0x7cffc4), boltB: rgb(0x2bd96b),
    engrave: rgb(0x39ff7a), engraveAlpha: 0.22,
    guilloche: true,
    mark: rgb(0xe9ff8a),
    edge: rgb(0x7cffc4), edgeBoost: 3,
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
