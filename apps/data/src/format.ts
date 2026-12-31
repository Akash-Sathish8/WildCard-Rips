/** Numbers as the dashboard prints them. */
const whole = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });

export const count = (n: number | null | undefined): string => (n === null || n === undefined ? '–' : whole.format(n));
/** "1 player", "2 players", "– players". */
export const many = (n: number | null | undefined, one: string, more = `${one}s`): string => `${count(n)} ${n === 1 ? one : more}`;

/** $1,234 · $12.50 when there are cents and it is small. */
export function money(cents: number | null | undefined, opts: { compact?: boolean; cents?: boolean } = {}): string {
  if (cents === null || cents === undefined) return '–';
  const dollars = cents / 100;
  const sign = dollars < 0 ? '−' : '';
  const abs = Math.abs(dollars);
  // 30.0 reads as 30, 1.50 as 1.5.
  const trim = (text: string): string => (text.includes('.') ? text.replace(/0+$/, '').replace(/\.$/, '') : text);
  if (opts.compact && abs >= 1_000_000) return `${sign}$${trim((abs / 1_000_000).toFixed(abs >= 10_000_000 ? 1 : 2))}M`;
  if (opts.compact && abs >= 10_000) return `${sign}$${trim((abs / 1000).toFixed(abs >= 100_000 ? 0 : 1))}K`;
  const digits = opts.cents ?? (abs < 100 && abs % 1 !== 0) ? 2 : 0;
  return `${sign}$${abs.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
}

export const pct = (ratio: number | null | undefined, digits = 1): string => (ratio === null || ratio === undefined ? '–' : `${(ratio * 100).toFixed(digits)}%`);

/** 45 s · 3 min 20 s · 2.4 h · 3.1 days */
export function duration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined) return '–';
  const p = durationParts(seconds);
  return `${p.main} ${p.unit}`;
}

export function durationParts(seconds: number): { main: string; unit: string } {
  const s = Math.max(seconds, 0);
  if (s < 90) return { main: String(Math.round(s)), unit: 's' };
  if (s < 5400) return { main: (s / 60).toFixed(s < 600 ? 1 : 0), unit: 'min' };
  if (s < 172_800) return { main: (s / 3600).toFixed(1), unit: 'h' };
  return { main: (s / 86_400).toFixed(1), unit: 'days' };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** 2026-12-11 → Dec 11 (with the year when asked). */
export function day(iso: string | null | undefined, year = false): string {
  if (!iso) return '–';
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return `${MONTHS[(m ?? 1) - 1]} ${d}${year ? `, ${y}` : ''}`;
}
export const month = (iso: string): string => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;

/** The label under a time bucket. */
export const bucketLabel = (bucket: string, grain: 'day' | 'week' | 'month'): string => (grain === 'month' ? month(bucket) : day(bucket));

export const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const hour = (h: number): string => (h === 0 ? '12a' : h < 12 ? `${h}a` : h === 12 ? '12p' : `${h - 12}p`);

/** Axis ticks: in full under $10,000, compact above. */
export const axisMoney = (cents: number, max: number): string => money(cents, { compact: Math.abs(max) >= 1_000_000 });

const EASTERN = { timeZone: 'America/New_York' } as const;
const clock = new Intl.DateTimeFormat('en-US', { ...EASTERN, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
/** An instant in Eastern time: "Dec 11, 3:42 PM". */
export const time = (iso: string | null | undefined): string => (iso ? clock.format(new Date(iso)) : '–');

/** "just now", "4 min ago", "3 hours ago", "2 days ago". */
export function ago(iso: string, now: number): string {
  const min = Math.max(0, (now - Date.parse(iso)) / 60_000);
  if (min < 1) return 'just now';
  if (min < 90) return `${Math.round(min)} min ago`;
  if (min < 48 * 60) return `${Math.round(min / 60)} hours ago`;
  return `${Math.round(min / 1440)} days ago`;
}

const CATEGORIES: Record<string, string> = { fragrances: 'Fragrance', lego: 'LEGO' };
export const words = (text: string | null | undefined): string => (text ? text.charAt(0).toUpperCase() + text.slice(1).replace(/_/g, ' ') : '–');
/** "Fragrance", or "Fragrance, Him" when the category has shelves. */
export const category = (name: string, shelf?: string | null): string => `${CATEGORIES[name] ?? words(name)}${shelf ? `, ${words(shelf)}` : ''}`;

const MS_DAY = 86_400_000;
const toDay = (ms: number): string => new Date(ms).toISOString().slice(0, 10);
/** The Monday of the week a day falls in. */
export function mondayOf(iso: string): string {
  const ms = Date.parse(`${iso}T00:00:00Z`);
  return toDay(ms - ((new Date(ms).getUTCDay() + 6) % 7) * MS_DAY);
}

/** Every day, week (its Monday) or month (its first) from one day to another: a time axis has no missing steps. */
export function buckets(from: string, to: string, grain: 'day' | 'week' | 'month'): string[] {
  const out: string[] = [];
  if (grain === 'month') {
    let [y, m] = [Number(from.slice(0, 4)), Number(from.slice(5, 7))];
    while (`${y}-${String(m).padStart(2, '0')}` <= to.slice(0, 7) && out.length < 600) {
      out.push(`${y}-${String(m).padStart(2, '0')}-01`);
      if (++m > 12) [y, m] = [y + 1, 1];
    }
    return out;
  }
  const step = grain === 'week' ? 7 : 1;
  const end = Date.parse(`${to}T00:00:00Z`);
  for (let at = Date.parse(`${grain === 'week' ? mondayOf(from) : from}T00:00:00Z`); at <= end && out.length < 1200; at += step * MS_DAY) out.push(toDay(at));
  return out;
}
