import { useCallback, useEffect, useRef, useState } from 'react';
import { Navigate, NavLink, Route, Routes, useLocation } from 'react-router';
import type { Status } from '@rip/data/queries';
import { RANGES, Reload, StatusContext, Version, ask, useRange, useStatus, type RangeKey } from './api';
import { ago, day, time } from './format';
import { DataPage } from './pages/Data';
import { Growth } from './pages/Growth';
import { Money } from './pages/Money';
import { Operations } from './pages/Operations';
import { Overview } from './pages/Overview';
import { Packs } from './pages/Packs';
import { Profit } from './pages/Profit';
import { Player } from './pages/Player';
import { Players } from './pages/Players';
import { Failed, Icon, Tabs, type IconName } from './ui';

const PAGES: { path: string; name: string; icon: IconName; dated: boolean }[] = [
  { path: '/', name: 'Overview', icon: 'overview', dated: true },
  { path: '/money', name: 'Money', icon: 'money', dated: true },
  { path: '/profit', name: 'Profit', icon: 'profit', dated: true },
  { path: '/packs', name: 'Packs', icon: 'packs', dated: true },
  { path: '/players', name: 'Players', icon: 'players', dated: true },
  { path: '/growth', name: 'Growth', icon: 'growth', dated: true },
  { path: '/operations', name: 'Operations', icon: 'operations', dated: false },
  { path: '/data', name: 'Data', icon: 'data', dated: true },
];
const STALE_MS = 35 * 60_000;

function RangePicker() {
  const range = useRange();
  const { asOf } = useStatus();
  return (
    <div className="range">
      <Tabs label="Dates" tabs={RANGES} value={range.key} onChange={(k: RangeKey) => range.set({ range: k })} />
      {range.key === 'custom'
        ? (
          <span className="dates">
            <input type="date" aria-label="From" value={range.from} max={range.to} onChange={(e) => e.target.value && e.target.value <= range.to && range.set({ range: 'custom', from: e.target.value })} />
            <span>to</span>
            <input type="date" aria-label="To" value={range.to} min={range.from} max={asOf} onChange={(e) => e.target.value && e.target.value >= range.from && range.set({ range: 'custom', to: e.target.value })} />
          </span>
        )
        : <span className="span">{day(range.from, range.from.slice(0, 4) !== range.to.slice(0, 4))} – {day(range.to, true)}</span>}
    </div>
  );
}

function Shell({ reload }: { reload: () => Promise<void> }) {
  const s = useStatus();
  const { pathname, search } = useLocation();
  const [now, setNow] = useState(Date.now);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => setNow(Date.now()), [s]);
  const page = PAGES.find((p) => p.path === pathname) ?? PAGES.find((p) => p.path !== '/' && pathname.startsWith(`${p.path}/`));
  const title = pathname.startsWith('/players/') ? 'Player' : (page?.name ?? 'Overview');
  useEffect(() => {
    document.title = `${title} · Wildcard Data`;
    window.scrollTo(0, 0);
  }, [title]);
  const refresh = async () => {
    setBusy(true);
    setFailed(null);
    try {
      await ask('/api/refresh', { method: 'POST', headers: { 'x-wildcard': '1' } });
    } catch (err) {
      setFailed((err as Error).message);
    }
    await reload();
    setBusy(false);
  };
  const live = s.source === 'live';
  const old = live && now - Date.parse(s.checkedAt) > STALE_MS;
  const from = new URLSearchParams(search);
  const keep = new URLSearchParams([...from].filter(([k]) => ['range', 'from', 'to'].includes(k))).toString();
  return (
    <div className="app">
      <nav aria-label="Pages">
        <div className="brand"><img src="/favicon.svg" alt="" width={26} height={26} /><span>Wildcard <b>Data</b></span></div>
        <ul>{PAGES.map((p) => <li key={p.path}><NavLink to={{ pathname: p.path, search: keep }} end={p.path === '/'}><Icon name={p.icon} />{p.name}</NavLink></li>)}</ul>
      </nav>
      <main>
        <div className="head">
          <h1>{title}</h1>
          <div className="fresh">
            {live ? <span className={old ? 'old' : undefined} title={time(s.checkedAt)}>Updated {ago(s.checkedAt, now)}</span> : <span className="sample">Sample data</span>}
            <button type="button" className="ghost" onClick={() => void refresh()} disabled={busy}><Icon name="refresh" size={15} />{busy ? 'Refreshing…' : 'Refresh'}</button>
          </div>
        </div>
        {failed ? <Failed text={failed} /> : (s.error || old) && (
          <div className="banner warning" role="alert"><Icon name="alert" /><span>{s.error ? `The last refresh failed (${s.error.message}).` : 'Refreshes have stopped.'} These numbers are from {time(s.checkedAt)} ET.</span></div>
        )}
        {page?.dated && !pathname.startsWith('/players/') && <RangePicker />}
        <Routes>
          <Route path="/" element={<Overview />} />
          <Route path="/money" element={<Money />} />
          <Route path="/profit" element={<Profit />} />
          <Route path="/packs" element={<Packs />} />
          <Route path="/players" element={<Players />} />
          <Route path="/players/:key" element={<Player />} />
          <Route path="/growth" element={<Growth />} />
          <Route path="/operations" element={<Operations />} />
          <Route path="/data" element={<DataPage />} />
          <Route path="*" element={<Navigate to={{ pathname: '/', search }} replace />} />
        </Routes>
      </main>
    </div>
  );
}

export function App() {
  const [status, setStatus] = useState<Status | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const last = useRef<string | null>(null);
  const bump = useCallback(() => setVersion((v) => v + 1), []);
  const load = useCallback(async () => {
    try {
      const s = await ask<Status | null>('/api/status');
      setStatus(s);
      setError(null);
      if (s && last.current !== null && last.current !== s.checkedAt) setVersion((v) => v + 1);
      last.current = s?.checkedAt ?? '';
    } catch (err) {
      setError((err as Error).message);
    }
  }, []);
  // Asked every minute while someone is looking, so the page keeps up with the refreshes by itself.
  useEffect(() => {
    const look = () => { if (document.visibilityState === 'visible') void load(); };
    look();
    const t = setInterval(look, 60_000);
    document.addEventListener('visibilitychange', look);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', look);
    };
  }, [load]);
  if (!status) {
    return (
      <div className="blank">
        {error ? <Failed text={error} /> : status === null ? <><img src="/favicon.svg" alt="" width={40} height={40} /><h1>No data yet</h1><p>The first refresh runs within ten minutes.</p></> : <div className="loading" role="status" aria-label="Loading"><div /><div /></div>}
      </div>
    );
  }
  return (
    <StatusContext value={status}>
      <Version value={version}>
        {error && <div className="lost"><Failed text={error} /></div>}
        <Reload value={bump}><Shell reload={load} /></Reload>
      </Version>
    </StatusContext>
  );
}
