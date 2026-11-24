/**
 * USDC on Solana into Wildcard's Altitude account: the deposit "provider" and its settings.
 *
 * A player asks to add $50; the deposit asks for a unique exact amount (say 50.07 USDC) and shows
 * the Altitude address. The player sends it from Cash App or any wallet; the watcher
 * (usdc-watcher.ts) sees the transfer once it's finalized and credits the deposit with that exact
 * amount. Nothing here moves money: refunds and payouts are sent by a person from Altitude.
 */
import { eq } from 'drizzle-orm';
import { schema } from '@rip/db';
import {
  ALTITUDE_USDC_ATA,
  ALTITUDE_USDC_OWNER,
  USDC_MINT_MAINNET,
  associatedTokenAddress,
  usdcAmountString,
  type CoreContext,
  type PaymentsProvider,
  type UsdcInstructions,
} from '@rip/core';
import { list, type Env } from './env';
import { PUBLIC_SOLANA_RPCS } from './solana-rpc';

export interface UsdcConfig {
  /** The wallet players send to (Altitude's vault). */
  owner: string;
  /** Its USDC token account: the account the watcher reads. */
  account: string;
  mint: string;
  /** What the deposit screen shows: the owner address (Altitude's own Deposit screen does) or the token account. */
  display: 'owner' | 'ata';
  rpcUrl: string;
  /** Senders whose USDC is never matched to a player (Coinflow's settlement wallet, our own wallets). */
  ignoreSenders: Set<string>;
  deposits: boolean;
  payouts: boolean;
}

/** Null unless USDC deposits or payouts are switched on. loadEnv has already validated the values. */
export function usdcConfigFromEnv(env: Env): UsdcConfig | null {
  if (!env.USDC_DEPOSITS && !env.USDC_PAYOUTS) return null;
  const owner = env.USDC_RECEIVE_ADDRESS!;
  const mint = env.USDC_MINT ?? USDC_MINT_MAINNET;
  return {
    owner,
    account: associatedTokenAddress(owner, mint),
    mint,
    display: env.USDC_DISPLAY,
    rpcUrl: env.SOLANA_RPC_URL ?? PUBLIC_SOLANA_RPCS,
    ignoreSenders: new Set(list(env.USDC_IGNORE_SENDERS)),
    deposits: env.USDC_DEPOSITS,
    payouts: env.USDC_PAYOUTS,
  };
}

/** True when the configuration is exactly the pinned production one. */
export function isPinnedProductionConfig(cfg: Pick<UsdcConfig, 'owner' | 'account' | 'mint'>): boolean {
  return cfg.owner === ALTITUDE_USDC_OWNER && cfg.mint === USDC_MINT_MAINNET && cfg.account === ALTITUDE_USDC_ATA;
}

export function usdcInstructions(cfg: UsdcConfig, amountCents: bigint, expiresAt: Date): UsdcInstructions {
  return {
    network: 'solana',
    token: 'USDC',
    mint: cfg.mint,
    address: cfg.display === 'ata' ? cfg.account : cfg.owner,
    amount: usdcAmountString(amountCents),
    amountCents,
    expiresAt,
  };
}

export const USDC_REFUND_HINT =
  "send it back by hand from Altitude (Account 1 > Pay, USDC on Solana) to the sender's address in `ops usdc:list`, then record it with `ops usdc:refunded <signature> <refund signature>`";

export function usdcPayments(ctx: CoreContext, cfg: UsdcConfig): PaymentsProvider {
  return {
    name: 'usdc',
    uniqueAmounts: true,
    manualRefundHint: USDC_REFUND_HINT,
    async createPayment({ depositId, amount }) {
      const [dep] = await ctx.db.select({ expiresAt: schema.deposits.expiresAt }).from(schema.deposits).where(eq(schema.deposits.id, depositId));
      const expiresAt = dep?.expiresAt ?? new Date(ctx.now().getTime() + 30 * 60_000);
      return { providerRef: null, checkoutUrl: null, cardForm: null, usdc: usdcInstructions(cfg, amount, expiresAt), settled: false };
    },
  };
}

/** The instructions as JSON (cents as a string, like every amount in the API). */
export function usdcDto(u: UsdcInstructions | null) {
  return u
    ? { network: u.network, token: u.token, mint: u.mint, address: u.address, amount: u.amount, amountCents: u.amountCents.toString(), expiresAt: u.expiresAt.toISOString() }
    : null;
}
