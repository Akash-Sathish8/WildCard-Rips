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
import { assertDrawInputs, canonicalizePool as canonicalOrder, isValidClientSeed, oddsVersionText, rollFromHmac, selectIndex, totalWeightOf } from '@rip/fairness';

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
