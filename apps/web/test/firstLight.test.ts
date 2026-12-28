import { describe, expect, it } from 'vitest';
import { cuesFor } from '../src/features/vault/audio/cues';
import { FINISHES } from '../src/features/vault/metrics';
import { buildTimeline, type HandInputs, type VaultInputs, type VaultTimeline } from '../src/features/vault/script';
import { FOUND_AT, searchPath, Torch } from '../src/features/vault/torch';

const base: VaultInputs = { rank: 0, pullAt: null, reduced: false, quick: false, pace: 1, skipAt: null, failAt: null, exit: null };
const none: HandInputs = { pressAt: null, releaseAt: null, foundAt: null };
const beat = (tl: VaultTimeline, kind: string) => tl.beats.filter((b) => b.beat.kind === kind).map((b) => b.at);
const played = (over: Partial<VaultInputs> = {}, hands: Partial<HandInputs> = {}) =>
  buildTimeline({ ...base, ...over, hands: { pressAt: 1, releaseAt: 4, foundAt: 7, ...hands } });

describe('First Light: the opening by hand', () => {
  it('waits, shut and dark, for a hand', () => {
    const tl = buildTimeline({ ...base, hands: none });
    expect(beat(tl, 'mine')).toEqual([]);
    expect(tl.finishedAt).toBeNull();
    expect(tl.tracks.dark.value(3)).toBeGreaterThan(0.8);
    expect(tl.tracks.doorOpacity.value(3)).toBe(1);
  });

  it('sets the first charge as the finger lands, and holds for as long as it is held', () => {
    const tl = played({}, { releaseAt: null });
    expect(beat(tl, 'mine')[0]).toBeCloseTo(1.17, 6);
    expect(tl.armedAt!).toBeLessThan(2.7);
    expect(beat(tl, 'blast')).toEqual([]);
    // It is still counting under the finger long after.
    expect(beat(tl, 'tick').some((t) => t > 10)).toBe(true);
  });

  it('blows one breath after they let go; a tap still sets all three charges first', () => {
    const [at] = beat(played(), 'blast');
    expect(at! - 4).toBeGreaterThan(0.27);
    expect(at! - 4).toBeLessThan(0.4);
    const tap = played({}, { releaseAt: 1.05 });
    expect(beat(tap, 'mine')).toHaveLength(3);
    expect(beat(tap, 'blast')[0]!).toBeCloseTo(tap.armedAt! + 0.28, 6);
  });

  it('never blows before the purchase is in, however early they let go', () => {
    expect(beat(played({ rank: null, horizon: 12 }), 'blast')).toEqual([]);
    expect(beat(played({ pullAt: 6 }), 'blast')[0]!).toBeGreaterThanOrEqual(6.28);
  });

  it('still opens when the purchase lands past the last horizon (the tab was hidden)', () => {
    const tl = played({ pullAt: 45, horizon: 30 }, { releaseAt: 1.05, foundAt: null });
    expect(beat(tl, 'blast')[0]!).toBeGreaterThanOrEqual(45);
    expect(tl.lookAt).not.toBeNull();
    const old = buildTimeline({ ...base, pullAt: 45, horizon: 30 });
    expect(old.finishedAt!).toBeGreaterThan(45);
  });

  it('detonates exactly as the vault that opens itself', () => {
    const names = ['screenFlash', 'doorFlight', 'hinges', 'ring', 'mines', 'scorch'] as const;
    const shape = (tl: VaultTimeline) => {
      const at = beat(tl, 'blast')[0]!;
      return names.map((n) => Array.from({ length: 60 }, (_, i) => Math.round(tl.tracks[n].value(at + i * 0.02) * 1e6) / 1e6));
    };
    for (const rank of [0, 2, 4]) expect(shape(played({ rank }))).toEqual(shape(buildTimeline({ ...base, rank })));
  });

  it('says nothing about the pull until it has been found', () => {
    const plain = played({ rank: 0 });
    for (const rank of [1, 2, 3, 4]) {
      const tl = played({ rank });
      for (const name of Object.keys(tl.tracks) as (keyof typeof tl.tracks)[])
        for (let t = 0; t < 7; t += 0.05) expect(tl.tracks[name].value(t), `${name} at ${t.toFixed(2)}`).toBe(plain.tracks[name].value(t));
      expect(tl.beats.filter((b) => b.at < 7)).toEqual(plain.beats.filter((b) => b.at < 7));
    }
  });

  it('reveals a common at once; a legendary goes dark, then draws itself in light', () => {
    expect(beat(played(), 'reveal')).toEqual([7]);
    const tl = played({ rank: 4 });
    const [tier4] = beat(tl, 'tier').slice(-1);
    const [dark] = beat(tl, 'dark').slice(-1);
    const [ignite] = beat(tl, 'ignite');
    const [reveal] = beat(tl, 'reveal');
    // It has said legendary before the lights go: a celebration, never a hint or a near miss.
    expect(tier4!).toBeLessThan(dark!);
    expect(dark!).toBeLessThan(ignite!);
    expect(ignite!).toBeLessThan(reveal!);
    expect(tl.tracks.hand.value(ignite! - 0.01)).toBeCloseTo(0, 3);
    expect(reveal! - 7).toBeLessThan(2.1);
    for (const rank of [0, 1, 2, 3]) expect(beat(played({ rank }), 'ignite')).toEqual([]);
  });

  it('a skip from anywhere lands on the lit pull', () => {
    for (const skipAt of [0.5, 2, 4.5, 6, 8]) {
      const tl = played({ rank: 4, skipAt }, { pressAt: skipAt > 1 ? 1 : null });
      expect(tl.finishedAt).toBe(skipAt);
      const end = skipAt + 1.5;
      expect(tl.tracks.dark.value(end)).toBeCloseTo(0, 3);
      expect(tl.tracks.revealed.value(end)).toBeCloseTo(1, 3);
      expect(tl.tracks.doorOpacity.value(end)).toBeCloseTo(0, 3);
    }
  });

  it('a refused purchase takes the charges off and leaves the door shut', () => {
    const tl = played({ rank: null, failAt: 3 });
    expect(beat(tl, 'blast')).toEqual([]);
    expect(tl.tracks.mines.value(5)).toBeCloseTo(0, 3);
    expect(tl.tracks.press.value(5)).toBeCloseTo(0, 3);
  });

  it('lights a pair of bolts for every tier above common, and stops at the pull\'s own', () => {
    for (const rank of [0, 1, 2, 3, 4]) {
      const tl = played({ rank });
      expect(tl.beats.flatMap(({ beat: b }) => (b.kind === 'bolts' ? [b.pair] : []))).toEqual([1, 2, 3, 4].slice(0, rank));
      const lit = (['bolt1', 'bolt2', 'bolt3', 'bolt4'] as const).map((n) => Math.round(tl.tracks[n].value(20)));
      expect(lit).toEqual([1, 2, 3, 4].map((n) => (n <= rank ? 1 : 0)));
      // Never a pair more on the way, not even for a frame: nothing it might have been.
      for (let t = 0; t < 12; t += 0.02) for (const n of [1, 2, 3, 4].filter((x) => x > rank)) expect(tl.tracks[`bolt${n}` as 'bolt1'].value(t)).toBe(0);
      expect(tl.tracks.bolts.value(20)).toBeCloseTo(1, 3);
    }
  });

  it('gives every rarity a shape of its own: an epic beats twice, only a legendary goes dark', () => {
    for (const rank of [0, 1, 2, 3, 4]) {
      expect(beat(played({ rank }), 'heartbeat')).toHaveLength(rank === 3 ? 2 : 0);
      expect(beat(played({ rank }), 'ignite')).toHaveLength(rank === 4 ? 1 : 0);
    }
    const heard = [0, 1, 2, 3, 4].map((rank) => cuesFor(played({ rank }), FINISHES.gold, rank).filter((c) => c.at >= 7).map((c) => c.sound).sort().join());
    expect(new Set(heard).size).toBe(5);
  });

  it('skipped, or with Reduce Motion, the bolts still say how rare it is', () => {
    const lit = (tl: VaultTimeline) => (['bolt1', 'bolt2', 'bolt3', 'bolt4'] as const).filter((n) => tl.tracks[n].value(20) > 0.99).length;
    for (const rank of [0, 1, 2, 3, 4]) {
      expect(lit(played({ rank, skipAt: 2 }))).toBe(rank);
      expect(lit(played({ rank, reduced: true }))).toBe(rank);
    }
  });

  it('on a repeat a common is at the buttons in a little over two seconds; the better pulls still take their time', () => {
    const end = (rank: number) => {
      const lookAt = played({ quick: true, rank }, { releaseAt: 1.05, foundAt: null }).lookAt!;
      return played({ quick: true, rank }, { releaseAt: 1.05, foundAt: lookAt + 0.45 }).finishedAt! - 1;
    };
    expect(end(0)).toBeLessThan(2.4);
    expect(end(4)).toBeGreaterThan(end(0) + 2);
    expect(end(3)).toBeGreaterThan(end(2));
  });

  it('Reduce Motion keeps its own short opening', () => {
    const still = buildTimeline({ ...base, reduced: true });
    expect(buildTimeline({ ...base, reduced: true, hands: none }).finishedAt).toBe(still.finishedAt);
  });

  it('every sound has its own key, and none starts in the search', () => {
    const cues = cuesFor(played({ rank: 4 }), FINISHES.gold, 4);
    expect(new Set(cues.map((c) => c.key)).size).toBe(cues.length);
    expect(cues.filter((c) => c.at > 5.3 && c.at < 7)).toEqual([]);
  });
});

describe('the light', () => {
  const item = { x: 100, y: 200, w: 180, h: 260 };

  /** Seconds until the pull is found, or Infinity after ten. */
  const time = (at: (t: number) => { x: number; y: number }) => {
    const l = new Torch();
    for (let t = 0; t < 10; t += 1 / 60) {
      const p = at(t);
      l.place(p.x, p.y);
      l.expose(item, 1 / 60, 60, 3.4);
      if (l.found >= FOUND_AT) return t;
    }
    return Infinity;
  };

  it('finds nothing away from the pull; held still on it gets there, slower than looking around', () => {
    expect(time(() => ({ x: 1000, y: 1000 }))).toBe(Infinity);
    const still = time(() => ({ x: 190, y: 330 }));
    expect(still).toBeLessThan(6);
    expect(still).toBeGreaterThan(1.2 * time((t) => searchPath(item, t)));
  });

  it('left alone, finds it in a couple of seconds, at any frame rate', () => {
    for (const fps of [30, 60, 120]) {
      const l = new Torch();
      let t = 0;
      while (l.found < FOUND_AT && t < 10) {
        const p = searchPath(item, t);
        l.follow(p.x, p.y, 1 / fps, 0.3);
        l.expose(item, 1 / fps, 60, 4.6);
        t += 1 / fps;
      }
      expect(t).toBeGreaterThan(0.8);
      expect(t).toBeLessThan(3.6);
    }
  });

  it('only counts where the pull is', () => {
    const l = new Torch();
    // A pull that fills just the bottom half of its box.
    l.weigh((_, v) => (v > 0.5 ? 1 : 0));
    for (let i = 0; i < 200; i++) {
      l.place(item.x + ((i % 20) / 19) * item.w, item.y + item.h * 0.76);
      l.expose(item, 1 / 30, 80, 6);
    }
    expect(l.found).toBeGreaterThan(FOUND_AT);
  });
});
