/**
 * OWNER: art. Port of apps/ios/Rip/Features/Rip/Art/PackArt.swift: the drawn gift box for a pack
 * (colours from PackTheme by tier and audience, the seal mark 2/J/K/A, optional bottle photo on
 * the front). Stub until the art port lands; the props are the contract.
 */
import type { CSSProperties } from 'react';
import type { ItemCard, PackSummary } from '../api/types';

export interface PackBoxProps {
  pack: Pick<PackSummary, 'tier' | 'audience' | 'name' | 'slug'>;
  /** The bottle shown on the box front (the pack's best pull), if any. */
  front?: ItemCard | null;
  /** -1…1 tilt for the light on the box. */
  tilt?: { x: number; y: number };
  className?: string;
  style?: CSSProperties;
}

export function PackBox({ pack, className, style }: PackBoxProps) {
  return <div className={className} style={{ aspectRatio: '1 / 1.18', borderRadius: 18, background: 'var(--surface-raised)', ...style }} aria-label={pack.name} />;
}
