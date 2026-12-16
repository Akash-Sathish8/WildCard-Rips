import { describe, expect, it } from 'vitest';
import { blockedProblem, crashProblem } from '../src/lib/blocked';

const violation = (over: Partial<Parameters<typeof blockedProblem>[0]> = {}) => ({ blockedURI: 'https://content.whop.com/payment_methods/google-pay/submit_buttons/dark.svg', effectiveDirective: 'img-src', disposition: 'enforce', sourceFile: 'https://ripwildcard.com/assets/WalletPay-abc.js', ...over });

describe('what the browser reports as blocked', () => {
  it('reports a resource the site policy refused, without its query', () => {
    expect(blockedProblem(violation({ blockedURI: 'https://pay.google.com/gp/p/ui/payframe?origin=https%3A%2F%2Fripwildcard.com#x', effectiveDirective: 'frame-src' }), '/wallet', true)).toEqual({
      kind: 'blocked',
      directive: 'frame-src',
      url: 'https://pay.google.com/gp/p/ui/payframe',
      page: '/wallet',
      paying: true,
    });
    expect(blockedProblem(violation(), '/packs/deuce', false)).toMatchObject({ directive: 'img-src', url: 'https://content.whop.com/payment_methods/google-pay/submit_buttons/dark.svg', paying: false });
  });

  it('says nothing about what is not the site’s to fix', () => {
    // Inline and data: blocks are the policy doing its job; extensions inject their own.
    for (const blockedURI of ['inline', 'eval', 'data', 'blob', 'chrome-extension://abc/x.js', 'http://insecure.example/x.js', '']) {
      expect(blockedProblem(violation({ blockedURI }), '/', true), blockedURI).toBeNull();
    }
    expect(blockedProblem(violation({ sourceFile: 'chrome-extension://abcdef/content.js' }), '/', true)).toBeNull();
    expect(blockedProblem(violation({ sourceFile: 'moz-extension://abcdef/content.js' }), '/', true)).toBeNull();
    // A report-only policy blocks nothing.
    expect(blockedProblem(violation({ disposition: 'report' }), '/', true)).toBeNull();
  });
});

describe('what the browser reports when a screen crashes', () => {
  it('sends the error and the page, without a query, and nothing offline', () => {
    expect(crashProblem(new TypeError("Cannot read properties of undefined (reading 'odds')"), '/packs/deuce?from=home', true)).toEqual({
      kind: 'crash',
      message: "TypeError: Cannot read properties of undefined (reading 'odds')",
      page: '/packs/deuce',
    });
    expect(crashProblem(new Error('Failed at https://api.ripwildcard.com/me?token=secret'), '/', true)!.message).toBe('Error: Failed at https://api.ripwildcard.com/me');
    expect(crashProblem('x'.repeat(500), '/', true)!.message).toHaveLength(300);
    expect(crashProblem(new Error('boom'), '/', false)).toBeNull();
  });
});
