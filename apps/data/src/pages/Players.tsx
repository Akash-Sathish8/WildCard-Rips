import { useSearchParams } from 'react-router';
import type { Players as Answer } from '@rip/data/queries';
import { useApi, useRange } from '../api';
import { Bars, Cohorts, Heat } from '../charts';
import { category, count, day, duration, many, money, pct } from '../format';
import { Badge, Card, PlayerLink, Ready, Table } from '../ui';

export const STAGES: Record<string, [name: string, about: string]> = {
  active: ['Active', 'A pack in the last 14 days'], cooling: ['Cooling', 'Last pack 15 to 30 days ago'], gone: ['Gone', 'No pack for over 30 days'],
  funded: ['Funded', 'Deposited, no pack yet'], signed_up: ['Signed up', 'No deposit yet'],
};

export function Players() {
  const range = useRange();
  const [search, setSearch] = useSearchParams();
  const stage = search.get('stage');
  const sort = search.get('sort') ?? 'deposited_cents';
  const set = (key: string, value: string | null) => {
    const q = new URLSearchParams(search);
    if (value) q.set(key, value);
    else q.delete(key);
    setSearch(q, { replace: true });
  };
  return (
    <Ready of={useApi<Answer>('players', { from: range.from, to: range.to, sort, stage, limit: 500 })}>
      {(d) => {
        const joined = d.funnel[0]?.players ?? 0;
        const everyone = d.stages.reduce((t, x) => t + x.players, 0);
        return (
          <>
            <div className="grid halves">
              <Card title="From sign-up to regular" about="Accounts made in these dates, and how far they have got since">
                <Bars empty="No sign-ups in this period" rows={d.funnel.map((f, i) => ({ id: f.step, label: f.step, value: f.players, text: count(f.players), note: i && joined ? `${pct(f.players / joined, 0)} of sign-ups` : undefined }))} />
              </Card>
              <Card title="Where players are now" about="Every account">
                <Bars empty="No players yet" rows={d.stages.map((x) => ({ id: x.stage, label: STAGES[x.stage]?.[0] ?? x.stage, value: x.players, text: `${count(x.players)} (${pct(x.players / everyone, 0)})`, note: STAGES[x.stage]?.[1] }))} />
              </Card>
            </div>
            <dl className="strip" aria-label="How fast">
              <dt>Typical time</dt>
              {d.times.map((t) => <dd key={t.step}><b>{duration(t.seconds)}</b> {t.step.charAt(0).toLowerCase() + t.step.slice(1)}</dd>)}
              <dd><b>{d.packs_per_sitting === null ? '–' : d.packs_per_sitting.toFixed(1)}</b> packs in a sitting</dd>
            </dl>
            <div className="grid halves">
              <Card title="Do they come back?" about="Share who opened another pack in each later week"><Cohorts rows={d.cohorts} /></Card>
              <Card title="When they play"><Heat cells={d.heat} /></Card>
            </div>
            <Card
              title="Every player" about={`${many(d.total, 'account')}${d.total > d.rows.length ? `, showing the top ${count(d.rows.length)}. Download them all on Data` : ''}`} flush
              tools={<select aria-label="Stage" value={stage ?? ''} onChange={(e) => set('stage', e.target.value || null)}><option value="">All stages</option>{Object.entries(STAGES).map(([k, [name]]) => <option key={k} value={k}>{name}</option>)}</select>}
            >
              <Table
                rows={d.rows} id={(r) => r.player_key!} first={20} empty="No players here" sorted={sort} onSort={(by) => set('sort', by)}
                columns={[
                  { label: 'Player', cell: (r) => <PlayerLink id={r.player_key} /> },
                  { label: 'Stage', cell: (r) => <><Badge of={r.stage}>{STAGES[r.stage ?? '']?.[0]}</Badge>{r.on_hold ? <Badge tone="critical">On hold</Badge> : null}</> },
                  { label: 'Deposited', right: true, sort: 'deposited_cents', cell: (r) => money(r.deposited_cents) }, { label: 'Pack sales', right: true, sort: 'sales_cents', cell: (r) => money(r.sales_cents) },
                  { label: 'Packs', right: true, sort: 'rips', cell: (r) => count(r.rips) }, { label: 'House kept', right: true, sort: 'house_cents', cell: (r) => money(r.house_cents) },
                  { label: 'Balance', right: true, sort: 'balance_cents', cell: (r) => money(r.balance_cents, { cents: true }) }, { label: 'Favorite', cell: (r) => (r.favorite ? category(r.favorite) : '–') },
                  { label: 'Last pack', sort: 'last_rip_day', cell: (r) => day(r.last_rip_day) }, { label: 'Joined', sort: 'joined_at', cell: (r) => day(r.joined_day) },
                ]}
              />
            </Card>
          </>
        );
      }}
    </Ready>
  );
}
