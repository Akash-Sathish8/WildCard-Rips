/** A pretend Solana cluster for tests: transactions in the jsonParsed shape the RPC returns. */
import { randomBytes } from 'node:crypto';
import { base58 } from '@scure/base';
import { TOKEN_PROGRAM_ID } from '@rip/core';
import type { RawTransaction, SignatureInfo, SolanaRpc } from '../src/solana-rpc';

export const randomAddress = () => base58.encode(randomBytes(32));
export const randomSignature = () => base58.encode(randomBytes(64));

export interface Move {
  account: string;
  owner: string;
  mint: string;
  pre: bigint | null;
  post: bigint | null;
}

export function makeTx(p: { signature: string; slot: number; blockTime: Date | null; moves: Move[]; err?: unknown; lookup?: boolean }): RawTransaction {
  const keys = [randomAddress(), ...p.moves.map((m) => m.account)];
  const balance = (m: Move, i: number, v: bigint | null) =>
    v === null ? null : { accountIndex: i + 1, mint: m.mint, owner: m.owner, programId: TOKEN_PROGRAM_ID, uiTokenAmount: { amount: v.toString(), decimals: 6 } };
  // With `lookup`, the token accounts come from an address lookup table: absent from the static keys.
  const staticKeys = p.lookup ? keys.slice(0, 1) : keys;
  return {
    slot: p.slot,
    blockTime: p.blockTime ? Math.floor(p.blockTime.getTime() / 1000) : null,
    meta: {
      err: p.err ?? null,
      preTokenBalances: p.moves.map((m, i) => balance(m, i, m.pre)).filter((b) => b !== null),
      postTokenBalances: p.moves.map((m, i) => balance(m, i, m.post)).filter((b) => b !== null),
      loadedAddresses: p.lookup ? { writable: keys.slice(1), readonly: [] } : { writable: [], readonly: [] },
    },
    transaction: { signatures: [p.signature], message: { accountKeys: staticKeys } },
  };
}

/** A cluster holding one watched token account's history, newest last. */
export class FakeCluster implements SolanaRpc {
  txs = new Map<string, RawTransaction>();
  /** Signatures that touched each account, oldest first. */
  history = new Map<string, Array<{ signature: string; slot: number }>>();
  owners = new Map<string, { owner: string; executable: boolean }>();
  extraTokenAccounts: Array<{ address: string; amount: bigint }> = [];
  balanceOverride: bigint | null = null;
  failNext = 0;
  calls = 0;
  /** Block time for transactions that don't give one (tests use their own clock). */
  clock: () => Date = () => new Date();
  private slot = 1000;

  constructor(readonly watched: { account: string; owner: string; mint: string }) {}

  private maybeFail() {
    this.calls++;
    if (this.failNext > 0) {
      this.failNext--;
      throw new Error('rpc unavailable');
    }
  }

  /** Record a finalized transaction that touched `touched` accounts. */
  add(tx: RawTransaction, touched: string[]) {
    const signature = tx.transaction.signatures[0]!;
    this.txs.set(signature, tx);
    for (const a of touched) {
      const list = this.history.get(a) ?? [];
      list.push({ signature, slot: tx.slot });
      this.history.set(a, list);
    }
    return signature;
  }

  /** USDC from `from` (owner) to the watched account. */
  send(amountMicro: bigint, opts: { from?: string; at?: Date; mint?: string; err?: unknown; lookup?: boolean; to?: string } = {}) {
    const signature = randomSignature();
    const from = opts.from ?? randomAddress();
    const mint = opts.mint ?? this.watched.mint;
    const toAccount = opts.to ?? this.watched.account;
    const before = mint === this.watched.mint && toAccount === this.watched.account ? this.balance() : 0n;
    const tx = makeTx({
      signature,
      slot: ++this.slot,
      blockTime: opts.at ?? this.clock(),
      err: opts.err,
      lookup: opts.lookup,
      moves: [
        { account: randomAddress(), owner: from, mint, pre: 1_000_000_000_000n, post: opts.err ? 1_000_000_000_000n : 1_000_000_000_000n - amountMicro },
        { account: toAccount, owner: this.watched.owner, mint, pre: before === 0n ? null : before, post: opts.err ? (before === 0n ? null : before) : before + amountMicro },
      ],
    });
    return this.add(tx, [toAccount]);
  }

  /** USDC from the watched account to `to` (owner). */
  pay(amountMicro: bigint, to: string, opts: { at?: Date; received?: bigint; err?: unknown } = {}) {
    const signature = randomSignature();
    const before = this.balance();
    const tx = makeTx({
      signature,
      slot: ++this.slot,
      blockTime: opts.at ?? this.clock(),
      err: opts.err,
      moves: [
        { account: this.watched.account, owner: this.watched.owner, mint: this.watched.mint, pre: before, post: opts.err ? before : before - amountMicro },
        { account: randomAddress(), owner: to, mint: this.watched.mint, pre: null, post: opts.err ? null : (opts.received ?? amountMicro) },
      ],
    });
    return this.add(tx, [this.watched.account]);
  }

  /** The watched account's balance per the recorded transactions. */
  balance(): bigint {
    let b = 0n;
    for (const s of this.history.get(this.watched.account) ?? []) {
      const tx = this.txs.get(s.signature)!;
      if (tx.meta?.err) continue;
      const keys = [...tx.transaction.message.accountKeys.map((k) => (typeof k === 'string' ? k : k.pubkey)), ...(tx.meta?.loadedAddresses?.writable ?? [])];
      const post = tx.meta?.postTokenBalances?.find((x) => keys[x.accountIndex] === this.watched.account && x.mint === this.watched.mint);
      if (post) b = BigInt(post.uiTokenAmount.amount);
    }
    return b;
  }

  async signaturesFor(address: string, opts: { until?: string; before?: string; limit?: number }): Promise<SignatureInfo[]> {
    this.maybeFail();
    const all = [...(this.history.get(address) ?? [])].reverse(); // newest first
    let start = 0;
    if (opts.before) start = all.findIndex((s) => s.signature === opts.before) + 1;
    const out: SignatureInfo[] = [];
    for (let i = start; i < all.length && out.length < (opts.limit ?? 1000); i++) {
      if (all[i]!.signature === opts.until) break;
      const tx = this.txs.get(all[i]!.signature)!;
      out.push({ signature: all[i]!.signature, slot: all[i]!.slot, err: tx.meta?.err ?? null, blockTime: tx.blockTime });
    }
    return out;
  }
  async transaction(signature: string) {
    this.maybeFail();
    return this.txs.get(signature) ?? null;
  }
  async tokenAccountsByOwner(owner: string, mint: string) {
    this.maybeFail();
    const own = owner === this.watched.owner && mint === this.watched.mint && this.history.has(this.watched.account) ? [{ address: this.watched.account, amount: this.balance() }] : [];
    return [...own, ...this.extraTokenAccounts];
  }
  async tokenBalance(account: string) {
    this.maybeFail();
    if (account !== this.watched.account) return null;
    if (this.balanceOverride !== null) return this.balanceOverride;
    return this.history.has(account) ? this.balance() : null;
  }
  async accountOwner(address: string) {
    this.maybeFail();
    return this.owners.get(address) ?? null;
  }
}
