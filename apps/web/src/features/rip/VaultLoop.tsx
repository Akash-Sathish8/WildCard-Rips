/**
 * OWNER: rip. The small, silent, looping vault the How it works page 2 shows (HowItWorksView.swift
 * RipArt: the real opening, quicker than the real thing, silent, on a loop). The caller clips it
 * to its rounded card; it plays from the start each time it's mounted.
 */
import type { ItemCard } from '../../api/types';
import { VaultOpening } from '../vault/VaultOpening';

export interface VaultLoopProps {
  /** Rendered size in CSS pixels (square). */
  size: number;
}

/** A bottle everyone knows (RipArt.bottle). No photo: the drawn bottle stands in, as in Release builds. */
const BOTTLE: ItemCard = {
  id: 'how-it-works-aventus',
  categoryId: 'fragrances',
  title: 'Creed Aventus EDP 100 ml',
  subtitle: 'Eau de Parfum · 100 ml',
  badges: [],
  facts: [
    { label: 'Brand', value: 'Creed' },
    { label: 'Fragrance', value: 'Aventus' },
    { label: 'Concentration', value: 'Eau de Parfum' },
    { label: 'Size', value: '100 ml' },
    { label: 'Condition', value: 'Sealed' },
    { label: 'Family', value: 'Woody' },
  ],
  display: {
    brand: 'Creed',
    name: 'Aventus',
    detail: 'Eau de Parfum · 100 ml',
    highlight: null,
    scale: 0.9,
    heightCm: 13,
    art: { kind: 'bottle', hints: { seed: 'Creed|Aventus', family: 'woody', fill: 1, travel: false } },
  },
  imageUrl: null,
  imageCredit: null,
  fmvCents: '49500',
};

const NO_INSETS = { top: 0, bottom: 0 };

export function VaultLoop({ size }: VaultLoopProps) {
  return (
    <div style={{ position: 'relative', width: size, height: size, overflow: 'hidden', background: 'var(--stage)' }} aria-hidden="true">
      <VaultOpening item={BOTTLE} rarity="legendary" haptics={false} pace={0.7} loops caption={false} insets={NO_INSETS} live />
    </div>
  );
}
