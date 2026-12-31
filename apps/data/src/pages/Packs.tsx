import { useSearchParams } from 'react-router';
import { DEFINITIONS } from '@rip/data/dictionary';
import type { PackRow, Packs as Answer } from '@rip/data/queries';
import { useApi, useRange } from '../api';
import { Bars } from '../charts';
import { category, count, many, money, pct, time } from '../format';
import { Badge, Card, PlayerLink, Ready, Table, Tile } from '../ui';

/** Under this many packs, luck decides the payback. */
const FEW = 100;
const OUTCOMES: Record<string, string> = { sold: 'Sold back', kept: 'Kept', undecided: 'Not decided', shipped: 'Shipping or shipped' };

/** What came back, with a mark where it was built to land. */
function Payback({ row }: { row: PackRow }) {
  if (row.payback === null) return <span className="dim">Target {pct(row.target, 0)}</span>;
  const at = (n: number): string => `${Math.min(Math.max(n / 2, 0), 1) * 100}%`;
  return (
    <span className={`payback${row.rips < FEW ? ' few' : ''}`} title={`Paid back ${pct(row.payback)}, built for ${pct(row.target)}`}>
      <span className="meter" aria-hidden><i style={{ width: at(row.payback) }} /><u style={{ left: at(row.target) }} /></span>
      <b>{pct(row.payback, 0)}</b><small>of {pct(row.target, 0)}</small>
    </span>
  );
}

export function Packs() {
  const range = useRange();
  const [search, setSearch] = useSearchParams();
  const chosen = search.get('category');
  const params = { from: range.from, to: range.to };
  const everything = useApi<Answer>('packs', params);
  const answer = useApi<Answer>('packs', { ...params, category: chosen });
  const names = [...new Set([...(everything.data?.packs.map((p) => p.category) ?? []), ...(chosen ? [chosen] : [])])].sort((a, b) => category(a).localeCompare(category(b)));
  const choose = (name: string) => {
    const q = new URLSearchParams(search);
    if (name) q.set('category', name);
    else q.delete('category');
    setSearch(q, { replace: true });
  };
  return (
    <>
      <div className="chips" role="group" aria-label="Category">
        {['', ...names].map((x) => <button key={x} type="button" aria-pressed={x === (chosen ?? '')} onClick={() => choose(x)}>{x ? category(x) : 'All categories'}</button>)}
      </div>
      <Ready of={answer}>
        {(d) => (
          <>
            <div className="tiles">
              <Tile label="Packs opened" value={count(d.totals.rips)} note={`${count(d.packs.filter((p) => p.rips).length)} of ${many(d.packs.length, 'different pack')}`} />
              <Tile label="Pack sales" about={DEFINITIONS.sales} value={money(d.totals.sales_cents)} note={d.totals.rips ? `${money(d.totals.avg_price_cents)} a pack on average` : undefined} />
              <Tile label="House kept" about={DEFINITIONS.house} value={money(d.totals.house_cents)} note={d.totals.sales_cents ? `${pct(d.totals.house_cents / d.totals.sales_cents)} of sales` : undefined} />
              <Tile label="Paid back to players" about={DEFINITIONS.payback} value={pct(d.payback)} note={d.target === null ? undefined : `Built for ${pct(d.target)}${d.totals.rips < FEW ? '. Too few packs to judge' : ''}`} />
            </div>
            <Card title="Every pack" about={`Faded paybacks are from under ${FEW} packs, where luck decides. The mark is what the pack was built for.`} flush>
              <Table
                rows={d.packs} id={(r) => r.pack_id} first={15} empty="No packs"
                columns={[
                  { label: 'Pack', cell: (r) => <><b>{r.pack}</b><small>{category(r.category, r.shelf)}</small></>, sort: (r) => `${r.category} ${r.shelf ?? ''} ${r.pack}` },
                  { label: 'Price', right: true, cell: (r) => money(r.price_cents), sort: (r) => r.price_cents },
                  { label: 'Opened', right: true, cell: (r) => count(r.rips), sort: (r) => r.rips }, { label: 'Players', right: true, cell: (r) => count(r.players), sort: (r) => r.players },
                  { label: 'Sales', right: true, cell: (r) => money(r.sales_cents), sort: (r) => r.sales_cents }, { label: 'House kept', right: true, cell: (r) => (r.rips ? money(r.house_cents) : '–'), sort: (r) => (r.rips ? r.house_cents : null) },
                  { label: 'Paid back', cell: (r) => <Payback row={r} />, sort: (r) => r.payback },
                  { label: 'Sold back', right: true, cell: (r) => (r.rips ? pct(r.sold / r.rips, 0) : '–'), sort: (r) => (r.rips ? r.sold / r.rips : null) },
                  { label: 'Status', cell: (r) => <Badge of={r.status}>{r.status === 'active' ? 'On sale' : undefined}</Badge>, sort: (r) => r.status },
                ]}
              />
            </Card>
            <div className="grid halves">
              <Card title="What players do with items"><Bars rows={d.outcomes.map((o) => ({ id: o.outcome, label: OUTCOMES[o.outcome] ?? o.outcome, value: o.rips, text: d.totals.rips ? pct(o.rips / d.totals.rips, 0) : '–', note: `${many(o.rips, 'item')}, worth ${money(o.value_cents)}` }))} /></Card>
              <Card title="How pulls land" about="Item value against the pack’s price"><Bars rows={d.spread.map((b) => ({ id: b.band, label: b.band, value: b.rips, text: d.totals.rips ? pct(b.rips / d.totals.rips, 0) : '–', note: many(b.rips, 'pack') }))} /></Card>
            </div>
            <div className="grid halves">
              <Card title="Best pulls" flush>
                <Table
                  rows={d.best} id={(r) => r.at + r.player_key}
                  columns={[
                    { label: 'Item', cell: (r) => <><b className="clip">{r.item}</b><small>{r.pack}, {time(r.at)}</small></> }, { label: 'Player', cell: (r) => <PlayerLink id={r.player_key} /> },
                    { label: 'Value', right: true, cell: (r) => <><b>{money(r.value_cents)}</b><small>{r.multiple.toFixed(1)}× price</small></> },
                  ]}
                />
              </Card>
              <Card title="Most pulled" flush>
                <Table
                  rows={d.items} id={(r) => r.category + r.item} first={8}
                  columns={[
                    { label: 'Item', cell: (r) => <><b className="clip">{r.item}</b><small>{category(r.category)}</small></> }, { label: 'Pulls', right: true, cell: (r) => count(r.pulls), sort: (r) => r.pulls },
                    { label: 'Sold back', right: true, cell: (r) => pct(r.sold / r.pulls, 0), sort: (r) => r.sold / r.pulls },
                  ]}
                />
              </Card>
            </div>
          </>
        )}
      </Ready>
    </>
  );
}
