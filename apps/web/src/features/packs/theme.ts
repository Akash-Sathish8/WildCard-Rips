/**
 * The few PackTheme colours (apps/ios/Rip/Features/Rip/Art/PackArt.swift) the packs screens
 * paint outside the box itself: the shelf glow and the panel the pack sits on. Every pack is the
 * brand's black box lit in its tier's colour (brand/wildcard-kit-v1/IMPLEMENTATION.md, Tiers:
 * glowLight/glowBase), brighter up the tiers; `foil` is the tier's foil. The box's own colours
 * belong to the art port (art/packTheme.ts METALS, the same table).
 */
import type { PackPalette } from '../../api/types';

export interface PackColors {
  light: string;
  base: string;
  foil: string;
  panelTop: string;
  panelBottom: string;
}

/** Graphite falling to black (minimal, 12/11): the pack is lit, the panel is not. */
const PANEL = { panelTop: '#1C1C1E', panelBottom: '#000000' };

const TIERS: Record<string, PackColors> = {
  // Deuce: steel
  minis: { light: '#AEAEB2', base: '#2C2C2E', foil: '#8E8E93', ...PANEL },
  // Jack (the default): silver
  starter: { light: '#D1D1D6', base: '#2C2C2E', foil: '#C7C7CC', ...PANEL },
  // King: gold
  core: { light: '#E0C48E', base: '#2C2C2E', foil: '#C9A96E', ...PANEL },
  // Ace: platinum
  elite: { light: '#FFFFFF', base: '#2C2C2E', foil: '#E5E5EA', ...PANEL },
};

/** For Her: the same graphite panel; the tier's rose is only the foil. */
const VANITY_PANEL = PANEL;
const VANITY: Record<string, PackColors> = {
  minis: { light: '#D9C3C9', base: '#2C2C2E', foil: '#B9A3AB', ...VANITY_PANEL },
  starter: { light: '#F0A9B3', base: '#2C2C2E', foil: '#D98C98', ...VANITY_PANEL },
  core: { light: '#E8C48C', base: '#2C2C2E', foil: '#C9A063', ...VANITY_PANEL },
  elite: { light: '#F0B8B0', base: '#2C2C2E', foil: '#C27F7E', ...VANITY_PANEL },
};

/** PackTheme.forTier: by tier, For Him in the brand's colours, For Her (palette "rose") in the vanity ones. An unknown tier is Jack, as on iOS. */
export function packColors(tier: string, palette: PackPalette): PackColors {
  const table = palette === 'rose' ? VANITY : TIERS;
  return table[tier.toLowerCase()] ?? table.starter!;
}

/** The tier's card mark: 2, J, K, A (an unknown tier is Jack). */
export function tierNumeral(tier: string): string {
  return { minis: '2', starter: 'J', core: 'K', elite: 'A' }[tier.toLowerCase()] ?? 'J';
}

/** The tier's name: Deuce, Jack, King, Ace (an unknown tier is Jack). */
export function tierName(tier: string): string {
  return { minis: 'Deuce', starter: 'Jack', core: 'King', elite: 'Ace' }[tier.toLowerCase()] ?? 'Jack';
}

/** The class that sets a pack's name in its tier's colour (design/base.css .tier-*): Ace is holo. */
export function tierClass(tier: string): string {
  switch (tier.toLowerCase()) {
    case 'minis':
      return 'tier-deuce';
    case 'core':
      return 'tier-king';
    case 'elite':
      return 'tier-ace';
    default:
      return 'tier-jack';
  }
}

/** "#RRGGBB" at an opacity, for gradients. */
export function alpha(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255} / ${a})`;
}
