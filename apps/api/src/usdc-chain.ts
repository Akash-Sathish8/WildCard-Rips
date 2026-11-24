/**
 * Reading a Solana transaction as "what happened to Wildcard's USDC account". Pure functions.
 *
 * Amounts come from the token balances the cluster recorded before and after the transaction, not
 * from instruction data: that covers plain transfers, transferChecked, transfers made inside other
 * programs (a Squads vault paying out, an exchange's batch withdrawal) and account creation alike.
 * Only Circle's USDC mint counts; a token that merely calls itself USDC is ignored.
 */
import type { RawTokenBalance, RawTransaction } from './solana-rpc';

export interface Watched {
  /** The token account (ALTITUDE_USDC_ATA). */
  account: string;
  /** Its owner (ALTITUDE_USDC_OWNER). */
  owner: string;
  mint: string;
}

export interface TokenMove {
  tokenAccount: string;
  owner: string | null;
  mint: string;
  /** Base units, signed: positive = received. */
  delta: bigint;
}

export interface ParsedTransfer {
  signature: string;
  slot: bigint;
  blockTime: Date | null;
  failed: boolean;
  /** What happened to the watched account. */
  direction: 'in' | 'out' | 'none';
  /** Base units the watched account gained or lost (>= 0). */
  amountMicro: bigint;
  /** The other side: the biggest USDC sender (in) or receiver (out), by owner. */
  counterparty: string | null;
  counterpartyTokenAccount: string | null;
  /** Every USDC balance change in the transaction. */
  moves: TokenMove[];
  /** Problems worth an alert: USDC landing in another account of ours, other tokens sent to us. */
  warnings: string[];
}

/** Every account key in order, including ones loaded from address lookup tables. */
export function accountKeys(tx: RawTransaction): string[] {
  const keys = tx.transaction.message.accountKeys.map((k) => (typeof k === 'string' ? k : k.pubkey));
  const complete = tx.transaction.message.accountKeys.some((k) => typeof k !== 'string' && k.source !== undefined);
  if (complete) return keys;
  const loaded = tx.meta?.loadedAddresses;
  return [...keys, ...(loaded?.writable ?? []), ...(loaded?.readonly ?? [])];
}

function balances(list: RawTokenBalance[] | null | undefined): Map<number, RawTokenBalance> {
  return new Map((list ?? []).map((b) => [b.accountIndex, b]));
}

/** Balance changes per token account (any mint), from the pre/post token balances. */
export function tokenMoves(tx: RawTransaction): TokenMove[] {
  const keys = accountKeys(tx);
  const pre = balances(tx.meta?.preTokenBalances);
  const post = balances(tx.meta?.postTokenBalances);
  const moves: TokenMove[] = [];
  for (const index of new Set([...pre.keys(), ...post.keys()])) {
    const a = pre.get(index);
    const b = post.get(index);
    const mint = (b ?? a)!.mint;
    const owner = b?.owner ?? a?.owner ?? null;
    // A token account can't change mint; if the two disagree, refuse to read it.
    if (a && b && a.mint !== b.mint) throw new Error(`token account ${keys[index]} changed mint inside one transaction`);
    const delta = BigInt(b?.uiTokenAmount.amount ?? '0') - BigInt(a?.uiTokenAmount.amount ?? '0');
    const tokenAccount = keys[index];
    if (!tokenAccount) throw new Error(`token balance index ${index} is outside the account keys`);
    if (delta !== 0n) moves.push({ tokenAccount, owner, mint, delta });
  }
  return moves;
}

/**
 * Transaction formats read and checked against real mainnet transactions (test/usdc-chain.test.ts).
 * A newer one stops the watcher with an alert rather than being guessed at.
 */
const KNOWN_VERSIONS: ReadonlyArray<RawTransaction['version']> = [undefined, 'legacy', 0, 1];

export function parseTransfer(signature: string, tx: RawTransaction, w: Watched): ParsedTransfer {
  if (!tx.transaction.signatures.includes(signature)) throw new Error(`transaction does not carry signature ${signature}`);
  if (!KNOWN_VERSIONS.includes(tx.version)) throw new Error(`transaction ${signature} is version ${String(tx.version)}, which this code hasn't been checked against`);
  const failed = tx.meta === null || tx.meta.err !== null;
  const base = {
    signature,
    slot: BigInt(tx.slot),
    blockTime: tx.blockTime === null ? null : new Date(tx.blockTime * 1000),
    failed,
  };
  if (failed) return { ...base, direction: 'none', amountMicro: 0n, counterparty: null, counterpartyTokenAccount: null, moves: [], warnings: [] };

  const all = tokenMoves(tx);
  const usdc = all.filter((m) => m.mint === w.mint);
  const warnings: string[] = [];
  const ours = usdc.filter((m) => m.tokenAccount === w.account);
  for (const m of ours) {
    if (m.owner !== null && m.owner !== w.owner) throw new Error(`the watched account ${w.account} is owned by ${m.owner}, not ${w.owner}`);
  }
  for (const m of usdc) {
    if (m.owner === w.owner && m.tokenAccount !== w.account) warnings.push(`USDC moved in another token account of ours (${m.tokenAccount}): ${m.delta}`);
  }
  for (const m of all) {
    if (m.mint !== w.mint && (m.owner === w.owner || m.tokenAccount === w.account) && m.delta > 0n) warnings.push(`a different token (${m.mint}) was sent to us: ${m.delta}`);
  }
  const delta = ours.reduce((s, m) => s + m.delta, 0n);
  const direction = delta > 0n ? 'in' : delta < 0n ? 'out' : 'none';
  // The other side: the biggest USDC move the opposite way, by someone else.
  const others = usdc.filter((m) => m.tokenAccount !== w.account && m.owner !== w.owner && (direction === 'in' ? m.delta < 0n : m.delta > 0n));
  others.sort((x, y) => (abs(y.delta) > abs(x.delta) ? 1 : abs(y.delta) < abs(x.delta) ? -1 : 0));
  const other = direction === 'none' ? undefined : others[0];
  return {
    ...base,
    direction,
    amountMicro: abs(delta),
    counterparty: other?.owner ?? null,
    counterpartyTokenAccount: other?.tokenAccount ?? null,
    moves: usdc,
    warnings,
  };
}

const abs = (x: bigint) => (x < 0n ? -x : x);

export type PayoutCheck = { ok: true; transfer: ParsedTransfer } | { ok: false; reason: string };

/**
 * Whether a transaction paid a withdrawal: finalized and successful, USDC only, at least `amountMicro`
 * left our account, and a USDC account owned by `to` received exactly `amountMicro`.
 */
export function checkPayout(signature: string, tx: RawTransaction | null, w: Watched, expected: { to: string; amountMicro: bigint }): PayoutCheck {
  if (!tx) return { ok: false, reason: 'transaction not found at finalized commitment (wrong signature, or not finalized yet: wait a minute)' };
  let t: ParsedTransfer;
  try {
    t = parseTransfer(signature, tx, w);
  } catch (err) {
    return { ok: false, reason: `could not read the transaction: ${(err as Error).message}` };
  }
  if (t.failed) return { ok: false, reason: 'the transaction failed on-chain: nothing was sent' };
  const received = t.moves.filter((m) => m.owner === expected.to && m.delta > 0n);
  const total = received.reduce((s, m) => s + m.delta, 0n);
  if (received.length === 0) return { ok: false, reason: `no USDC went to ${expected.to} in this transaction` };
  if (total !== expected.amountMicro) return { ok: false, reason: `${expected.to} received ${total} base units, the withdrawal is ${expected.amountMicro}` };
  if (t.direction !== 'out') return { ok: false, reason: `the USDC did not come from Wildcard's account ${w.account} (pay withdrawals from Altitude Account 1)` };
  if (t.amountMicro < expected.amountMicro) return { ok: false, reason: `only ${t.amountMicro} base units left our account` };
  return { ok: true, transfer: t };
}
