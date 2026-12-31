import { useState } from 'react';
import { DATASETS, DATASET_NAMES, DEFINITIONS } from '@rip/data/dictionary';
import type { DataPage as Answer } from '@rip/data/queries';
import { useApi, useRange, useStatus } from '../api';
import { count, day, many, time } from '../format';
import { Badge, Card, Icon, Ready, Table } from '../ui';

const NAMES: Record<keyof typeof DEFINITIONS, string> = {
  profit: 'Profit', paymentCosts: 'Payment costs', visits: 'Visits',
  deposits: 'Deposits', sales: 'Pack sales', house: 'House kept', netCash: 'Net cash', activePlayers: 'Active players', newDepositors: 'New depositors', owed: 'Player balances', payback: 'Paid back to players',
};

export function DataPage() {
  const s = useStatus();
  const range = useRange();
  const [open, setOpen] = useState<string | null>(null);
  return (
    <Ready of={useApi<Answer>('data')}>
      {(d) => (
        <>
          <Card title="Do the numbers add up?" about={`Checked against the ledger at every refresh. Last: ${time(s.checkedAt)} ET. Last change: ${time(s.changedAt)} ET.`}>
            <ul className="checks">{s.checks.map((c) => <li key={c.name}><span>{c.about}<small>{c.detail}</small></span><Badge tone={c.ok ? 'good' : 'critical'}>{c.ok ? 'Matches' : 'Doesn’t match'}</Badge></li>)}</ul>
          </Card>
          <Card title="Download" about={`CSV. Dated tables cover ${day(range.from)} – ${day(range.to, true)}. Players are keys, never names or emails.`}>
            <ul className="files">
              {DATASET_NAMES.map((name) => {
                const set = DATASETS[name];
                return (
                  <li key={name}>
                    <div>
                      <span><b>{set.title}</b><small>{set.grain}. {many(d.counts[name], 'row')} in all{set.day ? '' : ', always whole'}.</small></span>
                      <button type="button" className="ghost" aria-expanded={open === name} onClick={() => setOpen(open === name ? null : name)}>Columns</button>
                      <a className="ghost" download aria-label={`Download ${set.title}`} href={`/api/csv/${name}${set.day ? `?from=${range.from}&to=${range.to}` : ''}`}><Icon name="down" size={15} />CSV</a>
                    </div>
                    {open === name && <dl className="columns">{Object.entries(set.columns).map(([k, [, about]]) => <div key={k}><dt><code>{k}</code></dt><dd>{about}</dd></div>)}</dl>}
                  </li>
                );
              })}
            </ul>
          </Card>
          <Card title="What the numbers mean" about="Staff and demo accounts are never counted. Days are Eastern.">
            <dl className="meanings">{(Object.keys(NAMES) as (keyof typeof NAMES)[]).map((k) => <div key={k}><dt>{NAMES[k]}</dt><dd>{DEFINITIONS[k]}</dd></div>)}</dl>
          </Card>
          <Card title="Latest downloads" flush>
            <Table rows={d.downloads.map((x, i) => ({ ...x, i }))} id={(r) => String(r.i)} empty="None yet" columns={[{ label: 'When', cell: (r) => time(r.at) }, { label: 'Who', cell: (r) => r.who }, { label: 'Table', cell: (r) => r.dataset }, { label: 'Rows', right: true, cell: (r) => count(r.rows) }]} />
          </Card>
        </>
      )}
    </Ready>
  );
}
