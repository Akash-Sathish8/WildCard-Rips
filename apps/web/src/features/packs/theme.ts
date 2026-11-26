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

/** Deep Vault falling to Vault Black. */
const PANEL = { panelTop: '#0B2216', panelBottom: '#050806' };

const TIERS: Record<string, PackColors> = {
  // Deuce
  minis: { light: '#8FA89A', base: '#2B3631', foil: '#8FA89A', ...PANEL },
  // Jack (the default)
  starter: { light: '#5CE1E6', base: '#0F3E40', foil: '#5CE1E6', ...PANEL },
  // King
  core: { light: '#E9FF8A', base: '#3E4716', foil: '#E9FF8A', ...PANEL },
  // Ace: Signal Green light, holo foil (mint).
  elite: { light: '#39FF7A', base: '#0B2216', foil: '#7CFFC4', ...PANEL },
};

/** The vanity look (For Her): a blush panel, lit in the tier's vanity colour (art/packTheme.ts VANITY_TIERS). */
const VANITY_PANEL = { panelTop: '#FFF7F5', panelBottom: '#F2DFDB' };
const VANITY: Record<string, PackColors> = {
  minis: { light: '#D9C3C9', base: '#EEDFE2', foil: '#B9A3AB', ...VANITY_PANEL },
  starter: { light: '#F0A9B3', base: '#F5D5D9', foil: '#D98C98', ...VANITY_PANEL },
  core: { light: '#E8C48C', base: '#F3E2C8', foil: '#C9A063', ...VANITY_PANEL },
  elite: { light: '#F0B8B0', base: '#E9C2BE', foil: '#C27F7E', ...VANITY_PANEL },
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
