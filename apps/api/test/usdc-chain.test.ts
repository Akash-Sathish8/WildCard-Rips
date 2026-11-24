import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { USDC_MINT_MAINNET } from '@rip/core';
import { checkPayout, parseTransfer } from '../src/usdc-chain';
import type { RawTransaction } from '../src/solana-rpc';

// Real finalized mainnet transactions (jsonParsed, as the RPC returns them), saved 2026-11-24:
// a legacy USDC transfer to several accounts, a Squads vault paying out USDC (a v0 transaction with
// lookup-table accounts, like Altitude's payouts), and a failed v0 transaction.
const load = (name: string) => JSON.parse(readFileSync(new URL(`./fixtures/solana/${name}.json`, import.meta.url), 'utf8')) as { signature: string; tx: RawTransaction };
const legacy = load('legacy');
const squads = load('squads_payout');
const failed = load('failed');
// A version 1 transaction (the format added in 2026: no lookup tables, accountKeys carry `source`).
const v1 = load('v1');

describe('reading real mainnet transactions', () => {
  it('a USDC transfer, seen from a receiving account and from the sending one', () => {
    const inbound = parseTransfer(legacy.signature, legacy.tx, { account: '8Pzg8WZrsNvqsGrUEBoFosST5DEYURMe2LvGh3CYs9VZ', owner: '4xQngcmVTmNXr31xSY24NL53iqF9nsArvZHNxxYGHEdh', mint: USDC_MINT_MAINNET });
    expect(inbound).toMatchObject({ failed: false, direction: 'in', amountMicro: 11_110n, counterparty: 'HU9zzrAK8RaKL7x3whBuF62VM3Lu9ywLX1DG58YyBsAj', warnings: [] });
    expect(inbound.blockTime).toBeInstanceOf(Date);
    const outbound = parseTransfer(legacy.signature, legacy.tx, { account: 'D8r8vezmfyTGnXuf6MeAcAJT92Mfwfb2keSsPUoqyuwU', owner: 'HU9zzrAK8RaKL7x3whBuF62VM3Lu9ywLX1DG58YyBsAj', mint: USDC_MINT_MAINNET });
    expect(outbound).toMatchObject({ direction: 'out', amountMicro: 71_110n });
    // An account the transaction didn't touch: nothing moved for it.
    expect(parseTransfer(legacy.signature, legacy.tx, { account: 'EURU1frrsam7reAP6ugpAgEakri9YTMVzkiEEJ3Cw7TX', owner: 'RCQnqnF5zhotUEByBL5KMtXwib6Bx2DGj9UDqCVyNpu', mint: USDC_MINT_MAINNET })).toMatchObject({ direction: 'none', amountMicro: 0n });
  });

  it('a Squads vault paying out USDC (v0, lookup tables) reads as money out, and checks as that payout', () => {
    const w = { account: 'HQMutke9QjUs7m3NpPkigYZxzDSUYYX28ZkotAG48fuX', owner: 'ApcZpDW7MG2kf38nmj1yVsJk74PtCHv2SfdmWaU8XqSB', mint: USDC_MINT_MAINNET };
    expect(parseTransfer(squads.signature, squads.tx, w)).toMatchObject({ direction: 'out', amountMicro: 647_310_000n, counterparty: 'CtpiSKetAQM4fce9GBNTbq8ez1Nnizgcefi4BrspJcLB' });
    expect(checkPayout(squads.signature, squads.tx, w, { to: 'CtpiSKetAQM4fce9GBNTbq8ez1Nnizgcefi4BrspJcLB', amountMicro: 647_310_000n }).ok).toBe(true);
    expect(checkPayout(squads.signature, squads.tx, w, { to: 'CtpiSKetAQM4fce9GBNTbq8ez1Nnizgcefi4BrspJcLB', amountMicro: 647_310_001n })).toMatchObject({ ok: false });
    expect(checkPayout(squads.signature, squads.tx, w, { to: 'RCQnqnF5zhotUEByBL5KMtXwib6Bx2DGj9UDqCVyNpu', amountMicro: 647_310_000n })).toMatchObject({ ok: false });
    // The same payout seen by someone else's account: not from us.
    expect(checkPayout(squads.signature, squads.tx, { ...w, account: 'EURU1frrsam7reAP6ugpAgEakri9YTMVzkiEEJ3Cw7TX', owner: 'RCQnqnF5zhotUEByBL5KMtXwib6Bx2DGj9UDqCVyNpu' }, { to: 'CtpiSKetAQM4fce9GBNTbq8ez1Nnizgcefi4BrspJcLB', amountMicro: 647_310_000n })).toMatchObject({ ok: false });
    // Another token named in place of USDC: nothing moved.
    expect(parseTransfer(squads.signature, squads.tx, { ...w, mint: 'So11111111111111111111111111111111111111112' })).toMatchObject({ direction: 'none' });
  });

  it('a version 1 transaction reads like the others; an unknown version is refused, not guessed', () => {
    expect(v1.tx.version).toBe(1);
    const w = { account: 'EgewZEt58TFvMBKKXpfoCT2Vg7JBUAtXXLdzcgmMvh5U', owner: 'ECJGrTZ6QYMEwiEAnL4oReWF126uc22e9Lojy9qyCjHT', mint: USDC_MINT_MAINNET };
    expect(parseTransfer(v1.signature, v1.tx, w)).toMatchObject({ failed: false, direction: 'in', amountMicro: 4_837_177n, counterparty: 'DigcuCZjSTfG7T1UuVoNxwf3t9Um7WLsfUX68kuqoe5R', counterpartyTokenAccount: 'EVYeZncLRsKQv21iKeggmpj598meuiqfTVBVPrnCMpXg' });
    expect(parseTransfer(v1.signature, v1.tx, { account: 'EVYeZncLRsKQv21iKeggmpj598meuiqfTVBVPrnCMpXg', owner: 'DigcuCZjSTfG7T1UuVoNxwf3t9Um7WLsfUX68kuqoe5R', mint: USDC_MINT_MAINNET })).toMatchObject({ direction: 'out', amountMicro: 5_010_000n });
    expect(() => parseTransfer(v1.signature, { ...v1.tx, version: 2 }, w)).toThrow(/version 2/);
    expect(checkPayout(v1.signature, { ...v1.tx, version: 2 }, w, { to: 'x', amountMicro: 1n })).toMatchObject({ ok: false });
  });

  it('a failed transaction moved nothing, and a signature that is not the transaction is refused', () => {
    expect(parseTransfer(failed.signature, failed.tx, { account: 'x', owner: 'y', mint: USDC_MINT_MAINNET })).toMatchObject({ failed: true, direction: 'none', amountMicro: 0n });
    expect(() => parseTransfer(squads.signature, legacy.tx, { account: 'x', owner: 'y', mint: USDC_MINT_MAINNET })).toThrow(/does not carry signature/);
    expect(checkPayout(failed.signature, failed.tx, { account: 'x', owner: 'y', mint: USDC_MINT_MAINNET }, { to: 'z', amountMicro: 1n })).toMatchObject({ ok: false, reason: expect.stringMatching(/failed on-chain/) });
  });
});
