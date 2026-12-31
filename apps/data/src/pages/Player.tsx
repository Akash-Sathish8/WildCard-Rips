import { Link, useLocation, useParams } from 'react-router';
import type { PlayerPage } from '@rip/data/queries';
import { useApi } from '../api';
import { category, count, day, many, money, words } from '../format';
import { Badge, Card, Ready, Tile } from '../ui';
import { Activity } from './Overview';
import { STAGES } from './Players';

export function Player() {
  const { key = '' } = useParams();
  const { search } = useLocation();
  return (
    <>
      <Link className="back" to={{ pathname: '/players', search }}>← All players</Link>
      <Ready of={useApi<PlayerPage>(`players/${encodeURIComponent(key)}`)}>
        {({ player: p, activity }) => (
          <>
            <div className="who">
              <code>{p.player_key}</code>
              <Badge of={p.stage}>{STAGES[p.stage ?? '']?.[0]}</Badge>{p.on_hold ? <Badge tone="critical">On hold</Badge> : null}{p.deleted ? <Badge>Account deleted</Badge> : null}
            </div>
            <div className="tiles">
              <Tile label="Deposited" value={money(p.deposited_cents)} note={`${many(p.deposits, 'deposit')}${p.reversed_cents ? `, ${money(p.reversed_cents)} taken back` : ''}`} />
              <Tile label="Pack sales" value={money(p.sales_cents)} note={`${many(p.rips, 'pack')} on ${many(p.rip_days, 'day')}`} />
              <Tile label="House kept" value={money(p.house_cents)} note={p.sales_cents ? `${Math.round((p.house_cents! / p.sales_cents) * 100)}% of sales` : undefined} />
              <Tile label="Balance now" value={money(p.balance_cents, { cents: true })} note={p.owes_cents ? `Owes ${money(p.owes_cents, { cents: true })}` : `${money(p.withdrawn_cents)} withdrawn`} />
            </div>
            <Card title="About them">
              <dl className="facts">
                <div><dt>Joined</dt><dd>{day(p.joined_day, true)}<small>{words(p.signup_method)}</small></dd></div>
                <div><dt>Came from</dt><dd>{p.creator ?? 'No creator link'}</dd></div>
                <div><dt>State</dt><dd>{p.state ?? '–'}</dd></div>
                <div><dt>Age</dt><dd>{p.age_band ?? '–'}</dd></div>
                <div><dt>ID check</dt><dd>{words(p.kyc_status)}</dd></div>
                <div><dt>Favorite</dt><dd>{p.favorite ? category(p.favorite) : '–'}</dd></div>
                <div><dt>Items</dt><dd>{count(p.sold)} sold back<small>{count(p.kept)} kept, {count(p.shipped)} shipped</small></dd></div>
                <div><dt>Last pack</dt><dd>{day(p.last_rip_day)}</dd></div>
              </dl>
            </Card>
            <Card title="Everything they did" about={activity.length === 500 ? 'The latest 500' : undefined} flush><Activity rows={activity} who={false} first={50} /></Card>
          </>
        )}
      </Ready>
    </>
  );
}
