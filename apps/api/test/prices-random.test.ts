// Random evenings: five packs that share products, and everything that can happen to a price, in any order.
// A failure prints its seed and what it did: RANDOM_SEEDS=17 (or 1-3000) runs only those. Rare ones found so are KEPT.
import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { sql } from 'drizzle-orm';
import { schema } from '@rip/db';
import { createTestDb, truncateAll } from '@rip/db/testing';
import { activatePack, addToPool, ceilToDollar, createPack, ensureSystemAccounts, intakeItem, pausePack, removeProductsFromPools, repriceAndRebalance, resumePack, solveWeights, type Alert, type AlertSink, type CoreContext, type PriceFeed } from '@rip/core';
import { buildRegistry } from '../src/registry';
import { runTick } from '../src/jobs';
import { claimStore, uploadStore } from '../src/stock-check';

const VALUES = [400, 600, 900, 1500, 3000, 700];
const LEGO = Array.from({ length: 12 }, (_, i) => `l${i}`);
const SCENTS = Array.from({ length: 9 }, (_, i) => `f${i}`);
const worth = (key: string) => VALUES[Number(key.slice(1)) % VALUES.length]!;
const PACKS: Record<string, string[]> = {
  'lego-a': LEGO.slice(0, 8),
  'lego-b': LEGO.slice(4, 12),
  'lego-c': LEGO.filter((_, i) => i % 2 === 0 || i === 3),
  'scent-a': SCENTS.slice(0, 6),
  'scent-b': SCENTS.slice(3, 9),
};
vi.mock('../src/catalog', async (original) => ({
  ...(await original<object>()),
  loadCatalogs: async () => [{ categoryId: 'lego', packs: [], pools: { all: LEGO.map((key) => ({ key, valueCents: BigInt(worth(key)), unitAttributes: () => ({ retailer: 'lego', retailerSku: key }) })) } }],
}));

const handle = createTestDb();
const db = handle.db;
const T0 = new Date('2026-12-30T23:05:00Z');
const MIN = 60_000;
const DAY = 24 * 60 * MIN;
const STALE = 3 * DAY;
const clock = { now: T0 };
const pass = (minutes: number) => void (clock.now = new Date(clock.now.getTime() + minutes * MIN));
let told: string[] = [];
let mailDown = false;
const sendDelivered = async (a: Alert) => {
  if (a.code !== 'reprice_held') return true;
  if (!mailDown) told.push(a.message);
  return !mailDown;
};
const alerts: AlertSink = { send: async (a) => void (await sendDelivered(a)), sendDelivered };
const ctx: CoreContext = { db, registry: buildRegistry({}), seedKey: randomBytes(32), alerts, now: () => clock.now };
const actor = { type: 'system', name: 'test' } as const;
const packIds: Record<string, string> = {};
const SAVED = ['items', 'packs', 'pool_entries'];

/** These packs can't be written, as if a purchase held them. `jam`: nor can the last step of a daily run. */
const fail = (slug: string | null, jam = false) => db.execute(sql.raw(`update failing set pack = ${slug ? `'${packIds[slug]}'` : 'null'}, jam = ${jam}`));

beforeAll(async () => {
  await truncateAll();
  await ensureSystemAccounts(db);
  const unit = async (key: string, storageLocation: string) => {
    const lego = key.startsWith('l');
    const { item } = await intakeItem(ctx, actor, {
      categoryId: lego ? 'lego' : 'fragrances', title: key, productKey: key, costBasisCents: 100n, storageLocation,
      attributes: lego
        ? { brand: 'LEGO', product: key, type: 'City', spec: null, condition: 'new', retailer: 'lego', retailerSku: key, serial: `${key}-${storageLocation}`, valueCents: String(worth(key)), aspectMilli: null, tint: null }
        : { brand: 'x', name: key, concentration: 'edp', sizeMl: 100, condition: 'sealed', fillPercent: 100, family: 'woody', discontinued: false, guideValueCents: String(worth(key)) },
    });
    return item.id;
  };
  const band = { priceCents: 1000n, targetEvBps: 9000, evBandLowBps: 8500, evBandHighBps: 9500 };
  for (const [slug, keys] of Object.entries(PACKS)) {
    const solved = solveWeights(keys.map((k) => BigInt(worth(k))), band);
    if (!solved.ok) throw new Error('not solvable');
    const pack = await createPack(ctx, actor, { slug, name: slug, categoryId: slug.startsWith('lego') ? 'lego' : 'fragrances', tier: 'starter', ...band });
    const entries = [];
    for (const [i, k] of keys.entries()) entries.push({ itemId: await unit(k, slug), weight: solved.weights[i]! });
    await addToPool(ctx, actor, pack.id, entries);
    await activatePack(ctx, actor, pack.id);
    packIds[slug] = pack.id;
  }
  await unit('f0', 'loose');
  await db.execute(sql.raw(`
    ${SAVED.map((t) => `create table saved_${t} as table ${t};`).join('\n')}
    create table failing (pack text, jam boolean);
    insert into failing values (null, false);
    create function busy() returns trigger language plpgsql as $$ begin if exists (select 1 from failing where pack = new.pack_id::text) then raise exception 'held by a purchase' using errcode = '55P03'; end if; return new; end $$;
    create function jam() returns trigger language plpgsql as $$ begin if exists (select 1 from failing where jam) then raise exception 'timeout' using errcode = '57014'; end if; return new; end $$;
    create trigger busy before insert on pack_odds_revisions for each row execute function busy();
    create trigger jam before update on items for each row when (old.storage_location = 'loose') execute function jam();`));
}, 60_000);
afterAll(async () => {
  await db.execute(sql.raw(`drop trigger if exists busy on pack_odds_revisions; drop trigger if exists jam on items; drop function if exists busy(); drop function if exists jam(); drop table if exists failing, ${SAVED.map((t) => `saved_${t}`).join(', ')}`));
  await handle.close();
});

/** Everything back as it was stocked. */
const reset = () =>
  db.execute(sql.raw(`
    update failing set pack = null, jam = false;
    delete from product_prices; delete from job_runs; delete from alert_reminders;
    update items i set oracle_fmv_cents = s.oracle_fmv_cents from saved_items s where s.id = i.id;
    update pool_entries e set status = s.status, removed_at = null, removed_reason = null, weight = s.weight, weight_steady = s.weight_steady, weight_wild = s.weight_wild from saved_pool_entries s where s.id = e.id;
    update packs p set status = 'active', paused_by = null, paused_reason = null, paused_at = null from saved_packs s where s.id = p.id;`));

/** One thing done, checked after. For a fixed sequence. */
interface Acts {
  /** The supplier's whole list but these, at the usual prices. */
  full(missing: readonly string[]): Promise<void>;
  accept(key: string, cents: number): Promise<void>;
  pause(slug: string): Promise<void>;
  activate(slug: string): Promise<void>;
  /** The five-minute job, with no news from the supplier. */
  tick(): Promise<void>;
}

async function play(name: number | string, fixed?: (acts: Acts) => Promise<void>) {
  const seed = Number(name) || 1;
  // mulberry32
  let n = seed * 7919;
  const random = () => {
    n = (n + 0x6d2b79f5) | 0;
    let t = Math.imul(n ^ (n >>> 15), 1 | n);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const chance = (p: number) => random() < p;
  const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(random() * xs.length)]!;

  await reset();
  clock.now = T0;
  told = [];
  mailDown = false;
  const log: string[] = [];
  /** What a person last accepted, and when. */
  const accepted = new Map<string, { at: Date; cents: number }>();
  /** Left out by the supplier's last whole list, and not accepted since. */
  const omitted = new Set<string>();
  /** The hold each product had at the last check. */
  const lastHeld = new Map<string, bigint | null>();
  /** Taken out of a pack by a person. */
  const gone = new Set<string>();
  /** How many alerts there were when each product was last not held. */
  const unheldAt = new Map<string, number>();
  /** Something failed, and no run since has done every pack. */
  let owed = false;
  let calm = false;
  let unsent: { claim: string; csv: string } | null = null;

  // Prices an earlier version left, not in whole dollars: for some seeds.
  if (chance(0.3)) {
    const odd = pick(LEGO);
    await db.execute(sql`update items set oracle_fmv_cents = ${worth(odd) - 3} where product_key = ${odd}`);
    await db.insert(schema.productPrices).values([...LEGO, ...SCENTS].map((k) => ({ productKey: k, retailCents: BigInt(worth(k) - (k === odd ? 3 : 0)), costCents: null, inStock: true, source: k.startsWith('l') ? 'store-check:lego' : 'supplier', asOf: new Date(T0.getTime() - DAY), updatedAt: new Date(T0.getTime() - DAY) })));
    log.push(`old rows, ${odd} odd`);
  }

  const near = (key: string) => Math.round(worth(key) * (0.85 + random() * 0.3));
  const quote = (key: string) => (chance(0.06) ? pick([100, worth(key) * 3, worth(key) * 3]) : near(key));
  const byHand = async (key: string, cents: number) => {
    await repriceAndRebalance(ctx, actor, { feed: { name: 'by hand', rows: [{ productKey: key, retailCents: BigInt(cents), costCents: null, inStock: null, source: 'manual', asOf: clock.now }] }, onlyListed: true, acceptMoves: true });
  };
  /** It is stored before any pack is done: it counts even if one fails. */
  const acceptOne = async (key: string, cents: number) => {
    log.push(`accept ${key} ${cents}`);
    accepted.set(key, { at: clock.now, cents });
    omitted.delete(key);
    await byHand(key, cents);
  };
  /** A whole list was stored: what it lacks is out, unless a person accepted it after `askedAt`. What it has is back if its price was taken. */
  const listed = async (rows: ReadonlyArray<{ productKey: string }>, askedAt: Date) => {
    const held = new Map((await db.select().from(schema.productPrices)).map((r) => [r.productKey, r.heldCents !== null]));
    const has = new Set(rows.map((r) => r.productKey));
    for (const k of SCENTS) {
      if (has.has(k) ? held.get(k) === false : (accepted.get(k)?.at ?? 0) <= askedAt) omitted[has.has(k) ? 'delete' : 'add'](k);
    }
  };
  const fullFeed = async (missing: readonly string[], cents: (key: string) => number) => {
    pass(1);
    const at = clock.now;
    const rows = SCENTS.filter((k) => !missing.includes(k)).map((k) => ({ productKey: k, retailCents: BigInt(cents(k)), costCents: null, inStock: true, source: 'supplier', asOf: at }));
    log.push(`whole list without ${missing.join()}: ${rows.map((r) => `${r.productKey} ${r.retailCents}`).join(', ')}`);
    try {
      const r = await repriceAndRebalance(ctx, actor, { feed: { name: 'supplier', categories: ['fragrances'], rows } });
      if (r.packs.some((p) => p.outcome === 'error')) owed = true;
    } finally {
      await listed(rows, at);
    }
  };
  const accept = async () => {
    const [waiting] = await db.execute<{ key: string; cents: string }>(sql`select product_key as key, held_cents as cents from product_prices where held_cents is not null order by md5(product_key || ${String(random())}) limit 1`);
    const key = waiting && chance(0.7) ? waiting.key : pick([...LEGO, ...SCENTS]);
    const cents = waiting?.key === key ? Number(waiting.cents) : near(key);
    await acceptOne(key, cents);
  };
  const failing = async (jam: boolean) => {
    if (calm || !chance(0.25)) return;
    const slug = chance(0.7) ? pick(Object.keys(PACKS)) : null;
    await fail(slug, jam && (!slug || chance(0.3)));
    log.push(`  with ${slug ?? 'the last step'} failing`);
  };
  const send = async (blocked?: string) => {
    const { claim, csv } = unsent!;
    const r = await uploadStore(ctx, actor, { store: 'lego', claim, csv, acceptRemovals: chance(0.3), blocked });
    log.push(`  ${r.done ? 'done' : r.why}`);
    unsent = null;
  };

  const steps: Array<[number, () => Promise<unknown>]> = [
    [5, async () => {
      const { claim, why } = await claimStore(ctx, 'lego');
      if (!claim) return log.push(`  no claim: ${why}`);
      const missing = new Set(chance(0.12) ? LEGO.slice(0, 6) : [pick(LEGO), pick(LEGO)].filter(() => chance(0.6)));
      const rows = LEGO.filter((k) => !missing.has(k)).map((k, i) => {
        const cents = quote(k);
        const sale = chance(0.05);
        return [k, sale ? Math.round(worth(k) * 0.4) : cents, '', chance(0.9), 'store-check:lego', `${claim}+${i * 60}`, sale ? worth(k) : cents];
      });
      log.push(`upload without ${[...missing]}: ${rows.map((r) => `${r[0]} ${r[1]}`).join(', ')}`);
      pass(15);
      unsent = { claim, csv: ['product_key,retail_cents,cost_cents,in_stock,source,as_of,regular_cents', ...rows.map((r) => r.join(','))].join('\n') };
      if (chance(0.2)) {
        await accept();
        pass(1);
      }
      await failing(false);
      await send(chance(0.05) ? 'asked for a human check' : undefined);
    }],
    [1, async () => {
      if (!unsent) return;
      log.push('upload again');
      await send();
    }],
    [7, async () => {
      const at = clock.now;
      const missing = new Set(SCENTS.filter(() => !calm && chance(0.05)));
      const rows = SCENTS.filter((k) => !missing.has(k)).map((k) => ({ productKey: k, retailCents: BigInt(quote(k)), costCents: null, inStock: true, source: 'supplier', asOf: at }));
      const between = !calm && chance(0.2);
      let loaded = false;
      const feed: PriceFeed = {
        name: 'supplier', categories: ['fragrances'],
        load: async () => {
          if (!calm && chance(0.05)) throw new Error('feed is down');
          pass(1);
          if (between) await accept();
          pass(1);
          loaded = true;
          return rows;
        },
      };
      log.push(`tick, supplier without ${[...missing]}: ${rows.map((r) => `${r.productKey} ${r.retailCents}`).join(', ')}`);
      await failing(true);
      const { daily } = await runTick(ctx, { priceFeed: undefined, repriceHourUtc: 13 }, feed);
      if (daily.ran) log.push(`  daily: ${daily.error ?? daily.report!.aborted ?? 'ok'}`);
      if (loaded && !(daily.error ?? daily.report!.aborted)?.includes('feed quotes only')) await listed(rows, at);
      if (daily.error) owed = true;
      else if (daily.ran && !daily.report!.aborted) owed = false;
    }],
    [2, async () => {
      const slug = pick(Object.keys(PACKS));
      log.push(`pause ${slug}`);
      await pausePack(ctx, actor, packIds[slug]!, 'looking');
    }],
    [3, async () => {
      const slug = pick(Object.keys(PACKS));
      log.push(`activate ${slug}`);
      await resumePack(ctx, actor, packIds[slug]!);
    }],
    [2, async () => {
      await failing(false);
      await accept();
    }],
    [0.4, async () => {
      const slug = pick(Object.keys(PACKS));
      const key = pick(PACKS[slug]!);
      log.push(`remove ${key} from ${slug}`);
      gone.add(`${slug}:${key}`);
      await removeProductsFromPools(ctx, actor, [key], 'gone', { packIds: [packIds[slug]!] });
      await repriceAndRebalance(ctx, actor, { feed: null, packIds: [packIds[slug]!] });
    }],
    [1, async () => void (mailDown = chance(0.4))],
    // Kept seeds are from before these two.
    ...(KEPT.includes(seed) ? [] : [
      [2, async () => {
        const slug = pick(Object.keys(PACKS));
        log.push(`pause ${slug}, and accept one of its prices`);
        await pausePack(ctx, actor, packIds[slug]!, 'looking');
        const key = pick(PACKS[slug]!);
        pass(1);
        await acceptOne(key, near(key));
      }],
      [2, async () => {
        await failing(false);
        await fullFeed(chance(0.8) ? [pick(SCENTS)] : [], quote);
      }],
    ] satisfies Array<[number, () => Promise<unknown>]>),
  ];
  const total = steps.reduce((sum, [w]) => sum + w, 0);
  const once = async (run: () => Promise<unknown>) => {
    try {
      await run();
    } catch (err) {
      const text = (err as Error).message;
      log.push(`  FAILED ${text.slice(0, 120)}`);
      // Refusals change nothing. Anything else left packs undone.
      if (!/INVALID|Pack is|can't reach|Cannot activate|is not the open claim|already sent|its preview failed/.test(text)) owed = true;
    }
    await fail(null);
  };

  /** `ticked`: the job just ran, so ops were told of every hold there is. */
  const check = async (ticked: boolean) => {
    const rows = await db.execute<{ slug: string; pack: string; key: string; status: string; reason: string | null; cents: string }>(sql`
      select p.slug, p.status as pack, i.product_key as key, e.status, e.removed_reason as reason, i.oracle_fmv_cents as cents
      from pool_entries e join items i on i.id = e.item_id join packs p on p.id = e.pack_id`);
    const prices = new Map((await db.select().from(schema.productPrices)).map((r) => [r.productKey, r]));
    const [read] = await db.execute<{ at: string | null }>(sql`select max(report ->> 'readAt') as at from job_runs where job like 'store_check:%'`);
    const wrong: string[] = [];
    for (const [key, r] of prices) {
      if (r.heldCents === null) unheldAt.set(key, told.length);
      // (c) Ops were told of a hold at once, whatever became of it since (if a pack has it, or would).
      else if (!mailDown && rows.some((e) => e.key === key && (e.status === 'active' || e.reason)) && lastHeld.get(key) !== r.heldCents && !timesTold(r)) wrong.push(`(c) ${key}: ${lineOf(r)} was never told`);
      lastHeld.set(key, r.heldCents);
      // (d) What we hold is what a person last accepted, or was read after.
      const said = accepted.get(key);
      const at = r.priceAsOf?.getTime() ?? 0;
      if (said && (at < said.at.getTime() || (at === said.at.getTime() && r.retailCents !== BigInt(said.cents)))) wrong.push(`(d) ${key}: ${r.retailCents} of ${r.priceAsOf?.toISOString()} undid a person's ${said.cents} of ${said.at.toISOString()}`);
    }
    if (owed) return wrong;
    const onSale = rows.filter((r) => r.pack === 'active');
    for (const key of new Set(onSale.map((r) => r.key))) {
      const price = prices.get(key);
      const here = onSale.filter((r) => r.key === key);
      const values = new Set(here.filter((r) => r.status === 'active').map((r) => r.cents));
      if (values.size > 1) wrong.push(`(a) ${key}: ${[...values].join(' and ')}`);
      // An accepted price is in its packs.
      if (price?.priceAsOf && price.priceAsOf >= price.asOf && values.size && !values.has(ceilToDollar(price.retailCents).toString())) wrong.push(`(a) ${key}: ${[...values]}, accepted ${price.retailCents}`);
      const isRead = price && (price.priceSource ?? price.source) === 'store-check:lego';
      const tooOld = !!isRead && !!read!.at && new Date(read!.at).getTime() - Math.max((price.priceAsOf ?? price.asOf).getTime(), price.heldAsOf?.getTime() ?? 0) >= STALE;
      const held = !!price && price.heldCents !== null;
      for (const r of here) {
        const where = `${key} in ${r.slug}`;
        // (b) Out only for a reason that is true now, and in only without one.
        if (r.status === 'active') {
          // (A price from before this version takes nothing out.)
          if ((held && price.priceAsOf) || tooOld || omitted.has(key)) wrong.push(`(b) ${where}: in, though ${tooOld ? 'too old' : omitted.has(key) ? 'the last whole list left it out' : 'held'}`);
        } else if (r.reason === null) {
          if (!gone.has(`${r.slug}:${key}`)) wrong.push(`(b) ${where}: out for good, by nobody`);
        } else if (gone.has(`${r.slug}:${key}`)) wrong.push(`(b) ${where}: a person removed it`);
        else if (r.reason === 'held' ? !held : !(tooOld || omitted.has(key))) wrong.push(`(b) ${where}: out as ${r.reason}`);
        // (c) Ops were told of it, once.
        if (r.reason === 'held' && !mailDown && ticked) {
          const times = timesTold(price!, 'are out of');
          if (times !== 1) wrong.push(`(c) ${where}: told ${times} times of ${lineOf(price!)}`);
        }
      }
    }
    return wrong;
  };
  type Price = typeof schema.productPrices.$inferSelect;
  const dollars = (cents: bigint) => `$${(Number(ceilToDollar(cents)) / 100).toFixed(2)}`;
  const lineOf = (p: Price) => `${p.productKey} ${dollars(p.retailCents)} → ${dollars(p.heldCents!)}`;
  /** How often ops were told of its hold, since it was last not held. */
  const timesTold = (p: Price, how = '') => told.slice(unheldAt.get(p.productKey) ?? 0).filter((m) => m.includes(how) && m.split(/: |, /).includes(lineOf(p))).length;
  const must = async (ticked = false) => {
    const wrong = await check(ticked);
    if (wrong.length) throw new Error(`RANDOM_SEEDS=${name}\n${wrong.join('\n')}\n--\n${log.join('\n')}`);
  };

  const tick = [...steps][2]![1];
  const act = async (run: () => Promise<unknown>) => {
    await once(run);
    await must(run === tick);
    pass(10);
  };
  await fixed?.({
    full: (missing) => act(() => fullFeed(missing, worth)),
    accept: (key, cents) => act(() => acceptOne(key, cents)),
    pause: (slug) => act(() => pausePack(ctx, actor, packIds[slug]!, 'looking')),
    activate: (slug) => act(() => resumePack(ctx, actor, packIds[slug]!)),
    tick: () => act(() => runTick(ctx, { priceFeed: undefined, repriceHourUtc: 24 }, null)),
  });
  if (fixed) return;
  for (let i = 0; i < 14; i++) {
    let at = random() * total;
    const [, run] = steps.find(([w]) => (at -= w) < 0)!;
    const now = clock.now;
    log.push(`-- ${now.toISOString()}`);
    await once(run);
    await must(run === tick);
    // Five minutes, an evening, up to just before midnight, or days.
    const toMidnight = DAY - (clock.now.getTime() % DAY) - 2000;
    pass(pick([5, 5, 5, 65, 600, 1440, 1440, 2 * 1440, 4 * 1440, Math.max(toMidnight, 1) / MIN]));
  }
  // It settles: the packs on sale, and whatever is owed done, before today's own run if there is one.
  mailDown = false;
  calm = true;
  for (const slug of Object.keys(PACKS)) await once(() => resumePack(ctx, actor, packIds[slug]!));
  for (let i = 0; i < 12 && (i < 2 || owed); i++) {
    pass(i < 8 ? 5 : 600);
    log.push(`-- ${clock.now.toISOString()} settling`);
    await once(tick);
    await must(true);
  }
  expect(owed, `RANDOM_SEEDS=${seed}: never settled\n${log.join('\n')}`).toBe(false);
}

const KEPT = [7297];

describe('whatever happens to prices, in any order', () => {
  const [from, to = from] = (process.env.RANDOM_SEEDS ?? '1-25').split('-').map(Number);
  it('what the last whole list left out stays out of every pack, whatever a person accepted before it', () =>
    play('omitted', async ({ full, accept, pause, activate, tick }) => {
      await full(['f4']);
      await pause('scent-b');
      await accept('f4', 2300);
      await full(['f4']);
      await activate('scent-b');
      await tick();
      await accept('f4', 2400);
    }));

  const seeds = [...(process.env.RANDOM_SEEDS ? [] : KEPT), ...Array.from({ length: to! - from! + 1 }, (_, i) => from! + i)];
  it(`one price per product, out only for a reason, told once, a person's word kept (${seeds.length} seeds)`, async () => {
    const failed: string[] = [];
    for (const seed of seeds) if (failed.length < 5) await play(seed).catch((err: Error) => void failed.push(err.message));
    expect(failed.join('\n\n')).toBe('');
  }, 3_600_000);
});
