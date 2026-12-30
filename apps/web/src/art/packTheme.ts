/**
 * PackTheme from PackArt.swift: the visual identity of a pack tier, from the Wildcard Brand Kit v1
 * (brand/wildcard-kit-v1/IMPLEMENTATION.md, Tiers; iOS PackTheme.forTier mirrors these values).
 * Every pack is the same black box; its edge, seal, band and glow are in the tier's colour, more
 * glow and more foil up the tiers: Deuce #8FA89A, Jack #5CE1E6, King #E9FF8A, and Ace in holo foil
 * (the only holo pack). The lid carries the W and the kit's WILDCARD wordmark. For Her (palette
 * "rose") is the vanity look (lib/look.ts): the same gift box in blush, lit in the tier's vanity
 * colour (Deuce mauve, Jack rose, King champagne, Ace rose gold), shaded in berry instead of black,
 * with the wordmark in rose gold. iOS PackTheme.vanity has the same values.
 */
import type { PackPalette } from '../api/types';
import { BLACK, hex, mix, type RGBA } from './color';

export interface PackTheme {
  /** The box: its lit face, its colour, and its shadow side. */
  light: RGBA;
  base: RGBA;
  deep: RGBA;
  /** Stamped foil: the seal, rules and small type. */
  foil: RGBA;
  foilLight: RGBA;
  /** The pack's name, in the tier's colour (Ace: `holo`). */
  ink: RGBA;
  /** Small type stamped on the lid. */
  mark: RGBA;
  /** The dark panel a pack is shown on. */
  panelTop: RGBA;
  panelBottom: RGBA;
  /** The card's mark, stamped in the seal: 2, J, K, A. */
  numeral: string;
  /** The satin band round the box, in the tier's colour. */
  band: RGBA;
  bandLight: RGBA;
  /** The printed plate behind the bottle on the front. */
  plate: RGBA;
  /** The light the box's edges and the seal's ring glow in: the tier's colour. */
  glow: RGBA;
  /** How strongly it glows, 0…1: brighter up the tiers. */
  glowStrength: number;
  /** The top tier (Ace): its seal, ring and name are drawn in the holo foil. */
  holo: boolean;
  /**
   * What the box is shaded with: black on the brand's dark box, berry on the vanity box (black
   * shadows on blush read as grime).
   */
  shade: RGBA;
  /** The numeral pressed into the seal. */
  stamp: RGBA;
  /** The vanity box: the wordmark is drawn in rose gold (the bone-and-holo one vanishes on blush). */
  vanity?: boolean;
  /** Rose-gold foil (the vanity Ace) for the name and the seal ring. */
  goldFoil?: boolean;
}

/** Rose gold, run across like the holo, deep enough to read on blush (PackLook.goldStops on iOS). */
export const GOLD_STOPS: [RGBA, number][] = [
  [hex(0x8e4b55), 0],
  [hex(0xb06a6e), 0.28],
  [hex(0xe2a99f), 0.5],
  [hex(0xb06a6e), 0.72],
  [hex(0x8e4b55), 1],
];

/** Which look a shelf's palette asks for: "rose" (For Her) is vanity; everything else the brand's dark. */
export const isVanity = (palette: PackPalette | null | undefined): boolean => palette === 'rose';

/** The holo foil's stops (mint, green, volt, ice, deep green). */
export const HOLO_STOPS: [RGBA, number][] = [
  [hex(0x7cffc4), 0],
  [hex(0x39ff7a), 0.28],
  [hex(0xe9ff8a), 0.52],
  [hex(0x5ce1e6), 0.76],
  [hex(0x2bd96b), 1],
];
/** The holo stops' colours in order. */
export const HOLO: RGBA[] = HOLO_STOPS.map(([c]) => c);

/** The black box, the same for every pack. */
const BODY = { light: hex(0x3a3a3c), base: hex(0x1c1c1e), deep: hex(0x0e0e0f) };

interface Tier {
  foil: number;
  foilLight: number;
  band: number;
  bandLight: number;
  /** The light round the box (and the shelf's, features/packs/theme.ts). */
  glowLight: number;
  numeral: string;
  glowStrength: number;
}

/** The kit's tier table, value for value. */
const METALS: Record<string, Tier> = {
  // Minimal (12/11): graphite boxes in plain metals; colour is an accent, the Ace's holo seal only.
  joker: { foil: 0x9780ed, foilLight: 0xe3dbff, band: 0x4f3986, bandLight: 0xb59aff, glowLight: 0xb59aff, numeral: '★', glowStrength: 0.22 },
  // Deuce: steel
  minis: { foil: 0x8e8e93, foilLight: 0xe5e5ea, band: 0x48484a, bandLight: 0xaeaeb2, glowLight: 0xaeaeb2, numeral: '2', glowStrength: 0.18 },
  // Jack (the default): silver
  starter: { foil: 0xc7c7cc, foilLight: 0xffffff, band: 0x636366, bandLight: 0xd1d1d6, glowLight: 0xd1d1d6, numeral: 'J', glowStrength: 0.22 },
  // King: gold
  core: { foil: 0xc9a96e, foilLight: 0xf1e3c4, band: 0x7d6438, bandLight: 0xe0c48e, glowLight: 0xe0c48e, numeral: 'K', glowStrength: 0.26 },
  // Ace: platinum, the holo seal its one colour.
  elite: { foil: 0xe5e5ea, foilLight: 0xffffff, band: 0x2c2c2e, bandLight: 0xe5e5ea, glowLight: 0xffffff, numeral: 'A', glowStrength: 0.3 },
};

const cache = new Map<string, PackTheme>();

/** `PackTheme.forTier(tier, palette:)`. Tiers: joker (★), minis (2), starter (J, the default), core (K), elite (A). */
export function packTheme(tier: string, palette: PackPalette = 'standard'): PackTheme {
  if (isVanity(palette)) return vanityTheme(tier);
  const key = tier.toLowerCase();
  const hit = cache.get(key);
  if (hit) return hit;
  const m = METALS[key] ?? METALS.starter!;
  const t: PackTheme = {
    ...BODY,
    foil: hex(m.foil),
    foilLight: hex(m.foilLight),
    ink: hex(m.foilLight),
    mark: hex(m.foil),
    panelTop: hex(0x1c1c1e),
    panelBottom: hex(0x000000),
    numeral: m.numeral,
    band: hex(m.band),
    bandLight: hex(m.bandLight),
    plate: mix(BODY.deep, BLACK, 0.3),
    glow: hex(m.glowLight),
    glowStrength: m.glowStrength,
    holo: key === 'elite',
    shade: BLACK,
    stamp: mix(BODY.deep, BLACK, 0.2),
  };
  cache.set(key, t);
  return t;
}

interface VanityTier {
  /** The name and the W (on blush). */
  ink: number;
  foil: number;
  foilLight: number;
  band: number;
  bandLight: number;
  /** The light round the box and on its edges (the shelf's too, features/packs/theme.ts). */
  glow: number;
  numeral: string;
  glowStrength: number;
  roseGold: boolean;
}

/** The vanity tier table (iOS PackTheme.vanity, value for value). */
export const VANITY_TIERS: Record<string, VanityTier> = {
  joker: { ink: 0x66408c, foil: 0xa37dc6, foilLight: 0xefdfff, band: 0x865bad, bandLight: 0xd9b5fa, glow: 0xd9b5fa, numeral: '★', glowStrength: 0.55, roseGold: false },
  // Deuce: mauve
  minis: { ink: 0x7d6870, foil: 0xa8929b, foilLight: 0xebdde1, band: 0x9c8590, bandLight: 0xd9c3c9, glow: 0xd9c3c9, numeral: '2', glowStrength: 0.5, roseGold: false },
  // Jack: rose (the default)
  starter: { ink: 0x9e4f5b, foil: 0xd27f8d, foilLight: 0xf8d3d8, band: 0xc27380, bandLight: 0xf0a9b3, glow: 0xf0a9b3, numeral: 'J', glowStrength: 0.6, roseGold: false },
  // King: champagne gold
  core: { ink: 0xa87a3e, foil: 0xc39752, foilLight: 0xf3e2c0, band: 0xb8925a, bandLight: 0xe8c48c, glow: 0xe8c48c, numeral: 'K', glowStrength: 0.75, roseGold: false },
  // Ace: rose gold everywhere, the brightest glow (For Him's Ace is the holo)
  elite: { ink: 0x8e4b55, foil: 0xc27f7e, foilLight: 0xf8dcd2, band: 0xa85d66, bandLight: 0xf6d3c8, glow: 0xf0b8b0, numeral: 'A', glowStrength: 1, roseGold: true },
};

const vanityCache = new Map<string, PackTheme>();

/** For Her: the brand's gift box in blush, lit in the tier's vanity colour. */
function vanityTheme(tier: string): PackTheme {
  const key = tier.toLowerCase();
  const hit = vanityCache.get(key);
  if (hit) return hit;
  const m = VANITY_TIERS[key] ?? VANITY_TIERS.starter!;
  // Minimal (12/11): a pearl box shaded in graphite; the tier's rose is the seal and the rules only.
  const t: PackTheme = {
    light: hex(0xffffff),
    base: hex(0xf2f2f7),
    deep: hex(0xc7c7cc),
    foil: hex(m.foil),
    foilLight: hex(m.foilLight),
    ink: hex(0x1c1c1e),
    mark: hex(m.ink),
    panelTop: hex(0x1c1c1e),
    panelBottom: hex(0x000000),
    numeral: m.numeral,
    band: hex(0xd1d1d6),
    bandLight: hex(0xffffff),
    plate: hex(0x1c1c1e),
    glow: hex(m.glow),
    glowStrength: m.glowStrength * 0.3,
    holo: false,
    shade: hex(0x3a3a3c),
    stamp: mix(hex(m.ink), hex(0x1c1c1e), 0.45),
    vanity: true,
    goldFoil: m.roseGold,
  };
  vanityCache.set(key, t);
  return t;
}
