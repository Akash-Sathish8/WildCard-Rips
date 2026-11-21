/**
 * The stand-in for an item without a photo (or while it loads) in categories whose art is
 * 'object': a neutral display block with the brand's initial, standing on the bottom edge.
 * Works for any product, so a new category draws something sensible with no art of its own.
 * Port: ObjectArt in apps/ios/Rip/Features/Rip/Art/ItemVisual.swift.
 */
import { useId, type CSSProperties } from 'react';
import type { ItemCard } from '../api/types';

export function initialOf(item: Pick<ItemCard, 'display' | 'title'>): string {
  return (item.display.brand ?? item.display.name ?? item.title).trim().charAt(0).toUpperCase() || '•';
}

export function ObjectArt({ item, style }: { item: Pick<ItemCard, 'display' | 'title'>; style?: CSSProperties }) {
  const id = `obj-${useId().replace(/:/g, '')}`;
  return (
    <svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMax meet" width="100%" height="100%" style={{ display: 'block', ...style }} aria-hidden="true">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0.4" y2="1">
          <stop offset="0" stopColor="#9a9aa3" stopOpacity={0.55} />
          <stop offset="1" stopColor="#3c3c44" stopOpacity={0.55} />
        </linearGradient>
      </defs>
      <rect x="20" y="24" width="60" height="74" rx="11" fill={`url(#${id})`} stroke="#ffffff" strokeOpacity={0.22} strokeWidth={0.8} />
      <text x="50" y="62" textAnchor="middle" dominantBaseline="central" fill="#ffffff" fillOpacity={0.7} style={{ font: '400 30px var(--font-serif)' }}>
        {initialOf(item)}
      </text>
    </svg>
  );
}
