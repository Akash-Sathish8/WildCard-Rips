/** Keeping who a player is out of what the team reads: alerts, logs and errors name them by id. */

/** Every email in `text`, cut to its first letter and domain: `z***@example.com`. */
export function maskEmails(text: string): string {
  return text.replace(/([A-Za-z0-9])[A-Za-z0-9._%+'-]*@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)/g, '$1***@$2');
}

/** `text` without `values` (whole words, in any case): what we sent a provider that its answer may repeat. */
export function withoutValues(text: string, values: readonly string[]): string {
  // The longest first, so a value inside another doesn't leave the rest of it behind.
  const found = [...new Set(values)].filter((v) => v.trim().length > 1).sort((a, b) => b.length - a.length);
  if (!found.length) return text;
  const any = found.map((v) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  return text.replace(new RegExp(`(?<!\\w)(?:${any})(?!\\w)`, 'gi'), '[removed]');
}

/** `value` with `change` applied to every string in it, in arrays and plain objects too. */
export function mapStrings<T>(value: T, change: (text: string) => string): T {
  if (typeof value === 'string') return change(value) as T;
  if (Array.isArray(value)) return value.map((v: unknown) => mapStrings(v, change)) as T;
  if (value && typeof value === 'object' && [Object.prototype, null].includes(Object.getPrototypeOf(value) as object | null)) {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, mapStrings(v as unknown, change)])) as T;
  }
  return value;
}
