/**
 * Provably fair draws: the steps every verifier shares, plus a verifier that runs anywhere
 * WebCrypto does (browsers, Node 22+, workers). No Node-only APIs, no dependencies.
 *
 *   commitment = sha256_hex(serverSeed)                                     published before purchase
 *   hmac       = HMAC_SHA256(key = serverSeed, msg = `${clientSeed}:${nonce}`)  (hex)
 *   roll       = BigInt("0x" + hmac) mod totalWeight                         in [0, totalWeight)
 *   winner     = first entry, in canonical pool order, whose cumulative weight > roll
 *
 * serverSeed is a 64-char lowercase hex string, used as UTF-8 text both when hashing and as the
 * HMAC key. Canonical pool order is ascending itemId (plain code-unit comparison).
 *
 * The server draws with node:crypto (synchronously, inside the purchase transaction) through
 * @rip/core, which uses these same helpers; the iOS app re-implements them in FairnessVerifier.swift.
 */

export interface PoolEntry {
  itemId: string;
  weight: number;
}

export const CLIENT_SEED_RE = /^[A-Za-z0-9_-]{1,64}$/;
export const SERVER_SEED_RE = /^[0-9a-f]{64}$/;

export function isValidClientSeed(seed: string): boolean {
  return CLIENT_SEED_RE.test(seed);
}

/** The pool in canonical order (ascending itemId). Extra fields are kept. */
export function canonicalizePool<T extends PoolEntry>(entries: readonly T[]): T[] {
  return [...entries].sort((a, b) => (a.itemId < b.itemId ? -1 : a.itemId > b.itemId ? 1 : 0));
}

export function totalWeightOf(pool: readonly PoolEntry[]): bigint {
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
export function selectIndex(pool: readonly PoolEntry[], roll: bigint): number {
  let cumulative = 0n;
  for (let i = 0; i < pool.length; i++) {
    cumulative += BigInt(pool[i]!.weight);
    if (roll < cumulative) return i;
  }
  throw new RangeError('roll exceeds total weight');
}

/** Throws a RangeError naming the first malformed input. */
export function assertDrawInputs(serverSeed: string, clientSeed: string, nonce: number): void {
  if (!SERVER_SEED_RE.test(serverSeed)) throw new RangeError('malformed server seed');
  if (!isValidClientSeed(clientSeed)) throw new RangeError('malformed client seed');
  if (!Number.isSafeInteger(nonce) || nonce < 0) throw new RangeError('malformed nonce');
}

/**
 * The text an odds version hashes: one `itemId:weight` line per entry (each ending in a newline),
 * in canonical order. The odds version is sha256_hex of it (oddsVersionOf), so any change to which
 * items are in a level or to their weights gives a new version. Simple on purpose: the iOS app
 * computes the same string.
 */
export function oddsVersionText(entries: readonly PoolEntry[]): string {
  return canonicalizePool(entries)
    .map((e) => `${e.itemId}:${e.weight}\n`)
    .join('');
}

// ---------------------------------------------------------------------------
// WebCrypto
// ---------------------------------------------------------------------------

const utf8 = new TextEncoder();

function hex(bytes: ArrayBuffer): string {
  let out = '';
  for (const b of new Uint8Array(bytes)) out += b.toString(16).padStart(2, '0');
  return out;
}

export async function sha256Hex(text: string): Promise<string> {
  return hex(await globalThis.crypto.subtle.digest('SHA-256', utf8.encode(text)));
}

/** The odds version of one level's pool: sha256_hex(oddsVersionText(entries)). */
export async function oddsVersionOf(entries: readonly PoolEntry[]): Promise<string> {
  return sha256Hex(oddsVersionText(entries));
}

export async function hmacHex(serverSeed: string, clientSeed: string, nonce: number): Promise<string> {
  const key = await globalThis.crypto.subtle.importKey('raw', utf8.encode(serverSeed), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await globalThis.crypto.subtle.sign('HMAC', key, utf8.encode(`${clientSeed}:${nonce}`)));
}

export interface Draw {
  hmacHex: string;
  roll: bigint;
  totalWeight: bigint;
  selectedIndex: number;
  selectedItemId: string;
}

export async function drawAsync(p: { serverSeed: string; clientSeed: string; nonce: number; pool: readonly PoolEntry[] }): Promise<Draw> {
  assertDrawInputs(p.serverSeed, p.clientSeed, p.nonce);
  const pool = canonicalizePool(p.pool);
  const totalWeight = totalWeightOf(pool);
  const mac = await hmacHex(p.serverSeed, p.clientSeed, p.nonce);
  const roll = rollFromHmac(mac, totalWeight);
  const selectedIndex = selectIndex(pool, roll);
  return { hmacHex: mac, roll, totalWeight, selectedIndex, selectedItemId: pool[selectedIndex]!.itemId };
}

/** What a pull records about its draw (the API's FairnessProof, with the seed revealed). */
export interface PullProof {
  serverSeedHash: string;
  clientSeed: string;
  nonce: number;
  hmacHex: string;
  roll: string;
  totalWeight: string;
  /**
   * The pool at draw time. Pull lists leave it out unless asked (it is ~25 KB a pull); missing
   * means "not loaded", which the report says as `status: 'incomplete'`, never as a failed check.
   * Fetch the single pull (GET /pulls/:id) to get it.
   */
  poolSnapshot?: readonly PoolEntry[] | null;
  selectedItemId: string;
}

/**
 * `verified`: every check passed. `failed`: at least one check ran and failed. `incomplete`: the
 * commitment checked out, but the pool wasn't loaded, so the draw couldn't be re-run (not a failure).
 */
export type PullReportStatus = 'verified' | 'failed' | 'incomplete';

/**
 * The four checks the apps show, in order. A draw check is `null` when it couldn't run because the
 * pool wasn't loaded: show it as pending or not checked, never as failed.
 */
export interface PullReport {
  status: PullReportStatus;
  /** sha256(serverSeed) equals the commitment published before the pull. */
  commitmentMatches: boolean;
  /** Our HMAC of clientSeed:nonce equals the recorded one. */
  hmacMatches: boolean | null;
  /** The roll recomputed from that HMAC equals the recorded roll. */
  rollMatches: boolean | null;
  /** Walking the pool with that roll lands on the bottle that was pulled. */
  winnerMatches: boolean | null;
  /** Same as `status === 'verified'`. */
  valid: boolean;
  recomputed: Draw | null;
}

/** Re-derive a past pull from its revealed server seed. */
export async function verifyPull(proof: PullProof, serverSeed: string): Promise<PullReport> {
  const commitmentMatches = (await sha256Hex(serverSeed)) === proof.serverSeedHash;
  if (proof.poolSnapshot == null) {
    return {
      status: commitmentMatches ? 'incomplete' : 'failed',
      commitmentMatches,
      hmacMatches: null,
      rollMatches: null,
      winnerMatches: null,
      valid: false,
      recomputed: null,
    };
  }
  let d: Draw;
  try {
    d = await drawAsync({ serverSeed, clientSeed: proof.clientSeed, nonce: proof.nonce, pool: proof.poolSnapshot });
  } catch {
    // A pool that is present but malformed (empty, bad weights) or a bad seed is a real failure.
    return { status: 'failed', commitmentMatches, hmacMatches: false, rollMatches: false, winnerMatches: false, valid: false, recomputed: null };
  }
  const hmacMatches = d.hmacHex === proof.hmacHex;
  const rollMatches = d.roll.toString() === proof.roll && d.totalWeight.toString() === proof.totalWeight;
  const winnerMatches = d.selectedItemId === proof.selectedItemId;
  const valid = commitmentMatches && hmacMatches && rollMatches && winnerMatches;
  return { status: valid ? 'verified' : 'failed', commitmentMatches, hmacMatches, rollMatches, winnerMatches, valid, recomputed: d };
}
