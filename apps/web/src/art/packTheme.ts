/**
 * PackTheme from PackArt.swift: the visual identity of a pack tier. Every pack is the same black
 * box in the brand's colours (ripwildcard.com): a near-black body with a green edge glow, the W
 * mark and WILDCARD on the lid in the holo gradient. The tier is the metal, the same finishes its
 * vault opens in (features/vault/metrics.ts FINISHES): Deuce steel, Jack bronze, King gold, Ace
 * obsidian, on the band, the foil seal and its numeral. Both shelves (For Him, For Her) share it;
 * `palette` is accepted and ignored.
 */
import type { PackPalette } from '../api/types';
import { BLACK, hex, mix, type RGBA } from './color';

export interface PackTheme {
  /** The box: its lit face, its colour, and its shadow side. */
  light: RGBA;
  base: RGBA;
  deep: RGBA;
  /** Stamped metal: the seal, rules and small type. */
  foil: RGBA;
  foilLight: RGBA;
  /** The pack's name. */
  ink: RGBA;
  /** Small type stamped on the lid. */
  mark: RGBA;
  /** The dark panel a pack is shown on. */
  panelTop: RGBA;
  panelBottom: RGBA;
  /** The card's mark, stamped in the seal: 2, J, K, A. */
  numeral: string;
  /** The satin band round the box, in the tier's metal. */
  band: RGBA;
  bandLight: RGBA;
  /** The printed plate behind the bottle on the front. */
  plate: RGBA;
  /** The brand green the box's edges and the seal's ring glow in. */
  glow: RGBA;
  /** How strongly it glows, 0…1: brighter up the tiers. */
  glowStrength: number;
}

/** The brand: the site's green and the holo gradient's stops (green, cyan, lime). */
export const BRAND_GREEN = hex(0x2ef08a);
export const HOLO: RGBA[] = [hex(0x2ef08a), hex(0x4fe3d6), hex(0xe9ff7a)];

/** The black box, the same for every pack. */
const BODY = { light: hex(0x2a3a31), base: hex(0x121c17), deep: hex(0x0a110d) };

interface Metal {
  foil: number;
  foilLight: number;
  band: number;
  bandLight: number;
  numeral: string;
  glowStrength: number;
}

/** The vault finishes' metals (FINISHES: boltA/boltB for the foil and band, mark for its light). */
const METALS: Record<string, Metal> = {
  // Steel (Deuce)
  minis: { foil: 0xb7c7bf, foilLight: 0xf4f7f6, band: 0x7d8c85, bandLight: 0xdfe8e3, numeral: '2', glowStrength: 0.55 },
  // Bronze (Jack, the default)
  starter: { foil: 0xd2ab7f, foilLight: 0xf4e3cc, band: 0x9a7350, bandLight: 0xf0c99a, numeral: 'J', glowStrength: 0.7 },
  // Gold (King)
  core: { foil: 0xf6e09a, foilLight: 0xfff4d6, band: 0xb89540, bandLight: 0xffe39a, numeral: 'K', glowStrength: 0.85 },
  // Obsidian (Ace): black lacquer banded in black, a gold seal.
  elite: { foil: 0xeccb72, foilLight: 0xfff4d6, band: 0x1b1b22, bandLight: 0x55556a, numeral: 'A', glowStrength: 1 },
};

const cache = new Map<string, PackTheme>();

/** `PackTheme.forTier(tier, palette:)`. Tiers: minis (2), starter (J, the default), core (K), elite (A). */
export function packTheme(tier: string, _palette: PackPalette = 'standard'): PackTheme {
  const key = tier.toLowerCase();
  const hit = cache.get(key);
  if (hit) return hit;
  const m = METALS[key] ?? METALS.starter!;
  const t: PackTheme = {
    ...BODY,
    foil: hex(m.foil),
    foilLight: hex(m.foilLight),
    ink: hex(0xf2f7f3),
    mark: BRAND_GREEN,
    panelTop: hex(0x0d1511),
    panelBottom: hex(0x050806),
    numeral: m.numeral,
    band: hex(m.band),
    bandLight: hex(m.bandLight),
    plate: mix(BODY.deep, BLACK, 0.3),
    glow: BRAND_GREEN,
    glowStrength: m.glowStrength,
  };
  cache.set(key, t);
  return t;
}
