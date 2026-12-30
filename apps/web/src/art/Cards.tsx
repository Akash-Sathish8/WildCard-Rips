/**
 * Port of Cards.swift (ItemFrontCard, Monogram, CardMetrics): the face-up card for an item (the
 * ship sheet).
 */
import { useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { ItemCard, Rarity } from '../api/types';
import { fullItemLabel, keepUnits } from '../lib/itemLabel';
import { RARITY_HEX, RARITY_LABEL } from '../lib/rarity';
import { stageTint } from './products/productSpec';
import { alpha, css, hex, WHITE } from './color';
import { ItemVisual } from './ItemVisual';
import { SvgPath, roundedRect } from './paths';
import { cx, useSize } from './images';
import './art.css';

/** Proportions of the item card. */
export const CardMetrics = { aspect: 0.68, corner: 18 } as const;

/** SVG path of a continuous rounded rect, for clip-path and borders. */
export function continuousRectD(w: number, h: number, radius: number, inset = 0): string {
  const r = Math.max(0, radius - inset);
  return roundedRect(new SvgPath(), { x: inset, y: inset, w: w - inset * 2, h: h - inset * 2 }, [r, r, r, r]).d;
}

let measurer: CanvasRenderingContext2D | null = null;

/** Rounds a length to the device pixel grid, as SwiftUI's layout does. */
export const snap = (v: number) => {
  const dpr = typeof window === 'undefined' ? 3 : Math.max(1, window.devicePixelRatio || 1);
  return Math.round(v * dpr) / dpr;
};

/**
 * One line of text that shrinks to fit its width, no smaller than `minScale` (lineLimit(1) +
 * minimumScaleFactor). Its line box is the font's height rounded up to the device pixel, as
 * SwiftUI lays out a Text, and the glyphs sit a device pixel higher in it, as Core Text sets them.
 */
export function FitText({ children, size, minScale, style }: { children: ReactNode; size: number; minScale: number; style?: CSSProperties }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [fit, setFit] = useState<{ scale: number; lineHeight: number | null }>({ scale: 1, lineHeight: null });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    // The largest size that fits (text doesn't scale quite linearly, so refine a few times).
    let scale = 1;
    el.style.fontSize = `${size}px`;
    for (let i = 0; i < 6 && scale > minScale; i++) {
      const over = el.scrollWidth / Math.max(el.clientWidth, 1);
      if (over <= 1) break;
      scale = Math.max(minScale, scale / over - 0.002);
      el.style.fontSize = `${size * scale}px`;
    }
    measurer ??= document.createElement('canvas').getContext('2d');
    let lineHeight: number | null = null;
    if (measurer) {
      measurer.font = getComputedStyle(el).font;
      const m = measurer.measureText('Hg');
      const px = 1 / Math.max(1, window.devicePixelRatio || 1);
      if (m.fontBoundingBoxAscent !== undefined) lineHeight = Math.ceil((m.fontBoundingBoxAscent + m.fontBoundingBoxDescent) / px - 0.01) * px;
    }
    setFit({ scale, lineHeight });
  }, [children, size, minScale]);
  const px = typeof window === 'undefined' ? 1 / 3 : 1 / Math.max(1, window.devicePixelRatio || 1);
  return (
    <span
      ref={ref}
      style={{
        display: 'block',
        whiteSpace: 'nowrap',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        ...style,
        fontSize: size * fit.scale,
        lineHeight: fit.lineHeight ? `${fit.lineHeight}px` : style?.lineHeight,
      }}
    >
      <span style={{ position: 'relative', top: -px }}>{children}</span>
    </span>
  );
}

/** Placeholder brand mark: a struck-metal disc with an "R". */
export function Monogram({ size, color = '#ffffff' }: { size: number; color?: string }) {
  const outer = Math.max(size * 0.03, 0.75);
  const inner = Math.max(size * 0.015, 0.5);
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true" style={{ display: 'block' }}>
      <circle cx={size / 2} cy={size / 2} r={size / 2 - outer / 2} fill="none" stroke={color} strokeOpacity={0.6} strokeWidth={outer} />
      <circle cx={size / 2} cy={size / 2} r={size / 2 - size * 0.1 - inner / 2} fill="none" stroke={color} strokeOpacity={0.25} strokeWidth={inner} />
      <text x="50%" y="50%" textAnchor="middle" dominantBaseline="central" fill={color} fillOpacity={0.85} style={{ font: `600 ${size * 0.46}px var(--font-sans)` }}>
        R
      </text>
    </svg>
  );
}

export interface ItemFrontCardProps {
  item: ItemCard;
  rarity: Rarity;
  tilt?: { x: number; y: number };
  className?: string;
  style?: CSSProperties;
}

/** The face-up card: the bottle on a tinted stage, with a collector label below. Give it a width. */
export function ItemFrontCard({ item, rarity, tilt = { x: 0, y: 0 }, className, style }: ItemFrontCardProps) {
  const tint = useMemo(() => stageTint(item), [item]);
  const [ref, size] = useSize<HTMLDivElement>();
  const w = size.w;
  const h = w / CardMetrics.aspect;
  const rc = hex(parseInt(RARITY_HEX[rarity].core.slice(1), 16));
  const rh = RARITY_HEX[rarity].highlight;
  const badge = item.display.highlight;
  const juice = tint;
  const tx = tilt.x;
  const clip = w > 0 ? `path('${continuousRectD(w, h, CardMetrics.corner)}')` : undefined;
  const brand = item.display.brand;
  const glintId = `glint-${useId().replace(/:/g, '')}`;
  const line3 = keepUnits(item.display.detail ?? '');

  return (
    <div
      ref={ref}
      className={cx('art-card', className)}
      style={style}
      role="img"
      aria-label={`${fullItemLabel(item)}, ${RARITY_LABEL[rarity]}`}
    >
      {w > 0 ? (
        <>
          <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', clipPath: clip }}>
            {/* Stage */}
            <div
              style={{
                position: 'relative',
                flex: '1 1 auto',
                background: [
                  `radial-gradient(circle ${w * 0.62}px at ${(0.5 + tx * 0.06) * 100}% 62%, ${css(alpha(juice, 0.3))}, ${css(alpha(juice, 0.06))}, ${css(alpha(juice, 0))})`,
                  // A neutral pool of light under the item, so a black bottle or bag never sinks into the stage.
                  `radial-gradient(circle ${w * 0.55}px at ${(0.5 + tx * 0.06) * 100}% 60%, ${css(alpha(WHITE, 0.14))}, ${css(alpha(WHITE, 0))})`,
                  'linear-gradient(#1C1C20, #0C0C0E)',
                ].join(', '),
              }}
            >
              {/* Plinth line the item stands on */}
              <div
                style={{
                  position: 'absolute',
                  left: 0,
                  right: 0,
                  bottom: h * 0.05,
                  height: Math.max(h / 400, 0.75),
                  background: `linear-gradient(to right, ${css(alpha(WHITE, 0))}, ${css(alpha(WHITE, 0.16))}, ${css(alpha(WHITE, 0))})`,
                }}
              />
              <ItemVisual item={item} tilt={tilt} style={{ position: 'absolute', left: w * 0.14, right: w * 0.14, top: h * 0.07, bottom: h * 0.05 }} />
              {badge ? (
                <span
                  style={{
                    position: 'absolute',
                    left: w * 0.05,
                    top: w * 0.05,
                    padding: `${w * 0.014}px ${w * 0.03}px`,
                    borderRadius: 999,
                    // Scales with the card, but never below a legible 9px on a grid-sized card.
                    font: `600 ${Math.max(w * 0.036, 9)}px/normal var(--font-sans)`,
                    letterSpacing: Math.max(w * 0.004, 0.6),
                    color: rh,
                    background: css(alpha(rc, 0.16)),
                    boxShadow: `inset 0 0 0 0.75px ${css(alpha(rc, 0.35))}`,
                    whiteSpace: 'nowrap',
                  }}
                >
                  {badge.toUpperCase()}
                </span>
              ) : null}
            </div>
            {/* Label */}
            <div
              style={{
                position: 'relative',
                flex: 'none',
                display: 'flex',
                flexDirection: 'column',
                gap: snap(h * 0.004),
                padding: `${snap(h * 0.028)}px ${snap(w * 0.07)}px ${snap(h * 0.032)}px`,
                // The kit's dark label: Surface, bone name, muted brand and details (no cream).
                background: '#161618',
                color: '#F2F5F3',
                textAlign: 'left',
              }}
            >
              <div style={{ position: 'absolute', left: 0, right: 0, top: 0, height: Math.max(h * 0.006, 2), background: css(rc) }} />
              <FitText size={w * 0.04} minScale={0.7} style={{ fontFamily: 'var(--font-sans)', fontWeight: 600, letterSpacing: w * 0.008, color: '#A1A1AA', lineHeight: 'normal' }}>
                {(brand ?? '').toUpperCase()}
              </FitText>
              <FitText size={w * 0.088} minScale={0.55} style={{ fontFamily: 'var(--font-sans)', fontWeight: 600, lineHeight: 'normal' }}>
                {item.display.name}
              </FitText>
              <FitText size={w * 0.038} minScale={0.7} style={{ fontFamily: 'var(--font-sans)', fontWeight: 500, color: '#A1A1AA', lineHeight: 'normal' }}>
                {line3}
              </FitText>
            </div>
          </div>
          <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} style={{ position: 'absolute', inset: 0, pointerEvents: 'none', overflow: 'visible' }} aria-hidden="true">
            <defs>
              <linearGradient id={glintId} x1="0" y1="0" x2={w} y2={h} gradientUnits="userSpaceOnUse">
                <stop offset={Math.max(0, 0.3 + tx * 0.3)} stopColor="#fff" stopOpacity={0} />
                <stop offset={Math.min(1, 0.45 + tx * 0.3)} stopColor="#fff" stopOpacity={0.1} />
                <stop offset={Math.min(1, 0.6 + tx * 0.3)} stopColor="#fff" stopOpacity={0} />
              </linearGradient>
            </defs>
            {/* Glint that follows tilt */}
            <path d={continuousRectD(w, h, CardMetrics.corner)} fill={`url(#${glintId})`} style={{ mixBlendMode: 'plus-lighter' }} />
            <path d={continuousRectD(w, h, CardMetrics.corner, 0.5)} fill="none" stroke="#fff" strokeOpacity={0.22} strokeWidth={1} />
          </svg>
        </>
      ) : null}
    </div>
  );
}
