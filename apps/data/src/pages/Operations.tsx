import { useLocation } from 'react-router';
import type { Operations as Answer } from '@rip/data/queries';
import { useApi, useStatus } from '../api';
import { ago, money, time } from '../format';
import { Badge, Card, NeedsAttention, PlayerLink, Ready, Table } from '../ui';

const KINDS: Record<string, string> = { deposit: 'Payment without an answer', withdrawal: 'Withdrawal to send', payout: 'Payout on its way', shipment: 'Item to ship' };
const REASONS: Record<string, string> = { hold: 'On hold', funds: 'Short of funds', delayed: 'Delayed' };

export function Operations() {
  const { search } = useLocation();
  const at = Date.parse(useStatus().checkedAt);
  return (
    <Ready of={useApi<Answer>('operations')}>
      {(d) => (
        <>
          <div className="grid halves">
            <Card title="Needs attention"><NeedsAttention list={d.attention} search={search} /></Card>
            <Card title="Scheduled jobs">
              <ul className="checks">
                {d.jobs.map((j) => <li key={j.job}><span>{j.name}<small>{j.finishedAt ? `Finished ${ago(j.finishedAt, at)}` : 'Never finished'}</small></span><Badge tone={j.ok ? 'good' : 'critical'}>{j.ok ? 'Running' : j.status === 'failed' ? 'Failed' : 'Stopped'}</Badge></li>)}
              </ul>
            </Card>
          </div>
          <Card title="Not finished yet" about="Oldest first. Staff accounts included." flush>
            <Table
              rows={d.queue} id={(r) => `${r.kind}${r.id}`} first={25} empty="Everything is finished"
              columns={[
                { label: 'What', cell: (r) => <><b>{KINDS[r.kind ?? ''] ?? r.kind}</b>{r.item && <small className="clip">{r.item}</small>}</>, sort: (r) => r.kind },
                { label: 'Player', cell: (r) => (r.staff ? <span className="dim">Staff</span> : <PlayerLink id={r.player_key} />) },
                { label: 'Amount', right: true, cell: (r) => money(r.amount_cents, { cents: true }), sort: (r) => r.amount_cents },
                { label: 'Waiting', cell: (r) => <>{r.at ? ago(r.at, at).replace(' ago', '') : '–'}<small>Since {time(r.at)}</small></>, sort: (r) => r.at },
                { label: 'Why', cell: (r) => (r.reason ? <Badge tone="warning">{REASONS[r.reason] ?? r.reason}</Badge> : '') },
                { label: 'Id', cell: (r) => <code>{r.id}</code> },
              ]}
            />
          </Card>
        </>
      )}
    </Ready>
  );
}
