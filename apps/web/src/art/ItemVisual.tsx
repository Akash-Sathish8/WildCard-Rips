/**
 * OWNER: art. Port of apps/ios/Rip/Features/Rip/Art/ItemVisual.swift: the bottle for an item, its
 * real photo when it has one, the drawn bottle (BottleArt) while it loads or when it doesn't.
 * Bottom-aligned in its box. Stub until the art port lands; the props are the contract.
 */
import type { CSSProperties } from 'react';
import type { ItemCard } from '../api/types';

export interface ItemVisualProps {
  item: ItemCard;
  /** -1…1 lean from device or pointer tilt. */
  tilt?: { x: number; y: number };
  /** 0…1: how strongly the surface under the bottle mirrors it. */
  reflection?: number;
  /** Show the drawn bottle while the photo loads (off on the collection's shelves). */
  drawnWhileLoading?: boolean;
  /** 0…1: a band of light crossing the glass; null = none. */
  glint?: number | null;
  className?: string;
  style?: CSSProperties;
}

export function ItemVisual({ item, className, style }: ItemVisualProps) {
  return (
    <div className={className} style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'center', ...style }}>
      {item.imageUrl ? <img src={item.imageUrl} alt="" style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} /> : null}
    </div>
  );
}
