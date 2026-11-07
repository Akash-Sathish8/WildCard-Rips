/**
 * Provably fair draws (commit-reveal).
 *
 *   commitment = sha256_hex(serverSeed)              published before purchase
 *   hmac       = HMAC_SHA256(key = serverSeed, msg = `${clientSeed}:${nonce}`)  (hex)
 *   roll       = BigInt("0x" + hmac) mod totalWeight   in [0, totalWeight)
 *   winner     = first entry, in canonical pool order, whose cumulative weight > roll
 *
 * serverSeed is a 64-char lowercase hex string; it is used as UTF-8 text both
 * when hashing and as the HMAC key. Canonical pool order is ascending itemId
 * (plain code-unit string comparison). Modulo bias is at most
 * totalWeight / 2^256, which is negligible for any realistic pool.
 *
 * This file is dependency-free (node:crypto only) so it can be published
 * verbatim as the reference verifier.
 */
import { createHash, createHmac, randomBytes } from 'node:crypto';

export interface PoolSnapshotEntry {
  entryId: string;
  itemId: string;
  weight: number;
}

export interface DrawResult {
  hmacHex: string;
  roll: bigint;
  totalWeight: bigint;
  selectedIndex: number;
  selected: PoolSnapshotEntry;
  /** The pool exactly as used for the draw, in canonical order. */
  snapshot: PoolSnapshotEntry[];
}

const CLIENT_SEED_RE = /^[A-Za-z0-9_-]{1,64}$/;
const SERVER_SEED_RE = /^[0-9a-f]{64}$/;

export function generateServerSeed(): string {
  return randomBytes(32).toString('hex');
}

export function generateClientSeed(): string {
  return randomBytes(12).toString('base64url');
}

export function isValidClientSeed(seed: string): boolean {
  return CLIENT_SEED_RE.test(seed);
}

export function hashServerSeed(serverSeed: string): string {
  return createHash('sha256').update(serverSeed, 'utf8').digest('hex');
}

export function computeHmac(serverSeed: string, clientSeed: string, nonce: number): string {
  return createHmac('sha256', Buffer.from(serverSeed, 'utf8')).update(`${clientSeed}:${nonce}`, 'utf8').digest('hex');
}

export function canonicalizePool(entries: readonly PoolSnapshotEntry[]): PoolSnapshotEntry[] {
  return [...entries]
    .map((e) => ({ entryId: e.entryId, itemId: e.itemId, weight: e.weight }))
    .sort((a, b) => (a.itemId < b.itemId ? -1 : a.itemId > b.itemId ? 1 : 0));
}

export function totalWeightOf(pool: readonly PoolSnapshotEntry[]): bigint {
  let total = 0n;
  for (const e of pool) {
    if (!Number.isSafeInteger(e.weight) || e.weight <= 0) throw new RangeError(`invalid weight ${e.weight}`);
    total += BigInt(e.weight);
  }
  return total;
}

export function rollFromHmac(hmacHex: string, totalWeight: bigint): bigint {
  if (totalWeight <= 0n) throw new RangeError('pool is empty');
  return BigInt(`0x${hmacHex}`) % totalWeight;
}

/** Index of the entry selected by `roll` when walking cumulative weights. */
export function selectIndex(pool: readonly PoolSnapshotEntry[], roll: bigint): number {
  let cumulative = 0n;
  for (let i = 0; i < pool.length; i++) {
    cumulative += BigInt(pool[i]!.weight);
    if (roll < cumulative) return i;
  }
  throw new RangeError('roll exceeds total weight');
}

export function draw(params: {
  serverSeed: string;
  clientSeed: string;
  nonce: number;
  pool: readonly PoolSnapshotEntry[];
}): DrawResult {
  if (!SERVER_SEED_RE.test(params.serverSeed)) throw new RangeError('malformed server seed');
  if (!isValidClientSeed(params.clientSeed)) throw new RangeError('malformed client seed');
  if (!Number.isSafeInteger(params.nonce) || params.nonce < 0) throw new RangeError('malformed nonce');
  const snapshot = canonicalizePool(params.pool);
  const totalWeight = totalWeightOf(snapshot);
  const hmacHex = computeHmac(params.serverSeed, params.clientSeed, params.nonce);
  const roll = rollFromHmac(hmacHex, totalWeight);
  const selectedIndex = selectIndex(snapshot, roll);
  return { hmacHex, roll, totalWeight, selectedIndex, selected: snapshot[selectedIndex]!, snapshot };
}

export interface VerifyInput {
  serverSeed: string;
  serverSeedHash: string;
  clientSeed: string;
  nonce: number;
  poolSnapshot: readonly PoolSnapshotEntry[];
  selectedItemId: string;
}

export interface VerifyResult {
  valid: boolean;
  problems: string[];
  recomputed?: { hmacHex: string; roll: string; totalWeight: string; selectedItemId: string };
}

/** Re-derive a past pull from its revealed seed. Anyone can run this. */
export function verifyPull(input: VerifyInput): VerifyResult {
  const problems: string[] = [];
  if (hashServerSeed(input.serverSeed) !== input.serverSeedHash) {
    problems.push('sha256(serverSeed) does not match the published commitment');
  }
  let result: DrawResult;
  try {
    result = draw({ serverSeed: input.serverSeed, clientSeed: input.clientSeed, nonce: input.nonce, pool: input.poolSnapshot });
  } catch (err) {
    return { valid: false, problems: [...problems, (err as Error).message] };
  }
  if (result.selected.itemId !== input.selectedItemId) {
    problems.push(`recomputed winner ${result.selected.itemId} differs from recorded ${input.selectedItemId}`);
  }
  return {
    valid: problems.length === 0,
    problems,
    recomputed: {
      hmacHex: result.hmacHex,
      roll: result.roll.toString(),
      totalWeight: result.totalWeight.toString(),
      selectedItemId: result.selected.itemId,
    },
  };
}
