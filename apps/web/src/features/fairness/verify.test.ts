import { drawAsync, sha256Hex } from '@rip/fairness';
import { describe, expect, it } from 'vitest';
import type { FairnessProof } from '../../api/types';
import { proofLines, verifyProof } from './verify';

const SEED = 'a'.repeat(64);
const POOL = [
  { itemId: 'item-b', weight: 30 },
  { itemId: 'item-a', weight: 70 },
];

async function revealedProof(): Promise<FairnessProof> {
  const d = await drawAsync({ serverSeed: SEED, clientSeed: 'player_1', nonce: 4, pool: POOL });
  return {
    serverSeedHash: await sha256Hex(SEED),
    clientSeed: 'player_1',
    nonce: 4,
    hmacHex: d.hmacHex,
    roll: d.roll.toString(),
    totalWeight: d.totalWeight.toString(),
    selectedIndex: d.selectedIndex,
    serverSeed: SEED,
    poolSize: POOL.length,
    poolSnapshot: POOL,
    selectedItemId: d.selectedItemId,
  };
}

describe('proofLines', () => {
  it('keeps short values on one line and wraps long ones every 32 characters', () => {
    expect(proofLines('6')).toEqual(['6']);
    expect(proofLines('x'.repeat(32))).toEqual(['x'.repeat(32)]);
    const hash = '0123456789abcdef'.repeat(4);
    expect(proofLines(hash)).toEqual([hash.slice(0, 32), hash.slice(32)]);
    expect(proofLines('y'.repeat(70))).toEqual(['y'.repeat(32), 'y'.repeat(32), 'y'.repeat(6)]);
  });
});

describe('verifyProof', () => {
  it('is null while the seed is still active', async () => {
    expect(await verifyProof({ ...(await revealedProof()), serverSeed: null })).toBeNull();
  });

  it('passes every check for an honest pull', async () => {
    const r = await verifyProof(await revealedProof());
    expect(r).toMatchObject({ status: 'verified', commitmentMatches: true, hmacMatches: true, rollMatches: true, winnerMatches: true, valid: true });
  });

  it('flags a commitment that does not match the revealed seed', async () => {
    const r = await verifyProof({ ...(await revealedProof()), serverSeedHash: '0'.repeat(64) });
    expect(r?.commitmentMatches).toBe(false);
    expect(r?.valid).toBe(false);
  });

  it('flags a pull whose recorded winner is not what the roll picks', async () => {
    const p = await revealedProof();
    const r = await verifyProof({ ...p, selectedItemId: p.selectedItemId === 'item-a' ? 'item-b' : 'item-a' });
    expect(r).toMatchObject({ status: 'failed', commitmentMatches: true, hmacMatches: true, rollMatches: true, winnerMatches: false, valid: false });
  });

  // FAIR-1 / WEB-COLL-1: Collection pulls come without the pool; that used to show as three failed checks.
  it('says "not loaded", never failed, without the pool snapshot', async () => {
    const r = await verifyProof({ ...(await revealedProof()), poolSnapshot: undefined });
    expect(r).toMatchObject({ status: 'incomplete', commitmentMatches: true, hmacMatches: null, rollMatches: null, winnerMatches: null, valid: false });
  });
});
