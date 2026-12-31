import { useState } from 'react';
import { DEFINITIONS } from '@rip/data/dictionary';
import type { GroupRow, Growth as Answer } from '@rip/data/queries';
import { useApi, useRange, useStatus } from '../api';
import { Legend, TimeChart } from '../charts';
import { buckets, count, money, pct, words } from '../format';
import { Card, Ready, Table, TableToggle, Tile } from '../ui';
import type { blank } from './Overview';

function Groups({ title, about, rows, name }: { title: string; about?: string; rows: GroupRow[]; name: (v: string | null) => string }) {
  return (
    <Card title={title} about={about} flush>
      <Table
        rows={rows} id={(r) => r.name ?? '-'} first={8} empty="No sign-ups in this period"
        columns={[
          { label: 'From', cell: (r) => <b>{name(r.name)}</b> }, { label: 'Sign-ups', right: true, cell: (r) => count(r.signups), sort: (r) => r.signups },
          { label: 'Deposited', right: true, cell: (r) => <>{count(r.depositors)} <span className="dim">({pct(r.depositors / r.signups, 0)})</span></>, sort: (r) => r.depositors / r.signups },
          { label: 'Deposits', right: true, cell: (r) => money(r.deposited_cents), sort: (r) => r.deposited_cents }, { label: 'House kept', right: true, cell: (r) => money(r.house_cents), sort: (r) => r.house_cents },
        ]}
      />
    </Card>
  );
}

export function Growth() {
  const range = useRange();
  const { asOf } = useStatus();
  const [table, setTable] = useState(false);
  return (
    <Ready of={useApi<Answer>('growth', { from: range.from, to: range.to })}>
      {(d) => {
        const by = new Map(d.series.map((x) => [x.bucket, x]));
        const axis = buckets(d.series[0]?.bucket ?? range.from, range.to, d.grain);
        const line = (k: keyof typeof blank) => axis.map((b) => by.get(b)?.[k] ?? 0);
        const lines = [{ label: 'Sign-ups', color: '--s1', values: line('signups') }, { label: 'First deposits', color: '--s2', values: line('first_deposits') }];
        return (
          <>
            <div className="tiles three">
              <Tile label="Sign-ups" now={d.tiles.signups} format={count} />
              <Tile label="New depositors" about={DEFINITIONS.newDepositors} now={d.tiles.firstDeposits} format={count} />
              <Tile label="Sign-ups who deposited" about="Accounts made in the period that have deposited since. Recent ones have had less time to." now={d.tiles.conversion} format={(n) => pct(n)} points neutral />
            </div>
            <Card title="Sign-ups and first deposits" tools={<TableToggle on={table} set={setTable} />}>
              {!table && <Legend lines={lines} />}
              <TimeChart title="Sign-ups and first deposits" buckets={axis} grain={d.grain} kind="line" whole format={count} asOf={asOf} table={table} lines={lines} />
            </Card>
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
