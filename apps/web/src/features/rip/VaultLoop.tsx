/**
 * OWNER: rip. The small, silent, looping vault the How it works page 2 shows (HowItWorksView.swift
 * RipArt: the real opening, quicker than the real thing, silent, on a loop). The caller clips it
 * to its rounded card; it plays from the start each time it's mounted.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ItemCard } from '../../api/types';
import { VaultOpening } from '../vault/VaultOpening';

export interface VaultLoopProps {
  /** Rendered size in CSS pixels (square). */
  size: number;
}

/** First, a bottle everyone knows (RipArt.bottle). No photo: the drawn bottle stands in, as in Release builds. */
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

/** The next times round: it isn't only bottles. Kinds we can draw without a photo; no brand on either. */
const drawn = (id: string, categoryId: string, name: string, kind: string, scale: number, heightCm: number, hints: Record<string, string> = {}): ItemCard => ({
  ...BOTTLE,
  id,
  categoryId,
  title: name,
  subtitle: '',
  facts: [],
  display: { brand: null, name, detail: null, highlight: null, scale, heightCm, art: { kind, hints: { seed: id, ...hints } } },
});
const ROUNDS = [BOTTLE, drawn('how-it-works-wallet', 'wallets', 'Wallet', 'bag', 0.6, 9, { variant: 'clutch', tint: 'black' }), drawn('how-it-works-makeup', 'makeup', 'Lipstick', 'lipstick', 0.8, 8)];
const PACE = 0.7;
/** VaultOpening holds the open vault this long, then plays again: the item changes as it does. */
const HOLD_MS = 2_200 * PACE;

const NO_INSETS = { top: 0, bottom: 0 };

export function VaultLoop({ size }: VaultLoopProps) {
  const [round, setRound] = useState(0);
  const timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);
  const opened = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setRound((r) => r + 1), HOLD_MS);
  }, []);
  return (
    <div style={{ position: 'relative', width: size, height: size, overflow: 'hidden', background: 'var(--stage)' }} aria-hidden="true">
      <VaultOpening item={ROUNDS[round % ROUNDS.length]!} onOpened={opened} rarity="legendary" haptics={false} pace={PACE} loops caption={false} insets={NO_INSETS} live />
    </div>
  );
}
