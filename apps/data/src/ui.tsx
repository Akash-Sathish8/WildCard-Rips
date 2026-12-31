import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import type { Attention, Compared } from '@rip/data/queries';
import type { Loaded } from './api';
import { Spark } from './charts';

const PATHS = {
  overview: 'M4 13h6V4H4zM14 20h6v-9h-6zM4 20h6v-3H4zM14 7h6V4h-6z',
  money: 'M3 7h18v11H3zM3 11h18M7 15h3',
  profit: 'M4 19h16M7 19v-6M12 19V9M17 19V5',
  packs: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9',
  players: 'M9 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M16 4.5a3.5 3.5 0 010 6.5M18 14.5c1.900 1 3 3 3 5.500',
  growth: 'M4 17l6-6 4 4 6-7M15 8h5v5',
  operations: 'M4 6h16M4 12h16M4 18h10M18 16v4M16 18h4',
  data: 'M4 6c0-1.700 3.600-3 8-3s8 1.300 8 3-3.600 3-8 3-8-1.300-8-3zM4 6v12c0 1.700 3.600 3 8 3s8-1.300 8-3V6M4 12c0 1.700 3.600 3 8 3s8-1.300 8-3',
  refresh: 'M20 11a8 8 0 10-2.300 6.300M20 5v6h-6',
  alert: 'M12 4l9 16H3zM12 10v4M12 17v.1',
  critical: 'M12 3a9 9 0 100 18 9 9 0 000-18zM12 8v5M12 16v.1',
  check: 'M12 3a9 9 0 100 18 9 9 0 000-18zM8 12.500l2.700 2.500L16 9.500',
  down: 'M12 4v11M7 11l5 5 5-5M5 20h14',
  info: 'M12 3a9 9 0 100 18 9 9 0 000-18zM12 11v5M12 8v.1',
} as const;
export type IconName = keyof typeof PATHS;
export const Icon = ({ name, size = 18 }: { name: IconName; size?: number }) => (
  <svg className={`icon icon-${name}`} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={PATHS[name]} /></svg>
);

export function Card({ title, about, tools, children, wide, flush }: { title: string; about?: ReactNode; tools?: ReactNode; children: ReactNode; wide?: boolean; flush?: boolean }) {
  return (
    <section className={`card${wide ? ' wide' : ''}${flush ? ' flush' : ''}`} aria-label={title}>
      <header><div><h2>{title}</h2>{about && <p>{about}</p>}</div>{tools && <div className="tools">{tools}</div>}</header>
      {children}
    </section>
  );
}

/** What a number means, on hover, focus or tap. */
export const Info = ({ text }: { text: string }) => (
  <button type="button" className="info" aria-label={text}><Icon name="info" size={14} /><span role="tooltip">{text}</span></button>
);

/** `neutral`: more is neither good nor bad (withdrawals), so it takes no colour. */
export function Delta({ now, format, points, neutral }: { now: Compared; format: (n: number | null) => string; points?: boolean; neutral?: boolean }) {
  if (now.prev === null || now.value === null) return <span className="delta">No earlier period</span>;
  const diff = now.value - now.prev;
  if (diff === 0) return <span className="delta">Same as before</span>;
  // From nothing, or from a loss, a percentage says nothing.
  const change = points ? `${Math.abs(diff * 100).toFixed(1)} pts` : now.prev > 0 && now.value >= 0 ? `${Math.abs((diff / now.prev) * 100).toFixed(Math.abs(diff / now.prev) < 0.1 ? 1 : 0)}%` : null;
  return <span className="delta"><b className={neutral ? undefined : diff > 0 ? 'up' : 'down'}>{diff > 0 ? '↑' : '↓'} {change ?? format(Math.abs(diff))}</b> from {format(now.prev)}</span>;
}

export function Tile({ label, about, now, value, note, format, spark, points, neutral }: { label: string; about?: string; now?: Compared; value?: string; note?: ReactNode; format?: (n: number | null) => string; spark?: number[]; points?: boolean; neutral?: boolean }) {
  return (
    <div className="tile" role="group" aria-label={label}>
      <div className="tile-label">{label}{about && <Info text={about} />}</div>
      <div className="tile-value">{value ?? format!(now!.value)}</div>
      {now ? <Delta now={now} format={format!} points={points} neutral={neutral} /> : note ? <span className="delta">{note}</span> : null}
      {spark && <Spark values={spark} />}
    </div>
  );
}

export interface Column<T> {
  label: string;
  cell: (row: T) => ReactNode;
  right?: boolean;
  /** Makes the column sortable: by this value, or by the page when the table has `onSort`. */
  sort?: ((row: T) => number | string | null) | string;
}
export function Table<T>({ rows, columns, id, first = 10, empty = 'Nothing in this period', sorted, onSort }: { rows: T[]; columns: Column<T>[]; id: (row: T) => string; first?: number; empty?: string; sorted?: string; onSort?: (by: string) => void }) {
  const [all, setAll] = useState(false);
  const [by, setBy] = useState<{ i: number; up: boolean } | null>(null);
  if (!rows.length) return <div className="empty">{empty}</div>;
  let list = rows;
  const value = by && columns[by.i]?.sort;
  if (by && typeof value === 'function') {
    list = [...rows].sort((a, b) => {
      const [x, y] = [value(a), value(b)];
      if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1; // Blanks last either way.
      return (x < y ? -1 : x > y ? 1 : 0) * (by.up ? 1 : -1);
    });
  }
  const shown = all ? list : list.slice(0, first);
  return (
    <>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              {columns.map((c, i) => {
                const on = typeof c.sort === 'string' ? sorted === c.sort : by?.i === i;
                const up = typeof c.sort !== 'string' && by?.up;
                return (
                  <th key={c.label} className={c.right ? 'r' : undefined} aria-sort={on ? (up ? 'ascending' : 'descending') : undefined}>
                    {c.sort ? <button type="button" onClick={() => (typeof c.sort === 'string' ? onSort?.(c.sort) : setBy({ i, up: by?.i === i ? !by.up : false }))}>{c.label}<span aria-hidden>{on ? (up ? ' ↑' : ' ↓') : ''}</span></button> : c.label}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>{shown.map((r) => <tr key={id(r)}>{columns.map((c) => <td key={c.label} className={c.right ? 'r' : undefined}>{c.cell(r)}</td>)}</tr>)}</tbody>
        </table>
      </div>
      {rows.length > first && <button type="button" className="more" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${rows.length}`}</button>}
    </>
  );
}

const TONES: Record<string, 'good' | 'warning' | 'critical' | 'plain'> = {
  succeeded: 'good', arrived: 'good', delivered: 'good', active: 'good',
  pending: 'warning', waiting: 'warning', requested: 'warning', paused: 'warning', cooling: 'warning',
  unfinished: 'plain', failed: 'critical', rejected: 'critical', returned: 'critical',
};
export const Badge = ({ of, children, tone }: { of?: string | null; children?: ReactNode; tone?: 'good' | 'warning' | 'critical' | 'plain' }) => (
  <span className={`badge ${tone ?? TONES[of ?? ''] ?? 'plain'}`}><i />{children ?? (of ? of.charAt(0).toUpperCase() + of.slice(1).replace(/_/g, ' ') : '–')}</span>
);

export const PlayerLink = ({ id }: { id: string | null }) => (id ? <Link className="key" to={{ pathname: `/players/${id}`, search: window.location.search }}>{id.slice(0, 8)}</Link> : <>–</>);

export function Tabs<K extends string>({ label, tabs, value, onChange }: { label: string; tabs: readonly { key: K; label: string }[]; value: K; onChange: (key: K) => void }) {
  return <div className="tabs" role="group" aria-label={label}>{tabs.map((t) => <button key={t.key} type="button" aria-pressed={t.key === value} onClick={() => onChange(t.key)}>{t.label}</button>)}</div>;
}
export const TableToggle = ({ on, set }: { on: boolean; set: (on: boolean) => void }) => <button type="button" className="ghost" aria-pressed={on} onClick={() => set(!on)}>{on ? 'Chart' : 'Table'}</button>;

export function NeedsAttention({ list, search }: { list: Attention[]; search: string }) {
  if (!list.length) return <div className="calm"><Icon name="check" /> Nothing needs you right now</div>;
  return (
    <ul className="alerts">
      {list.map((a) => (
        <li key={a.title + a.detail}>
          <Link to={{ pathname: a.to, search }} className={a.level}><Icon name={a.level === 'critical' ? 'critical' : 'alert'} /><span><b>{a.title}</b><small>{a.detail}</small></span></Link>
        </li>
      ))}
    </ul>
  );
}

/** The page once it has something to show; until then its outline, or what went wrong. */
export function Ready<T>({ of, children }: { of: Loaded<T>; children: (data: T) => ReactNode }) {
  if (of.data === undefined) return of.error ? <Failed text={of.error} /> : <div className="loading" role="status" aria-label="Loading"><div /><div /><div /></div>;
  return (
    <>
      {of.error && <Failed text={of.error} />}
      <div className="page" aria-busy={of.loading}>{children(of.data)}</div>
    </>
  );
}
export const Failed = ({ text }: { text: string }) => <div className="banner critical" role="alert"><Icon name="critical" /><span>{text}</span><button type="button" onClick={() => window.location.reload()}>Reload</button></div>;
