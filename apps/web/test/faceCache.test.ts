import { afterEach, describe, expect, it } from 'vitest';
import { cachedFace, cachesFace, clearFaces, FACE_BUDGET_PX, FACE_MAX_W, facePixels, storeFace } from '../src/art/faceCache';

const face = (w: number, h: number) => ({ width: w, height: h });

describe('pack face cache', () => {
  afterEach(clearFaces);

  it('keeps the Vault and phone-shelf boxes, not bigger ones', () => {
    expect(cachesFace(132)).toBe(true);
    expect(cachesFace(168)).toBe(true);
    expect(cachesFace(154.44)).toBe(true);
    expect(cachesFace(FACE_MAX_W + 1)).toBe(false);
    expect(cachesFace(0)).toBe(false);
  });

  it('gives back what was kept under the same key, and nothing under another', () => {
    const a = face(396, 495);
    storeFace('1|Deuce|a.webp|1|1|132|165|3', a);
    expect(cachedFace('1|Deuce|a.webp|1|1|132|165|3')).toBe(a);
    expect(cachedFace('1|Deuce|b.webp|1|1|132|165|3')).toBeNull();
    expect(cachedFace('1|Deuce|a.webp|1|1|168|210|3')).toBeNull();
  });

  it('stays within its pixel budget, dropping the least recently used first', () => {
    const size = 396 * 495;
    const fits = Math.floor(FACE_BUDGET_PX / size);
    for (let i = 0; i < fits; i++) storeFace(`k${i}`, face(396, 495));
    expect(cachedFace('k0')).not.toBeNull(); // used: now the newest
    storeFace('extra', face(396, 495));
    expect(facePixels()).toBeLessThanOrEqual(FACE_BUDGET_PX);
    expect(cachedFace('k0')).not.toBeNull();
    expect(cachedFace('k1')).toBeNull();
    expect(cachedFace('extra')).not.toBeNull();
  });

  it('replacing a key does not count it twice', () => {
    storeFace('k', face(100, 100));
    storeFace('k', face(100, 100));
    expect(facePixels()).toBe(10_000);
  });
});
