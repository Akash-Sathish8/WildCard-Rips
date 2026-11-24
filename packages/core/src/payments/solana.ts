/**
 * USDC on Solana: the addresses money arrives at, and the arithmetic around them.
 *
 * Deposits land in Wildcard Inc.'s Altitude account (a Squads vault, so the owner address is a
 * program-derived address, off the ed25519 curve). USDC sits in that owner's associated token
 * account (ATA); that ATA is the only account the watcher reads.
 *
 * The addresses are pinned here, in code. Settings must repeat them exactly (the API refuses to
 * start otherwise), so changing an environment variable can never send players' money elsewhere.
 * Changing where money goes takes a code change, a review and a deploy.
 */
import { ed25519 } from '@noble/curves/ed25519.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { base58 } from '@scure/base';
import type { Cents } from '../money';

/** Wildcard Inc. on Altitude, "Account 1" (USD), USDC on Solana. Read from Altitude's Deposit screen 2026-11-24. */
export const ALTITUDE_USDC_OWNER = 'RCQnqnF5zhotUEByBL5KMtXwib6Bx2DGj9UDqCVyNpu';
/** The owner's USDC associated token account: where USDC actually sits. Derived, and checked by a test. */
export const ALTITUDE_USDC_ATA = 'EURU1frrsam7reAP6ugpAgEakri9YTMVzkiEEJ3Cw7TX';

/** Circle's USDC on Solana mainnet. Anything else called "USDC" is not money. */
export const USDC_MINT_MAINNET = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
export const TOKEN_PROGRAM_ID = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
export const ASSOCIATED_TOKEN_PROGRAM_ID = 'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL';
/** USDC has 6 decimals: 1 cent = 10,000 base units. */
export const USDC_DECIMALS = 6;
export const MICRO_PER_CENT = 10_000n;

/** The 32 bytes of a base58 address, or null when it isn't one. */
export function decodeAddress(address: string): Uint8Array | null {
  if (typeof address !== 'string' || address.length < 32 || address.length > 44) return null;
  try {
    const bytes = base58.decode(address);
    return bytes.length === 32 ? bytes : null;
  } catch {
    return null;
  }
}

export function isAddress(address: string): boolean {
  return decodeAddress(address) !== null;
}

/** Whether 32 bytes are an ed25519 point, i.e. a key someone could hold. PDAs are off the curve. */
export function isOnCurve(bytes: Uint8Array): boolean {
  try {
    // zip215 decoding accepts what Solana's curve25519-dalek decompress accepts.
    ed25519.Point.fromBytes(bytes, true);
    return true;
  } catch {
    return false;
  }
}

const PDA_MARKER = new TextEncoder().encode('ProgramDerivedAddress');

/** Solana's find_program_address: the first bump (255 down) whose hash is off the curve. */
export function findProgramAddress(seeds: Uint8Array[], programId: string): { address: string; bump: number } {
  const program = decodeAddress(programId);
  if (!program) throw new Error(`not an address: ${programId}`);
  for (let bump = 255; bump >= 0; bump--) {
    const parts = [...seeds, Uint8Array.of(bump), program, PDA_MARKER];
    const buf = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let o = 0;
    for (const p of parts) {
      buf.set(p, o);
      o += p.length;
    }
    const hash = sha256(buf);
    if (!isOnCurve(hash)) return { address: base58.encode(hash), bump };
  }
  throw new Error('no program address found');
}

/** The associated token account of `owner` for `mint` (owner may be off the curve: a vault). */
export function associatedTokenAddress(owner: string, mint: string, tokenProgram = TOKEN_PROGRAM_ID): string {
  const o = decodeAddress(owner);
  const m = decodeAddress(mint);
  const t = decodeAddress(tokenProgram);
  if (!o || !m || !t) throw new Error('associatedTokenAddress: bad address');
  return findProgramAddress([o, t, m], ASSOCIATED_TOKEN_PROGRAM_ID).address;
}

/** Base units to cents, only when exact (a transfer of 50.071234 USDC is not a whole number of cents). */
export function microToCents(micro: bigint): Cents | null {
  return micro % MICRO_PER_CENT === 0n ? micro / MICRO_PER_CENT : null;
}

export const centsToMicro = (cents: Cents): bigint => cents * MICRO_PER_CENT;

/** Cents as the decimal a person types into Cash App: 5007n -> "50.07". */
export function usdcAmountString(cents: Cents): string {
  const neg = cents < 0n;
  const abs = neg ? -cents : cents;
  return `${neg ? '-' : ''}${abs / 100n}.${(abs % 100n).toString().padStart(2, '0')}`;
}

/** Base units as a USDC decimal (6 places, trailing zeros trimmed to 2): 50071234n -> "50.071234". */
export function microToUsdcString(micro: bigint): string {
  const neg = micro < 0n;
  const abs = neg ? -micro : micro;
  const frac = (abs % 1_000_000n).toString().padStart(6, '0').replace(/0{1,4}$/, '');
  return `${neg ? '-' : ''}${abs / 1_000_000n}.${frac.padEnd(2, '0')}`;
}
