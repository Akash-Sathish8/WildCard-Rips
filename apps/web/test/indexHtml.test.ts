import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

describe('index.html', () => {
  it('preconnects to the API both ways: /me carries the cookie, the shared catalog does not', () => {
    // A crossorigin preconnect serves only requests sent without credentials; /me (which the
    // first screen waits on) is sent with them, and would open a connection of its own.
    expect(html).toMatch(/<link rel="preconnect" href="https:\/\/api\.ripwildcard\.com" \/>/);
    expect(html).toMatch(/<link rel="preconnect" href="https:\/\/api\.ripwildcard\.com" crossorigin \/>/);
  });
});
