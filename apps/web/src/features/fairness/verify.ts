/**
 * The in-browser check of a pull: apps/ios/Rip/Core/FairnessVerifier.swift, through @rip/fairness
 * (the same code the server draws with), plus how proof values are wrapped for display.
 */
import { sha256Hex, verifyPull, type PullReport } from '@rip/fairness';
import type { FairnessProof } from '../../api/types';

/** Long values break into fixed 32-character lines, never hyphenated mid-hex. */
export function proofLines(value: string): string[] {
  if (value.length <= 32) return [value];
  const out: string[] = [];
  for (let i = 0; i < value.length; i += 32) out.push(value.slice(i, i + 32));
  return out;
}

/** The four checks for a pull whose seed is revealed; null while the seed is still active. */
export async function verifyProof(proof: FairnessProof): Promise<PullReport | null> {
  const seed = proof.serverSeed;
  if (!seed) return null;
  if (!proof.poolSnapshot) {
    const commitmentMatches = (await sha256Hex(seed)) === proof.serverSeedHash;
    return { commitmentMatches, hmacMatches: false, rollMatches: false, winnerMatches: false, valid: false, recomputed: null };
  }
  return verifyPull({ ...proof, poolSnapshot: proof.poolSnapshot }, seed);
}
