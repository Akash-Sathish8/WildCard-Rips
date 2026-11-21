/**
 * PackPanel from PackArt.swift: the brand's dark panel a pack is displayed on, with a pool of
 * green light behind the pack so the box stands off it, and faint certificate waves.
 * Fills its container (put it behind the box).
 */
import { useLayoutEffect, useRef, type CSSProperties } from 'react';
import { alpha, css } from './color';
import { guillocheWaves } from './Guilloche';
import { cx, useSize } from './images';
import './art.css';
import { even, linear, prepare, radial } from './paths';
import type { PackTheme } from './packTheme';

export interface PackPanelProps {
  theme: PackTheme;
  /** Where the pack sits on the panel, as a unit point. Default centre. */
  spot?: { x: number; y: number };
  spotRadius?: number;
  className?: string;
  style?: CSSProperties;
}

export function PackPanel({ theme: t, spot = { x: 0.5, y: 0.5 }, spotRadius = 220, className, style }: PackPanelProps) {
  const [box, size] = useSize<HTMLDivElement>();
  const canvas = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const el = canvas.current;
    const { w, h } = size;
    if (!el || w <= 0 || h <= 0) return;
    const ctx = prepare(el, w, h);
    if (!ctx) return;
    ctx.fillStyle = linear(ctx, 0, 0, 0, h, even([t.panelTop, t.panelBottom]));
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = radial(ctx, w * spot.x, h * spot.y, spotRadius, even([alpha(t.glow, 0.1 + 0.1 * t.glowStrength), alpha(t.glow, 0.04), alpha(t.glow, 0)]));
    ctx.fillRect(0, 0, w, h);
    ctx.lineWidth = 0.5;
    ctx.strokeStyle = css(alpha(t.foil, 0.05));
    ctx.stroke(guillocheWaves({ x: 0, y: 0, w, h }, 22, 2));
  }, [t, spot.x, spot.y, spotRadius, size]);
  return (
    <div ref={box} className={cx('art-panel', className)} style={style} aria-hidden="true">
      <canvas ref={canvas} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }} />
    </div>
  );
}
