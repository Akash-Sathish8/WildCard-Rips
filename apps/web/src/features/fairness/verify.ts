/**
 * The in-browser check of a pull: apps/ios/Rip/Core/FairnessVerifier.swift, through @rip/fairness
 * (the same code the server draws with), plus how proof values are wrapped for display.
 */
import { verifyPull, type PullReport } from '@rip/fairness';
import type { FairnessProof } from '../../api/types';

/** Long values break into fixed 32-character lines, never hyphenated mid-hex. */
export function proofLines(value: string): string[] {
  if (value.length <= 32) return [value];
  const out: string[] = [];
  for (let i = 0; i < value.length; i += 32) out.push(value.slice(i, i + 32));
  return out;
}

/**
 * The checks for a pull whose seed is revealed; null while the seed is still active. Without the
 * pool (pull lists leave it out) the report is `incomplete`, never failed: fetch the single pull
 * (`api.pull(id)`) and check that.
 */
export async function verifyProof(proof: FairnessProof): Promise<PullReport | null> {
  const seed = proof.serverSeed;
  if (!seed) return null;
  return verifyPull(proof, seed);
}
