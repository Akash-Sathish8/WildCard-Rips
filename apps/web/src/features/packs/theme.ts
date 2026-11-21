/**
 * The few PackTheme colours (apps/ios/Rip/Features/Rip/Art/PackArt.swift) the packs screens
 * paint outside the box itself: the shelf glow and the panel the pack sits on. Every pack is the
 * brand's black box, so the light round it is the brand green, brighter up the tiers; `foil` is
 * the tier's metal. The box's own colours belong to the art port (PackBox).
 */
import type { PackPalette } from '../../api/types';

export interface PackColors {
  light: string;
  base: string;
  foil: string;
  panelTop: string;
  panelBottom: string;
}

const PANEL = { panelTop: '#0D1511', panelBottom: '#050806' };

const TIERS: Record<string, PackColors> = {
  // Steel
  minis: { light: '#1FA862', base: '#0B3F25', foil: '#B7C7BF', ...PANEL },
  // Bronze
  default: { light: '#25C673', base: '#0E4C2D', foil: '#D2AB7F', ...PANEL },
  // Gold
  core: { light: '#2ADB7E', base: '#105634', foil: '#F6E09A', ...PANEL },
  // Obsidian
  elite: { light: '#2EF08A', base: '#13633C', foil: '#ECCB72', ...PANEL },
};

/** PackTheme.forTier: the same for both shelves. */
export function packColors(tier: string, _palette: PackPalette): PackColors {
  return TIERS[tier.toLowerCase()] ?? TIERS.default!;
}

/** "#RRGGBB" at an opacity, for gradients. */
export function alpha(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255} / ${a})`;
}
