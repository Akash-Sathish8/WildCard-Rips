/**
 * OWNER: rip. The small, silent, looping vault the How it works page 2 shows (HowItWorksView.swift
 * RipArt: the real opening, quicker than the real thing, silent, on a loop). The caller clips it
 * to its rounded card; it plays from the start each time it's mounted.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ItemCard } from '../../api/types';
import { pictured } from '../../art/items3d';
import { VaultOpening } from '../vault/VaultOpening';

export interface VaultLoopProps {
  /** Rendered size in CSS pixels (square). */
  size: number;
}

/** One round's pull: an item from the catalog, as its 3D model shows it. */
const round = (model: string, categoryId: string, name: string, heightCm: number, scale: number): ItemCard => ({
  id: `how-it-works-${model}`,
  categoryId,
  title: name,
  subtitle: '',
  badges: [],
  facts: [],
  display: { brand: null, name, detail: null, highlight: null, scale, heightCm, art: { kind: 'object', hints: {} } },
  ...pictured(model),
  imageCredit: null,
  fmvCents: '49500',
});
/** First a perfume; the next times round, it isn't only perfumes. */
const ROUNDS = [
  round('creed-absolu-aventus-edp-100', 'fragrances', 'Perfume', 13, 0.9),
  round('wallets-ferragamo-gancini-leather-card-case-nero', 'wallets', 'Wallet', 8, 0.6),
  round('makeup-too-faced-kissing-juicy-tint-lip-balm', 'makeup', 'Lipstick', 8, 0.8),
];
const PACE = 0.7;
/** VaultOpening holds the open vault this long, then plays again: the item changes as it does. */
const HOLD_MS = 2_200 * PACE;

const NO_INSETS = { top: 0, bottom: 0 };

export function VaultLoop({ size }: VaultLoopProps) {
  const [turn, setTurn] = useState(0);
  const timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);
  const opened = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setTurn((r) => r + 1), HOLD_MS);
  }, []);
  return (
    <div style={{ position: 'relative', width: size, height: size, overflow: 'hidden', background: 'var(--stage)' }} aria-hidden="true">
      <VaultOpening item={ROUNDS[turn % ROUNDS.length]!} onOpened={opened} rarity="legendary" haptics={false} pace={PACE} loops caption={false} insets={NO_INSETS} live />
    </div>
  );
}
