import { describe, expect, it } from 'vitest';
import { clipName, clipType, shareLink } from '../src/features/collection/shareClip';
import { CLIP_SECONDS, shareFrame } from '../src/features/collection/shareScene';

describe('Share a pull', () => {
  it('lights exactly the bolts the pull earned, never one more on the way', () => {
    for (const rank of [0, 1, 2, 3, 4]) {
      expect(shareFrame(CLIP_SECONDS, rank).bolts.map(Math.round)).toEqual([1, 2, 3, 4].map((n) => (n <= rank ? 1 : 0)));
      for (let t = 0; t < CLIP_SECONDS; t += 0.05) expect(shareFrame(t, rank).bolts.slice(rank).every((b) => b === 0)).toBe(true);
    }
  });

  it('names it only once it is lit, and holds the whole picture for a second or more at the end', () => {
    for (const rank of [0, 4]) {
      for (let t = 0; t < CLIP_SECONDS; t += 0.05) {
        const f = shareFrame(t, rank);
        if (f.words > 0) expect(f.lit).toBeGreaterThan(0.5);
      }
      expect(shareFrame(CLIP_SECONDS - 1, rank)).toMatchObject({ lit: 1, words: 1 });
    }
  });

  it('links to the pack it came from, or the shelf', () => {
    expect(shareLink('niche-reserve')).toBe('https://ripwildcard.com/packs/niche-reserve');
    expect(shareLink(undefined)).toBe('https://ripwildcard.com/packs');
  });

  it('records MP4 where it can, WebM where that is all there is', () => {
    expect(clipType(() => true)).toMatch(/^video\/mp4/);
    expect(clipType((t) => t.includes('webm'))).toMatch(/^video\/webm/);
    expect(clipType(() => false)).toBeNull();
    expect(clipName('video/mp4;codecs=avc1.42E01F')).toBe('wildcard-pull.mp4');
    expect(clipName('video/webm')).toBe('wildcard-pull.webm');
  });
});
