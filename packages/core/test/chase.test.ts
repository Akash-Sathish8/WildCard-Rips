import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { bandFor, catalogProblems, categoryManifest, chaseChance, chaseOddsProblems, checkEvBand, oddsRevisionContent, solveLevel, solveVolatility, VOLATILITIES, withinSolveTolerance, type CategoryCatalog, type EvBand, type PoolRow } from '../src/index';

const c = (d: number) => BigInt(Math.round(d * 100));
// A synthetic $10 pool: everyday prizes from $2 to $70, and three consoles.
const EVERYDAY = [2, 3, 4.5, 6, 7, 8, 9, 10, 11, 12.5, 15, 18, 20, 25, 30, 40, 50, 70].map(c);
const CONSOLES = [c(449.99), c(499.99), c(549.99)];
const VALUES = [...EVERYDAY, ...CONSOLES];
const CHASE = VALUES.map((_, i) => i >= EVERYDAY.length);
const BAND: EvBand = { priceCents: 1000n, targetEvBps: 8730, evBandLowBps: 8230, evBandHighBps: 9230 };
const ONE_IN = { steady: 1000, classic: 500, wild: 250 } as const;

describe('fixed chase odds', () => {
  for (const level of VOLATILITIES) {
    it(`${level}: chance of any chase item is exactly 1 in ${ONE_IN[level]}, payout on target`, () => {
      const r = solveLevel(VALUES, CHASE, BAND, level, level === 'wild' ? 'standard' : 'centered', ONE_IN[level]);
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      const { num, den } = chaseChance(r.weights, CHASE);
      expect(den).toBe(num * BigInt(ONE_IN[level]));
      // Split equally between consoles.
      expect(new Set(r.weights.filter((_, i) => CHASE[i])).size).toBe(1);
      expect(r.weights.every((w) => Number.isSafeInteger(w) && w > 0)).toBe(true);
      const target = bandFor(BAND, level).targetEvBps;
      const check = checkEvBand(bandFor(BAND, level), r.weights.map((weight, i) => ({ itemId: String(i), weight, fmvCents: VALUES[i]! })));
      expect(check.ok).toBe(true);
      if (check.ok) expect(Math.abs(check.ratioBps - target)).toBeLessThanOrEqual(10);
    });
  }

  it('is deterministic', () => {
    expect(solveLevel(VALUES, CHASE, BAND, 'classic', 'centered', 500)).toEqual(solveLevel(VALUES, CHASE, BAND, 'classic', 'centered', 500));
  });

  it('without chase odds it is exactly the ordinary solver', () => {
    for (const level of VOLATILITIES) expect(solveLevel(VALUES, CHASE, BAND, level, 'centered', null)).toEqual(solveVolatility(VALUES, BAND, level, 'centered'));
  });

  it('keeps the published odds exact when a console is repriced or removed', () => {
    const repriced = VALUES.map((v, i) => (i === VALUES.length - 1 ? c(599.99) : v));
    const removed = VALUES.slice(0, -1);
    for (const [vals, flags] of [[repriced, CHASE], [removed, CHASE.slice(0, -1)]] as const) {
      const r = solveLevel(vals, flags, BAND, 'classic', 'centered', 500);
      expect(r.ok).toBe(true);
      if (r.ok) {
        const { num, den } = chaseChance(r.weights, flags);
        expect(den).toBe(num * 500n);
      }
    }
  });

  it('refuses when no chase item is left', () => {
    const r = solveLevel(EVERYDAY, EVERYDAY.map(() => false), BAND, 'classic', 'centered', 500);
    expect(r).toMatchObject({ ok: false, reason: 'chase_unavailable' });
  });

  it('refuses when the chase alone would eat the payout', () => {
    const r = solveLevel(VALUES, CHASE, BAND, 'classic', 'centered', 50);
    expect(r).toMatchObject({ ok: false, reason: 'infeasible' });
  });

  it('a chase worth less than the price: the everyday items may average over it, the whole offer never pays 100%', () => {
    const band = { priceCents: 10_000n, targetEvBps: 9400, evBandLowBps: 8900, evBandHighBps: 9900 };
    for (const shape of ['standard', 'centered'] as const) {
      const r = solveLevel([3_100n, 10_000n, 10_200n], [true, false, false], band, 'classic', shape, 10);
      expect(r.ok, shape).toBe(true);
      if (!r.ok) continue;
      const { num, den } = chaseChance(r.weights, [true, false, false]);
      expect(den).toBe(num * 10n);
      expect(Math.abs(r.check.ratioBps - 9400)).toBeLessThanOrEqual(10);
    }
    // Everyday items that can't reach what is left, and a target that would pay 100%: still refused.
    expect(solveLevel([3_100n, 9_000n, 10_000n], [true, false, false], band, 'classic', 'standard', 10)).toMatchObject({ ok: false, reason: 'infeasible' });
    expect(solveLevel([3_100n, 10_000n, 12_000n], [true, false, false], { ...band, targetEvBps: 10_000, evBandHighBps: 10_500 }, 'classic', 'standard', 10)).toMatchObject({ ok: false, reason: 'infeasible' });
  });

  it('rounds exactly for awkward odds and pool sizes', () => {
    for (const n of [2, 3, 7, 499, 501, 997, 1009, 4999]) {
      const r = solveLevel(VALUES, CHASE, { ...BAND, priceCents: 7500n }, 'classic', 'centered', n);
      if (!r.ok) continue;
      const { num, den } = chaseChance(r.weights, CHASE);
      expect(den).toBe(num * BigInt(n));
    }
  });

  it('validates published odds', () => {
    expect(chaseOddsProblems({ steady: 1000, classic: 500, wild: 250 })).toEqual([]);
    expect(chaseOddsProblems({ steady: 1, classic: 500.5, wild: null })).toHaveLength(2);
  });
});

describe('two chase groups', () => {
  const NEW = [c(499.99), c(499.99), c(649.99)];
  const RETRO = [c(59.99), c(69.99), c(79.99), c(89.99), c(99.99), c(119.99), c(129.99), c(149.99)];
  const POOL = [...EVERYDAY, ...NEW, ...RETRO];
  const GROUPS = POOL.map((_, i) => (i < EVERYDAY.length ? null : i < EVERYDAY.length + NEW.length ? ('new' as const) : ('retro' as const)));
  const PACKS = [
    { price: 1500n, ev: 8800, fresh: { steady: 1000, classic: 500, wild: 250 }, retro: { steady: 400, classic: 200, wild: 100 } },
    { price: 2500n, ev: 8670, fresh: { steady: 1000, classic: 500, wild: 250 }, retro: { steady: 200, classic: 100, wild: 50 } },
  ];
  for (const p of PACKS) {
    for (const level of VOLATILITIES) {
      it(`$${Number(p.price) / 100} ${level}: each group is exactly its own 1 in N, split equally, payout on target`, () => {
        const band: EvBand = { priceCents: p.price, targetEvBps: p.ev, evBandLowBps: p.ev - 500, evBandHighBps: p.ev + 500 };
        const r = solveLevel(POOL, GROUPS, band, level, level === 'wild' ? 'standard' : 'centered', { new: p.fresh[level], retro: p.retro[level] });
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        for (const [group, oneIn] of [['new', p.fresh[level]], ['retro', p.retro[level]]] as const) {
          const { num, den } = chaseChance(r.weights, GROUPS, group);
          expect(den).toBe(num * BigInt(oneIn));
          expect(new Set(r.weights.filter((_, i) => GROUPS[i] === group)).size).toBe(1);
        }
        expect(r.weights.every((w) => Number.isSafeInteger(w) && w > 0)).toBe(true);
        expect(Math.abs(r.check!.ratioBps - bandFor(band, level).targetEvBps)).toBeLessThanOrEqual(10);
      });
    }
  }

  it('refuses when either published group has no item', () => {
    const band: EvBand = { priceCents: 1500n, targetEvBps: 8800, evBandLowBps: 8300, evBandHighBps: 9300 };
    const noRetro = GROUPS.map((g) => (g === 'retro' ? null : g));
    const noNew = GROUPS.map((g) => (g === 'new' ? null : g));
    for (const groups of [noRetro, noNew]) expect(solveLevel(POOL, groups, band, 'classic', 'centered', { new: 500, retro: 200 })).toMatchObject({ ok: false, reason: 'chase_unavailable' });
  });

  it('a group on its own solves exactly like the one-group solver, whichever it is', () => {
    const marks = CHASE.map((x) => (x ? ('retro' as const) : null));
    for (const level of VOLATILITIES) {
      const one = solveLevel(VALUES, CHASE, BAND, level, 'centered', ONE_IN[level]);
      expect(solveLevel(VALUES, marks, BAND, level, 'centered', { retro: ONE_IN[level] })).toEqual(one);
      expect(solveLevel(VALUES, marks.map((m) => (m ? ('new' as const) : null)), BAND, level, 'centered', { new: ONE_IN[level] })).toEqual(one);
    }
  });
});

describe('one-group and no-chase packs are exactly as before two groups', () => {
  // Pinned from 68bc3dda (one group only), before the second group existed.
  it('the same weights for every pool, price, target, chance and level', () => {
    const h = createHash('sha256');
    for (const consoles of [[449.99], [449.99, 499.99, 549.99], [99.99, 129.99, 149.99, 199.99, 249.99, 299.99, 349.99]].map((a) => a.map(c)))
      for (const price of [1000n, 1500n, 2500n, 7500n])
        for (const ev of [8670, 8730, 8800, 9020])
          for (const oneIn of [50, 100, 200, 250, 400, 500, 997, 1000, 4999])
            for (const level of VOLATILITIES) {
              const values = [...EVERYDAY.map((v) => (v * price) / 1000n), ...consoles];
              const chase = values.map((_, i) => i >= EVERYDAY.length);
              const r = solveLevel(values, chase, { priceCents: price, targetEvBps: ev, evBandLowBps: ev - 500, evBandHighBps: ev + 500 }, level, level === 'wild' ? 'standard' : 'centered', oneIn);
              h.update(`${consoles.length}/${price}/${ev}/${oneIn}/${level}:${r.ok ? r.weights.join(',') : r.reason}\n`);
            }
    expect(h.digest('hex')).toBe('cad93a98cada75ae9e69b986841ece51060e8c1ad2da17317387251775c12693');
  });

  const row = (i: number, chaseGroup: 'new' | 'retro' | null): PoolRow => ({ entryId: `e${i}`, itemId: `i${i}`, weight: 10 + i, weightSteady: 20 + i, weightWild: i === 2 ? null : 30 + i, chaseGroup, title: `T${i}`, categoryId: 'widgets', itemStatus: 'in_pool' as PoolRow['itemStatus'], fmvCents: BigInt(100 * i + 1), fmvSource: 'feed', costBasisCents: 1n, attributes: { sku: `s${i}` }, photos: [], photoCredit: null });
  const pack = { status: 'active' as const, priceCents: 1000n, targetEvBps: 8730, evBandLowBps: 8230, evBandHighBps: 9230, classicShape: 'centered' as const, wildOffered: true, chaseRetroOneInSteady: null, chaseRetroOneInClassic: null, chaseRetroOneInWild: null };

  it('the same odds revision hash (and so odds versions) for a pack with no chase and one with one group', () => {
    expect(oddsRevisionContent({ ...pack, chaseOneInSteady: null, chaseOneInClassic: null, chaseOneInWild: null }, [0, 1, 2, 3].map((i) => row(i, null))).contentHash).toBe('b01d007ea395a67c2f5ddb57d5e722d4d2113b42b19811f68c4d4402b27713a6');
    expect(oddsRevisionContent({ ...pack, chaseOneInSteady: 1000, chaseOneInClassic: 500, chaseOneInWild: 250 }, [0, 1, 2, 3].map((i) => row(i, i >= 2 ? 'new' : null))).contentHash).toBe('74774ef41c4992a3ca0a4a7d34f91cd53ceb47bae54b5ed8d21ccb947eaf710d');
  });

  it('a pack without Wild records that; one with Wild records nothing new', () => {
    const terms = { ...pack, chaseOneInSteady: null, chaseOneInClassic: null, chaseOneInWild: null };
    expect(oddsRevisionContent({ ...terms, wildOffered: false }, [row(1, null)]).terms).toMatchObject({ wildOffered: false });
    expect(oddsRevisionContent(terms, [row(1, null)]).terms).not.toHaveProperty('wildOffered');
  });

  it('a second group is part of what the revision records', () => {
    const two = oddsRevisionContent({ ...pack, chaseOneInSteady: 1000, chaseOneInClassic: 500, chaseOneInWild: 250, chaseRetroOneInSteady: 400, chaseRetroOneInClassic: 200, chaseRetroOneInWild: 100 }, [0, 1, 2, 3].map((i) => row(i, i === 2 ? 'new' : i === 3 ? 'retro' : null)));
    expect(two.terms).toMatchObject({ chaseOneIn: { steady: 1000, classic: 500, wild: 250 }, chaseOneInRetro: { steady: 400, classic: 200, wild: 100 } });
    expect(two.entries.map((e) => [e.chase ?? false, e.chaseGroup ?? null])).toEqual([[false, null], [false, null], [true, null], [true, 'retro']]);
  });
});

describe('the solve tolerance is measured exactly', () => {
  it('no solved level pays more than 10 bps off its target, to the last fraction', () => {
    // Small pools at many targets land all over the tolerance; flooring the payout to whole bps first
    // would let one 10.9 bps over the target through.
    let solved = 0;
    for (let target = 7000; target <= 9400; target += 1) {
      const values = [c(5), c(9), c(14), c(500)];
      const flags = [false, false, false, true];
      const band = { priceCents: 1000n, targetEvBps: target, evBandLowBps: target - 500, evBandHighBps: target + 500 };
      const r = solveLevel(values, flags, band, 'classic', 'standard', 2_000);
      if (!r.ok) continue;
      solved++;
      const total = r.weights.reduce((n, w) => n + BigInt(w), 0n);
      const paid = r.weights.reduce((n, w, i) => n + BigInt(w) * values[i]!, 0n);
      const off = paid * 10_000n - BigInt(target) * 1000n * total;
      expect(off <= 10n * 1000n * total && off >= -10n * 1000n * total, `target ${target}`).toBe(true);
    }
    expect(solved).toBeGreaterThan(100);
    expect(withinSolveTolerance(1000n, 9000, [{ weight: 1, fmvCents: 901n }])).toBe(true);
    // 90.1099...%: 10.99 bps over, 9010 floored.
    expect(withinSolveTolerance(100_000n, 9000, [{ weight: 1, fmvCents: 90_109n }])).toBe(false);
    expect(withinSolveTolerance(100_000n, 9000, [{ weight: 1, fmvCents: 89_899n }])).toBe(false);
  });
});

describe('a catalog\u2019s chase settings', () => {
  const manifest = categoryManifest({ id: 'widgets', displayName: 'Widgets', manifest: undefined, rippable: true });
  const catalog = (spec: object, chase: unknown[] = [undefined, 'new']): CategoryCatalog => ({
    categoryId: 'widgets',
    packs: [{ slug: 'w', name: 'W', tier: 'core', shelf: '', priceCents: 1000n, pool: 'p', description: '', ...spec }],
    pools: { p: chase.map((g, i) => ({ key: `k${i}`, title: `T${i}`, valueCents: 500n, units: 1, ...(g === undefined ? {} : { chase: g as 'new' }), unitAttributes: () => ({}) })) },
  });
  const odds = (n: number | null) => ({ steady: n, classic: n, wild: n });
  const problems = (spec: object, chase?: unknown[]) => catalogProblems(catalog(spec, chase), manifest);

  it('passes good ones', () => {
    expect(problems({})).toEqual([]);
    expect(problems({ chaseOneIn: { new: odds(500) } })).toEqual([]);
    expect(problems({ offerWild: false, chaseOneIn: { new: { steady: 1000, classic: 500, wild: 250 } } })).toEqual([]);
  });
  it('looks for an everyday product level by level', () => {
    const on = (level: string) => ({ steady: null, classic: null, wild: null, [level]: 500 });
    // Each level has one group fixed, and the other's products as everyday ones.
    expect(problems({ chaseOneIn: { new: on('classic'), retro: on('steady') } }, ['new', 'retro'])).toEqual([]);
    expect(problems({ chaseOneIn: { new: on('classic'), retro: on('classic') } }, ['new', 'retro'])).toEqual([expect.stringContaining('everyday')]);
    // Wild isn't on sale, so what it would publish doesn't matter.
    expect(problems({ offerWild: false, chaseOneIn: { new: odds(500), retro: on('wild') } }, ['new', 'retro'])).toEqual([]);
  });
  it('refuses odds out of range or not whole', () => {
    for (const n of [1_000_001, 1, 0, -5, 2.5, NaN]) expect(problems({ chaseOneIn: { new: odds(n) } }).length, String(n)).toBeGreaterThan(0);
    expect(problems({ chaseOneIn: { new: { classic: 500 } } }).length).toBeGreaterThan(0);
  });
  it('refuses a published group with no product, no everyday product, or an unknown group', () => {
    expect(problems({ chaseOneIn: { new: odds(500), retro: odds(200) } })).toEqual([expect.stringContaining('retro')]);
    expect(problems({ chaseOneIn: { new: odds(500) } }, ['new', 'new'])).toEqual([expect.stringContaining('everyday')]);
    expect(problems({ chaseOneIn: { gold: odds(500) } }).join()).toContain('gold');
    expect(problems({}, [undefined, 'gold']).join()).toContain('gold');
  });
});
