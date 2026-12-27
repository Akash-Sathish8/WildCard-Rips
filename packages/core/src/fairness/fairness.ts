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
 * The order, roll and selection steps live in @rip/fairness (shared with the web
 * app's verifier); this file adds the synchronous node:crypto hashing the server
 * draws with inside the purchase transaction.
 */
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { assertDrawInputs, canonicalizePool as canonicalOrder, checkProvenance, isValidClientSeed, oddsVersionText, rollFromHmac, selectIndex, totalWeightOf } from '@rip/fairness';
import type { PullProofScope, PullProvenanceProof } from '@rip/fairness';

export type { PullProofScope, PullProvenanceProof };

export { isValidClientSeed, rollFromHmac, selectIndex, totalWeightOf };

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

export function generateServerSeed(): string {
  return randomBytes(32).toString('hex');
}

export function generateClientSeed(): string {
  return randomBytes(12).toString('base64url');
}

export function hashServerSeed(serverSeed: string): string {
  return createHash('sha256').update(serverSeed, 'utf8').digest('hex');
}

export function computeHmac(serverSeed: string, clientSeed: string, nonce: number): string {
  return createHmac('sha256', Buffer.from(serverSeed, 'utf8')).update(`${clientSeed}:${nonce}`, 'utf8').digest('hex');
}

/**
 * The odds version of one level's pool: sha256_hex of its `itemId:weight` lines in canonical order
 * (@rip/fairness oddsVersionText). The apps send back the version they showed; a purchase refuses
 * with ODDS_CHANGED when it no longer matches, so the odds you see are the odds you get.
 */
export function oddsVersionOf(entries: readonly { itemId: string; weight: number }[]): string {
  return createHash('sha256').update(oddsVersionText(entries), 'utf8').digest('hex');
}

/**
 * The version of everything a player is shown for one level of a pack, as the hex sha256 of the
 * price, then one `itemId:weight:value` line per entry in the odds version's order. It moves when
 * the price, an item's shown value (so its tier, the pack's payout and "worth the price" chance),
 * the pool or a weight moves. The odds version (the pool a draw uses) is left as it is: this is
 * only compared, never drawn from or stored on a pull.
 */
export function offerVersionOf(priceCents: bigint, entries: readonly { itemId: string; weight: number; fmvCents: bigint | string | null }[]): string {
  const lines = [...entries]
    .sort((a, b) => (a.itemId < b.itemId ? -1 : a.itemId > b.itemId ? 1 : a.weight - b.weight))
    .map((e) => `${e.itemId}:${e.weight}:${e.fmvCents === null ? '' : e.fmvCents.toString()}\n`);
  return createHash('sha256').update(`offer-v1\nprice:${priceCents.toString()}\n${lines.join('')}`, 'utf8').digest('hex');
}

/** What makes two units the same product: the fields a copy takes from its template. */
export interface ProductFields {
  categoryId: string;
  productKey: string | null;
  title: string;
  attributes: unknown;
}

/** JSON with object keys in sorted order, so equal content always gives the same text. */
function sortedJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(sortedJson).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const o = value as Record<string, unknown>;
    return `{${Object.keys(o).sort().map((k) => `${JSON.stringify(k)}:${sortedJson(o[k])}`).join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}

/**
 * A unit's product identity for a pull's proof: its category, product key and title, and the hex
 * sha256 of those and its attributes. Two units with the same hash are the same product. Never
 * drawn from: it is only recorded and compared.
 */
export function productIdentityOf(p: ProductFields): { categoryId: string; productKey: string | null; title: string; hash: string } {
  const text = `product-v1\n${sortedJson({ categoryId: p.categoryId, productKey: p.productKey, title: p.title, attributes: p.attributes ?? null })}`;
  return { categoryId: p.categoryId, productKey: p.productKey, title: p.title, hash: createHash('sha256').update(text, 'utf8').digest('hex') };
}

/** Canonical order (ascending itemId), keeping only the snapshot's fields. */
export function canonicalizePool(entries: readonly PoolSnapshotEntry[]): PoolSnapshotEntry[] {
  return canonicalOrder(entries.map((e) => ({ entryId: e.entryId, itemId: e.itemId, weight: e.weight })));
}

/** The key a snapshot is stored under in pool_snapshots: sha256 of its canonical JSON. */
export function poolSnapshotKey(snapshot: readonly PoolSnapshotEntry[]): { hash: string; json: string } {
  const json = JSON.stringify(snapshot.map((e) => ({ entryId: e.entryId, itemId: e.itemId, weight: e.weight })));
  return { hash: createHash('sha256').update(json, 'utf8').digest('hex'), json };
}

export function draw(params: {
  serverSeed: string;
  clientSeed: string;
  nonce: number;
  pool: readonly PoolSnapshotEntry[];
}): DrawResult {
  assertDrawInputs(params.serverSeed, params.clientSeed, params.nonce);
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
  /** The unit the buyer received (pulls.itemId). Only checked when `provenance` is given. */
  awardedItemId?: string | null;
  /** The pull's recorded provenance. Leave out for pulls made before it was recorded. */
  provenance?: PullProvenanceProof | null;
}

export interface VerifyResult {
  valid: boolean;
  problems: string[];
  /** `draw` for a pull with no provenance: it is judged on the draw alone, as it always was. */
  scope: PullProofScope;
  /** Each claim on its own. `award` and `oddsShown` are null when the pull recorded no provenance. */
  claims: { draw: boolean; award: boolean | null; oddsShown: boolean | null };
  recomputed?: { hmacHex: string; roll: string; totalWeight: string; selectedItemId: string };
}

/** Re-derive a past pull from its revealed seed. Anyone can run this. */
export function verifyPull(input: VerifyInput): VerifyResult {
  const problems: string[] = [];
  const provenance = input.provenance ?? null;
  const scope: PullProofScope = provenance ? 'award-and-odds' : 'draw';
  if (hashServerSeed(input.serverSeed) !== input.serverSeedHash) {
    problems.push('sha256(serverSeed) does not match the published commitment');
  }
  let result: DrawResult;
  try {
    result = draw({ serverSeed: input.serverSeed, clientSeed: input.clientSeed, nonce: input.nonce, pool: input.poolSnapshot });
  } catch (err) {
    const failed = provenance ? false : null;
    return { valid: false, problems: [...problems, (err as Error).message], scope, claims: { draw: false, award: failed, oddsShown: failed } };
  }
  if (result.selected.itemId !== input.selectedItemId) {
    problems.push(`recomputed winner ${result.selected.itemId} differs from recorded ${input.selectedItemId}`);
  }
  const drawOk = problems.length === 0;
  const extra = provenance
    ? checkProvenance(provenance, { recomputedWinnerId: result.selected.itemId, awardedItemId: input.awardedItemId, poolOddsVersion: oddsVersionOf(input.poolSnapshot) })
    : null;
  if (extra && !extra.awardMatches) problems.push('the awarded item is not the product the draw picked');
  if (extra && !extra.oddsShownMatch) problems.push('the pool drawn from is not the odds revision shown for this pull');
  return {
    valid: problems.length === 0,
    problems,
    scope,
    claims: { draw: drawOk, award: extra ? extra.awardMatches : null, oddsShown: extra ? extra.oddsShownMatch : null },
    recomputed: {
      hmacHex: result.hmacHex,
      roll: result.roll.toString(),
      totalWeight: result.totalWeight.toString(),
      selectedItemId: result.selected.itemId,
    },
  };
}
