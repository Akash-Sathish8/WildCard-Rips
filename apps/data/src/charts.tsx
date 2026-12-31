import { useEffect, useId, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import type { Grain } from '@rip/data/queries';
import { DOW, bucketLabel, count, day, hour } from './format';
import { Table } from './ui';

/** The width an element really has. */
function useWidth(): [(el: HTMLElement | null) => void, number] {
  const [el, ref] = useState<HTMLElement | null>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!el) return;
    const seen = new ResizeObserver(([entry]) => setWidth(Math.floor(entry!.contentRect.width)));
    seen.observe(el);
    return () => seen.disconnect();
  }, [el]);
  return [ref, width];
}

/** Round steps that cover the values, always through zero. */
export function ticks(min: number, max: number, whole = false): number[] {
  const span = Math.max(max, 0) - Math.min(min, 0) || 1;
  const rough = span / 4;
  const size = 10 ** Math.floor(Math.log10(rough));
  let step = [1, 2, 2.5, 5, 10].map((m) => m * size).find((s) => s >= rough)!;
  if (whole) step = Math.max(1, Math.ceil(step));
  const out: number[] = [];
  for (let i = Math.floor(Math.min(min, 0) / step); i * step < Math.max(max, 0) + step; i++) out.push(i * step + 0);
  return out;
}

export interface Line {
  label: string;
  /** A CSS colour variable: `--s1`… */
  color: string;
  /** One per bucket. */
  values: number[];
  /** Drawn below zero (money going out). The value itself stays positive in words. */
  down?: boolean;
}

/** A bar rounded only at the end that carries the value. */
function bar(x: number, w: number, base: number, end: number): string {
  const r = Math.min(4, w / 2, Math.abs(end - base));
  const s = end < base ? 1 : -1;
  return `M${x},${base}V${end + s * r}Q${x},${end} ${x + r},${end}H${x + w - r}Q${x + w},${end} ${x + w},${end + s * r}V${base}Z`;
}

export function Legend({ lines }: { lines: Pick<Line, 'label' | 'color'>[] }) {
  return (
    <ul className="legend">
      {lines.map((l) => <li key={l.label}><i style={{ background: `var(${l.color})` }} />{l.label}</li>)}
    </ul>
  );
}

export interface TimeChartProps {
  title: string;
  buckets: string[];
  grain: Grain;
  lines: Line[];
  kind?: 'bars' | 'line';
  format: (n: number, max?: number) => string;
  whole?: boolean;
  height?: number;
  /** The numbers as a table instead. */
  table?: boolean;
  /** Today: the last bar isn't finished, and says so. */
  asOf: string;
}

const bucketEnd = (bucket: string, grain: Grain): string => {
  const d = new Date(`${bucket}T00:00:00Z`);
  if (grain === 'month') d.setUTCMonth(d.getUTCMonth() + 1, 0);
  else if (grain === 'week') d.setUTCDate(d.getUTCDate() + 6);
  return d.toISOString().slice(0, 10);
};

export function TimeChart({ title, buckets, grain, lines, kind = 'bars', format, whole, height = 248, table, asOf }: TimeChartProps) {
  const [box, width] = useWidth();
  const [at, setAt] = useState<number | null>(null);
  const hint = useId();
  const name = (b: string): string => `${grain === 'week' ? 'Week of ' : ''}${bucketLabel(b, grain)}${asOf >= b && asOf <= bucketEnd(b, grain) ? ', so far' : ''}`;
  if (table) {
    return (
      <Table
        rows={buckets.map((b, i) => ({ b, i })).reverse()} id={(r) => r.b} first={14}
        columns={[{ label: grain === 'day' ? 'Day' : grain === 'week' ? 'Week' : 'Month', cell: (r) => name(r.b) }, ...lines.map((l) => ({ label: l.label, right: true, cell: (r: { i: number }) => format(l.values[r.i] ?? 0) }))]}
      />
    );
  }
  if (!lines.some((l) => l.values.some((v) => v !== 0))) return <div className="empty" style={{ height }}>Nothing in this period</div>;

  const signed = lines.map((l) => l.values.map((v) => (l.down ? -v : v)));
  const highs = buckets.map((_, i) => (kind === 'bars' ? signed.reduce((t, s) => t + Math.max(s[i] ?? 0, 0), 0) : Math.max(...signed.map((s) => s[i] ?? 0))));
  const lows = buckets.map((_, i) => (kind === 'bars' ? signed.reduce((t, s) => t + Math.min(s[i] ?? 0, 0), 0) : Math.min(...signed.map((s) => s[i] ?? 0))));
  const marks = ticks(Math.min(...lows), Math.max(...highs), whole);
  const [low, high] = [marks[0]!, marks.at(-1)!];
  const outward = lines.some((l) => l.down);
  const label = (t: number): string => format(outward ? Math.abs(t) : t, Math.max(high, -low));
  const left = Math.max(...marks.map((t) => label(t).length)) * 6.6 + 12;
  const [top, bottom] = [8, 26];
  const plotW = Math.max(width - left, 1);
  const y = (v: number): number => top + ((high - v) / (high - low)) * (height - top - bottom);
  const band = plotW / buckets.length;
  const mid = (i: number): number => left + band * (i + 0.5);
  const barW = Math.max(Math.min(24, band * 0.68), 1.5);
  const every = Math.max(1, Math.ceil(68 / band));
  const pick = (e: PointerEvent<SVGSVGElement>) => {
    const x = e.clientX - e.currentTarget.getBoundingClientRect().left - left;
    setAt(Math.min(Math.max(Math.floor(x / band), 0), buckets.length - 1));
  };
  const keys = (e: KeyboardEvent) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (e.key === 'Escape') setAt(null);
    if (!step) return;
    e.preventDefault();
    setAt((i) => Math.min(Math.max((i ?? (step > 0 ? -1 : buckets.length)) + step, 0), buckets.length - 1));
  };
  const open = at !== null && at < buckets.length ? at : null;

  return (
    <div className="chart" ref={box} style={{ height }}>
      {width > 0 && (
        <svg
          width={width} height={height} role="img" aria-label={`${title}. Use the arrow keys to read each value.`} aria-describedby={hint} tabIndex={0}
          onPointerMove={pick} onPointerDown={pick} onPointerLeave={() => setAt(null)} onKeyDown={keys} onBlur={() => setAt(null)}
        >
          {marks.map((t) => (
            <g key={t}>
              <line x1={left} x2={width} y1={y(t)} y2={y(t)} className={t === 0 ? 'zero' : 'grid'} />
              <text x={left - 10} y={y(t)} dy="0.32em" textAnchor="end">{label(t)}</text>
            </g>
          ))}
          {buckets.map((b, i) => ((buckets.length - 1 - i) % every === 0 && mid(i) - left > 16 ? <text key={b} x={Math.min(mid(i), width - 20)} y={height - 6} textAnchor="middle">{bucketLabel(b, grain).replace(/ (\d{2})(\d{2})$/, ' ’$2')}</text> : null))}
          {open !== null && (kind === 'bars'
            ? <rect x={left + band * open} width={band} y={top} height={height - top - bottom} className="cursor" />
            : <line x1={mid(open)} x2={mid(open)} y1={top} y2={height - bottom} className="hair" />)}
          {kind === 'bars'
            ? buckets.map((b, i) => {
                let [up, down] = [0, 0];
                return signed.map((s, k) => {
                  const v = s[i] ?? 0;
                  if (!v) return null;
                  const from = v > 0 ? up : down;
                  if (v > 0) up += v;
                  else down += v;
                  const gap = from === 0 ? 0 : v > 0 ? -2 : 2;
                  return <path key={`${b}${k}`} d={bar(mid(i) - barW / 2, barW, y(from) + gap, y(from + v))} fill={`var(${lines[k]!.color})`} opacity={asOf >= b && asOf < bucketEnd(b, grain) || asOf === b ? 0.55 : 1} />;
                });
              })
            : signed.map((s, k) => {
                const line = s.map((v, i) => `${i ? 'L' : 'M'}${mid(i).toFixed(1)},${y(v).toFixed(1)}`).join('');
                return (
                  <g key={lines[k]!.label}>
                    {signed.length === 1 && <path d={`${line}L${mid(s.length - 1)},${y(0)}L${mid(0)},${y(0)}Z`} fill={`var(${lines[k]!.color})`} opacity={0.1} />}
                    <path d={line} fill="none" stroke={`var(${lines[k]!.color})`} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
                    {(open !== null || s.length === 1) && <circle cx={mid(open ?? 0)} cy={y(s[open ?? 0] ?? 0)} r={4.5} fill={`var(${lines[k]!.color})`} className="dot" />}
                  </g>
                );
              })}
        </svg>
      )}
      <div id={hint} className="sr" aria-live="polite">{open !== null && `${name(buckets[open]!)}: ${lines.map((l) => `${l.label} ${format(l.values[open] ?? 0)}`).join(', ')}`}</div>
      {open !== null && (
        <div className="tip" aria-hidden style={{ left: Math.min(Math.max(mid(open), 90), width - 90) }}>
          <b>{name(buckets[open]!)}</b>
          {lines.map((l) => <span key={l.label}><i style={{ background: `var(${l.color})` }} />{l.label}<strong>{format(l.values[open] ?? 0)}</strong></span>)}
        </div>
      )}
    </div>
  );
}

export function Spark({ values }: { values: number[] }) {
  if (values.length < 2 || values.every((v) => v === values[0])) return <div className="spark" />;
  const [lo, hi] = [Math.min(...values, 0), Math.max(...values, 0)];
  const at = values.map((v, i) => `${((i / (values.length - 1)) * 100).toFixed(2)},${(28 - ((v - lo) / (hi - lo)) * 26).toFixed(2)}`);
  return (
    <svg className="spark" viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden>
      <polyline points={at.join(' ')} fill="none" stroke="var(--s1)" strokeWidth={1.5} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
    </svg>
  );
}

export interface BarRow {
  label: ReactNode;
  id: string;
  value: number;
  text: string;
  note?: ReactNode;
}
/** Amounts side by side: the label and the number are always written out. */
export function Bars({ rows, empty = 'Nothing in this period' }: { rows: BarRow[]; empty?: string }) {
  const most = Math.max(...rows.map((r) => Math.abs(r.value)), 0);
  if (!most) return <div className="empty">{empty}</div>;
  return (
    <ul className="bars">
      {rows.map((r) => (
        <li key={r.id}>
          <div><span>{r.label}</span><strong>{r.text}</strong></div>
          <div className="track"><i style={{ width: `${(Math.abs(r.value) / most) * 100}%`, background: r.value < 0 ? 'var(--s2)' : 'var(--s1)' }} /></div>
          {r.note && <small>{r.note}</small>}
        </li>
      ))}
    </ul>
  );
}

/** When people play: weekday by hour, darker = more. */
export function Heat({ cells }: { cells: { dow: number; hour: number; rips: number }[] }) {
  const [on, setOn] = useState<string | null>(null);
  const most = Math.max(...cells.map((c) => c.rips), 0);
  const by = new Map(cells.map((c) => [`${c.dow}-${c.hour}`, c.rips]));
  if (!most) return <div className="empty">Nothing in this period</div>;
  const words = (d: number, h: number): string => `${DOW[d]} ${hour(h)}m: ${count(by.get(`${d}-${h}`) ?? 0)} ${by.get(`${d}-${h}`) === 1 ? 'pack' : 'packs'}`;
  const top = [...cells].sort((a, b) => b.rips - a.rips);
  return (
    <>
      <div className="heat" role="img" aria-label={`Packs opened by weekday and hour. Busiest: ${top.slice(0, 3).map((c) => words(c.dow, c.hour)).join('; ')}`} onPointerLeave={() => setOn(null)}>
        {[1, 2, 3, 4, 5, 6, 0].map((d) => [
          <span key={d} className="heat-day">{DOW[d]}</span>,
          ...Array.from({ length: 24 }, (_, h) => {
            const v = by.get(`${d}-${h}`) ?? 0;
            return <i key={`${d}-${h}`} onPointerEnter={() => setOn(words(d, h))} onPointerDown={() => setOn(words(d, h))} style={v ? { background: `color-mix(in oklab, var(--s1) ${Math.round(15 + (v / most) * 85)}%, var(--surface))` } : undefined} />;
          }),
        ])}
        <span />
        {Array.from({ length: 24 }, (_, h) => <span key={h} className="heat-hour">{h % 6 === 0 ? hour(h) : ''}</span>)}
      </div>
      <p className="note">{on ?? `Eastern time. Busiest: ${top.slice(0, 2).map((c) => words(c.dow, c.hour)).join(', ')}.`}</p>
    </>
  );
}

/** Who opened another pack in each later week, by the week of their first. */
export function Cohorts({ rows }: { rows: { week: string; players: number; back: number[] }[] }) {
  if (!rows.length) return <div className="empty">No one has opened a pack in the last 12 weeks</div>;
  const wide = Math.min(Math.max(...rows.map((r) => r.back.length), 1), 8);
  return (
    <div className="scroll">
      <table className="cohorts">
        <thead><tr><th>First pack</th><th className="r">Players</th>{Array.from({ length: wide }, (_, i) => <th key={i} className="c">{i + 1}w</th>)}</tr></thead>
        <tbody>
          {rows.slice(0, 9).map((r) => (
            <tr key={r.week}>
              <td>{day(r.week)}</td><td className="r">{count(r.players)}</td>
              {Array.from({ length: wide }, (_, i) => {
                const n = r.back[i];
                if (n === undefined) return <td key={i} />;
                const share = n / r.players;
                return <td key={i} className="c" title={`${count(n)} of ${count(r.players)}`}><span style={{ background: `color-mix(in oklab, var(--s1) ${Math.round(share * 45)}%, var(--track))` }}>{Math.round(share * 100)}%</span></td>;
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
