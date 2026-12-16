/**
 * Problems a player's browser reports from the web app (POST /client/problems): something the
 * site's own security policy (apps/web/public/_headers) blocked, a pay button that failed, or a
 * screen that crashed.
 *
 * Why: on 2026-12-11 that policy blocked Google Pay's logo and its frame. Players saw a blank
 * white bar that did nothing, and nothing on our side knew: the page loaded, the API answered,
 * every test passed. A browser is the only place that sees this, so the browser says so.
 *
 * Anyone can post here, so what gets through is narrow and bounded: a blocked address is cut to
 * its origin, each kind of problem emails ops once a day, and all of them together at most a few
 * times an hour (the rest are logged). A block is worth an email when it happened while paying or
 * names a payment provider's host; anything else (mostly browser extensions) is logged only.
 */
import { z } from 'zod';
import type { AlertSink } from '@rip/core';

const text = (max: number) => z.string().trim().max(max);

export const ClientProblem = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('blocked'),
    /** The policy directive that refused it: `img-src`, `frame-src`, … */
    directive: text(40),
    /** What was blocked (only its origin is kept). */
    url: text(500),
    /** The app path it happened on. */
    page: text(120).optional(),
    /** A pay sheet (Add funds, Deposit and Rip) was open. */
    paying: z.boolean().optional(),
  }),
  z.object({
    kind: z.literal('pay'),
    /** Which part failed: the wallet button's logo, its sheet, its setup, Whop's script. */
    step: z.enum(['wallet_art', 'wallet_sheet', 'wallet_setup', 'whop_load']),
    message: text(300).optional(),
    page: text(120).optional(),
  }),
  z.object({
    kind: z.literal('signin'),
    /** Signed in, and the very next request came back signed out: the browser didn't keep the session cookie. */
    step: z.enum(['not_kept']),
    page: text(120).optional(),
  }),
  z.object({
    kind: z.literal('crash'),
    /** A screen threw while rendering and the player got "Something went wrong": the error's name and message. */
    message: text(300),
    page: text(120).optional(),
  }),
]);
export type ClientProblem = z.infer<typeof ClientProblem>;

/** Hosts money moves through: a block on one of these is news even outside a pay sheet. */
const PAYMENT_HOSTS = ['whop.com', 'whop.tw', 'google.com', 'gstatic.com', 'apple.com', 'cdn-apple.com', 'paypal.com', 'paypalobjects.com', 'braintreegateway.com', 'braintree-api.com', 'basistheory.com'];

/** The same problem emails ops again this often. */
const TELL_EVERY_MS = 24 * 60 * 60_000;
/**
 * Emails an hour for browser reports: a flood of made-up reports must not use up the alert emails
 * money alerts need. Signed-in players' reports have their own hour's budget, one email per player
 * an hour, so nobody without an account can use up the budget real pay failures arrive on (paying
 * needs an account), and one account can't either.
 */
export const CLIENT_PROBLEM_EMAILS_PER_HOUR = 6;
const HOUR_MS = 60 * 60_000;
const KINDS_REMEMBERED = 1000;

export type ClientProblemOutcome = 'told' | 'logged' | 'repeat' | 'ignored';

export interface ClientProblemSource {
  userId: string | null;
  userAgent: string | null;
}

/** The browser, roughly, from its user agent: in-app browsers first (they embed Safari's or Chrome's name). */
export function browserFamily(userAgent: string | null): string {
  const ua = userAgent ?? '';
  const families: [RegExp, string][] = [
    [/Instagram/i, 'Instagram'],
    [/FBAN|FBAV|FB_IAB|FBIOS|FB4A/i, 'Facebook'],
    [/musical_ly|BytedanceWebview|TikTok/i, 'TikTok'],
    [/Snapchat/i, 'Snapchat'],
    [/Barcelona/i, 'Threads'],
    [/Twitter/i, 'X'],
    [/CriOS|Chrome\//i, 'Chrome'],
    [/FxiOS|Firefox\//i, 'Firefox'],
    [/Version\/[\d.]+.*Safari\//i, 'Safari'],
  ];
  const named = families.find(([re]) => re.test(ua))?.[1] ?? 'other';
  const platform = /iPhone|iPad|iPod/i.test(ua) ? 'iOS' : /Android/i.test(ua) ? 'Android' : /Macintosh/i.test(ua) ? 'Mac' : /Windows/i.test(ua) ? 'Windows' : '';
  return platform ? `${named} on ${platform}` : named;
}

/** Path only: no query, no fragment (a report never carries what a URL's query might). */
const pathOnly = (page: string | undefined): string | null => (page ? page.split(/[?#]/)[0]!.slice(0, 120) : null);

export function clientProblemAlerts(alerts: AlertSink, now: () => number = Date.now): (problem: ClientProblem, source: ClientProblemSource) => Promise<ClientProblemOutcome> {
  const toldAt = new Map<string, number>();
  const emailedAt = { anonymous: [] as number[], players: [] as number[] };
  const playerEmailedAt = new Map<string, number>();

  return async (problem, source) => {
    let kind: string;
    let worthAnEmail: boolean;
    let code: string;
    let message: string;
    let data: Record<string, unknown>;

    if (problem.kind === 'blocked') {
      const directive = problem.directive.toLowerCase();
      if (!/^[a-z]+-src(-elem|-attr)?$/.test(directive)) return 'ignored';
      let blocked: URL;
      try {
        blocked = new URL(problem.url);
      } catch {
        return 'ignored';
      }
      // Extensions, inline scripts and data: URLs are not something the site's policy should allow.
      if (blocked.protocol !== 'https:' || !/^[a-z0-9.-]+$/i.test(blocked.hostname)) return 'ignored';
      const host = blocked.hostname.toLowerCase();
      const paymentHost = PAYMENT_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
      const paying = problem.paying === true;
      kind = `blocked ${directive} ${host}`;
      worthAnEmail = paying || paymentHost;
      code = 'WEB_BLOCKED';
      message = `The site's security policy blocked https://${host} (${directive}) in a player's browser${paying ? ' while a pay sheet was open' : ''}. If the app needs it, allow it in apps/web/public/_headers and deploy the web app; if it is a browser extension's, ignore this.`;
      data = { directive, origin: `https://${host}`, path: blocked.pathname.slice(0, 200), page: pathOnly(problem.page), paying };
    } else if (problem.kind === 'signin') {
      // One kind per browser family: a new one (an app's in-app browser, a Safari release) emails again.
      const family = browserFamily(source.userAgent);
      kind = `signin ${problem.step} ${family}`;
      worthAnEmail = true;
      code = 'WEB_SIGNIN_NOT_KEPT';
      message = `A player signed in, and their browser (${family}) didn't keep the session: they are back at Sign in. If more follow, sign in on that browser and look at the session cookie (2026-12-13 was the same kind of thing).`;
      data = { step: problem.step, browser: family, page: pathOnly(problem.page) };
    } else if (problem.kind === 'crash') {
      // One kind per error, whatever chunk, id or number it names.
      const words = problem.message.replace(/\/assets\/\S+|[0-9a-f]{8}-[0-9a-f-]{27}|\d+/gi, '#').slice(0, 120);
      kind = `crash ${words}`;
      worthAnEmail = true;
      code = 'WEB_CRASH';
      message = `A screen crashed in a player's browser ("Something went wrong") on ${pathOnly(problem.page) ?? 'a page'}: ${problem.message}`;
      data = { message: problem.message, page: pathOnly(problem.page) };
    } else {
      const words = (problem.message ?? '').replace(/[0-9a-f]{8}-[0-9a-f-]{27}|\d+/gi, '#').slice(0, 80);
      kind = `pay ${problem.step} ${words}`;
      worthAnEmail = true;
      code = 'WEB_PAY_PROBLEM';
      message = `A pay button failed in a player's browser (${problem.step.replace('_', ' ')})${problem.message ? `: ${problem.message}` : ''}.`;
      data = { step: problem.step, message: problem.message ?? null, page: pathOnly(problem.page) };
    }
    data = { ...data, userId: source.userId, userAgent: source.userAgent?.slice(0, 200) ?? null };
    // Its words came from a browser, and anyone can post here: never read them as ours.
    message = `${message} (Reported by a browser; any text in it is the browser's, not ours.)`;

    const t = now();
    if (t - (toldAt.get(kind) ?? Number.NEGATIVE_INFINITY) < TELL_EVERY_MS) return 'repeat';
    const pool = source.userId ? 'players' : 'anonymous';
    emailedAt[pool] = emailedAt[pool].filter((at) => t - at < HOUR_MS);
    for (const [id, at] of playerEmailedAt) if (t - at >= HOUR_MS) playerEmailedAt.delete(id);
    const email = worthAnEmail && emailedAt[pool].length < CLIENT_PROBLEM_EMAILS_PER_HOUR && !(source.userId && playerEmailedAt.has(source.userId));
    // Over the hour's cap it is logged now and not remembered, so it is emailed once there is room.
    if (email || !worthAnEmail) {
      toldAt.delete(kind);
      toldAt.set(kind, t);
      if (toldAt.size > KINDS_REMEMBERED) toldAt.delete(toldAt.keys().next().value!);
    }
    if (email) {
      emailedAt[pool].push(t);
      if (source.userId) playerEmailedAt.set(source.userId, t);
    }
    try {
      await alerts.send({ severity: email ? 'warning' : 'info', code, message, data });
    } catch {
      // A report that can't be passed on is lost; the player's request is not.
    }
    return email ? 'told' : 'logged';
  };
}
