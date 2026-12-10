import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { FADE, springTokens } from '../src/design/motion';

const tokens = readFileSync(fileURLToPath(new URL('../src/design/tokens.css', import.meta.url)), 'utf8');

describe('spring tokens', () => {
  it('tokens.css holds the springs the vault animates with (regenerate with springTokens())', () => {
    for (const [name, value] of Object.entries(springTokens())) {
      const m = new RegExp(`${name}:\\s*([^;]+);`).exec(tokens);
      expect(m?.[1]?.trim(), name).toBe(value);
    }
  });
  it('the JS fade (sheets, their dim) is --ease-fade over --dur-fade', () => {
    expect(tokens).toContain(`--ease-fade: ${FADE.easing};`);
    expect(tokens).toContain(`--dur-fade: ${FADE.duration}ms;`);
  });
});
