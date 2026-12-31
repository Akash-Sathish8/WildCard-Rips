import { useContext, useState, type FormEvent } from 'react';
import { DEFINITIONS } from '@rip/data/dictionary';
import type { Profit as Answer, ProfitTotals } from '@rip/data/queries';
import { Reload, ask, useApi, useRange, useStatus } from '../api';
import { day, many, money, pct } from '../format';
import { Card, Ready, Table, Tile } from '../ui';

const KINDS: Record<string, string> = { creator: 'Creator pay', shipping: 'Shipping', prize: 'Prize bought', other: 'Other' };

/** "$1,234.50" as cents, or null when it isn't an amount. */
export function cents(text: string): number | null {
  const plain = text.replace(/[$,\s]/g, '');
  return /^\d{1,6}(\.\d{1,2})?$/.test(plain) ? Math.round(Number(plain) * 100) : null;
}

type New = { id: string; day: string; kind: string; cents: number; shipment_id?: string; note?: string };
/** Saves, then every number on the page is asked for again. */
function useSave() {
  const reload = useContext(Reload);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = async (path: string, body: unknown): Promise<boolean> => {
    setBusy(true);
    setError(null);
    try {
      await ask(path, { method: 'POST', headers: { 'x-wildcard': '1', 'content-type': 'application/json' }, body: JSON.stringify(body) });
      reload();
      return true;
    } catch (err) {
      setError((err as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, say: setError, send };
}

function AddCost() {
  const { asOf } = useStatus();
  const { busy, error, say, send } = useSave();
  const [form, setForm] = useState({ kind: 'creator', amount: '', day: asOf, note: '' });
  const [id, setId] = useState(() => crypto.randomUUID());
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const amount = cents(form.amount);
    if (!amount) return say('Enter an amount, like 49.99');
    const row: New = { id, day: form.day, kind: form.kind, cents: amount, ...(form.note.trim() ? { note: form.note.trim() } : {}) };
    if (await send('/api/costs', [row])) {
      setForm({ ...form, amount: '', note: '' });
      setId(crypto.randomUUID());
    }
  };
  const field = (k: keyof typeof form) => ({ value: form[k], onChange: (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value }) });
  return (
    <form className="entry" onSubmit={(e) => void submit(e)}>
      <label>For<select {...field('kind')}>{Object.entries(KINDS).map(([k, label]) => <option key={k} value={k}>{label}</option>)}</select></label>
      <label>Amount<input inputMode="decimal" placeholder="0.00" {...field('amount')} /></label>
      <label>Day<input type="date" max={asOf} required {...field('day')} /></label>
      <label className="grow">Note<input maxLength={200} placeholder="Optional" {...field('note')} /></label>
      <button type="submit" className="solid" disabled={busy}>{busy ? 'Saving…' : 'Add cost'}</button>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}

type Parcel = Answer['missing']['parcels'][number];
function ParcelCost({ parcel }: { parcel: Parcel }) {
  const { busy, error, say, send } = useSave();
  const [amounts, setAmounts] = useState({ prize: '', shipping: '' });
  const [ids] = useState(() => ({ prize: crypto.randomUUID(), shipping: crypto.randomUUID() }));
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const rows: New[] = [];
    for (const kind of ['prize', 'shipping'] as const) {
      if (parcel[kind] || !amounts[kind].trim()) continue;
      const amount = cents(amounts[kind]);
      if (amount === null) return say('Enter amounts like 49.99');
      rows.push({ id: ids[kind], day: parcel.day, kind, cents: amount, shipment_id: parcel.shipment_id });
    }
    if (!rows.length) return say('Enter at least one amount');
    await send('/api/costs', rows);
  };
  return (
    <form className="parcel" onSubmit={(e) => void submit(e)} aria-label={parcel.item ?? 'Parcel'}>
      <span><b className="clip long">{parcel.item ?? 'Item'}</b><small>{day(parcel.day)}, listed at {money(parcel.value_cents)}</small></span>
      {(['prize', 'shipping'] as const).map((kind) => (parcel[kind]
        ? <span key={kind} className="dim">{kind === 'prize' ? 'Prize' : 'Shipping'} entered</span>
        : <input key={kind} inputMode="decimal" aria-label={kind === 'prize' ? 'Paid for the prize' : 'Paid for shipping'} placeholder={kind === 'prize' ? 'Prize $' : 'Shipping $'} value={amounts[kind]} onChange={(e) => setAmounts({ ...amounts, [kind]: e.target.value })} />))}
      <button type="submit" className="ghost" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}

function Lines({ t }: { t: ProfitTotals }) {
  const lines = [
    ['House kept', t.house_cents, 'top'], ['Shipping fees players paid', t.shipping_fees_cents, ''], ['Payment costs', -t.payment_cents, ''],
    ['Shipping', -t.shipping_cents, ''], ['Prizes: listed value less what we paid', t.prize_value_cents - t.prize_cents, ''], ['Creator pay', -t.creator_cents, ''], ['Other', -t.other_cents, ''], ['Profit', t.profit_cents, 'total'],
  ] as const;
  return <table className="statement"><tbody>{lines.filter(([, n, kind]) => n || kind).map(([label, n, kind]) => <tr key={label} className={kind}><th scope="row">{label}</th><td>{money(n, { cents: true })}</td></tr>)}</tbody></table>;
}

export function Profit() {
  const range = useRange();
  const remove = useSave();
  const [all, setAll] = useState(false);
  return (
    <Ready of={useApi<Answer>('profit', { from: range.from, to: range.to })}>
      {(d) => {
        const gaps = [d.missing.payments ? many(d.missing.payments, 'payment') : '', d.missing.parcels.length ? many(d.missing.parcels.length, 'parcel') : ''].filter(Boolean).join(' and ');
        const entered = d.now.shipping_cents + d.now.prize_cents + d.now.creator_cents + d.now.other_cents;
        return (
          <>
            <div className="tiles three">
              <Tile label={gaps ? 'Profit, not complete' : 'Profit'} about={DEFINITIONS.profit} now={{ value: d.now.profit_cents, prev: d.before?.profit_cents ?? null }} format={money} />
              <Tile label="Payment costs" about={DEFINITIONS.paymentCosts} value={money(d.now.payment_cents)} note={d.missing.payments ? `${many(d.missing.payments, 'payment')} not read yet` : 'Every payment read from Whop'} />
              <Tile label="Costs entered" value={money(entered)} note={many(d.costs.length, 'cost')} />
            </div>
            {gaps && <div className="banner warning"><span>The cost of {gaps} isn’t in yet. {d.missing.parcels.length ? 'Until it is, prizes count at their listed value and shipping counts as nothing.' : 'Real profit is lower than this.'}</span></div>}
            <div className="grid halves">
              <Card title="How profit adds up"><Lines t={d.now} /></Card>
              <Card title="Add a cost" about="Creator pay and other costs only count once they’re entered here"><AddCost /></Card>
            </div>
            <Card title="Parcels with no cost yet" about="What we paid for the prize, and to ship it">
              {d.missing.parcels.length ? d.missing.parcels.slice(0, all ? undefined : 8).map((p) => <ParcelCost key={p.shipment_id + p.prize + p.shipping} parcel={p} />) : <div className="empty">None in this period</div>}
              {d.missing.parcels.length > 8 && <button type="button" className="more" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${d.missing.parcels.length}`}</button>}
            </Card>
            <Card title="Costs entered" flush>
              {remove.error && <p role="alert">{remove.error}</p>}
              <Table
                rows={d.costs} id={(r) => r.id} empty="None in this period"
                columns={[
                  { label: 'Day', cell: (r) => day(r.day), sort: (r) => r.day }, { label: 'For', cell: (r) => <><b>{KINDS[r.kind]}</b>{(r.item ?? r.note) && <small className="clip">{r.item ?? r.note}</small>}</>, sort: (r) => r.kind },
                  { label: 'Amount', right: true, cell: (r) => money(r.cents, { cents: true }), sort: (r) => r.cents }, { label: 'Entered by', cell: (r) => <span className="dim">{r.who}</span> },
                  { label: '', cell: (r) => <button type="button" className="ghost" disabled={remove.busy} aria-label={`Remove ${KINDS[r.kind]} ${money(r.cents, { cents: true })}`} onClick={() => void remove.send('/api/costs/remove', { id: r.id })}>Remove</button> },
                ]}
              />
            </Card>
            <p className="note">{d.now.sales_cents ? `Profit is ${pct(d.now.profit_cents / d.now.sales_cents)} of pack sales. ` : ''}The payment costs of refunded deposits aren’t included.</p>
          </>
        );
      }}
    </Ready>
  );
}
