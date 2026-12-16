import { describe, expect, it } from 'vitest';
import { shareNote } from '../src/features/collection/shareNote';

describe('what Share says when there is no share sheet', () => {
  it('says only what happened: an app browser that copied nothing never reads "Card saved. Link copied."', () => {
    expect(shareNote(true, true)).toBe('Card saved. Link copied.');
    expect(shareNote(false, true)).toBe('Link copied.');
    expect(shareNote(true, false)).toBe('Card saved.');
    expect(shareNote(false, false)).toMatch(/^Can’t share from here/);
  });
});
