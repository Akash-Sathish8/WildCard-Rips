import { describe, expect, it } from 'vitest';
import {
  ALTITUDE_USDC_ATA,
  ALTITUDE_USDC_OWNER,
  USDC_MINT_MAINNET,
  associatedTokenAddress,
  centsToMicro,
  decodeAddress,
  isAddress,
  isOnCurve,
  microToCents,
  microToUsdcString,
  usdcAmountString,
} from '../src/payments/solana';

// Real mainnet USDC token accounts and their owners, read from finalized transactions on 2026-11-24.
// The last three owners are off the curve (program vaults), like Altitude's.
const MAINNET: Array<[owner: string, ata: string]> = [
  ['GdVPbLWTcQpNvHK7RzbZAwejcxLSbtoY9eLuqEvg1g5S', 'F4LjN9WDAnHw2qLKpYDtKb3WJ57XjaLD8zMrCR9kVzSm'],
  ['9nXDunV8eNvYSVys7JSBkm2hz9Q79Q3EYeko19srVeMC', 'C7vwpVYhcyUyrLb2HPEq3HCvarXTVWczPLPStEpdbzUa'],
  ['5JBxgSMDiuzFviPvmhScxo8FbJgTkWS6PDy77qsDNmeQ', '7WNczFwEYSrQSG7nWfDyJnVTSy3wB8PG8Ky99f4DReva'],
  ['RNXDmNbPCaSxmsft6My1U5HKj91ZagztxWALq24KMLL', 'HEcN54bX5HH2H6V5sQP6TX8ZbFJ7Aa1xr7krB6XTqWuf'],
  ['3bfiK8U9bL9ZQAEUkDg8SDWftuUdVqUPMqECZTVV7iJy', '3cJCLjQUgZRantDBwYofosPcLZwP8sXQP1jyFM8uqkpn'],
  ['GdegE4nrvYZFqdm63wWTQaZwVsfuDkEUPgtMKYdnVpFw', 'iCbUPNfo8vE47sv7Qvc345hYbQaiiaxYKde7ggouMtu'],
  ['oMcssxWxgooErb8bsRA4QN34VHhvfeEbdDjrwF6WH45', 'BWocXaSJ46XRSnTUA92ffLzLriM7V8tHVLoUnS9HoWQz'],
  ['5WvfkeWDQ3Fbdg6hGcJLjpT6pvBN366XDpLGgcgPBgHo', 'BFg36L6VuGEbVuD2HJYzF9kvmgvifiAw8SKnqwaxPbE3'],
  ['6Rxb6KLVyKfYkiFfsMvDkAhUSJNgQDXsrUz1FWzeAVtE', 'HRgPxKh1b3Qdwj1Pcxv9pxc8k7dy3uLgy8LKhTQDSK3M'],
  ['HBKuois8mXq1Wu7PjjhKa3BS58Ajw9vjFQcMLsU55Zbk', '5CbtXAdtjWvuyPuuvcucCwnTGe2j2dXagB3GRwYhH8kX'],
  ['Gv5N6ep7s9GDZC2JXMCvn2Z4DvRzEwifG2tCHaDnmSwY', 'EewgvdDDSX7VKuhoDVMnhKixsND9Gqn8arxFWmrXoueg'],
  ['FrY8u2MhPoV3xjSxeZf74ftPMdvthAo9or6fLGwLAXr8', 'H9nZ2cavcCAJQE6n7H99M21rg6c7JTxDK3p61YjbVNBg'],
  ['R4rNJHaffSUotNmqSKNEfDcJE8A7zJUkaoM5Jkd7cYX', 'HrTf9CzXR1dRH4Sof5QrpmGWwpwAf3qZzwCsEjQpXcSq'],
  ['51ENdycb5bfKEc7RKWRFzGmun7rEZ5zdLq8K3HP9tKx2', '944AGRZF54KcFmNn61qm4EuzJkgb6QGy7tSHa94fDxer'],
];

describe('Solana addresses', () => {
  it('derives USDC token accounts exactly as the chain does, for wallets and for vaults', () => {
    for (const [owner, ata] of MAINNET) expect(associatedTokenAddress(owner, USDC_MINT_MAINNET)).toBe(ata);
    expect(MAINNET.filter(([o]) => !isOnCurve(decodeAddress(o)!)).length).toBeGreaterThanOrEqual(2);
  });

  it("pins Altitude's vault and its USDC account, and they agree", () => {
    expect(ALTITUDE_USDC_OWNER).toBe('RCQnqnF5zhotUEByBL5KMtXwib6Bx2DGj9UDqCVyNpu');
    expect(isOnCurve(decodeAddress(ALTITUDE_USDC_OWNER)!)).toBe(false); // a Squads vault, not a key
    expect(associatedTokenAddress(ALTITUDE_USDC_OWNER, USDC_MINT_MAINNET)).toBe(ALTITUDE_USDC_ATA);
    expect(ALTITUDE_USDC_ATA).toBe('EURU1frrsam7reAP6ugpAgEakri9YTMVzkiEEJ3Cw7TX');
  });

  it('accepts only 32-byte base58 addresses', () => {
    expect(isAddress(USDC_MINT_MAINNET)).toBe(true);
    expect(isAddress('11111111111111111111111111111111')).toBe(true);
    for (const bad of ['', 'abc', '0OIl'.repeat(10), `${USDC_MINT_MAINNET}x`, '5'.repeat(88)]) expect(isAddress(bad)).toBe(false);
  });
});

describe('USDC amounts', () => {
  it('converts between cents and base units only when exact', () => {
    expect(centsToMicro(5007n)).toBe(50_070_000n);
    expect(microToCents(50_070_000n)).toBe(5007n);
    expect(microToCents(50_070_001n)).toBeNull();
    expect(microToCents(0n)).toBe(0n);
  });

  it('writes amounts the way a person types them', () => {
    expect(usdcAmountString(5007n)).toBe('50.07');
    expect(usdcAmountString(1001n)).toBe('10.01');
    expect(usdcAmountString(250099n)).toBe('2500.99');
    expect(usdcAmountString(5n)).toBe('0.05');
    expect(microToUsdcString(50_071_234n)).toBe('50.071234');
    expect(microToUsdcString(50_070_000n)).toBe('50.07');
    expect(microToUsdcString(50_000_000n)).toBe('50.00');
    expect(microToUsdcString(1n)).toBe('0.000001');
  });
});
