/**
 * Where players send USDC: Wildcard Inc.'s Altitude account. Pinned in the web build as well as on
 * the server (packages/core/src/payments/solana.ts): the deposit screen refuses to show any other
 * address, so a tampered API response can't send anyone's money elsewhere.
 */
export const ALTITUDE_USDC_OWNER = 'RCQnqnF5zhotUEByBL5KMtXwib6Bx2DGj9UDqCVyNpu';
/** Its USDC token account (shown instead when the API's USDC_DISPLAY=ata). */
export const ALTITUDE_USDC_ATA = 'EURU1frrsam7reAP6ugpAgEakri9YTMVzkiEEJ3Cw7TX';
export const USDC_MINT_MAINNET = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';

/** Development builds can point at a devnet account (VITE_USDC_ADDRESS); production never can. */
const devAddress = import.meta.env.DEV ? (import.meta.env.VITE_USDC_ADDRESS as string | undefined) : undefined;
const devMint = import.meta.env.DEV ? (import.meta.env.VITE_USDC_MINT as string | undefined) : undefined;

/** Whether the API's deposit address and token are the ones this build trusts. */
export function isTrustedUsdcTarget(address: string, mint: string): boolean {
  const addresses = devAddress ? [devAddress] : [ALTITUDE_USDC_OWNER, ALTITUDE_USDC_ATA];
  const mints = devMint ? [devMint] : [USDC_MINT_MAINNET];
  return addresses.includes(address) && mints.includes(mint);
}
