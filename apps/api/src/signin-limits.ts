/**
 * What one network (an IP, or an IPv6 /64) may do to sign in: enough for a crowd behind one shared
 * address. What one email gets (auth.ts) doesn't depend on these.
 */
import { DomainError, type AlertSink } from '@rip/core';
import { CODE_TTL_MS } from './auth';

const MINUTE_MS = 60_000;
export const QUARTER_HOUR_MS = 15 * MINUTE_MS;

/** Starts, code checks, and Apple or Google sign-ins, each, per 15 minutes. */
export const SIGNINS_PER_NETWORK = 600;
/** Starts for one email from one network, per 15 minutes. */
export const STARTS_PER_EMAIL = 10;
/** Password resets, and reports, per 15 minutes. */
export const OTHERS_PER_NETWORK = 100;
/** Asks that can send an email: starts and resets together. The Worker's EMAIL_LIMIT sits above it. */
export const EMAILS_PER_NETWORK_MINUTE = 200;
export const EMAILS_PER_NETWORK_DAY = 1_200;

/** Keys each limit remembers. Set on every limiter: @fastify/rate-limit doesn't pass its own on, and defaults to 5,000. */
export const LIMIT_KEYS = 100_000;

/**
 * At most `max` in any `windowMs`, wherever it starts (a fixed window allows two lots back to back).
 * In memory, so for one API instance.
 */
export class RollingLimit {
  /** When each key's counted tries were, oldest first; the key counted longest ago comes first. */
  private readonly seen = new Map<string, number[]>();
  constructor(
    private readonly max: number,
    private readonly windowMs: number,
  ) {}

  /** How long until another try would be let through: 0 now. Counts nothing. */
  waitMs(key: string, now: number): number {
    const times = this.seen.get(key);
    const blocking = times?.[times.length - this.max];
    return blocking === undefined ? 0 : Math.max(0, blocking + this.windowMs - now);
  }

  count(key: string, now: number): void {
    const times = this.seen.get(key) ?? [];
    while (times.length && times[0]! + this.windowMs <= now) times.shift();
    times.push(now);
    this.seen.delete(key);
    this.seen.set(key, times);
    // Keys with nothing left in the window go, and past LIMIT_KEYS the one counted longest ago.
    for (const [oldest, at] of this.seen) {
      if (this.seen.size <= LIMIT_KEYS && at.at(-1)! + this.windowMs > now) break;
      this.seen.delete(oldest);
    }
  }
}

export const longestWait = (limits: RollingLimit[], key: string, now: number): number => Math.max(...limits.map((l) => l.waitMs(key, now)));

/** The other way in. Counted apart, so it may still work; it can be limited too, so it isn't promised. */
export type OtherWay = 'social' | 'email';

function inWords(ms: number): string {
  const minutes = Math.ceil(ms / MINUTE_MS);
  if (minutes <= 1) return 'in a minute';
  return minutes < 120 ? `in ${minutes} minutes` : `in ${Math.ceil(minutes / 60)} hours`;
}

/** A refused sign-in: when to try again and what else to try. `forCode`: a code was being entered, and it may be over by then. */
export function signInRefused(why: string, retryInMs: number, instead: OtherWay, forCode = false): DomainError {
  const newCode = !forCode ? null : retryInMs >= CODE_TTL_MS ? 'needed' : 'maybe';
  const code = newCode === 'needed' ? ' with a new code' : newCode === 'maybe' ? ' (you may need a new code)' : '';
  const other = instead === 'social' ? 'try Apple or Google' : 'try your email';
  return new DomainError('RATE_LIMITED', `${why} Try again ${inWords(retryInMs)}${code}, or ${other}.`, {
    retryAfterSeconds: Math.max(1, Math.ceil(retryInMs / 1000)),
    instead,
    ...(newCode ? { newCode } : {}),
  });
}

/** Different emails one network's limits refuse, within 15 minutes, before ops hear. */
export const REFUSED_EMAILS_ALERT = 10;

/**
 * Tells ops when a network's limits refuse many different emails. At most one alert every 15
 * minutes, whatever the network. `email` is null for Apple and Google, whose tokens aren't read
 * before the limit: those are only attempts, since one browser trying again looks like many.
 */
export function refusedCrowdAlert(alerts: AlertSink, now: () => number = Date.now): (network: string, email: string | null) => void {
  const networks = new Map<string, { since: number; emails: Set<string>; attempts: number }>();
  let toldAt = Number.NEGATIVE_INFINITY;
  return (network, email) => {
    const t = now();
    let seen = networks.get(network);
    if (!seen || t - seen.since >= QUARTER_HOUR_MS) {
      if (networks.size >= LIMIT_KEYS) networks.clear();
      seen = { since: t, emails: new Set(), attempts: 0 };
      networks.set(network, seen);
    }
    seen.attempts++;
    if (email && seen.emails.size < REFUSED_EMAILS_ALERT) seen.emails.add(email);
    if (seen.emails.size < REFUSED_EMAILS_ALERT || t - toldAt < QUARTER_HOUR_MS) return;
    toldAt = t;
    const { attempts } = seen;
    void (async () =>
      alerts.send({
        severity: 'warning',
        code: 'SIGNIN_NETWORK_LIMITED',
        message: `Sign-ins refused for ${REFUSED_EMAILS_ALERT} or more different emails on one network (${attempts} attempts so far). It may be a real crowd: runbook 5.3.`,
        data: { network, attempts },
      }))().catch(() => undefined);
  };
}
