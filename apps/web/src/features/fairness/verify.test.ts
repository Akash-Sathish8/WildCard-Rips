import { drawAsync, oddsVersionOf, sha256Hex } from '@rip/fairness';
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

/** A pull made after provenance was recorded: `copy-1` is the new unit awarded, a copy of the drawn unit. */
async function provenProof(): Promise<FairnessProof> {
  const p = await revealedProof();
  const product = { categoryId: 'fragrances', productKey: 'sku-1', title: 'Bottle', hash: await sha256Hex('product') };
  const oddsVersion = await oddsVersionOf(POOL);
  const offerVersion = await sha256Hex('offer');
  return {
    ...p,
    awardedItemId: 'copy-1',
    scope: 'award-and-odds',
    provenance: {
      v: 1,
      source: { entryId: 'entry-1', itemId: p.selectedItemId, product },
      award: { itemId: 'copy-1', product },
      display: { revisionId: 'rev-1', revision: 3, oddsVersion, offerVersion, acceptedOddsVersion: oddsVersion, acceptedOfferVersion: offerVersion, revisionOddsVersion: oddsVersion },
    },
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

  // Finding 10: a proof used to stop at the draw. Pulls that recorded provenance get two more claims.
  it('labels a proof with no provenance as draw-only and still verifies it', async () => {
    const r = await verifyProof(await revealedProof());
    expect(r).toMatchObject({ status: 'verified', valid: true, scope: 'draw', awardMatches: null, oddsShownMatch: null });
    // An API that sends the new fields as null is the same legacy proof.
    const sent = await verifyProof({ ...(await revealedProof()), awardedItemId: 'copy-1', scope: 'draw', provenance: null });
    expect(sent).toEqual(r);
  });

  it('proves the awarded item and the odds shown on a pull with provenance', async () => {
    const r = await verifyProof(await provenProof());
    expect(r).toMatchObject({
      status: 'verified', valid: true, scope: 'award-and-odds',
      commitmentMatches: true, hmacMatches: true, rollMatches: true, winnerMatches: true, awardMatches: true, oddsShownMatch: true,
    });
  });

  it('a wrong award fails only the award claim', async () => {
    const p = await provenProof();
    const prov = p.provenance!;
    const draw = { commitmentMatches: true, hmacMatches: true, rollMatches: true, winnerMatches: true };
    const cases: FairnessProof[] = [
      { ...p, awardedItemId: 'copy-other' },
      { ...p, awardedItemId: undefined },
      { ...p, provenance: { ...prov, award: { ...prov.award, product: { ...prov.award.product, hash: 'f'.repeat(64) } } } },
      { ...p, provenance: { ...prov, source: { ...prov.source, itemId: p.selectedItemId === 'item-a' ? 'item-b' : 'item-a' } } },
    ];
    for (const c of cases) expect(await verifyProof(c)).toMatchObject({ ...draw, status: 'failed', valid: false, awardMatches: false, oddsShownMatch: true });
  });

  it('a wrong odds revision or display version fails only the odds claim', async () => {
    const p = await provenProof();
    const prov = p.provenance!;
    const d = prov.display;
    const draw = { commitmentMatches: true, hmacMatches: true, rollMatches: true, winnerMatches: true };
    for (const display of [
      { ...d, revisionOddsVersion: '0'.repeat(64) },
      { ...d, revisionOddsVersion: null },
      { ...d, oddsVersion: '0'.repeat(64) },
      { ...d, acceptedOddsVersion: '0'.repeat(64) },
      { ...d, acceptedOfferVersion: '0'.repeat(64) },
    ]) {
      expect(await verifyProof({ ...p, provenance: { ...prov, display } })).toMatchObject({ ...draw, status: 'failed', valid: false, awardMatches: true, oddsShownMatch: false });
    }
    // A purchase that sent no versions records null: the claim then rests on the stored revision.
    expect(await verifyProof({ ...p, provenance: { ...prov, display: { ...d, acceptedOddsVersion: null, acceptedOfferVersion: null } } })).toMatchObject({ status: 'verified', oddsShownMatch: true });
  });

  it('without the pool, the new claims are "not checked" too, never failed', async () => {
    const r = await verifyProof({ ...(await provenProof()), poolSnapshot: undefined });
    expect(r).toMatchObject({ status: 'incomplete', scope: 'award-and-odds', awardMatches: null, oddsShownMatch: null, valid: false });
  });
});
