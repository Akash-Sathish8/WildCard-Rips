/**
 * The few PackTheme colours (apps/ios/Rip/Features/Rip/Art/PackArt.swift) the packs screens
 * paint outside the box itself: the shelf glow and the panel the pack sits on. The box's own
 * colours belong to the art port (PackBox).
 */
import type { PackAudience } from '../../api/types';

export interface PackColors {
  light: string;
  base: string;
  foil: string;
  panelTop: string;
  panelBottom: string;
}

const HIM: Record<string, PackColors> = {
  minis: {
    light: '#E58A4B',
    base: '#B4541E',
    foil: '#F2D2B0',
    panelTop: '#1A100A',
    panelBottom: '#0A0604',
  },
  elite: {
    light: '#F7DE8E',
    base: '#CB9B31',
    foil: '#FFE9A6',
    panelTop: '#15110A',
    panelBottom: '#070604',
  },
  core: {
    light: '#35A877',
    base: '#0C6B48',
    foil: '#DCC88A',
    panelTop: '#08160F',
    panelBottom: '#030906',
  },
  default: {
    light: '#5B86F2',
    base: '#1F49C2',
    foil: '#CBD6EE',
    panelTop: '#0B1020',
    panelBottom: '#05070F',
  },
};

const HER: Record<string, PackColors> = {
  minis: {
    light: '#C3A4F6',
    base: '#8F68D8',
    foil: '#EDE3FB',
    panelTop: '#130E1E',
    panelBottom: '#08060D',
  },
  elite: {
    light: '#9A4FB0',
    base: '#561F68',
    foil: '#E3BD72',
    panelTop: '#120916',
    panelBottom: '#070309',
  },
  core: {
    light: '#E04A5F',
    base: '#A5122E',
    foil: '#E8C582',
    panelTop: '#18070A',
    panelBottom: '#0A0304',
  },
  default: {
    light: '#F58FB4',
    base: '#DB4C83',
    foil: '#FBE1EA',
    panelTop: '#1C0C13',
    panelBottom: '#0C0508',
  },
};

/** PackTheme.forTier: one saturated colour per pack. */
export function packColors(tier: string, audience: PackAudience): PackColors {
  const table = audience === 'her' ? HER : HIM;
  return table[tier.toLowerCase()] ?? table.default!;
}

/** "#RRGGBB" at an opacity, for gradients. */
export function alpha(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255} / ${a})`;
}
