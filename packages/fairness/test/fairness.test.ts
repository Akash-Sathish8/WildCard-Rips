import { createHash, createHmac, randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { drawAsync, hmacHex, oddsVersionOf, oddsVersionText, sha256Hex, verifyPull, type PoolEntry } from '../src/index';

const SEED = 'ab'.repeat(32);

describe('WebCrypto verifier', () => {
  it('matches the vectors the iOS verifier is pinned to (RipTests.FairnessTests)', async () => {
    expect(await sha256Hex(SEED)).toBe('271a413bd339c5709fdceaec41f14f11e9fbfb5042d72d331c65f32b284cd09a');
    expect(await hmacHex(SEED, 'client', 0)).toBe('40095a59419ed3c90ade123e7c09244b5336babc594608cc31e0d3541c88ed35');
    const pool = Array.from({ length: 10 }, (_, i) => ({ itemId: `item-${i}`, weight: i + 1 }));
    const d = await drawAsync({ serverSeed: SEED, clientSeed: 'client', nonce: 0, pool });
    expect(d).toMatchObject({ totalWeight: 55n, roll: 22n, selectedIndex: 6, selectedItemId: 'item-6' });
  });

  it('odds version: sha256 of itemId:weight lines in canonical order (pinned for iOS)', async () => {
    const entries = [
      { itemId: 'b', weight: 2 },
      { itemId: 'a', weight: 1 },
    ];
    expect(oddsVersionText(entries)).toBe('a:1\nb:2\n');
    expect(await oddsVersionOf(entries)).toBe('6408fdc5c36df5df57957e7b230e4b48c55b06ce849303e855d52f1356f2980e');
    expect(await oddsVersionOf([...entries].reverse())).toBe(await oddsVersionOf(entries));
    expect(await oddsVersionOf([{ itemId: 'a', weight: 1 }, { itemId: 'b', weight: 3 }])).not.toBe(await oddsVersionOf(entries));
  });

  it('agrees with node:crypto on random seeds, nonces and pools', async () => {
    for (let i = 0; i < 200; i++) {
      const serverSeed = randomBytes(32).toString('hex');
      const clientSeed = randomBytes(9).toString('base64url');
      const nonce = i * 7919;
      const mac = createHmac('sha256', Buffer.from(serverSeed, 'utf8')).update(`${clientSeed}:${nonce}`, 'utf8').digest('hex');
      expect(await hmacHex(serverSeed, clientSeed, nonce)).toBe(mac);
      expect(await sha256Hex(serverSeed)).toBe(createHash('sha256').update(serverSeed, 'utf8').digest('hex'));
    }
  });

  it('verifies a genuine pull and catches each kind of tampering', async () => {
    const pool: PoolEntry[] = [
      { itemId: 'c', weight: 5 },
      { itemId: 'a', weight: 1_000_000 },
      { itemId: 'b', weight: 250 },
    ];
    const d = await drawAsync({ serverSeed: SEED, clientSeed: 'lucky', nonce: 3, pool });
    const proof = {
      serverSeedHash: await sha256Hex(SEED),
      clientSeed: 'lucky',
      nonce: 3,
      hmacHex: d.hmacHex,
      roll: d.roll.toString(),
      totalWeight: d.totalWeight.toString(),
      poolSnapshot: pool,
      selectedItemId: d.selectedItemId,
    };
    expect((await verifyPull(proof, SEED)).valid).toBe(true);
    expect((await verifyPull(proof, 'cd'.repeat(32))).commitmentMatches).toBe(false);
    expect((await verifyPull({ ...proof, nonce: 4 }, SEED)).hmacMatches).toBe(false);
    expect((await verifyPull({ ...proof, roll: '1' }, SEED)).rollMatches).toBe(false);
    const other = d.selectedItemId === 'a' ? 'b' : 'a';
    expect((await verifyPull({ ...proof, selectedItemId: other }, SEED)).winnerMatches).toBe(false);
    expect((await verifyPull({ ...proof, poolSnapshot: [] }, SEED)).status).toBe('failed');
    expect((await verifyPull(proof, SEED)).status).toBe('verified');
  });

  // FAIR-1: pull lists leave the pool out, and a missing pool used to come back as three failed checks.
  it('reports a missing pool as incomplete, never as a failed check', async () => {
    const pool: PoolEntry[] = [
      { itemId: 'a', weight: 3 },
      { itemId: 'b', weight: 7 },
    ];
    const d = await drawAsync({ serverSeed: SEED, clientSeed: 'lucky', nonce: 0, pool });
    const proof = {
      serverSeedHash: await sha256Hex(SEED),
      clientSeed: 'lucky',
      nonce: 0,
      hmacHex: d.hmacHex,
      roll: d.roll.toString(),
      totalWeight: d.totalWeight.toString(),
      selectedItemId: d.selectedItemId,
    };
    for (const poolSnapshot of [undefined, null]) {
      const r = await verifyPull({ ...proof, poolSnapshot }, SEED);
      expect(r).toEqual({
        status: 'incomplete',
        commitmentMatches: true,
        hmacMatches: null,
        rollMatches: null,
        winnerMatches: null,
        // No provenance on this proof: it is labelled draw-only, and the two newer claims are not applicable.
        scope: 'draw',
        awardMatches: null,
        oddsShownMatch: null,
        valid: false,
        recomputed: null,
      });
    }
    // The commitment can still be checked without the pool, and a wrong one is a real failure.
    const wrongSeed = await verifyPull({ ...proof, serverSeedHash: '0'.repeat(64) }, SEED);
    expect(wrongSeed).toMatchObject({ status: 'failed', commitmentMatches: false, hmacMatches: null });
  });
});
