/**
 * The Wildcard Brand Kit v1's badges (brand/wildcard-kit-v1/06_Stamps_Submarks), as drawn: never
 * recoloured or redrawn. PNGs at 440 px and @2x 880 px in public/img/badges. Always decorative:
 * the text beside a badge says what it means, so each is alt="" (hidden from screen readers).
 */
import type { CSSProperties } from 'react';
import type { PullStatus, Rarity } from '../api/types';

export type KitBadgeName = 'BigW_Volt' | 'BigW_Holo' | 'KingPull_Burst' | 'Vaulted_Tile' | 'Shipped_Tile' | 'SoldBack_Ring';

/** The hit stamp a reveal earns: rare BIG W (Volt), epic BIG W (Holo), legendary KING PULL. */
export const HIT_STAMP: Partial<Record<Rarity, KitBadgeName>> = {
  rare: 'BigW_Volt',
  epic: 'BigW_Holo',
  legendary: 'KingPull_Burst',
};

/** A pull's status as a badge: in the vault, shipping or shipped, sold back. */
export function statusBadge(status: PullStatus): KitBadgeName {
  switch (status) {
    case 'ship_requested':
    case 'shipped':
      return 'Shipped_Tile';
    case 'sold':
      return 'SoldBack_Ring';
    default:
      return 'Vaulted_Tile';
  }
}

export function KitBadge({ name, size, className, style }: { name: KitBadgeName; size: number; className?: string; style?: CSSProperties }) {
  return (
    <img
      className={[
        'kit-badge',
        // Status badges (vaulted, shipped, sold back) are quiet greys since the minimal pass; hit stamps keep their colour.
        name.endsWith('_Tile') || name === 'SoldBack_Ring' ? 'kit-badge-mono' : '',
        className ?? '',
      ]
        .filter(Boolean)
        .join(' ')}
      src={`/img/badges/${name}.png`}
      srcSet={`/img/badges/${name}.png 440w, /img/badges/${name}@2x.png 880w`}
      sizes={`${size}px`}
      alt=""
      width={size}
      height={size}
      draggable={false}
      style={style}
    />
  );
}
