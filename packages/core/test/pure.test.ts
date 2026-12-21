import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  DEFAULT_BUYBACK_POLICY,
  applyBps,
  buybackOfferAt,
  canonicalizePool,
  checkEvBand,
  computeHmac,
  draw,
  expectedValue,
  formatUsd,
  generateServerSeed,
  hashServerSeed,
  oddsVersionOf,
  parseUsd,
  ratioBps,
  rarityFor,
  showcase,
  validateBuybackPolicy,
  walletRowTitle,
  verifyPull,
  type PoolSnapshotEntry,
} from '../src/index';

describe('money', () => {
  it('formats and parses USD with integer math', () => {
    expect(formatUsd(123456n)).toBe('$1,234.56');
    expect(formatUsd(-5n)).toBe('-$0.05');
    expect(formatUsd(0n)).toBe('$0.00');
    expect(parseUsd('1,234.5')).toBe(123450n);
    expect(parseUsd('$5')).toBe(500n);
    expect(() => parseUsd('1.234')).toThrow();
    expect(() => parseUsd('abc')).toThrow();
  });

  it('round-trips any amount through format/parse', () => {
    fc.assert(
      fc.property(fc.bigInt({ min: -(10n ** 15n), max: 10n ** 15n }), (c) => {
        expect(parseUsd(formatUsd(c))).toBe(c);
      }),
    );
  });

  it('applyBps rounds toward zero and never exceeds the base for bps <= 10000', () => {
    expect(applyBps(999n, 9000)).toBe(899n);
    fc.assert(
      fc.property(fc.bigInt({ min: 0n, max: 10n ** 12n }), fc.integer({ min: 0, max: 10_000 }), (amount, bps) => {
        const r = applyBps(amount, bps);
        expect(r <= amount).toBe(true);
        expect(r * 10_000n <= amount * BigInt(bps)).toBe(true);
        expect((r + 1n) * 10_000n > amount * BigInt(bps)).toBe(true);
      }),
    );
  });

  it('ratioBps floors', () => {
    expect(ratioBps(2n, 3n)).toBe(6666);
    expect(() => ratioBps(1n, 0n)).toThrow();
  });
});

describe('buyback policy', () => {
  const fmv = 10_000n;
  const t0 = new Date('2026-11-01T00:00:00.000Z');
  const at = (ms: number) => buybackOfferAt(DEFAULT_BUYBACK_POLICY, fmv, t0, new Date(t0.getTime() + ms));

  it('default policy is valid', () => {
    expect(validateBuybackPolicy(DEFAULT_BUYBACK_POLICY)).toEqual([]);
  });

  it('decays at exactly the configured boundaries', () => {
    expect(at(0).bps).toBe(10_000);
    expect(at(119_999).bps).toBe(10_000);
    expect(at(120_000).bps).toBe(9_000);
    expect(at(86_399_999).bps).toBe(9_000);
    expect(at(86_400_000).bps).toBe(8_000);
    expect(at(10 * 365 * 86_400_000).bps).toBe(8_000);
    expect(at(119_999).cents).toBe(10_000n);
    expect(at(120_000).cents).toBe(9_000n);
    expect(at(86_400_000).cents).toBe(8_000n);
  });

  it('reports when the offer next drops', () => {
    expect(at(5_000).nextChangeAt?.toISOString()).toBe('2026-11-01T00:02:00.000Z');
    expect(at(5_000).nextBps).toBe(9_000);
    expect(at(86_400_000).nextChangeAt).toBeNull();
  });

  it('treats clock skew (now before reveal) as time zero', () => {
    expect(buybackOfferAt(DEFAULT_BUYBACK_POLICY, fmv, t0, new Date(t0.getTime() - 5000)).bps).toBe(10_000);
  });

  it('rejects malformed policies', () => {
    expect(validateBuybackPolicy({ steps: [] })).not.toEqual([]);
    expect(validateBuybackPolicy({ steps: [{ untilSeconds: 10, bps: 9000 }] })).not.toEqual([]);
    expect(validateBuybackPolicy({ steps: [{ untilSeconds: 10, bps: 9000 }, { untilSeconds: null, bps: 9500 }] })).not.toEqual([]);
    expect(validateBuybackPolicy({ steps: [{ untilSeconds: 10, bps: 9000 }, { untilSeconds: 5, bps: 8000 }, { untilSeconds: null, bps: 1 }] })).not.toEqual([]);
    expect(validateBuybackPolicy({ steps: [{ untilSeconds: null, bps: 10_001 }] })).not.toEqual([]);
  });
});

describe('expected value', () => {
  const band = { priceCents: 1000n, targetEvBps: 9000, evBandLowBps: 8500, evBandHighBps: 9500 };

  it('computes exact EV and checks the band inclusively', () => {
    const entries = [
      { itemId: 'a', weight: 3, fmvCents: 500n },
      { itemId: 'b', weight: 1, fmvCents: 2100n },
    ];
    // (3*500 + 2100) / 4 = 900 -> 9000 bps
    expect(expectedValue(entries)?.evCents).toBe(900n);
    expect(checkEvBand(band, entries)).toMatchObject({ ok: true, ratioBps: 9000 });
    expect(checkEvBand(band, [{ itemId: 'a', weight: 1, fmvCents: 850n }])).toMatchObject({ ok: true, ratioBps: 8500 });
    expect(checkEvBand(band, [{ itemId: 'a', weight: 1, fmvCents: 849n }])).toMatchObject({ ok: false, reason: 'below_band' });
    expect(checkEvBand(band, [{ itemId: 'a', weight: 1, fmvCents: 951n }])).toMatchObject({ ok: false, reason: 'above_band' });
    expect(checkEvBand(band, [])).toMatchObject({ ok: false, reason: 'empty_pool' });
    expect(checkEvBand(band, [{ itemId: 'a', weight: 1, fmvCents: null }])).toMatchObject({ ok: false, reason: 'unpriced_item' });
  });

  it('assigns rarity from value relative to price', () => {
    expect(rarityFor(499n, 1000n)).toBe('common');
    expect(rarityFor(500n, 1000n)).toBe('uncommon');
    expect(rarityFor(1000n, 1000n)).toBe('rare');
    expect(rarityFor(2000n, 1000n)).toBe('epic');
    expect(rarityFor(5000n, 1000n)).toBe('legendary');
  });
});

describe('provably fair draw', () => {
  it('odds version matches the pinned vector (same as @rip/fairness and iOS)', () => {
    expect(oddsVersionOf([{ itemId: 'b', weight: 2 }, { itemId: 'a', weight: 1 }])).toBe('6408fdc5c36df5df57957e7b230e4b48c55b06ce849303e855d52f1356f2980e');
  });

  const pool: PoolSnapshotEntry[] = [
    { entryId: 'e3', itemId: 'c-item', weight: 1 },
    { entryId: 'e1', itemId: 'a-item', weight: 6 },
    { entryId: 'e2', itemId: 'b-item', weight: 3 },
  ];

  it('commits with sha256 over the hex seed text', () => {
    // Reference vector: sha256("00...00" as UTF-8 text, 64 chars)
    expect(hashServerSeed('0'.repeat(64))).toBe('60e05bd1b195af2f94112fa7197a5c88289058840ce7c6df9693756bc6250f55');
  });

  it('is deterministic and independent of input order', () => {
    const seed = generateServerSeed();
    const a = draw({ serverSeed: seed, clientSeed: 'abc', nonce: 7, pool });
    const b = draw({ serverSeed: seed, clientSeed: 'abc', nonce: 7, pool: [...pool].reverse() });
    expect(a.selected.itemId).toBe(b.selected.itemId);
    expect(a.snapshot.map((e) => e.itemId)).toEqual(['a-item', 'b-item', 'c-item']);
    expect(a.hmacHex).toBe(computeHmac(seed, 'abc', 7));
  });

  it('matches published odds over many draws (chi-square, 3 bins)', () => {
    // A fixed seed: with a random one this fails by chance once in 1,000 runs (p = 0.001), and a
    // chance CI failure blocks a deploy. Each of these seeds' 30,000 draws must still fit the odds.
    for (const seed of ['00'.repeat(32), 'a5'.repeat(32), '3c'.repeat(32)]) expect(chiSquare(seed)).toBeLessThan(13.82);
  });

  function chiSquare(seed: string): number {
    const n = 30_000;
    const counts = new Map<string, number>();
    for (let nonce = 0; nonce < n; nonce++) {
      const r = draw({ serverSeed: seed, clientSeed: 'odds-test', nonce, pool });
      counts.set(r.selected.itemId, (counts.get(r.selected.itemId) ?? 0) + 1);
    }
    const expected = { 'a-item': 0.6, 'b-item': 0.3, 'c-item': 0.1 } as const;
    let chi2 = 0;
    for (const [id, p] of Object.entries(expected)) {
      const e = n * p;
      chi2 += ((counts.get(id) ?? 0) - e) ** 2 / e;
    }
    // df = 2; p = 0.001 critical value is 13.82
    return chi2;
  }

  it('verifies honest pulls and catches tampering', () => {
    const seed = generateServerSeed();
    const r = draw({ serverSeed: seed, clientSeed: 'xyz', nonce: 3, pool });
    const input = { serverSeed: seed, serverSeedHash: hashServerSeed(seed), clientSeed: 'xyz', nonce: 3, poolSnapshot: r.snapshot, selectedItemId: r.selected.itemId };
    expect(verifyPull(input).valid).toBe(true);
    expect(verifyPull({ ...input, serverSeedHash: hashServerSeed(generateServerSeed()) }).valid).toBe(false);
    const other = r.snapshot.find((e) => e.itemId !== r.selected.itemId)!.itemId;
    expect(verifyPull({ ...input, selectedItemId: other }).valid).toBe(false);
  });

  it('canonical order is plain code-unit order', () => {
    expect(canonicalizePool([{ entryId: '1', itemId: 'b', weight: 1 }, { entryId: '2', itemId: 'B', weight: 1 }]).map((e) => e.itemId)).toEqual(['B', 'b']);
  });

  it('never selects outside the pool for any seed/nonce', () => {
    fc.assert(
      fc.property(fc.stringMatching(/^[0-9a-f]{64}$/), fc.nat({ max: 1_000_000 }), (seed, nonce) => {
        const r = draw({ serverSeed: seed, clientSeed: 'c', nonce, pool });
        expect(r.roll >= 0n && r.roll < 10n).toBe(true);
        expect(r.snapshot[r.selectedIndex]!.itemId).toBe(r.selected.itemId);
      }),
      { numRuns: 300 },
    );
  });
});

describe('pack showcase', () => {
  const row = (title: string, fmv: bigint) =>
    ({ entryId: title + fmv, itemId: title + fmv, weight: 1, weightSteady: null, weightWild: null, title, categoryId: 'fragrances',
      itemStatus: 'available', fmvCents: fmv, fmvSource: null, costBasisCents: 0n, attributes: {}, photos: [], photoCredit: null }) as const;

  it('lists each product once, most valuable first', () => {
    const pool = [row('Aventus', 50000n), row('Aventus', 50000n), row('BR540', 40000n), row('Sauvage', 9000n), row('Eros', 8000n)];
    expect(showcase(pool as never).map((r) => r.title)).toEqual(['Aventus', 'BR540', 'Sauvage']);
  });

  it("leads with what only this shelf has, then fills with shared items", () => {
    const pool = [row('Wulong Cha', 9099n), row('Mojave Ghost', 8000n), row('Libre', 7000n), row('Mon Paris', 6000n)];
    const elsewhere = new Set(['Wulong Cha', 'Mojave Ghost']);
    expect(showcase(pool as never, elsewhere).map((r) => r.title)).toEqual(['Libre', 'Mon Paris', 'Wulong Cha']);
  });

  it('leaves out a long shot (worse than 1 in 10,000, all copies counted), showing fewer if it must', () => {
    const pool = [
      { ...row('Wulong Cha', 9100n), weight: 1 },
      { ...row('Profondo', 7100n), weight: 99 },
      { ...row('Profondo', 7100n), weight: 2 },
      { ...row('Eros', 4800n), weight: 500_000 },
      { ...row('Sauvage', 4000n), weight: 500_000 },
    ];
    // Total 1,000,102: Wulong Cha is 1 in a million; Profondo's two copies together are 1 in 9,902.
    expect(showcase(pool as never).map((r) => r.title)).toEqual(['Profondo', 'Eros', 'Sauvage']);
    // Profondo's one copy alone (weight 99) is under 1 in 10,000: only two remain, and two show.
    const lone = [pool[0], pool[1], pool[3], pool[4]];
    expect(showcase(lone as never).map((r) => r.title)).toEqual(['Eros', 'Sauvage']);
    // A pool where no product reaches 1 in 10,000 (over 10,000 equal products) still shows its most valuable.
    const flat = Array.from({ length: 10_001 }, (_, i) => row(`P${i}`, BigInt(10_001 - i)));
    expect(showcase(flat as never).map((r) => r.title)).toEqual(['P0', 'P1', 'P2']);
  });

  it('counts one size at a time: a common small size does not let the rare big one in', () => {
    const pool = [
      { ...row('Terre EDT 200 ml', 17900n), weight: 17 },
      { ...row('Terre EDT 50 ml', 8000n), weight: 400_000 },
      { ...row('Eros EDT 100 ml', 7000n), weight: 300_000 },
      { ...row('Sauvage EDT 60 ml', 6000n), weight: 300_000 },
    ];
    const nameOf = (r: { title: string }) => r.title.split(' ')[0]!;
    expect(showcase(pool as never, new Set(), 3, nameOf as never).map((r) => r.title)).toEqual(['Terre EDT 50 ml', 'Eros EDT 100 ml', 'Sauvage EDT 60 ml']);
  });

  it('lists a fragrance once though the pool has two sizes of it: the most valuable', () => {
    const pool = [row('Profondo EDP 15 ml', 7100n), row('Profondo Parfum 10 ml', 6300n), row('Eros EDT 5 ml', 4800n), row('Sauvage EDT 10 ml', 4000n)];
    const nameOf = (r: { title: string }) => r.title.split(' ')[0]!;
    expect(showcase(pool as never, new Set(), 3, nameOf as never).map((r) => r.title)).toEqual(['Profondo EDP 15 ml', 'Eros EDT 5 ml', 'Sauvage EDT 10 ml']);
    // Also across the split: the dearer size is shared with another shelf, the cheaper isn't.
    expect(showcase(pool as never, new Set(['Profondo EDP 15 ml']), 3, nameOf as never).map((r) => r.title)).toEqual(['Eros EDT 5 ml', 'Sauvage EDT 10 ml', 'Profondo EDP 15 ml']);
  });
});

describe('wallet rows', () => {
  it('name the pack and say Added funds', () => {
    expect(walletRowTitle('pack_purchase', 'Pack purchase', 'Jack')).toBe('Jack pack');
    expect(walletRowTitle('pack_purchase', 'Pack purchase', undefined)).toBe('Pack purchase');
    expect(walletRowTitle('deposit', 'Deposit', undefined)).toBe('Added funds');
    expect(walletRowTitle('buyback', 'Sell-back', undefined)).toBe('Sell-back');
  });
});
