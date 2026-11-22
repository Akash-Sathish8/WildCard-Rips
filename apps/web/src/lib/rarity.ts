import type { Rarity } from '../api/types';

/** Theme.swift `Rarity`: order, labels and ranks. Colors are CSS tokens (--rarity-<name>). */
export const RARITIES: readonly Rarity[] = ['common', 'uncommon', 'rare', 'epic', 'legendary'];

export const RARITY_LABEL: Record<Rarity, string> = {
  common: 'Common',
  uncommon: 'Uncommon',
  rare: 'Rare',
  epic: 'Epic',
  legendary: 'Legendary',
};

/** 0 (common) … 4 (legendary): drives animation timing, count-up length, sounds and haptics. */
export const rarityRank = (r: Rarity): number => RARITIES.indexOf(r);

/** How much ceremony the reveal earns: rare or better. */
export const isHit = (r: Rarity): boolean => rarityRank(r) >= 2;

export const rarityColor = (r: Rarity): string => `var(--rarity-${r})`;
export const rarityHighlight = (r: Rarity): string => `var(--rarity-${r}-hi)`;

/** Hex values for canvas/WebGL drawing, where CSS variables can't reach. */
export const RARITY_HEX: Record<Rarity, { core: string; highlight: string }> = {
  common: { core: '#A3A3AB', highlight: '#E4E4E7' },
  uncommon: { core: '#3CCB85', highlight: '#A7F3CF' },
  rare: { core: '#4D8DFF', highlight: '#B4D0FF' },
  epic: { core: '#A874FF', highlight: '#DCC6FF' },
  // No gold in the kit: legendary is Volt.
  legendary: { core: '#E9FF8A', highlight: '#F7FFD0' },
};
