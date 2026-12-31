import { useState } from 'react';
import { useLocation } from 'react-router';
import { DEFINITIONS } from '@rip/data/dictionary';
import type { Activity as Row, Overview as Answer, Series, Totals } from '@rip/data/queries';
import { useApi, useRange, useStatus } from '../api';
import { Bars, TimeChart } from '../charts';
import { axisMoney, buckets, category, count, many, money, time, words } from '../format';
import { Badge, Card, NeedsAttention, PlayerLink, Ready, Table, TableToggle, Tabs, Tile } from '../ui';

const dollars = (n: number, max?: number): string => (max === undefined ? money(n) : axisMoney(n, max));
export const blank = { signups: 0, deposits: 0, deposited_cents: 0, first_deposits: 0, reversed_cents: 0, withdrawn_cents: 0, net_cash_cents: 0, rips: 0, players: 0, sales_cents: 0, house_cents: 0, balance_cents: 0 };

const METRICS = [
  { key: 'sales_cents', label: 'Pack sales', format: dollars, kind: 'bars' },
  { key: 'deposited_cents', label: 'Deposits', format: dollars, kind: 'bars' },
  { key: 'house_cents', label: 'House kept', format: dollars, kind: 'bars' },
  { key: 'players', label: 'Active players', format: count, kind: 'bars' },
  { key: 'signups', label: 'Sign-ups', format: count, kind: 'bars' },
] as const satisfies { key: keyof Series; label: string; format: (n: number, max?: number) => string; kind: 'bars' | 'line' }[];

type Entry = readonly [label: string, cents: number, kind: '' | 'top' | 'total'];
/** Each group starts from its first line; the lines between add up to its last. */
function Statement({ t }: { t: Totals }) {
  const packs: Entry[] = [
    ['Pack sales', t.sales_cents, 'top'], ['Sold back to us', -t.sold_back_cents, ''], ['Items players hold', -t.held_cents, ''],
    ...(t.credited_cents ? [['Parcel credits', -t.credited_cents, ''] as const] : []), ['House kept', t.house_cents, 'total'],
  ];
  const cash: Entry[] = [
    ['Deposits', t.deposited_cents, 'top'], ...(t.reversed_cents ? [['Refunds and disputes', -t.reversed_cents, ''] as const] : []), ['Withdrawals sent', -t.withdrawn_cents, ''],
    ...(t.returned_cents ? [['Withdrawals returned', t.returned_cents, ''] as const] : []), ['Net cash', t.net_cash_cents, 'total'],
  ];
  return (
    <table className="statement">
      {[packs, cash].map((lines) => (
        <tbody key={lines[0]![0]}>
          {lines.map(([label, cents, kind]) => <tr key={label} className={kind}><th scope="row">{label}</th><td>{money(cents, { cents: true })}</td><td>{lines[0]![1] ? `${Math.round(((kind === 'total' ? cents : Math.abs(cents)) / lines[0]![1]) * 100)}%` : '–'}</td></tr>)}
        </tbody>
      ))}
    </table>
  );
}

const STATE: Record<string, string> = { unfinished: 'Checkout not finished', sold: 'Sold back', kept: 'Kept', undecided: 'Not decided', shipped: 'Shipping', funds: 'Short of funds' };
export function activityWords(a: Row): { what: string; detail: string; badge: string | null } {
  if (a.kind === 'rip') {
    const [cat, pack, shelf, ...item] = (a.text ?? '').split('|');
    return { what: `Opened ${pack ?? 'a pack'}`, detail: `Worth ${money(a.value_cents)}: ${item.join('|') || 'item'} (${category(cat ?? '', shelf || null)})`, badge: a.outcome };
  }
  if (a.kind === 'deposit' || a.kind === 'deposit_failed') return { what: a.kind === 'deposit_failed' ? 'Deposit failed' : a.outcome === 'unfinished' ? 'Opened checkout' : 'Deposited', detail: words(a.text), badge: a.outcome };
  if (a.kind === 'withdrawal') return { what: 'Asked to withdraw', detail: words(a.text), badge: a.outcome };
  if (a.kind === 'shipment') return { what: 'Asked for shipping', detail: a.text ?? 'Item', badge: a.outcome };
  return { what: 'Signed up', detail: a.text ? `From ${a.text}` : '', badge: null };
}
export function Activity({ rows, who = true, first = 12 }: { rows: Row[]; who?: boolean; first?: number }) {
  return (
    <Table
      rows={rows.map((r, i) => ({ ...r, i, w: activityWords(r) }))} id={(r) => String(r.i)} first={first} empty="Nothing yet"
      columns={[
        { label: 'When', cell: (r) => <span className="dim">{time(r.at)}</span> },
        ...(who ? [{ label: 'Player', cell: (r: Row) => <PlayerLink id={r.player_key} /> }] : []),
        { label: 'What', cell: (r) => <><b>{r.w.what}</b>{r.w.detail && <small className="clip long" title={r.w.detail}>{r.w.detail}</small>}</> },
        { label: 'Amount', right: true, cell: (r) => (r.amount_cents === null ? '' : money(r.amount_cents, { cents: true })) },
        { label: 'Status', cell: (r) => (r.w.badge ? <Badge of={r.w.badge}>{STATE[r.w.badge]}</Badge> : '') },
      ]}
    />
  );
}

export function Overview() {
  const range = useRange();
  const { asOf } = useStatus();
  const { search } = useLocation();
  const [metric, setMetric] = useState<(typeof METRICS)[number]['key']>('sales_cents');
  const [table, setTable] = useState(false);
  const answer = useApi<Answer>('overview', { from: range.from, to: range.to });
  return (
    <Ready of={answer}>
      {(d) => {
        const m = METRICS.find((x) => x.key === metric)!;
        const by = new Map(d.series.map((x) => [x.bucket, x]));
        const axis = buckets(d.series[0]?.bucket ?? range.from, range.to, d.grain);
        const all = axis.map((b) => by.get(b) ?? { bucket: b, ...blank });
        const line = (k: keyof typeof blank) => all.map((x) => x[k]);
        return (
          <>
            <div className="tiles six">
              <Tile label="Pack sales" about={DEFINITIONS.sales} now={d.tiles.sales} format={money} spark={line('sales_cents')} />
              <Tile label="House kept" about={DEFINITIONS.house} now={d.tiles.house} format={money} spark={line('house_cents')} />
              <Tile label="Deposits" about={DEFINITIONS.deposits} now={d.tiles.deposited} format={money} spark={line('deposited_cents')} />
              <Tile label="Net cash" about={DEFINITIONS.netCash} now={d.tiles.netCash} format={money} spark={line('net_cash_cents')} />
              <Tile label="Active players" about={DEFINITIONS.activePlayers} now={d.tiles.players} format={count} spark={line('players')} />
              <Tile label="New depositors" about={DEFINITIONS.newDepositors} now={d.tiles.firstDeposits} format={count} spark={line('first_deposits')} />
            </div>
            <dl className="strip" aria-label="Today so far">
              <dt>Today so far</dt>
              <dd><b>{money(d.today.sales_cents)}</b> sales</dd><dd><b>{count(d.today.rips)}</b> {d.today.rips === 1 ? 'pack' : 'packs'}</dd><dd><b>{money(d.today.deposited_cents)}</b> deposits</dd>
              <dd><b>{count(d.today.players)}</b> active</dd><dd><b>{count(d.today.signups)}</b> {d.today.signups === 1 ? 'sign-up' : 'sign-ups'}</dd><dd><b>{money(d.owed_cents)}</b> in player balances</dd>
            </dl>
            <div className="grid two-one">
              <Card title="Trend" tools={<TableToggle on={table} set={setTable} />}>
                <Tabs label="Number" tabs={METRICS} value={metric} onChange={setMetric} />
                <TimeChart title={m.label} buckets={axis} grain={d.grain} kind={m.kind} format={m.format} whole={m.format === count} asOf={asOf} table={table} lines={[{ label: m.label, color: '--s1', values: line(metric) }]} />
              </Card>
              <Card title="Needs attention"><NeedsAttention list={d.attention} search={search} /></Card>
            </div>
            <div className="grid halves">
              <Card title="Where the money went"><Statement t={d.totals} /></Card>
              <Card title="Sales by category">
                <Bars rows={d.categories.map((c) => ({ id: c.category, label: category(c.category), value: c.sales_cents, text: money(c.sales_cents), note: `${many(c.rips, 'pack')}, ${many(c.players, 'player')}, kept ${money(c.house_cents)}` }))} />
              </Card>
            </div>
            <Card title="Latest activity" about="Any date" flush><Activity rows={d.activity} /></Card>
          </>
        );
      }}
    </Ready>
  );
}
