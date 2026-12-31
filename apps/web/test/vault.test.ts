import { describe, expect, it } from 'vitest';
import { rarityGlow } from '../src/features/vault/metrics';
import { spring, timing } from '../src/features/vault/curves';
import { buildTimeline, type VaultInputs } from '../src/features/vault/script';

const base: VaultInputs = { rank: 0, pullAt: null, reduced: false, quick: false, pace: 1, skipAt: null, failAt: null, exit: null };
const beatsOf = (tl: ReturnType<typeof buildTimeline>, kind: string) => tl.beats.filter((b) => b.beat.kind === kind).map((b) => Math.round(b.at * 1000) / 1000);

describe('vault timeline', () => {
  // 12/13 (luxury, Akash): the same beats, quicker. 12/31 (Akash): 1.76 s more, for the light to run through
  // every colour first. About 6 s to a common's name, about 8 s to a legendary's.
  it('lands the charges, blows the door and reveals on the beats', () => {
    const tl = buildTimeline({ ...base, rank: 4 });
    expect(beatsOf(tl, 'mine')).toEqual([0.44, 0.77, 1.08]);
    expect(beatsOf(tl, 'hold')).toEqual([2.465]);
    expect(beatsOf(tl, 'blast')).toEqual([2.745]);
    expect(beatsOf(tl, 'tier')).toEqual([5.381, 5.561, 5.761, 5.981]);
    expect(beatsOf(tl, 'reveal')).toEqual([6.321]);
    expect(tl.finishedAt).toBeCloseTo(6.741 + 0.6 + 0.48, 6);
  });

  it('names a common in about 6 s and a legendary (second vault and all) in about 8 s', () => {
    expect(buildTimeline(base).labelAt!).toBeLessThan(6.3);
    expect(buildTimeline({ ...base, rank: 4, secondVault: true }).labelAt!).toBeLessThan(8.4);
  });

  it('Reduce Motion: a short opening, no countdown, a single blast (chaos-09)', () => {
    const tl = buildTimeline({ ...base, reduced: true });
    expect(beatsOf(tl, 'tick')).toHaveLength(1);
    expect(beatsOf(tl, 'blast')).toHaveLength(1);
    expect(beatsOf(tl, 'reveal')[0]!).toBeLessThan(2.2);
    expect(beatsOf(tl, 'mine')).toEqual([]);
    // The full opening is untouched.
    expect(buildTimeline({ ...base, rank: 4 }).finishedAt).toBeCloseTo(6.741 + 0.6 + 0.48, 6);
  });

  it('a common reveals without climbing', () => {
    const tl = buildTimeline(base);
    expect(beatsOf(tl, 'tier')).toEqual([]);
    expect(beatsOf(tl, 'reveal')).toEqual([5.601]);
  });

  it('the light runs through every colour, the same for every pull, and settles on its own', () => {
    const light = (tl: ReturnType<typeof buildTimeline>, t: number) => (['tintR', 'tintG', 'tintB'] as const).map((k) => tl.tracks[k].value(t));
    const near = (a: number[], b: number[]) => a.forEach((x, i) => expect(x).toBeCloseTo(b[i]!, 2));
    const all = [0, 1, 2, 3, 4].map((rank) => buildTimeline({ ...base, rank }));
    for (const [rank, tl] of all.entries()) {
      [1, 2, 3, 4, 3, 2, 1, 0].forEach((r, i) => near(light(tl, 3.621 + 0.22 * (i + 1)), rarityGlow(r)));
      for (let t = 0; t < 5.38; t += 0.05) expect(light(tl, t)).toEqual(light(all[0]!, t));
      near(light(tl, 9), rarityGlow(rank));
    }
    // Skipped, or with Reduce Motion: straight to its own.
    near(light(buildTimeline({ ...base, rank: 3, skipAt: 2 }), 4), rarityGlow(3));
    near(light(buildTimeline({ ...base, rank: 3, reduced: true }), 4), rarityGlow(3));
  });

  it('holds the countdown at its fastest until the pull lands', () => {
    const tl = buildTimeline({ ...base, pullAt: 5.2 });
    // Countdown ends at 2.465; blinks every 0.1 s until a check finds the pull in.
    expect(beatsOf(tl, 'hold')).toEqual([5.265]);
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

describe('vault v4: finishes, the second vault and the tell', () => {
  const blastTracks = ['screenFlash', 'doorFlight', 'hinges', 'ring', 'mines', 'push', 'scorch'] as const;
  const sample = (tl: ReturnType<typeof buildTimeline>, from: number, to: number) =>
    blastTracks.map((k) => Array.from({ length: 40 }, (_, i) => tl.tracks[k].value(from + ((to - from) * i) / 39)));

  it('leaves the explosion exactly as it was, at every rank, with every option', () => {
    for (const rank of [0, 1, 2, 3, 4]) {
      const plain = buildTimeline({ ...base, rank });
      const full = buildTimeline({ ...base, rank, secondVault: true, tell: true });
      expect(beatsOf(full, 'blast')).toEqual(beatsOf(plain, 'blast'));
      const at = beatsOf(plain, 'blast')[0]!;
      // From the hold to well after the door has flown: identical.
      expect(sample(full, at - 0.5, at + 1.2)).toEqual(sample(plain, at - 0.5, at + 1.2));
    }
  });

  it('opens the second vault for legendary only, after the climb and before the reveal', () => {
    for (const rank of [0, 1, 2, 3]) {
      const tl = buildTimeline({ ...base, rank, secondVault: true });
      expect(beatsOf(tl, 'inner')).toEqual([]);
      expect(beatsOf(tl, 'reveal')).toEqual(beatsOf(buildTimeline({ ...base, rank }), 'reveal'));
    }
    const tl = buildTimeline({ ...base, rank: 4, secondVault: true });
    const inner = tl.beats.filter((b) => b.beat.kind === 'inner');
    expect(inner.map((b) => (b.beat as { step: string }).step)).toEqual(['appear', 'unlock', 'bolt', 'bolt', 'bolt', 'bolt', 'open']);
    const lastTier = Math.max(...beatsOf(tl, 'tier'));
    const reveal = beatsOf(tl, 'reveal')[0]!;
    expect(inner[0]!.at).toBeGreaterThan(lastTier);
    expect(inner[inner.length - 1]!.at).toBeLessThan(reveal);
    // Gone once the bottle is out.
    expect(tl.tracks.inner.value(reveal + 1)).toBeCloseTo(0, 3);
  });

  it('keeps the second vault off unless asked', () => {
    expect(beatsOf(buildTimeline({ ...base, rank: 4 }), 'inner')).toEqual([]);
  });

  it('never tells below epic, and never without the flag', () => {
    for (const rank of [0, 1, 2]) {
      const tl = buildTimeline({ ...base, rank, tell: true });
      expect(Math.max(...Array.from({ length: 200 }, (_, i) => tl.tracks.tell.value(i * 0.06)))).toBe(0);
    }
    const off = buildTimeline({ ...base, rank: 4 });
    expect(Math.max(...Array.from({ length: 200 }, (_, i) => off.tracks.tell.value(i * 0.06)))).toBe(0);
    const on = buildTimeline({ ...base, rank: 3, tell: true });
    const blast = beatsOf(on, 'blast')[0]!;
    expect(on.tracks.tell.value(blast)).toBeGreaterThan(0.9);
  });

  it('skipping from inside the second vault lands on the bottle with no door in the way', () => {
    const full = buildTimeline({ ...base, rank: 4, secondVault: true });
    const appear = full.beats.find((b) => b.beat.kind === 'inner')!.at;
    const tl = buildTimeline({ ...base, rank: 4, secondVault: true, skipAt: appear + 0.8 });
    expect(tl.tracks.inner.value(appear + 2)).toBeCloseTo(0, 3);
    expect(tl.tracks.revealed.value(appear + 2)).toBeCloseTo(1, 3);
  });
});
