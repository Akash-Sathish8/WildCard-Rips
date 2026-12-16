import { describe, expect, it } from 'vitest';
import type { Alert } from '@rip/core';
import { CLIENT_PROBLEM_EMAILS_PER_HOUR, ClientProblem, clientProblemAlerts } from '../src/client-problems';

const source = { userId: null, userAgent: 'Mozilla/5.0 (X11; Linux x86_64) Chrome/140' };

function sink() {
  const sent: Alert[] = [];
  const clock = { t: 1_000_000 };
  const tell = clientProblemAlerts({ send: (a) => void sent.push(a) }, () => clock.t);
  return { sent, clock, tell };
}

describe('problems a browser reports', () => {
  it('emails ops when the site policy blocks a payment host or anything while paying, once a day each', async () => {
    const { sent, clock, tell } = sink();
    // The night of 2026-12-11: Google Pay's logo and its frame, blocked on the Add funds sheet.
    expect(await tell({ kind: 'blocked', directive: 'img-src', url: 'https://content.whop.com/payment_methods/google-pay/submit_buttons/dark.svg?v=2', page: '/wallet?x=1', paying: true }, source)).toBe('told');
    expect(await tell({ kind: 'blocked', directive: 'frame-src', url: 'https://pay.google.com/gp/p/ui/payframe?origin=x', page: '/wallet', paying: true }, source)).toBe('told');
    expect(sent.map((a) => `${a.severity} ${a.code}`)).toEqual(['warning WEB_BLOCKED', 'warning WEB_BLOCKED']);
    expect(sent[0]!.message).toContain('https://content.whop.com (img-src)');
    expect(sent[0]!.message).toContain('while a pay sheet was open');
    // Only the origin and path travel: never a query string, on the blocked address or the page.
    expect(sent[0]!.data).toMatchObject({ origin: 'https://content.whop.com', path: '/payment_methods/google-pay/submit_buttons/dark.svg', page: '/wallet', paying: true, userAgent: source.userAgent });
    expect(JSON.stringify(sent)).not.toContain('?');
    // Every other player hitting the same block the same day: nothing more.
    for (let i = 0; i < 50; i++) expect(await tell({ kind: 'blocked', directive: 'img-src', url: 'https://content.whop.com/other.svg', paying: true }, source)).toBe('repeat');
    expect(sent).toHaveLength(2);
    // Still blocked tomorrow: said again.
    clock.t += 24 * 60 * 60_000 + 1;
    expect(await tell({ kind: 'blocked', directive: 'img-src', url: 'https://content.whop.com/other.svg', paying: true }, source)).toBe('told');
    // A payment provider's host is news even outside a pay sheet.
    expect(await tell({ kind: 'blocked', directive: 'script-src-elem', url: 'https://js.whop.com/new-sdk.js' }, source)).toBe('told');
  });

  it('only logs blocks that are not about paying, and ignores what is not a site resource', async () => {
    const { sent, tell } = sink();
    // A browser extension's script from its own host, nowhere near a pay sheet: logged once, no email.
    expect(await tell({ kind: 'blocked', directive: 'script-src', url: 'https://cdn.some-extension.example/inject.js', page: '/packs' }, source)).toBe('logged');
    expect(await tell({ kind: 'blocked', directive: 'script-src', url: 'https://cdn.some-extension.example/inject.js', page: '/packs' }, source)).toBe('repeat');
    expect(sent.map((a) => a.severity)).toEqual(['info']);
    // Not a resource the policy could allow, or not a report at all.
    for (const url of ['chrome-extension://abcdef/content.js', 'inline', 'eval', 'data', 'blob:https://ripwildcard.com/1', 'http://insecure.example/x.js', 'not a url']) {
      expect(await tell({ kind: 'blocked', directive: 'script-src', url, paying: true }, source), url).toBe('ignored');
    }
    expect(await tell({ kind: 'blocked', directive: 'made up; text', url: 'https://content.whop.com/x', paying: true }, source)).toBe('ignored');
    expect(sent).toHaveLength(1);
  });

  it('emails ops when a pay button fails, one email per kind of failure', async () => {
    const { sent, tell } = sink();
    expect(await tell({ kind: 'pay', step: 'wallet_art', message: 'https://content.whop.com', page: '/wallet' }, { userId: 'user-1', userAgent: null })).toBe('told');
    expect(await tell({ kind: 'pay', step: 'wallet_sheet', message: 'payment_request_failed: sheet 12345 did not open' }, source)).toBe('told');
    expect(await tell({ kind: 'pay', step: 'wallet_sheet', message: 'payment_request_failed: sheet 67890 did not open' }, source)).toBe('repeat');
    expect(sent.map((a) => `${a.severity} ${a.code}`)).toEqual(['warning WEB_PAY_PROBLEM', 'warning WEB_PAY_PROBLEM']);
    expect(sent[0]!.message).toBe("A pay button failed in a player's browser (wallet art): https://content.whop.com. (Reported by a browser; any text in it is the browser's, not ours.)");
    expect(sent[0]!.data).toMatchObject({ step: 'wallet_art', userId: 'user-1' });
  });

  it('emails ops when a screen crashes, one email per kind of crash', async () => {
    const { sent, tell } = sink();
    expect(await tell({ kind: 'crash', message: "TypeError: Cannot read properties of undefined (reading 'odds')", page: '/packs/42?x=1' }, source)).toBe('told');
    // The same crash on another pack, or a chunk with another hash, is the same kind.
    expect(await tell({ kind: 'crash', message: "TypeError: Cannot read properties of undefined (reading 'odds')", page: '/packs/7' }, source)).toBe('repeat');
    expect(await tell({ kind: 'crash', message: 'TypeError: Failed to fetch dynamically imported module: https://ripwildcard.com/assets/Vault-AbC12.js' }, source)).toBe('told');
    expect(await tell({ kind: 'crash', message: 'TypeError: Failed to fetch dynamically imported module: https://ripwildcard.com/assets/Vault-Zz99q.js' }, source)).toBe('repeat');
    expect(sent.map((a) => `${a.severity} ${a.code}`)).toEqual(['warning WEB_CRASH', 'warning WEB_CRASH']);
    expect(sent[0]!.data).toMatchObject({ page: '/packs/42' });
    expect(ClientProblem.safeParse({ kind: 'crash' }).success).toBe(false);
  });

  it('emails ops when a browser does not keep the session, once a day per browser', async () => {
    const { sent, tell } = sink();
    const iphoneSafari = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
    const instagram = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 357.0.0.25.101';
    expect(await tell({ kind: 'signin', step: 'not_kept', page: '/?x=1' }, { userId: null, userAgent: iphoneSafari })).toBe('told');
    expect(await tell({ kind: 'signin', step: 'not_kept' }, { userId: null, userAgent: iphoneSafari })).toBe('repeat');
    expect(await tell({ kind: 'signin', step: 'not_kept' }, { userId: null, userAgent: instagram })).toBe('told');
    expect(sent.map((a) => `${a.severity} ${a.code}`)).toEqual(['warning WEB_SIGNIN_NOT_KEPT', 'warning WEB_SIGNIN_NOT_KEPT']);
    expect(sent[0]!.message).toContain('Safari on iOS');
    expect(sent[1]!.data).toMatchObject({ browser: 'Instagram on iOS' });
    expect(sent[0]!.data).toMatchObject({ page: '/' });
    expect(ClientProblem.safeParse({ kind: 'signin', step: 'other' }).success).toBe(false);
  });

  it('a flood of made-up reports cannot use up the alert emails', async () => {
    const { sent, clock, tell } = sink();
    for (let i = 0; i < 200; i++) await tell({ kind: 'blocked', directive: 'img-src', url: `https://fake${i}.whop.com/x.png`, paying: true }, source);
    expect(sent.filter((a) => a.severity === 'warning')).toHaveLength(CLIENT_PROBLEM_EMAILS_PER_HOUR);
    // A real one in that hour is logged, and emailed once the hour has room again.
    expect(await tell({ kind: 'blocked', directive: 'frame-src', url: 'https://pay.google.com/gp/p/ui/payframe', paying: true }, source)).toBe('logged');
    clock.t += 61 * 60_000;
    expect(await tell({ kind: 'blocked', directive: 'frame-src', url: 'https://pay.google.com/gp/p/ui/payframe', paying: true }, source)).toBe('told');
  });

  it('a flood without an account cannot use up the emails a signed-in player\'s pay failure needs, nor can one account', async () => {
    const { sent, tell } = sink();
    for (let i = 0; i < 50; i++) await tell({ kind: 'crash', message: `x${'y'.repeat(i)}` }, source);
    expect(sent.filter((a) => a.severity === 'warning')).toHaveLength(CLIENT_PROBLEM_EMAILS_PER_HOUR);
    // One player flooding too: one email from them, then logged.
    for (let i = 0; i < 20; i++) await tell({ kind: 'crash', message: `z${'y'.repeat(i)}` }, { userId: 'flooder', userAgent: null });
    expect(sent.filter((a) => a.severity === 'warning')).toHaveLength(CLIENT_PROBLEM_EMAILS_PER_HOUR + 1);
    // A real player's Google Pay failure still reaches ops.
    expect(await tell({ kind: 'pay', step: 'wallet_sheet', message: 'payment_request_failed' }, { userId: 'player-2', userAgent: null })).toBe('told');
  });

  it('a failing alert never fails the report, and the body is bounded', async () => {
    const tell = clientProblemAlerts({
      send: () => {
        throw new Error('email down');
      },
    });
    expect(await tell({ kind: 'pay', step: 'whop_load' }, source)).toBe('told');
    expect(ClientProblem.safeParse({ kind: 'blocked', directive: 'img-src', url: `https://a.example/${'x'.repeat(600)}` }).success).toBe(false);
    expect(ClientProblem.safeParse({ kind: 'pay', step: 'anything' }).success).toBe(false);
    expect(ClientProblem.safeParse({ kind: 'other' }).success).toBe(false);
  });
});
