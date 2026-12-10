/**
 * Motion.swift's springs as CSS easing tokens, made from the same curves the vault animates with
 * (features/vault/curves.ts). A sheet sliding up in CSS and the vault stepping back above it in
 * JS then move as one. tokens.css holds the output of `springTokens()`; test/motion.test.ts
 * fails if the two drift apart.
 */
import { Motion, type Curve } from '../features/vault/curves';

/** Samples per curve: fine enough that straight segments stay within a pixel or so of the spring. */
const STOPS = 60;

/** A curve as CSS `linear()`: evenly spaced samples over its whole duration. */
export function cssLinear(curve: Curve, stops = STOPS): string {
  const values: string[] = [];
  for (let i = 0; i <= stops; i++) {
    const v = i === stops ? 1 : curve.at((curve.duration * i) / stops);
    values.push(String(Math.round(v * 10_000) / 10_000));
  }
  return `linear(${values.join(', ')})`;
}

/** --ease-fade over --dur-fade, for fades run from JS (WAAPI). test/motion.test.ts keeps it equal to tokens.css. */
export const FADE = { duration: 200, easing: 'cubic-bezier(0, 0, 0.58, 1)' } as const;
/** --ease-press: the strong ease-out for anything entering or answering a press. */
export const EASE_OUT = 'cubic-bezier(0.23, 1, 0.32, 1)';
/** --ease-drawer: iOS's drawer curve, for a sheet or panel leaving (fast off the mark, no stall). */
export const EASE_DRAWER = 'cubic-bezier(0.32, 0.72, 0, 1)';
/** --dur-exit: a sheet or action sheet leaving on a tap (a flick carries its own speed instead). */
export const EXIT = { duration: 380, easing: EASE_DRAWER } as const;
/** --dur-modal: a centred dialog arriving on a wide screen (scale 0.96 + fade). */
export const MODAL = { duration: 300, easing: EASE_OUT } as const;

/** How long a curve runs, as a CSS time. */
/** WAAPI timing that plays `curve` (a spring sampled into `linear()`). */
export const curveTiming = (c: Curve): KeyframeAnimationOptions => ({ duration: c.duration * 1000, easing: cssLinear(c) });

export const cssDuration = (curve: Curve) => `${Math.round(curve.duration * 1000)}ms`;

/** The spring tokens, by custom property name. */
export function springTokens(): Record<string, string> {
  const standard = Motion.standard();
  const snappy = Motion.snappy();
  const sheet = Motion.sheet();
  return {
    '--spring-standard': cssLinear(standard),
    '--dur-standard': cssDuration(standard),
    '--spring-snappy': cssLinear(snappy),
    '--dur-spring-snappy': cssDuration(snappy),
    '--spring-sheet': cssLinear(sheet),
    '--dur-sheet': cssDuration(sheet),
  };
}
