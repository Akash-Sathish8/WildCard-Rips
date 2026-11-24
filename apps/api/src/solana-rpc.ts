/**
 * The few Solana JSON-RPC calls the USDC watcher and payout checks make. Everything is read at
 * `finalized` commitment: a transfer is only ever acted on once the cluster can't roll it back.
 */

/** A getTransaction result in jsonParsed encoding (only the fields we read). */
export interface RawTransaction {
  slot: number;
  blockTime: number | null;
  meta: {
    err: unknown;
    preTokenBalances?: RawTokenBalance[] | null;
    postTokenBalances?: RawTokenBalance[] | null;
    loadedAddresses?: { writable?: string[]; readonly?: string[] } | null;
  } | null;
  transaction: {
    signatures: string[];
    message: { accountKeys: Array<string | { pubkey: string; source?: string }> };
  };
}

export interface RawTokenBalance {
  accountIndex: number;
  mint: string;
  owner?: string;
  programId?: string;
  uiTokenAmount: { amount: string; decimals: number };
}

export interface SignatureInfo {
  signature: string;
  slot: number;
  err: unknown;
  blockTime: number | null;
}

export interface SolanaRpc {
  /** Newest first, like the RPC. `until` is exclusive. */
  signaturesFor(address: string, opts: { until?: string; before?: string; limit?: number }): Promise<SignatureInfo[]>;
  /** Null when the cluster doesn't have it (yet) at finalized commitment. */
  transaction(signature: string): Promise<RawTransaction | null>;
  /** USDC (or any mint) token accounts an owner holds, with their balances in base units. */
  tokenAccountsByOwner(owner: string, mint: string): Promise<Array<{ address: string; amount: bigint }>>;
  /** Base units in a token account, or null when the account doesn't exist. */
  tokenBalance(account: string): Promise<bigint | null>;
  /** Which program owns an account, or null when it doesn't exist (an unfunded wallet). */
  accountOwner(address: string): Promise<{ owner: string; executable: boolean } | null>;
}

export class RpcError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
  ) {
    super(message);
  }
}

/** The RPC endpoint's host only, for logs: the URL itself carries the API key. */
export function rpcHost(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return 'invalid-url';
  }
}

export function httpSolanaRpc(url: string, opts: { fetch?: typeof fetch; timeoutMs?: number; attempts?: number } = {}): SolanaRpc {
  const doFetch = opts.fetch ?? fetch;
  const timeoutMs = opts.timeoutMs ?? 10_000;
  const attempts = opts.attempts ?? 4;
  let id = 0;

  async function call<T>(method: string, params: unknown[]): Promise<T> {
    let last: unknown;
    for (let attempt = 0; attempt < attempts; attempt++) {
      if (attempt > 0) await new Promise((r) => setTimeout(r, 250 * 2 ** attempt));
      try {
        const res = await doFetch(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }),
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (res.status === 429 || res.status >= 500) throw new RpcError(`${method}: HTTP ${res.status}`, true);
        if (!res.ok) throw new RpcError(`${method}: HTTP ${res.status}`, false);
        const body = (await res.json()) as { result?: T; error?: { code: number; message: string } };
        if (body.error) {
          // -32005 node behind, -32004/-32007/-32009 block/slot not available yet, -32603 internal.
          const retryable = [-32005, -32004, -32007, -32009, -32603, -32014].includes(body.error.code);
          throw new RpcError(`${method}: ${body.error.code} ${body.error.message}`, retryable);
        }
        if (!('result' in body)) throw new RpcError(`${method}: no result`, true);
        return body.result as T;
      } catch (err) {
        last = err;
        const retryable = err instanceof RpcError ? err.retryable : true; // network errors and timeouts
        if (!retryable) break;
      }
    }
    throw last instanceof Error ? last : new Error(String(last));
  }

  return {
    async signaturesFor(address, o) {
      const cfg: Record<string, unknown> = { commitment: 'finalized', limit: o.limit ?? 1000 };
      if (o.until) cfg.until = o.until;
      if (o.before) cfg.before = o.before;
      return call<SignatureInfo[]>('getSignaturesForAddress', [address, cfg]);
    },
    async transaction(signature) {
      return call<RawTransaction | null>('getTransaction', [signature, { encoding: 'jsonParsed', commitment: 'finalized', maxSupportedTransactionVersion: 0 }]);
    },
    async tokenAccountsByOwner(owner, mint) {
      const r = await call<{ value: Array<{ pubkey: string; account: { data: { parsed: { info: { tokenAmount: { amount: string } } } } } }> }>(
        'getTokenAccountsByOwner',
        [owner, { mint }, { encoding: 'jsonParsed', commitment: 'finalized' }],
      );
      return r.value.map((v) => ({ address: v.pubkey, amount: BigInt(v.account.data.parsed.info.tokenAmount.amount) }));
    },
    async tokenBalance(account) {
      try {
        const r = await call<{ value: { amount: string } }>('getTokenAccountBalance', [account, { commitment: 'finalized' }]);
        return BigInt(r.value.amount);
      } catch (err) {
        // "could not find account": the token account hasn't been created yet.
        if (err instanceof RpcError && /could not find account|Invalid param: not a Token account/i.test(err.message)) {
          const info = await call<{ value: unknown }>('getAccountInfo', [account, { commitment: 'finalized', encoding: 'base64' }]);
          if (info.value === null) return null;
        }
        throw err;
      }
    },
    async accountOwner(address) {
      const r = await call<{ value: { owner: string; executable: boolean } | null }>('getAccountInfo', [address, { commitment: 'finalized', encoding: 'base64', dataSlice: { offset: 0, length: 0 } }]);
      return r.value ? { owner: r.value.owner, executable: r.value.executable } : null;
    },
  };
}
