import { describe, expect, it } from 'vitest';
import { cuesFor } from '../src/features/vault/audio/cues';
import { FINISHES } from '../src/features/vault/metrics';
import { buildTimeline, type VaultInputs } from '../src/features/vault/script';

const base: VaultInputs = { rank: 0, pullAt: null, reduced: false, quick: false, pace: 1, skipAt: null, failAt: null, exit: null };

describe('the score (cuesFor)', () => {
  it('lands every cue on its beat, and every key is unique', () => {
    const tl = buildTimeline({ ...base, rank: 4, secondVault: true });
    const cues = cuesFor(tl, FINISHES.steel, 4);
    expect(new Set(cues.map((c) => c.key)).size).toBe(cues.length);
    const blast = tl.beats.find((b) => b.beat.kind === 'blast')!.at;
    expect(cues.find((c) => c.sound === 'blast')!.at).toBe(blast);
    expect(cues.find((c) => c.sound === 'whoosh')!.at).toBeCloseTo(blast + 0.02, 6);
    expect(cues.filter((c) => c.sound === 'inner-bolt')).toHaveLength(4);
    expect(cues.some((c) => c.sound === 'legend-pad')).toBe(true);
  });

  it('clanks in the vault’s own metal', () => {
    for (const f of Object.values(FINISHES)) {
      const cues = cuesFor(buildTimeline(base), f, 0);
      expect(cues.filter((c) => c.sound.startsWith('clank-')).map((c) => c.sound)).toEqual(Array(3).fill(`clank-${f.id}`));
    }
  });

  it('pans the mines by their knobs: top centre, then right, then left', () => {
    const pans = cuesFor(buildTimeline(base), FINISHES.steel, 0).filter((c) => c.sound.startsWith('clank-')).map((c) => c.pan);
    expect(pans[0]).toBeCloseTo(0, 6);
    expect(pans[1]!).toBeGreaterThan(0.4);
    expect(pans[2]!).toBeLessThan(-0.4);
  });

  it('ends the riser at the held breath, and the room after the hold', () => {
    const tl = buildTimeline({ ...base, rank: 2 });
    const cues = cuesFor(tl, FINISHES.gold, 2);
    const hold = tl.beats.find((b) => b.beat.kind === 'hold')!.at;
    expect(cues.find((c) => c.sound === 'riser')!.stopAt).toBe(hold);
    expect(cues.find((c) => c.sound === 'room')!.stopAt).toBeCloseTo(tl.finishedAt! + 1.5, 6);
  });

  it('stops every loop at a hush (skip or failed purchase)', () => {
    const tl = buildTimeline({ ...base, rank: null, failAt: 3, horizon: 10 });
    const cues = cuesFor(tl, FINISHES.steel, 0);
    for (const c of cues.filter((x) => x.loop)) expect(c.stopAt).toBeLessThanOrEqual(3);
    expect(cues.some((c) => c.sound === 'blast')).toBe(false);
  });

  it('keeps the cues before a rebuild identical, so the scheduler keeps what is already playing', () => {
    const before = cuesFor(buildTimeline({ ...base, rank: 3 }), FINISHES.steel, 3);
    const tl = buildTimeline({ ...base, rank: 3 });
    const exitAt = tl.finishedAt! + 0.5;
    const after = cuesFor(buildTimeline({ ...base, rank: 3, exit: { kind: 'toVault', at: exitAt } }), FINISHES.steel, 3);
    const keys = (cs: typeof before) => cs.filter((c) => c.at < exitAt).map((c) => c.key);
    expect(keys(after)).toEqual(keys(before));
  });
});

describe('the scheduler (planSchedule)', async () => {
  const { planSchedule } = await import('../src/features/vault/audio/engine');
  const tl = buildTimeline({ ...base, rank: 3 });
  const cues = cuesFor(tl, FINISHES.steel, 3);
  const asMap = (cs: typeof cues) => new Map(cs.map((c) => [c.key, c]));

  it('schedules everything ahead on a first call', () => {
    const plan = planSchedule(new Map(), cues, 0);
    expect(plan.add).toHaveLength(cues.length);
  });

  it('keeps what is scheduled when nothing changed', () => {
    const plan = planSchedule(asMap(cues), cues, 4);
    expect(plan.add).toEqual([]);
    expect(plan.cancel).toEqual([]);
    expect(plan.keep).toHaveLength(cues.length);
  });

  it('a skip cancels what has not started, moves loop stops, and never replays the past', () => {
    // Mid-countdown (the blast is at 2.745).
    const skipAt = 1.8;
    const skipped = cuesFor(buildTimeline({ ...base, rank: 3, skipAt }), FINISHES.steel, 3);
    const plan = planSchedule(asMap(cues), skipped, skipAt);
    // The blast never happens now.
    expect(plan.cancel.some((k) => k.startsWith('blast@'))).toBe(true);
    // The room loop is still wanted, with an earlier stop.
    expect(plan.restop.some((k) => k.startsWith('room@'))).toBe(true);
    for (const c of plan.add) expect(c.at).toBeGreaterThanOrEqual(skipAt - 0.02);
  });
});
