import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DATASETS, DATASET_NAMES } from '../src/dictionary';
import { openServing } from '../src/local';
import { easternDay, model } from '../src/model';
import { attention, csvOf, grainFor, growth, money, operations, overview, packs, player, players, profit, status, toCsv, type Status } from '../src/queries';
import { COST_KINDS, addCosts, removeCost } from '../src/costs';
import { refresh } from '../src/refresh';
import { sample } from '../src/sample';
import { countVisit, siteName, type Visit } from '../src/visits';
import { KEY, NOW, fixture } from './fixture';

const NOV = { from: '2026-11-01', to: '2026-11-30' };
let db: ReturnType<typeof openServing>;
let s: Status;
beforeEach(async () => {
  db = openServing(':memory:');
  expect(await refresh(db, async () => fixture(), { now: () => NOW })).toBe('updated');
  s = (await status(db))!;
});
afterEach(() => db.close());

describe('the tables', () => {
  it('have exactly the described columns', () => {
    const { tables } = model(fixture(), NOW);
    for (const name of DATASET_NAMES) {
      expect(tables[name].length, name).toBeGreaterThan(0);
      for (const row of tables[name]) expect(Object.keys(row).sort(), name).toEqual(Object.keys(DATASETS[name].columns).sort());
    }
  });

  it('put everything on its Eastern day, in winter and in summer', () => {
    expect(model(fixture(), NOW).tables.rips.find((r) => r.rip_id === 'a4')).toMatchObject({ day: '2026-11-02', hour: 23, dow: 1 });
    expect(easternDay(Date.parse('2026-07-02T03:59:00Z'))).toBe('2026-07-01');
    expect(easternDay(Date.parse('2026-07-02T04:00:00Z'))).toBe('2026-07-02');
    expect(easternDay(Date.parse('2026-12-02T04:59:00Z'))).toBe('2026-12-01');
  });

  it('say what the house kept, how each pack was paid and which sitting it was in', () => {
    const rips = Object.fromEntries(model(fixture(), NOW).tables.rips.map((r) => [r.rip_id, r]));
    // Sold: price - sale. Held: price - value. Shipped, then credited: the value twice.
    expect(['a1', 'a2', 'a3', 'a5', 'b1'].map((k) => rips[k]!.house_cents)).toEqual([700, -1500, -1100, 1500 - 2000 - 2000, 5000]);
    // A's $50 covers a1, a2 and $20 of a3; the rest was won back.
    expect(['a1', 'a2', 'a3', 'a4'].map((k) => rips[k]!.recycled_cents)).toEqual([0, 0, 500, 1500]);
    expect(['a1', 'a3', 'a4', 'a5'].map((k) => rips[k]!.sitting)).toEqual(['p_aa.1', 'p_aa.1', 'p_aa.2', 'p_aa.3']);
    // Fragrance has two shelves; gaming has one, so none is named.
    expect([rips.a1!.shelf, rips.a3!.shelf, rips.a5!.shelf]).toEqual(['him', 'her', null]);
  });

  it('leave demo and staff out, except staff waiting for money', () => {
    const { tables } = model(fixture(), NOW);
    expect(JSON.stringify({ ...tables, queue: [] })).not.toMatch(/p_dd|p_ee/);
    expect(tables.queue.map((q) => [q.kind, q.id, q.staff])).toEqual([['deposit', 'dE', 1], ['deposit', 'dF2', 0]]);
  });
});

describe('the checks', () => {
  it('all hold on the fixture and on the sample', () => {
    for (const raw of [fixture(), sample({ now: NOW })]) expect(model(raw, NOW).checks.filter((c) => !c.ok)).toEqual([]);
  });

  it('notice money that is not in the ledger, and say so on every page', async () => {
    const raw = fixture();
    raw.moves = raw.moves.filter((m) => !(m.kind === 'buyback' && m.amount_cents === 5000));
    await refresh(db, async () => raw, { now: () => NOW + 1000 });
    const now = (await status(db))!;
    expect(now.checks.filter((c) => !c.ok).map((c) => c.name)).toEqual(['sold_back', 'balances']);
    expect((await attention(db, now))[0]).toMatchObject({ level: 'critical', detail: 'Sold back = what the ledger paid for items: $101.00 here, $51.00 in the ledger' });
  });
});

describe('a refresh', () => {
  const sales = async () => (await overview(db, NOV, (await status(db))!)).totals.sales_cents;

  it('writes only when something changed, and always says it looked', async () => {
    expect(await refresh(db, async () => fixture(), { now: () => NOW + 600_000 })).toBe('unchanged');
    expect(await status(db)).toMatchObject({ checkedAt: new Date(NOW + 600_000).toISOString(), changedAt: new Date(NOW).toISOString() });
    // A new day changes the daily table.
    expect(await refresh(db, async () => fixture(), { now: () => NOW + 86_400_000 })).toBe('updated');
  });

  it('keeps the last good numbers when it fails, and says why until it works again', async () => {
    await expect(refresh(db, async () => { throw new Error('connection refused'); }, { now: () => NOW + 1000 })).rejects.toThrow('connection refused');
    expect((await status(db))!.error).toEqual({ at: new Date(NOW + 1000).toISOString(), message: 'The main database couldn’t be read' });
    const orphan = fixture();
    orphan.packs = [];
    await expect(refresh(db, async () => orphan, { now: () => NOW + 2000 })).rejects.toThrow('Checks failed: orphans');
    const empty = { ...fixture(), players: [], pulls: [], deposits: [], withdrawals: [], shipments: [], moves: [], reversals: [] };
    await expect(refresh(db, async () => empty, { now: () => NOW + 3000 })).rejects.toThrow('no players');
    expect(await sales()).toBe(22500);
    await refresh(db, async () => fixture(), { now: () => NOW + 4000 });
    expect((await status(db))!.error).toBeNull();
  });

  it('runs one at a time, and a dead one does not block the next for good', async () => {
    let finish!: () => void;
    const slow = refresh(db, () => new Promise((done) => (finish = () => done(fixture()))), { now: () => NOW + 1000 });
    await new Promise((r) => setTimeout(r, 10));
    expect(await refresh(db, async () => fixture(), { now: () => NOW + 2000 })).toBe('busy');
    expect(await refresh(db, async () => fixture(), { now: () => NOW + 7 * 60_000 })).toBe('unchanged');
    finish();
    await slow;
    expect(await refresh(db, async () => fixture(), { now: () => NOW + 8 * 60_000 })).toBe('unchanged');
  });

  it('leaves the old tables whole when it dies halfway through writing', async () => {
    const raw = fixture();
    raw.pulls = raw.pulls.slice(0, 1);
    let writes = 0;
    const breaks = { ...db, batch: async (st: Parameters<typeof db.batch>[0]) => { if (st.some((x) => x.sql.startsWith('INSERT INTO deposits__new')) && ++writes) throw new Error('D1 went away'); return db.batch(st); } };
    await expect(refresh(breaks, async () => raw, { now: () => NOW + 1000 })).rejects.toThrow('D1 went away');
    expect(writes).toBe(1);
    expect(await sales()).toBe(22500);
  });

  it('is not ready before the first one', async () => {
    const fresh = openServing(':memory:');
    expect(await status(fresh)).toBeNull();
    await expect(refresh(fresh, async () => { throw new Error('no'); })).rejects.toThrow('no');
    expect(await status(fresh)).toBeNull();
    fresh.close();
  });
});

describe('the pages', () => {
  it('overview: the totals worked by hand', async () => {
    const o = await overview(db, NOV, s);
    expect(o.totals).toMatchObject({
      signups: 4, deposits: 4, deposited_cents: 19000, first_deposits: 4, reversed_cents: 1500, withdrawn_cents: 2000, net_cash_cents: 15500, rips: 8, players: 3, depositors: 4, sales_cents: 22500,
      sold_back_cents: 10100, held_cents: 8500, credited_cents: 2000, house_cents: 22500 - 10100 - 8500 - 2000,
    });
    expect(o.owed_cents).toBe(5900);
    // The business began Nov 2: there is no earlier month to compare with.
    expect(o.tiles.sales).toEqual({ value: 22500, prev: null });
    expect((await overview(db, { from: '2026-11-08', to: '2026-11-13' }, s)).tiles.sales).toEqual({ value: 1500, prev: 19500 });
    expect(o.series.length).toBe(29);
    expect(o.series.at(-1)).toMatchObject({ bucket: '2026-11-30', rips: 0, balance_cents: 5900 });
    expect(o.series.reduce((t, x) => t + x.sales_cents, 0)).toBe(22500);
    expect(o.categories.map((c) => [c.category, c.sales_cents])).toEqual([['fragrances', 21000], ['gaming', 1500]]);
    expect(o.activity[0]).toMatchObject({ kind: 'deposit', player_key: KEY.F, outcome: 'pending' });
  });

  it('week and month bars add up to the same totals', async () => {
    const wide = { from: '2026-10-01', to: '2026-12-03' };
    expect([grainFor(NOV), grainFor(wide), grainFor({ from: '2025-01-01', to: '2026-12-03' })]).toEqual(['day', 'week', 'month']);
    const o = await overview(db, wide, s);
    expect(o.series[0]).toMatchObject({ bucket: '2026-11-02', sales_cents: 21000, players: 2 });
    expect(o.series.reduce((t, x) => t + x.sales_cents, 0)).toBe(22500);
    expect((await overview(db, { from: '2025-01-01', to: '2026-12-03' }, s)).series.map((x) => [x.bucket, x.sales_cents])).toEqual([['2026-11-01', 22500], ['2026-12-01', 0]]);
  });

  it('money: cash, who is owed, and how deposits went', async () => {
    const m = await money(db, NOV, s);
    expect(m).toMatchObject({ owed_cents: 5900, owed_players: 3, waiting: 0, attempts: { succeeded: 4, failed: 1, unfinished: 0 }, repeat_deposits: 0, avg_deposit_cents: 4750 });
    expect(m.withdrawals[0]).toMatchObject({ stage: 'arrived', receive_cents: 1900, sent_day: '2026-11-04' });
    expect(m.deposits[0]).toMatchObject({ deposit_id: 'dC', reversed_cents: 1500 });
  });

  it('packs: what they gave back against what they were built to', async () => {
    const all = await packs(db, NOV, null);
    expect(all.payback).toBeCloseTo((10100 + 8500 + 2000) / 22500);
    expect(all.target).toBeCloseTo((21000 * 0.9 + 1500 * 0.88) / 22500);
    // On sale but never opened, and paused, are listed; archived is not.
    expect(all.packs.find((p) => p.pack_id === 'tech50')).toMatchObject({ rips: 0, payback: null, status: 'paused' });
    expect(all.packs.some((p) => p.pack_id === 'gold')).toBe(false);
    expect(all.spread.map((x) => x.rips)).toEqual([1, 3, 3, 1, 0]);
    expect(all.outcomes.map((x) => [x.outcome, x.rips])).toEqual([['sold', 4], ['kept', 2], ['undecided', 1], ['shipped', 1]]);
    const gaming = await packs(db, NOV, 'gaming');
    expect(gaming.totals).toMatchObject({ rips: 1, sales_cents: 1500 });
    expect(gaming.packs.map((p) => p.pack_id)).toEqual(['game15']);
  });

  it('players: how far they got, and who came back', async () => {
    const p = await players(db, NOV, s);
    expect(p.funnel.map((f) => f.players)).toEqual([4, 4, 3, 0, 1]);
    expect(p.times.map((t) => [t.seconds, t.players])).toEqual([[450, 4], [300, 3], [null, 0]]);
    expect(p.rows.map((x) => x.player_key)).toEqual([KEY.B, KEY.A, KEY.F, KEY.C]);
    expect(p.rows[3]).toMatchObject({ owes_cents: 800, stage: 'active', reversed_cents: 1500 });
    expect(p.stages).toEqual([{ stage: 'active', players: 1 }, { stage: 'cooling', players: 2 }, { stage: 'funded', players: 1 }]);
    // Weeks that are over: Nov 9, 16, 23 for the first cohort.
    expect(p.cohorts).toEqual([{ week: '2026-11-16', players: 1, back: [0] }, { week: '2026-11-02', players: 2, back: [0, 0, 0] }]);
    expect((await players(db, NOV, s, { stage: 'funded', sort: 'x; DROP TABLE rips' })).rows.map((x) => x.player_key)).toEqual([KEY.F]);
    expect((await player(db, KEY.B))!.activity.map((a) => a.kind)).toEqual(['withdrawal', 'deposit_failed', 'rip', 'rip', 'deposit', 'signup']);
    expect(await player(db, 'p_00')).toBeNull();
  });

  it('growth: creators and what their players did', async () => {
    const g = await growth(db, NOV, s);
    expect(g.tiles.conversion.value).toBe(1);
    expect(g.creators).toEqual([
      { name: null, signups: 3, depositors: 3, deposited_cents: 14000, sales_cents: 14000, house_cents: 6300, visits: 0 },
      { name: 'scentguy', signups: 1, depositors: 1, deposited_cents: 5000, sales_cents: 8500, house_cents: -4400, visits: 0 },
    ]);
  });

  it('are empty, not broken, where nothing happened', async () => {
    const quiet = { from: '2025-01-01', to: '2025-01-31' };
    expect((await overview(db, quiet, s)).tiles.sales).toEqual({ value: 0, prev: null });
    expect(await packs(db, quiet, null)).toMatchObject({ payback: null, target: null });
    expect((await money(db, quiet, s)).avg_deposit_cents).toBeNull();
    expect((await players(db, quiet, s)).packs_per_sitting).toBeNull();
    await expect(csvOf(db, 'rips', quiet)).resolves.toMatchObject({ rows: 0 });
  });
});

describe('a checkout nobody finished', () => {
  it('is not a payment waiting for us, unless one was started', async () => {
    const status = (id: string, now = NOW) => model(fixture(), now).tables.deposits.find((d) => d.deposit_id === id)!.status;
    expect([status('dF3'), status('dF2')]).toEqual(['unfinished', 'pending']);
    // Still being filled in.
    expect(status('dF3', NOW - 25.5 * 3_600_000)).toBe('pending');
    expect((await operations(db, s)).queue.map((q) => q.id)).not.toContain('dF3');
    expect((await money(db, { from: '2026-12-01', to: '2026-12-03' }, s)).attempts).toEqual({ succeeded: 0, failed: 0, unfinished: 1 });
  });
});

describe('profit', () => {
  const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
  const at = new Date(NOW);
  const cost = (n: number, kind: string, cents: number, over = {}) => ({ id: id(n), day: '2026-11-10', kind, cents, ...over });

  it('starts from house kept, takes off what is recorded, and names what is missing', async () => {
    // Payments cost 5% and 30 cents: $50, $100 and $25. C's was refunded, so it is left out.
    const p = await profit(db, NOV, s);
    expect(p.now).toMatchObject({ sales_cents: 22500, house_cents: 1900, payment_cents: 280 + 530 + 155, profit_cents: 1900 - 965 });
    expect(p.before).toBeNull();
    expect(p.missing).toEqual({ payments: 0, parcels: [{ shipment_id: 's5', day: '2026-11-08', item: 'Item a5', value_cents: 2000, status: 'shipped', prize: 0, shipping: 0 }] });
  });

  it('takes entered costs once, and a prize at what was paid instead of its value', async () => {
    const list = [cost(1, 'prize', 1300, { shipment_id: 's5' }), cost(2, 'shipping', 450, { shipment_id: 's5' })];
    await addCosts(db, list, 'one@example.com', at);
    await addCosts(db, list, 'one@example.com', at);
    await addCosts(db, [cost(3, 'creator', 500, { note: 'November' }), cost(4, 'other', 99, { day: '2026-12-01' })], 'one@example.com', at);
    const p = await profit(db, NOV, s);
    // The $20 prize cost $13: $7 better than house kept says.
    expect(p.now.profit_cents).toBe(1900 - 965 + 2000 - 1300 - 450 - 500);
    expect(p.missing.parcels).toEqual([]);
    expect(p.costs.map((c) => [c.kind, c.cents, c.item, c.who]).sort()).toEqual([['creator', 500, null, 'one@example.com'], ['prize', 1300, 'Item a5', 'one@example.com'], ['shipping', 450, 'Item a5', 'one@example.com']]);
    await expect(addCosts(db, [cost(5, 'prize', 1, { shipment_id: 's5' })], 'x', at)).rejects.toThrow('already has this cost');
    // Entered costs outlive a refresh; a removed one leaves the numbers and can be entered again.
    await refresh(db, async () => sample({ now: NOW }), { now: () => NOW + 1000 });
    await refresh(db, async () => fixture(), { now: () => NOW + 2000 });
    await removeCost(db, id(1), 'two@example.com', at);
    expect((await profit(db, NOV, s)).now.profit_cents).toBe(1900 - 965 - 450 - 500);
    expect((await profit(db, NOV, s)).missing.parcels[0]).toMatchObject({ prize: 0, shipping: 1 });
    await addCosts(db, [cost(5, 'prize', 1300, { shipment_id: 's5' })], 'x', at);
  });

  it('refuses what cannot be right', async () => {
    const bad = [
      null, [], {}, [null], [cost(1, 'prize', -5)], [cost(1, 'prize', 1.5)], [cost(1, 'prize', 0)], [cost(1, 'prize', 10_000_001)], [cost(1, 'prize', '5' as never)], [cost(1, 'constructor', 5)], [cost(1, 'other', 5, { id: 'x' })],
      [cost(1, 'other', 5, { day: '2026-12-04' })], [cost(1, 'other', 5, { day: '2026-02-30' })], [cost(1, 'other', 5, { day: 'x' })], [cost(1, 'other', 5, { note: 'x'.repeat(201) })], [cost(1, 'shipping', 5, { shipment_id: 'nope' })], [cost(1, 'creator', 5, { shipment_id: 's5' })],
    ];
    for (const body of bad) await expect(addCosts(db, body, 'x', at), JSON.stringify(body)).rejects.toThrow();
    // All or none.
    await expect(addCosts(db, [cost(1, 'other', 5), cost(2, 'nope', 5)], 'x', at)).rejects.toThrow('Pick what it was for');
    expect((await profit(db, NOV, s)).costs).toEqual([]);
    expect(Object.keys(COST_KINDS)).toEqual(['prize', 'shipping', 'creator', 'other']);
  });
});

describe('visits', () => {
  const SECRET = 'visit-secret';
  const visit = (over: Partial<Visit> = {}): Visit => ({ path: '/packs', referrer: null, creator: null, device: 'mobile', country: 'US', ip: '203.0.113.9', agent: 'Safari', ...over });
  const DEC = { from: '2026-12-01', to: '2026-12-03' };

  it('count a person once a day, where they first came from', async () => {
    await countVisit(db, SECRET, visit({ referrer: 'l.instagram.com' }), NOW);
    await countVisit(db, SECRET, visit({ path: '/packs/minis' }), NOW + 1000);
    await countVisit(db, SECRET, visit({ ip: '203.0.113.10', creator: 'ScentGuy' }), NOW);
    await countVisit(db, SECRET, visit({ ip: '203.0.113.11', creator: 'newface', country: 'CA', device: 'fridge' }), NOW);
    await countVisit(db, SECRET, visit(), NOW - 86_400_000);
    const g = await growth(db, DEC, s);
    expect(g.tiles.visits).toEqual({ value: 4, prev: null });
    expect(g.visits).toMatchObject({ since: '2026-12-02', abroad: 1, pages: [{ path: '/packs', views: 4 }, { path: '/packs/minis', views: 1 }], devices: [{ device: 'mobile', people: 3 }, { device: 'desktop', people: 1 }] });
    expect(g.visits.sources).toEqual([{ source: 'creator:newface', people: 1 }, { source: 'creator:scentguy', people: 1 }, { source: 'direct', people: 1 }, { source: 'instagram.com', people: 1 }]);
    expect(g.creators.map((c) => [c.name, c.visits, c.signups]).sort()).toEqual([['newface', 1, 0], ['scentguy', 1, 0]]);
    expect((await growth(db, { from: '2026-11-01', to: '2026-12-03' }, s)).creators.find((c) => c.name === 'scentguy')).toMatchObject({ visits: 1, signups: 1 });
  });

  it('keep nothing that says who it was, and forget the code after a day', async () => {
    await countVisit(db, SECRET, visit(), NOW);
    await countVisit(db, SECRET, visit(), NOW + 86_400_000);
    const codes = await db.all<{ day: string; code: string }>(`SELECT day, code FROM visit_seen ORDER BY day`);
    expect(new Set(codes.map((c) => c.code)).size).toBe(2);
    expect(JSON.stringify([codes, await db.all(`SELECT * FROM visits`)])).not.toMatch(/203\.0|Safari/);
    await refresh(db, async () => fixture(), { now: () => NOW + 2 * 86_400_000 });
    expect((await db.all<{ day: string }>(`SELECT day FROM visit_seen`)).map((x) => x.day)).toEqual(['2026-12-04']);
  });

  it('name a site once, however its links are wrapped', () => {
    expect(['L.Instagram.com', 'www.instagram.com', 'lm.facebook.com', 't.co', 'youtu.be', 'm.co', 'news.google.com'].map(siteName)).toEqual(['instagram.com', 'instagram.com', 'facebook.com', 'x.com', 'youtube.com', 'm.co', 'news.google.com']);
  });

  it('ignore nonsense and a script that never stops', async () => {
    for (const v of [visit({ path: '' }), visit({ path: "/x'; DROP TABLE visits" }), visit({ ip: '' })]) await countVisit(db, SECRET, v, NOW);
    expect(await db.all(`SELECT * FROM visits`)).toEqual([]);
    await countVisit(db, SECRET, visit({ creator: '<b>' }), NOW);
    expect((await growth(db, DEC, s)).visits.sources).toEqual([{ source: 'direct', people: 1 }]);
    await db.batch([{ sql: `UPDATE visit_seen SET views = 300` }]);
    await countVisit(db, SECRET, visit(), NOW);
    expect((await growth(db, DEC, s)).visits.pages[0]!.views).toBe(1);
  });
});

describe('what needs a person', () => {
  it('is quiet about what is merely in progress, and measured from the last refresh', async () => {
    expect((await attention(db, s)).map((a) => a.title)).toEqual(['2 payments without an answer for over an hour', '1 pack paused', '1 player owes us money']);
  });

  it('speaks up about stuck withdrawals, late payouts, parcels and jobs', async () => {
    const raw = fixture();
    const w = raw.withdrawals[0]!;
    raw.withdrawals.push(
      { ...w, id: 'w1', status: 'requested', sent_at: null, arrived_at: null, waiting_for: 'funds', created_at: NOW - 3_600_000 },
      { ...w, id: 'w2', status: 'requested', sent_at: null, arrived_at: null, created_at: NOW - 60_000 },
      { ...w, id: 'w3', arrived_at: null, sent_at: NOW - 9 * 86_400_000 },
      { ...w, id: 'w4', arrived_at: null, method: 'bank', sent_at: NOW - 9 * 86_400_000 },
    );
    raw.shipments.push({ ...raw.shipments[0]!, id: 's9', status: 'requested', credited_cents: 0, created_at: NOW - 3 * 86_400_000 });
    raw.jobs = [{ id: 'lane:tick', status: 'succeeded', finished_at: NOW - 3_600_000 }, { id: 'reprice', status: 'failed', finished_at: NOW - 1000 }, { id: 'db_verify', status: 'running', finished_at: null }, { id: 'maintenance', status: 'succeeded', finished_at: NOW - 1000 }];
    await refresh(db, async () => raw, { now: () => NOW });
    const list = await attention(db, (await status(db))!);
    const titles = list.map((a) => a.title);
    expect(titles).toEqual(expect.arrayContaining(['1 withdrawal not sent', 'The five-minute jobs stopped', 'The payouts job stopped', 'The daily price update failed', '1 payout sent but not arrived', '1 item to ship for over 2 days']));
    expect(titles.join()).not.toMatch(/ledger check|clean-up/);
    expect(list.find((a) => a.title === '1 withdrawal not sent')!.detail).toBe('$20.00, oldest 60 min, 1 short of funds');
    expect((await operations(db, (await status(db))!)).queue.map((q) => q.id)).toEqual(['w3', 's9', 'dE', 'dF2', 'w1', 'w2']);
  });
});

it('writes CSV a spreadsheet opens as text, not as a formula', () => {
  expect(toCsv(['a', 'b'], [{ a: -5, b: 'x,y' }, { a: null, b: '=HYPERLINK("x")' }])).toBe(`a,b\r\n-5,"x,y"\r\n,"'=HYPERLINK(""x"")"\r\n`);
});
