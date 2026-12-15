/**
 * The site's Content-Security-Policy (public/_headers) against what paying needs. A source missing
 * here fails silently in the browser: on 2026-12-11 the Google Pay button was a blank white bar
 * (its logo, from content.whop.com, was blocked) and its sheet never opened (Google's frame,
 * pay.google.com, was blocked). Neither is in Whop's own CSP table, so both are pinned here by name.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { contentSecurityPolicy } from '@whop/elements';

const file = readFileSync(fileURLToPath(new URL('../public/_headers', import.meta.url)), 'utf8');
const header = (name: string): string => {
  const line = file.split('\n').find((l) => l.trim().startsWith(`${name}:`));
  if (!line) throw new Error(`public/_headers has no ${name}`);
  return line.trim().slice(name.length + 1).trim();
};
const policy = new Map(
  header('Content-Security-Policy')
    .split(';')
    .map((d) => d.trim().split(/\s+/))
    .filter((d) => d[0])
    .map(([name, ...sources]) => [name!, sources] as const),
);
const allows = (directive: string, source: string) => (policy.get(directive) ?? policy.get('default-src') ?? []).includes(source);

describe('site headers', () => {
  it("allows every source Whop's elements need on our page", () => {
    // Bank linking (Plaid, for withdrawals) included; the Whop pixel is off (skipPixel), so its host stays out.
    const needed = contentSecurityPolicy({ environment: 'production', bankConnections: true }).directives;
    const missing = Object.entries(needed).flatMap(([directive, sources]) =>
      sources.filter((s) => s !== 'https://t.whop.tw' && !allows(directive, s)).map((s) => `${directive} ${s}`),
    );
    expect(missing).toEqual([]);
  });

  it("allows what Whop's table leaves out: the wallet button art, Google Pay's frame, Apple Pay's fonts", () => {
    // WalletPay draws Whop's button art (the Google Pay logo) in an <img>.
    expect(allows('img-src', 'https://content.whop.com')).toBe(true);
    // Google Pay's script opens its sheet from a frame of its own on our page.
    expect(allows('frame-src', 'https://pay.google.com')).toBe(true);
    expect(allows('script-src', 'https://pay.google.com')).toBe(true);
    // Apple's pay SDK (Apple Pay from Chrome) draws with its own fonts.
    expect(allows('font-src', 'https://applepay.cdn-apple.com')).toBe(true);
  });

  it("allows Plaid, which links the bank withdrawals go to (features/wallet/plaid.ts)", () => {
    expect(allows('script-src', 'https://cdn.plaid.com')).toBe(true);
    expect(allows('frame-src', 'https://cdn.plaid.com')).toBe(true);
    expect(allows('connect-src', 'https://production.plaid.com')).toBe(true);
  });

  it('lets this page, Whop and Google Pay ask for payment, and nobody else', () => {
    const payment = /(?:^|,\s*)payment=\(([^)]*)\)/.exec(header('Permissions-Policy'))?.[1]?.split(/\s+/) ?? [];
    expect(payment.sort()).toEqual(['"https://cdn.whop.com"', '"https://pay.google.com"', 'self']);
  });

  it('keeps inline scripts and foreign frames out', () => {
    expect(policy.get('script-src')).not.toContain("'unsafe-inline'");
    expect(policy.get('script-src')).not.toContain("'unsafe-eval'");
    expect(policy.get('frame-ancestors')).toEqual(["'none'"]);
    expect(policy.get('object-src')).toEqual(["'none'"]);
  });
});
