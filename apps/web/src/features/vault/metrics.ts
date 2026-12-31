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

/**
 * The vault's lights (12/13, luxury): polished steel, white and champagne on graphite. The old kit
 * names stay (mint, lime…) so callers keep reading the same; their values are the new metals.
 */
export const Brand = {
  /** The cool white of steel catching the light. */
  mint: rgb(0xe9ebee),
  green: rgb(0xd6d9dd),
  cyan: rgb(0xc9cdd2),
  /** Champagne: the warm accent (the index, the rim's light). */
  lime: rgb(0xf2e3c6),
};

/** Polished steel, light to dark (handle, knobs, clamps). */
export const STEEL = { hi: rgb(0xf4f5f7), mid: rgb(0xa6abb2), lo: rgb(0x3b3e43) };
/** The warm light of the held breath and the blast (no red, no orange). */
export const AMBER = rgb(0xffbf7a);

/** The rim's light, run around a circle (an AngularGradient from three o'clock): white into champagne. */
export const EDGE: RGB[] = [rgb(0xffffff), rgb(0xf2e3c6), rgb(0xe6e8eb), rgb(0xf6ead2), rgb(0xffffff)];
/** The same light once the charges are counting down: the door running warm. */
export const DANGER: RGB[] = [rgb(0xffd6a0), rgb(0xffb466), rgb(0xffc685), rgb(0xffa957), rgb(0xffd6a0)];
/** The Ace vault's inlay: mother-of-pearl, the only colour on the vault (a whisper of the site's holo). */
export const HOLO: RGB[] = [rgb(0xf2e3c6), rgb(0xd4ece6), rgb(0xe4dcf4), rgb(0xf6e0d6), rgb(0xf2e3c6)];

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
 * the panel's glow) where it isn't the rarity's own (rarityGlow): First Light leans on it.
 */
export function kitGlow(rank: number, light: StageLight = 'kit'): RGB {
  // Minimal (12/11): a cool white up to rare, a pale gold for epic and legendary; the vault's
  // animation is unchanged, only its light is no longer brand green (or pink).
  void light;
  return rgbOf(rank >= 3 ? '#F2E3C6' : '#E5E7EB');
}

/**
 * The vault's light when it opens by itself: the rarity's own colour, as on its chip, with a little
 * white in it so it reads as light. A common's is plain white. (Akash, 31 Dec 2026: the light runs
 * through the colours and settles on the pull's own.)
 */
export function rarityGlow(rank: number, light: StageLight = 'kit'): RGB {
  if (rank <= 0) return kitGlow(0, light);
  const c = vaultLight(rank);
  const k = 0.1;
  return [c[0] + (1 - c[0]) * k, c[1] + (1 - c[1]) * k, c[2] + (1 - c[2]) * k];
}

/**
 * First Light: the light of the vault's bolts, and what it lends the stage. The rarity's own hue
 * let down with white, so it reads as coloured light on steel, never as neon.
 */
export function boltLight(rank: number): RGB {
  // A legendary burns gold: Volt let down with white goes olive on black.
  if (rank >= 4) return rgb(0xffe3a0);
  const c = vaultLight(rank);
  const k = 0.24;
  return [c[0] + (1 - c[0]) * k, c[1] + (1 - c[1]) * k, c[2] + (1 - c[2]) * k];
}
/** The stage's own light by hand: the kit's, leaning towards the rarity's (a common stays plain). */
export function handGlow(rank: number, light: StageLight = 'kit'): RGB {
  const a = kitGlow(rank, light);
  if (rank <= 0) return a;
  const b = boltLight(rank);
  const k = 0.5;
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

export const rarityCore = (r: Rarity): RGB => rgbOf(RARITY_HEX[r].core);
export const rarityHighlight = (r: Rarity): RGB => rgbOf(RARITY_HEX[r].highlight);

/** How brightly the vault ends up lit, and how much of its color reaches the stage. */
export const glowFor = (rank: number) => [0.7, 0.85, 0.95, 1.0, 1.06][Math.min(Math.max(rank, 0), 4)]!;
export const spillFor = (rank: number) => [0.5, 0.75, 0.9, 1.0, 1.0][Math.min(Math.max(rank, 0), 4)]!;
/** How long the bottle is left alone on the stage before the panel comes for it. */
export const holdFor = (rank: number) => 0.6 + 0.12 * rank;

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
 * it). Since 12/13 (luxury): every finish shares a graphite body; the bolts, engraving, W and edge
 * take the tier's metal: Deuce steel, Jack platinum, King champagne gold, Ace champagne with a
 * holo inlay. The ids are the old metals' (steel, bronze, gold, obsidian): the clank sounds and
 * the canvas caches are keyed by them. The rim's light, the handle, the charges and the blast are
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
  /** A second, finer guilloché band on the door (King and Ace). */
  guilloche: boolean;
  /** The W on the hub. */
  mark: RGB;
  /** The thin lines on the frame's and the door's edges (an inlay on the better vaults). */
  edge: RGB;
  edgeBoost: number;
  /** The frame's inner hairline, run round it (white into champagne unless set: the Ace's holo). */
  inlay?: RGB[];
}

/** The graphite body every finish shares. */
const BODY = {
  frameA: rgb(0x232427), frameB: rgb(0x0b0b0c),
  hingeA: rgb(0x9ea2a8), hingeB: rgb(0x2a2c30),
  faceA: rgb(0x1f2023), faceB: rgb(0x08080a),
  dial: rgb(0x060607), hub: rgb(0x0b0b0c),
};

export const FINISHES: Record<VaultFinish['id'], VaultFinish> = {
  // Deuce: graphite and steel.
  steel: {
    id: 'steel',
    ...BODY,
    boltA: rgb(0xdfe2e6), boltB: rgb(0x5d6168),
    engrave: rgb(0xc9cdd2), engraveAlpha: 0.07,
    guilloche: false,
    mark: rgb(0xf2f2f2),
    edge: rgb(0xc9cdd2), edgeBoost: 1,
  },
  // Jack: graphite and platinum.
  bronze: {
    id: 'bronze',
    ...BODY,
    boltA: rgb(0xf3f4f6), boltB: rgb(0x80858d),
    engrave: rgb(0xe5e7eb), engraveAlpha: 0.09,
    guilloche: false,
    mark: rgb(0xffffff),
    edge: rgb(0xe5e7eb), edgeBoost: 1.4,
  },
  // King: black and champagne gold. Also the legendary pull's inner door.
  gold: {
    id: 'gold',
    ...BODY,
    frameA: rgb(0x1d1c1a), faceA: rgb(0x1c1b19),
    hingeA: rgb(0xb8a888), hingeB: rgb(0x2e2a24),
    boltA: rgb(0xf6e8cc), boltB: rgb(0x8f7650),
    engrave: rgb(0xe9d6ae), engraveAlpha: 0.11,
    guilloche: true,
    mark: rgb(0xf6e9cf),
    edge: rgb(0xe9d6ae), edgeBoost: 2,
  },
  // Ace: black and champagne, with a hairline of holo inlaid in the frame.
  obsidian: {
    id: 'obsidian',
    ...BODY,
    frameA: rgb(0x1a1a1b), frameB: rgb(0x060606), faceA: rgb(0x19191a), faceB: rgb(0x050505),
    hingeA: rgb(0xb8a888), hingeB: rgb(0x2e2a24),
    boltA: rgb(0xf6e8cc), boltB: rgb(0x8f7650),
    engrave: rgb(0xf2e3c6), engraveAlpha: 0.13,
    guilloche: true,
    mark: rgb(0xf6e9cf),
    edge: rgb(0xf2e3c6), edgeBoost: 2.4,
    inlay: HOLO,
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
