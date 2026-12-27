import { describe, expect, it } from 'vitest';
import { PASSTHROUGH } from '../deploy/src/passthrough';

describe('worker settings passed to the API container', () => {
  it('passes the ops identity along with the ops secret', () => {
    // Without OPS_ACTOR_EMAIL the API can only ever act as its default admin, whatever is configured.
    expect(PASSTHROUGH).toContain('OPS_SECRET');
    expect(PASSTHROUGH).toContain('OPS_ACTOR_EMAIL');
  });

  it('lists each setting once', () => {
    expect(new Set(PASSTHROUGH).size).toBe(PASSTHROUGH.length);
  });
});
