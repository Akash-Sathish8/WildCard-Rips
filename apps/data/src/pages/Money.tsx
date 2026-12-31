import { useState } from 'react';
import { DEFINITIONS } from '@rip/data/dictionary';
import type { Compared, Money as Answer, Totals } from '@rip/data/queries';
import { useApi, useRange, useStatus } from '../api';
import { Bars, Legend, TimeChart } from '../charts';
import { axisMoney, buckets, count, many, money, pct, time, words } from '../format';
import { Badge, Card, PlayerLink, Ready, Table, TableToggle, Tile } from '../ui';
import { blank } from './Overview';

const dollars = (n: number, max?: number): string => (max === undefined ? money(n) : axisMoney(n, max));

export function Money() {
  const range = useRange();
  const { asOf } = useStatus();
  const [flow, setFlow] = useState(false);
  const [held, setHeld] = useState(false);
  return (
    <Ready of={useApi<Answer>('money', { from: range.from, to: range.to })}>
      {(d) => {
        const by = new Map(d.series.map((x) => [x.bucket, x]));
        const axis = buckets(d.series[0]?.bucket ?? range.from, range.to, d.grain);
        const line = (k: keyof typeof blank) => axis.map((b) => by.get(b)?.[k] ?? 0);
        const c = (of: (t: Totals) => number): Compared => ({ value: of(d.totals), prev: d.before ? of(d.before) : null });
        const tries = d.attempts.succeeded + d.attempts.failed;
        const flows = [
          { label: 'Deposits', color: '--s1', values: line('deposited_cents') },
          { label: 'Withdrawals', color: '--s2', values: line('withdrawn_cents'), down: true },
          ...(d.totals.reversed_cents ? [{ label: 'Refunds and disputes', color: '--s3', values: line('reversed_cents'), down: true }] : []),
        ];
        return (
          <>
            <div className="tiles">
              <Tile label="Deposits" about={DEFINITIONS.deposits} now={c((t) => t.deposited_cents)} format={money} />
              <Tile label="Withdrawals sent" neutral now={c((t) => t.withdrawn_cents)} format={money} />
              <Tile label="Net cash" about={DEFINITIONS.netCash} now={c((t) => t.net_cash_cents)} format={money} />
              <Tile label="Player balances now" about={DEFINITIONS.owed} value={money(d.owed_cents)} note={`${many(d.owed_players, 'player')}${d.waiting ? `, plus ${money(d.waiting_cents)} waiting to be sent` : ''}`} />
            </div>
            <Card title="Money in and out" tools={<TableToggle on={flow} set={setFlow} />}>
              {!flow && <Legend lines={flows} />}
              <TimeChart title="Money in and out" buckets={axis} grain={d.grain} format={dollars} asOf={asOf} table={flow} lines={flows} />
            </Card>
            <div className="grid halves">
              <Card title="Deposits, closer up">
                <dl className="facts">
                  <div><dt>Went through</dt><dd>{tries ? pct(d.attempts.succeeded / tries) : '–'}<small>{count(d.attempts.succeeded)} of {many(tries, 'attempt')}</small></dd></div>
                  <div><dt>Average</dt><dd>{money(d.avg_deposit_cents)}</dd></div>
                  <div><dt>First time</dt><dd>{count(d.totals.first_deposits)}</dd></div>
                  <div><dt>Repeat</dt><dd>{count(d.repeat_deposits)}</dd></div>
                  <div><dt>Played from winnings</dt><dd>{money(d.totals.recycled_cents)}<small>{d.totals.sales_cents ? `${pct(d.totals.recycled_cents / d.totals.sales_cents, 0)} of pack sales` : ''}</small></dd></div>
                  <div><dt>Checkouts not finished</dt><dd>{count(d.attempts.unfinished)}<small>Opened and left. Nobody was charged.</small></dd></div>
                  <div><dt>Refunds and disputes</dt><dd>{money(d.totals.reversed_cents)}</dd></div>
                </dl>
              </Card>
              <Card title="Most common deposits">
                <Bars rows={d.sizes.map((x) => ({ id: String(x.amount_cents), label: money(x.amount_cents, x.amount_cents % 100 ? { cents: true } : {}), value: x.deposits, text: many(x.deposits, 'deposit') }))} />
              </Card>
            </div>
            <Card title="Player balances" about="At the end of each day" tools={<TableToggle on={held} set={setHeld} />}>
              <TimeChart title="Player balances" buckets={axis} grain={d.grain} kind="line" height={190} format={dollars} asOf={asOf} table={held} lines={[{ label: 'Balances', color: '--s1', values: line('balance_cents') }]} />
            </Card>
            <Card title="Deposits" about={d.deposits.length === 100 ? 'The latest 100. Download them all on Data.' : undefined} flush>
              <Table
                rows={d.deposits} id={(r) => r.deposit_id!}
                columns={[
                  { label: 'When', cell: (r) => <span className="dim">{time(r.at)}</span>, sort: (r) => r.at }, { label: 'Player', cell: (r) => <PlayerLink id={r.player_key} /> }, { label: 'Paid with', cell: (r) => words(r.provider) },
                  { label: 'Amount', right: true, cell: (r) => money(r.amount_cents, { cents: true }), sort: (r) => r.amount_cents },
                  { label: 'Status', cell: (r) => <><Badge of={r.status}>{r.status === 'unfinished' ? 'Checkout not finished' : undefined}</Badge>{r.reversed_cents ? <Badge tone="critical">{money(r.reversed_cents)} taken back</Badge> : null}</> },
                ]}
              />
            </Card>
            <Card title="Withdrawals" about={d.withdrawals.length === 100 ? 'The latest 100. Download them all on Data.' : undefined} flush>
              <Table
                rows={d.withdrawals} id={(r) => r.withdrawal_id!}
                columns={[
                  { label: 'Asked', cell: (r) => <span className="dim">{time(r.at)}</span>, sort: (r) => r.at }, { label: 'Player', cell: (r) => <PlayerLink id={r.player_key} /> }, { label: 'Speed', cell: (r) => words(r.speed) },
                  { label: 'Amount', right: true, cell: (r) => money(r.amount_cents, { cents: true }), sort: (r) => r.amount_cents }, { label: 'Arrived', cell: (r) => <span className="dim">{time(r.arrived_at)}</span> }, { label: 'Status', cell: (r) => <Badge of={r.stage} /> },
                ]}
              />
            </Card>
          </>
        );
      }}
    </Ready>
  );
}
