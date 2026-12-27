import { describe, expect, it } from 'vitest';
import { rootFor } from '../src/design/textSize';

describe('the iPhone’s text size', () => {
  it('changes nothing at the default, or smaller', () => {
    expect(rootFor(17)).toBeNull();
    expect(rootFor(14)).toBeNull();
    expect(rootFor(NaN)).toBeNull();
  });
  it('follows a larger one, up to what the layouts are made for', () => {
    expect(rootFor(19)).toBeCloseTo(17.88, 2);
    expect(rootFor(53)).toBe(20);
  });
});
