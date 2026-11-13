import { describe, expect, it } from 'vitest';
import { spring, timing } from '../src/features/vault/curves';
import { buildTimeline, type VaultInputs } from '../src/features/vault/script';

const base: VaultInputs = { rank: 0, pullAt: null, reduced: false, quick: false, pace: 1, skipAt: null, failAt: null, exit: null };
const beatsOf = (tl: ReturnType<typeof buildTimeline>, kind: string) => tl.beats.filter((b) => b.beat.kind === kind).map((b) => Math.round(b.at * 1000) / 1000);

describe('vault timeline (VaultOpening.swift play())', () => {
  it('lands the mines, blows the door and reveals on the iOS beats', () => {
    const tl = buildTimeline({ ...base, rank: 4 });
    expect(beatsOf(tl, 'mine')).toEqual([0.79, 1.41, 1.97]);
    expect(beatsOf(tl, 'hold')).toEqual([4.935]);
    expect(beatsOf(tl, 'blast')).toEqual([5.375]);
    expect(beatsOf(tl, 'tier')).toEqual([6.841, 7.221, 7.681, 8.241]);
    expect(beatsOf(tl, 'reveal')).toEqual([9.061]);
    expect(tl.finishedAt).toBeCloseTo(9.601 + 0.85 + 0.8, 6);
  });

  it('a common reveals without climbing', () => {
    const tl = buildTimeline(base);
    expect(beatsOf(tl, 'tier')).toEqual([]);
    expect(beatsOf(tl, 'reveal')).toEqual([7.341]);
  });

  it('holds the countdown at its fastest until the pull lands', () => {
    const tl = buildTimeline({ ...base, pullAt: 5.2 });
    // Countdown ends at 4.935; blinks every 0.125 s until a check finds the pull in.
    expect(beatsOf(tl, 'hold')).toEqual([5.31]);
    const waiting = buildTimeline({ ...base, rank: null, horizon: 8 });
    expect(beatsOf(waiting, 'blast')).toEqual([]);
    expect(waiting.finishedAt).toBeNull();
  });

  it('stands down on a failed purchase and never blows', () => {
    const tl = buildTimeline({ ...base, rank: null, failAt: 3, horizon: 10 });
    expect(beatsOf(tl, 'blast')).toEqual([]);
    expect(tl.tracks.mines.value(5)).toBeCloseTo(0, 3);
    expect(tl.tracks.arc0.value(5)).toBeCloseTo(0, 3);
  });

  it('skips straight to the open vault', () => {
    const tl = buildTimeline({ ...base, rank: 2, skipAt: 2 });
    expect(tl.finishedAt).toBe(2);
    expect(tl.tracks.revealed.value(4)).toBeCloseTo(1, 3);
    expect(beatsOf(tl, 'blast')).toEqual([]);
  });

  it('samples any moment the same way (seekable)', () => {
    const a = buildTimeline({ ...base, rank: 3 });
    const b = buildTimeline({ ...base, rank: 3 });
    for (const t of [0.7, 3.3, 5.4, 7.9, 10]) expect(a.tracks.push.value(t)).toBe(b.tracks.push.value(t));
  });
});

describe('curves', () => {
  it('cubic Béziers and springs end where they should', () => {
    expect(timing(0.23, 1, 0.32, 1, 0.6).at(0.6)).toBe(1);
    expect(timing(0.42, 0, 0.58, 1, 1).at(0.5)).toBeCloseTo(0.5, 3);
    expect(spring(0.4, 1).at(2)).toBe(1);
    expect(spring(0.85, 0.66).at(0.85)).toBeGreaterThan(1);
  });
});
