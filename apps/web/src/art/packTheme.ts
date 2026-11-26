/**
 * PackTheme from PackArt.swift: the visual identity of a pack tier, from the Wildcard Brand Kit v1
 * (brand/wildcard-kit-v1/IMPLEMENTATION.md, Tiers; iOS PackTheme.forTier mirrors these values).
 * Every pack is the same black box; its edge, seal, band and glow are in the tier's colour, more
 * glow and more foil up the tiers: Deuce #8FA89A, Jack #5CE1E6, King #E9FF8A, and Ace in holo foil
 * (the only holo pack). The lid carries the W and the kit's WILDCARD wordmark. For Her (palette
 * "rose") is the vanity look (lib/look.ts): its screens show the packs as bottles on a mirrored
 * shelf and in an oval mirror (features/packs/Vanity.tsx), never as a box. The ivory gift box
 * below (PackTheme.ivory on iOS) is only drawn by the art preview now.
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
   * The ivory look (For Her): an ink line round every edge, flat cel shading and a hard offset
   * shadow, like a sticker. Absent on the brand's black box.
   */
  cartoonInk?: RGBA;
  /** Brushed gold foil (the ivory Ace) for the name, the seal ring and CARD. */
  goldFoil?: boolean;
}

/** Brushed gold, run across like the holo (the ivory look's foil). */
export const GOLD_STOPS: [RGBA, number][] = [
  [hex(0x8c6a2a), 0],
  [hex(0xc9a24e), 0.3],
  [hex(0xf3e2b0), 0.5],
  [hex(0xc9a24e), 0.7],
  [hex(0x8c6a2a), 1],
];

/** Which look a shelf's palette asks for: "rose" (For Her) is vanity; everything else the brand's dark. */
export const isVanity = (palette: PackPalette | null | undefined): boolean => palette === 'rose';

/** The kit's colours: Signal Green, and the holo foil's stops (mint, green, volt, ice, deep green). */
export const BRAND_GREEN = hex(0x39ff7a);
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
const BODY = { light: hex(0x2a3a31), base: hex(0x121c17), deep: hex(0x0a110d) };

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
  // Deuce
  minis: { foil: 0x8fa89a, foilLight: 0xdce8e1, band: 0x5e6f66, bandLight: 0xb9cbc1, glowLight: 0x8fa89a, numeral: '2', glowStrength: 0.55 },
  // Jack (the default)
  starter: { foil: 0x5ce1e6, foilLight: 0xc9f7f8, band: 0x2e8e93, bandLight: 0x9beef1, glowLight: 0x5ce1e6, numeral: 'J', glowStrength: 0.7 },
  // King
  core: { foil: 0xe9ff8a, foilLight: 0xf7ffd0, band: 0x9db44a, bandLight: 0xf2ffb8, glowLight: 0xe9ff8a, numeral: 'K', glowStrength: 0.85 },
  // Ace: holo foil, a Deep Vault band with a green crown, the green glow at full strength.
  elite: { foil: 0x7cffc4, foilLight: 0xe9ff8a, band: 0x0b2216, bandLight: 0x39ff7a, glowLight: 0x39ff7a, numeral: 'A', glowStrength: 1 },
};

const cache = new Map<string, PackTheme>();

/** `PackTheme.forTier(tier, palette:)`. Tiers: minis (2), starter (J, the default), core (K), elite (A). */
export function packTheme(tier: string, palette: PackPalette = 'standard'): PackTheme {
  if (isVanity(palette)) return ivoryTheme(tier);
  const key = tier.toLowerCase();
  const hit = cache.get(key);
  if (hit) return hit;
  const m = METALS[key] ?? METALS.starter!;
  const t: PackTheme = {
    ...BODY,
    foil: hex(m.foil),
    foilLight: hex(m.foilLight),
    ink: hex(m.glowLight),
    mark: hex(m.glowLight),
    panelTop: hex(0x0b2216),
    panelBottom: hex(0x050806),
    numeral: m.numeral,
    band: hex(m.band),
    bandLight: hex(m.bandLight),
    plate: mix(BODY.deep, BLACK, 0.3),
    glow: hex(m.glowLight),
    glowStrength: m.glowStrength,
    holo: key === 'elite',
  };
  cache.set(key, t);
  return t;
}

interface IvoryTier {
  ink: number;
  band: number;
  bandLight: number;
  numeral: string;
  gold: boolean;
}

/** PackTheme.ivory: tier colour, band, numeral; Ace in gold foil with a gold band. */
const IVORY: Record<string, IvoryTier> = {
  minis: { ink: 0x5e7f69, band: 0x7e9a86, bandLight: 0xb9cdbe, numeral: '2', gold: false },
  starter: { ink: 0x1f5c40, band: 0x1f5c40, bandLight: 0x4f8a6c, numeral: 'J', gold: false },
  core: { ink: 0xa27c2e, band: 0x0f4a31, bandLight: 0x2f7353, numeral: 'K', gold: false },
  elite: { ink: 0x0f4a31, band: 0xa27c2e, bandLight: 0xe6cf97, numeral: 'A', gold: true },
};

const ivoryCache = new Map<string, PackTheme>();

/** For Her: the ivory gift box, drawn like a cartoon (ink outlines, forest window, gold foil). */
function ivoryTheme(tier: string): PackTheme {
  const key = tier.toLowerCase();
  const hit = ivoryCache.get(key);
  if (hit) return hit;
  const m = IVORY[key] ?? IVORY.starter!;
  const t: PackTheme = {
    light: hex(0xfffdf7),
    base: hex(0xf6eedd),
    deep: hex(0xe3d3b2),
    foil: hex(0xc9a24e),
    foilLight: hex(0xf3e2b0),
    ink: hex(m.ink),
    mark: hex(m.ink),
    panelTop: hex(0xfbf6ea),
    panelBottom: hex(0xebddc1),
    numeral: m.numeral,
    band: hex(m.band),
    bandLight: hex(m.bandLight),
    plate: hex(0x0f3d2b),
    glow: hex(0xc9a24e),
    glowStrength: m.gold ? 0.9 : 0.6,
    holo: false,
    cartoonInk: hex(0x0e2a1d),
    goldFoil: m.gold,
  };
  ivoryCache.set(key, t);
  return t;
}
