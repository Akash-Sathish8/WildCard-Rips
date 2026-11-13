/**
 * Port of Guilloche.swift: security-print rosettes (the fine-line engraving on banknotes and
 * certificates) and bond-certificate wave bands. Pure geometry, as Path2D for canvas.
 */
import type { Rect } from './paths';

export interface RosetteOptions {
  loops?: number;
  layers?: number;
  inner?: number;
  amplitude?: number;
}

/** GuillocheRosette: `layers` closed wavy rings between `inner` and the edge of the rect. */
export function guillocheRosette(rect: Rect, { loops = 9, layers = 7, inner = 0.34, amplitude = 0.18 }: RosetteOptions = {}): Path2D {
  const path = new Path2D();
  const cx = rect.x + rect.w / 2;
  const cy = rect.y + rect.h / 2;
  const radius = Math.min(rect.w, rect.h) / 2;
  const steps = 540;
  for (let layer = 0; layer < layers; layer++) {
    const phase = (layer / layers) * ((Math.PI * 2) / loops);
    const base = radius * (inner + ((1 - inner - amplitude) * layer) / Math.max(layers - 1, 1));
    for (let i = 0; i <= steps; i++) {
      const t = (i / steps) * Math.PI * 2;
      const r = base + radius * amplitude * (0.5 + 0.5 * Math.sin(loops * t + phase));
      const x = cx + r * Math.cos(t);
      const y = cy + r * Math.sin(t);
      if (i === 0) path.moveTo(x, y);
      else path.lineTo(x, y);
    }
    path.closePath();
  }
  return path;
}

/** GuillocheWaves: horizontal wave bands across the rect. */
export function guillocheWaves(rect: Rect, lines = 26, waves = 3): Path2D {
  const path = new Path2D();
  const steps = 160;
  for (let l = 0; l < lines; l++) {
    const y0 = rect.y + (rect.h * (l + 0.5)) / lines;
    const amp = (rect.h / lines) * 1.6;
    const phase = l * 0.55;
    for (let i = 0; i <= steps; i++) {
      const x = rect.x + (rect.w * i) / steps;
      const t = (i / steps) * Math.PI * 2 * waves;
      const y = y0 + amp * Math.sin(t + phase) * Math.sin(t * 0.5 + phase * 0.3);
      if (i === 0) path.moveTo(x, y);
      else path.lineTo(x, y);
    }
  }
  return path;
}
