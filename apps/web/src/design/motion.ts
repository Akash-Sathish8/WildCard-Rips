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

/** How long a curve runs, as a CSS time. */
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
