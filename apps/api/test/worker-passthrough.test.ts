import { describe, expect, it } from 'vitest';
import { instanceType, PASSTHROUGH } from '../deploy/src/passthrough';

describe('worker settings passed to the API container', () => {
  it('passes the ops identity along with the ops secret', () => {
    // Without OPS_ACTOR_EMAIL the API can only ever act as its default admin, whatever is configured.
    expect(PASSTHROUGH).toContain('OPS_SECRET');
    expect(PASSTHROUGH).toContain('OPS_ACTOR_EMAIL');
  });

  it('uses the configured size and defaults only when absent', () => {
    expect(instanceType('standard-3')).toBe('standard-3');
    expect(instanceType(undefined)).toBe('standard-1');
    // @ts-expect-error An invalid override can reach the Worker at runtime.
    expect(() => instanceType('standard-5')).toThrow('Invalid INSTANCE_TYPE "standard-5"');
  });

  it('lists each setting once', () => {
    expect(new Set(PASSTHROUGH).size).toBe(PASSTHROUGH.length);
  });
});
