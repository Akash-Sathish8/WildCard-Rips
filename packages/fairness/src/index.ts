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
// Award and shown-odds provenance (pulls made after it was recorded)
// ---------------------------------------------------------------------------

/** One unit as a pull's proof records it: its id and what product it is. */
export interface ProvenanceUnit {
  itemId: string;
  product: { categoryId: string; productKey: string | null; title: string; hash: string };
}

/**
 * What a pull recorded, in the purchase transaction, beyond the draw: the pool unit the draw
 * picked, the new unit handed to the buyer, and the odds the buyer was shown. Pulls made before
 * this was recorded have none, and their proof covers the draw only.
 */
export interface PullProvenanceProof {
  v: 1;
  source: ProvenanceUnit & { entryId?: string };
  award: ProvenanceUnit;
  display: {
    revisionId?: string;
    /** The number of the pack's odds revision in force at the pull. */
    revision: number;
    /** The odds and offer versions of the level drawn, as the server worked them out at the draw. */
    oddsVersion: string;
    offerVersion: string;
    /** The versions the app sent with the purchase (what it showed); null when it sent none. */
    acceptedOddsVersion: string | null;
    acceptedOfferVersion: string | null;
    /** The odds version the stored revision holds for the level drawn, read from the revision itself. */
    revisionOddsVersion: string | null;
  };
}

export interface ProvenanceChecks {
  /** The drawn unit is the recorded source, and the unit awarded is the same product. */
  awardMatches: boolean;
  /** The pool drawn from is the odds revision recorded for the pull, and the one the app showed. */
  oddsShownMatch: boolean;
}

/**
 * The two claims a pull's provenance adds to its draw, each checked on its own so a wrong award
 * and a wrong odds version fail separately. Pure: the callers recompute the winner and the pool's
 * odds version themselves (verifyPull here, @rip/core's verifyPull on the server).
 */
export function checkProvenance(
  p: PullProvenanceProof,
  facts: { recomputedWinnerId: string; awardedItemId: string | null | undefined; poolOddsVersion: string },
): ProvenanceChecks {
  const d = p.display;
  const awardMatches =
    p.v === 1 &&
    p.source.itemId === facts.recomputedWinnerId &&
    p.award.itemId === facts.awardedItemId &&
    p.award.itemId !== p.source.itemId &&
    p.source.product.hash.length > 0 &&
    p.source.product.hash === p.award.product.hash;
  const oddsShownMatch =
    p.v === 1 &&
    d.oddsVersion === facts.poolOddsVersion &&
    d.revisionOddsVersion === facts.poolOddsVersion &&
    (d.acceptedOddsVersion === null || d.acceptedOddsVersion === d.oddsVersion) &&
    (d.acceptedOfferVersion === null || d.acceptedOfferVersion === d.offerVersion);
  return { awardMatches, oddsShownMatch };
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
  /** The unit the buyer received (the pull's item). Only checked when `provenance` is present. */
  awardedItemId?: string | null;
  /** Absent or null on pulls made before provenance was recorded: the proof covers the draw only. */
  provenance?: PullProvenanceProof | null;
}

/**
 * What a proof can show. `draw`: the draw was fair and picked the recorded pool unit (every pull).
 * `award-and-odds`: also that the unit awarded is that product, and that the pool drawn from is
 * the odds revision shown for the pull.
 */
export type PullProofScope = 'draw' | 'award-and-odds';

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
  /** What this proof covers. On `draw` the two checks below are null: not recorded, not failed. */
  scope: PullProofScope;
  /** The unit awarded is the product drawn. Null when not recorded, or the pool wasn't loaded. */
  awardMatches: boolean | null;
  /** The pool drawn from is the odds revision shown for the pull. Null as above. */
  oddsShownMatch: boolean | null;
  /** Same as `status === 'verified'`. */
  valid: boolean;
  recomputed: Draw | null;
}

/** Re-derive a past pull from its revealed server seed. */
export async function verifyPull(proof: PullProof, serverSeed: string): Promise<PullReport> {
  const commitmentMatches = (await sha256Hex(serverSeed)) === proof.serverSeedHash;
  const provenance = proof.provenance ?? null;
  const scope: PullProofScope = provenance ? 'award-and-odds' : 'draw';
  if (proof.poolSnapshot == null) {
    return {
      status: commitmentMatches ? 'incomplete' : 'failed',
      commitmentMatches,
      hmacMatches: null,
      rollMatches: null,
      winnerMatches: null,
      scope,
      awardMatches: null,
      oddsShownMatch: null,
      valid: false,
      recomputed: null,
    };
  }
  let d: Draw;
  try {
    d = await drawAsync({ serverSeed, clientSeed: proof.clientSeed, nonce: proof.nonce, pool: proof.poolSnapshot });
  } catch {
    // A pool that is present but malformed (empty, bad weights) or a bad seed is a real failure.
    return { status: 'failed', commitmentMatches, hmacMatches: false, rollMatches: false, winnerMatches: false, scope, awardMatches: provenance ? false : null, oddsShownMatch: provenance ? false : null, valid: false, recomputed: null };
  }
  const hmacMatches = d.hmacHex === proof.hmacHex;
  const rollMatches = d.roll.toString() === proof.roll && d.totalWeight.toString() === proof.totalWeight;
  const winnerMatches = d.selectedItemId === proof.selectedItemId;
  // Pulls without provenance are judged exactly as before: on the four draw checks alone.
  const extra = provenance
    ? checkProvenance(provenance, { recomputedWinnerId: d.selectedItemId, awardedItemId: proof.awardedItemId, poolOddsVersion: await oddsVersionOf(proof.poolSnapshot) })
    : null;
  const awardMatches = extra ? extra.awardMatches : null;
  const oddsShownMatch = extra ? extra.oddsShownMatch : null;
  const valid = commitmentMatches && hmacMatches && rollMatches && winnerMatches && awardMatches !== false && oddsShownMatch !== false;
  return { status: valid ? 'verified' : 'failed', commitmentMatches, hmacMatches, rollMatches, winnerMatches, scope, awardMatches, oddsShownMatch, valid, recomputed: d };
}
