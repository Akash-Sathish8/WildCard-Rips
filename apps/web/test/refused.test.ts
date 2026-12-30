import { describe, expect, it, vi } from 'vitest';

// The client reads the page's address when it loads (dev parity overrides): tests have no page.
vi.hoisted(() => {
  (globalThis as { location?: unknown }).location ??= new URL('https://ripwildcard.com/');
});

import { ApiError } from '../src/api/client';
import { refusedInApp } from '../src/features/auth/refused';

const refused = (details: Record<string, unknown>) => new ApiError(429, 'RATE_LIMITED', 'Try again in 4 minutes, or try Apple or Google.', details);

describe('a refused sign-in inside a social app', () => {
  it('points to the browser, where Apple and Google open, and says when to try again', () => {
    const say = (retryAfterSeconds: number) => refusedInApp(refused({ retryAfterSeconds, instead: 'social' }), true);
    expect(say(200)).toBe('Too many sign-ins. Try again in 4 minutes, or open this page in your browser to try Apple or Google.');
    expect(say(41)).toContain('Try again in a minute,');
    expect(say(5 * 3600)).toContain('Try again in 5 hours,');
    const code = (retryAfterSeconds: number, newCode: string) => refusedInApp(refused({ retryAfterSeconds, instead: 'social', newCode }), true);
    expect(code(900, 'needed')).toContain('Try again in 15 minutes with a new code,');
    expect(code(200, 'maybe')).toContain('Try again in 4 minutes (you may need a new code),');
  });

  it("keeps the API's words in a real browser, and for anything else", () => {
    expect(refusedInApp(refused({ retryAfterSeconds: 200, instead: 'social' }), false)).toBeNull();
    expect(refusedInApp(refused({}), true)).toBeNull();
    expect(refusedInApp(new ApiError(401, 'UNAUTHENTICATED', 'x', { instead: 'social' }), true)).toBeNull();
    expect(refusedInApp(new Error('x'), true)).toBeNull();
  });
});
