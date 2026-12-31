import { useState } from 'react';
import { DEFINITIONS } from '@rip/data/dictionary';
import type { GroupRow, Growth as Answer } from '@rip/data/queries';
import { useApi, useRange, useStatus } from '../api';
import { Bars, Legend, TimeChart } from '../charts';
import { buckets, count, day, many, money, pct, words } from '../format';
import { Card, Ready, Table, TableToggle, Tile } from '../ui';
import type { blank } from './Overview';

function Groups({ title, about, rows, name }: { title: string; about?: string; rows: (GroupRow & { visits?: number })[]; name: (v: string | null) => string }) {
  const visits = rows.some((r) => r.visits !== undefined);
  return (
    <Card title={title} about={about} flush>
      <Table
        rows={rows} id={(r) => r.name ?? '-'} first={8} empty="No sign-ups in this period"
        columns={[
          { label: 'From', cell: (r) => <b>{name(r.name)}</b> }, ...(visits ? [{ label: 'Visits', right: true, cell: (r: { visits?: number }) => count(r.visits), sort: (r: { visits?: number }) => r.visits ?? null }] : []), { label: 'Sign-ups', right: true, cell: (r) => count(r.signups), sort: (r) => r.signups },
          { label: 'Deposited', right: true, cell: (r) => <>{count(r.depositors)} <span className="dim">({r.signups ? pct(r.depositors / r.signups, 0) : '–'})</span></>, sort: (r) => (r.signups ? r.depositors / r.signups : null) },
          { label: 'Deposits', right: true, cell: (r) => money(r.deposited_cents), sort: (r) => r.deposited_cents }, { label: 'House kept', right: true, cell: (r) => money(r.house_cents), sort: (r) => r.house_cents },
        ]}
      />
    </Card>
  );
}

const from = (source: string): string => (source === 'direct' ? 'Typed in, or an app that doesn’t say' : source.startsWith('creator:') ? `Creator: ${source.slice(8)}` : source);

export function Growth() {
  const range = useRange();
  const { asOf } = useStatus();
  const [table, setTable] = useState(false);
  const [seen, setSeen] = useState(false);
  return (
    <Ready of={useApi<Answer>('growth', { from: range.from, to: range.to })}>
      {(d) => {
        const by = new Map(d.series.map((x) => [x.bucket, x]));
        const axis = buckets(d.series[0]?.bucket ?? range.from, range.to, d.grain);
        const line = (k: keyof typeof blank) => axis.map((b) => by.get(b)?.[k] ?? 0);
        const v = d.visits;
        const visits = d.tiles.visits.value ?? 0;
        const people = new Map(v.series.map((x) => [x.bucket, x.people]));
        const lines = [{ label: 'Sign-ups', color: '--s1', values: line('signups') }, { label: 'First deposits', color: '--s2', values: line('first_deposits') }];
        return (
          <>
            <div className="tiles">
              <Tile label="Visits" about={DEFINITIONS.visits} now={d.tiles.visits} format={count} />
              <Tile label="Sign-ups" now={d.tiles.signups} format={count} />
              <Tile label="New depositors" about={DEFINITIONS.newDepositors} now={d.tiles.firstDeposits} format={count} />
              <Tile label="Sign-ups who deposited" about="Accounts made in the period that have deposited since. Recent ones have had less time to." now={d.tiles.conversion} format={(n) => pct(n)} points neutral />
            </div>
            <Card title="Sign-ups and first deposits" tools={<TableToggle on={table} set={setTable} />}>
              {!table && <Legend lines={lines} />}
              <TimeChart title="Sign-ups and first deposits" buckets={axis} grain={d.grain} kind="line" whole format={count} asOf={asOf} table={table} lines={lines} />
            </Card>
            <Card title="Visits" about={v.since === null ? 'Our own count hasn’t started' : v.since > range.from ? `Counted by us since ${day(v.since)}. Earlier days are Cloudflare’s estimate and may include our own tests.` : undefined} tools={<TableToggle on={seen} set={setSeen} />}>
              <TimeChart title="Visits" buckets={axis} grain={d.grain} whole format={count} asOf={asOf} table={seen} lines={[{ label: 'Visits', color: '--s1', values: axis.map((b) => people.get(b) ?? 0) }]} />
            </Card>
            {visits > 0 && <div className="grid halves">
              <Card title="Where visits come from"><Bars rows={v.sources.slice(0, 8).map((x) => ({ id: x.source, label: from(x.source), value: x.people, text: count(x.people) }))} /></Card>
              <div className="stack">
                <Card title="From visit to sign-up">
                  <Bars rows={[{ id: 'v', label: 'Visited', value: visits, text: count(visits), note: v.abroad ? `${many(v.abroad, 'visit')} from outside the US, where nobody can play` : undefined }, { id: 's', label: 'Signed up', value: v.signups, text: count(v.signups), note: `${pct(v.signups / visits)} of visits` }]} />
                </Card>
                <Card title="Most viewed pages"><Bars rows={v.pages.slice(0, 5).map((x) => ({ id: x.path, label: x.path, value: x.views, text: many(x.views, 'view') }))} /></Card>
              </div>
            </div>}
            <Groups title="Creators" about="Accounts made in these dates, and everything they have done since" rows={d.creators} name={(v) => v ?? 'No creator link'} />
            <div className="grid halves">
              <Groups title="States" rows={d.states} name={(v) => v ?? 'Not given'} />
              <div className="stack">
                <Groups title="Ages" rows={[...d.ages].sort((a, b) => (a.name ?? '~').localeCompare(b.name ?? '~'))} name={(v) => v ?? 'Not given'} />
                <Groups title="Signed up with" rows={d.methods} name={(v) => (v ? words(v) : 'Not known')} />
              </div>
            </div>
          </>
        );
      }}
    </Ready>
  );
}
