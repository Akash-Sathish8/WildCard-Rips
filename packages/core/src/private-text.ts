/** Keeping who a player is out of what the team reads: alerts and logs name them by id. */
import type { Alert } from './context';

/** What can't be part of an email before its `@`. */
const BEFORE = /[\s<>()[\]{},;:"@]/;
const DOMAIN = /[\p{L}\p{N}.-]+/uy;

/**
 * Every email in `text`, cut to its first character and domain: `z***@example.com`. One pass: each
 * search stops at the `@` before it, so a long text of them costs no more than its length.
 */
export function maskEmails(text: string): string {
  let out = '';
  let done = 0;
  for (const at of text.matchAll(/@|%40/g)) {
    if (at.index < done) continue;
    let start = at.index;
    while (start > done && !BEFORE.test(text[start - 1]!)) start--;
    const from = at.index + at[0].length;
    DOMAIN.lastIndex = from;
    let domain = DOMAIN.exec(text)?.[0] ?? '';
    let end = domain.length;
    while (end > 0 && '.-'.includes(domain[end - 1]!)) end--;
    domain = domain.slice(0, end);
    const dot = domain.lastIndexOf('.');
    // Something before it, and a dot and a letter after: not `@ada`, not `pkg@1.2.3`.
    if (start === at.index || dot < 1 || !/\p{L}/u.test(domain.slice(dot))) {
      out += text.slice(done, from);
      done = from;
      continue;
    }
    out += `${text.slice(done, start)}${String.fromCodePoint(text.codePointAt(start)!)}***@${domain}`;
    done = from + domain.length;
  }
  return out + text.slice(done);
}

/** Values in one alert, and how deep they go: past either, `[cut]`. */
const MOST_VALUES = 5_000;
const MOST_DEPTH = 8;

/** An alert with the emails in it cut short. Never throws: what can't be read is left out, and the alert still goes. */
export function maskAlert(alert: Alert): Alert {
  let left = MOST_VALUES;
  const mask = (value: unknown, depth: number): unknown => {
    if (typeof value === 'string') return maskEmails(value);
    if (!value || typeof value !== 'object') return value;
    if (depth > MOST_DEPTH || left <= 0) return '[cut]';
    if (Array.isArray(value)) {
      const kept = value.slice(0, left);
      left -= kept.length;
      return [...kept.map((v) => mask(v, depth + 1)), ...(kept.length < value.length ? ['[cut]'] : [])];
    }
    if (![Object.prototype, null].includes(Object.getPrototypeOf(value) as object | null)) return value;
    const kept = Object.entries(value).slice(0, left);
    left -= kept.length;
    return Object.fromEntries(kept.map(([k, v]) => [maskEmails(k), mask(v, depth + 1)]));
  };
  try {
    return mask(alert, 0) as Alert;
  } catch {
    return { severity: alert.severity, code: alert.code, message: "This alert's details couldn't be read." };
  }
}
