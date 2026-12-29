/** A screen whose code is already here is drawn at once, never behind a loading state (app/recovery.ts). */
import { createElement, Suspense } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { lazyRetry } from '../src/app/recovery';

const draw = (screen: Parameters<typeof createElement>[0]) => renderToString(createElement(Suspense, { fallback: 'loading' }, createElement(screen)));

describe('a lazy screen', () => {
  it('waits for its code the first time, and is simply there once it was preloaded', async () => {
    let asked = 0;
    const screen = lazyRetry(async () => ({ default: (asked++, () => 'the screen') }));
    expect(draw(screen)).toContain('loading');
    await screen.preload();
    expect(draw(screen)).toContain('the screen');
    expect(draw(screen)).not.toContain('loading');
    expect(asked).toBeGreaterThan(0);
  });
});
