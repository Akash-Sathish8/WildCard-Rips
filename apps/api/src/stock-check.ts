/**
 * The API's side of the evening store check (tools/stock-check): who may read a store and when, and
 * what an upload may change. It checks what it is told itself. docs/stock-check.md.
 */
import { createHash, randomUUID } from 'node:crypto';
import { and, desc, eq, inArray, isNull, like, lte, or, sql } from 'drizzle-orm';
import { dropUnprovenStock, inTransaction, parseFeedCsv, recordStockWithin, stockReadings, STOCK_AHEAD_MS, repriceAndRebalance, withPriceLock, type Actor, type Alert, type CoreContext, type FeedRow, type RebalanceReport } from '@rip/core';
import { schema, type DbOrTx } from '@rip/db';
import { loadCatalogs } from './catalog';
import { SENDING_MS, sendAlertSafely } from './reminders';
import definition from './store-check.json' with { type: 'json' };

const MIN = 60_000;
/** A store read twice within the hour blocks us (Nordstrom does): counted from the end of the last reading. */
const CLAIM_GAP_MS = 60 * MIN;
/** A claim nobody ended is over after this. */
const CLAIM_HELD_MS = 180 * MIN;
const DAY_MS = 24 * 60 * MIN;
/** More than this many products out at once is a problem to look at, not a normal evening. */
const MAX_REMOVED = 10;
/** A store counts as read when this share (%) of its products in packs got a price. */
const MIN_READ = 80;
/** Of a store that may only sell what it has (Gaming), "in stock" counts when this share (%) of what we read there got a price: the check's own rule (MIN_READ_SHARE). */
const MIN_STOCK_READ = 70;
/** A store saying more than this share (%) is sold out is not believed for stock (a misread page). */
const MAX_SOLD_OUT = 40;

/**
 * What the check reads: store-check.json, which the check itself reads too. Golf, LEGO and Gaming are worth
 * what their store sells them for today; the rest, its regular price (decided 2026-12-30). `readableSku`: that store's
 * other products have no page we can read (Apple's listed by page name): a person checks them.
 */
const CATEGORIES = new Map(definition.categories.map((c) => [c.id, c]));
export const STORE_CHECK_CATEGORIES = [...CATEGORIES.keys()];
const READABLE_SKU: Record<string, string | undefined> = definition.readableSku;

const utc = (iso: string) => `${iso.slice(0, 16).replace('T', ' ')} UTC`;
const { jobRuns: r, productPrices: p, items: i, poolEntries: e, packs } = schema;
const job = (store: string, claim: string) => `store_check:${store}:${claim}`;
const easternDay = (t: Date) => t.toLocaleDateString('en-CA', { timeZone: 'America/New_York' });

type Result = { done: boolean; why: string | null };
/** A claim is a job_runs row: running, then succeeded (done today), released (not), held (too many out) or failed (it blocked us). */
type Ended = 'succeeded' | 'released' | 'held' | 'failed';
/**
 * `feed`: the one file sent under it, first taken `at`. `refused`: one sent before with a time that can't be right, and when.
 * `until`: a held one can be accepted. `readAt`: enough of the store was read, by then: acceptedPrices judges by it what is too old.
 */
type Report = { feed?: string; at?: string; refused?: { feed: string; at: string }; result?: Result; until?: string; readAt?: string };

async function newestClaim(db: DbOrTx, name: ReturnType<typeof eq>) {
  const [row] = await db.select().from(r).where(name).orderBy(desc(r.startedAt)).limit(1);
  return row && { ...row, report: (row.report ?? {}) as Report, endedAt: row.finishedAt ?? new Date(row.startedAt.getTime() + CLAIM_HELD_MS) };
}

/** `done`: not today, by any machine. `claim`: the id its upload must give. */
export type Claim = Result & { claimed: boolean; claim: string | null };

/** May this store be read now? A yes holds it until it is ended (or 3 hours). */
export async function claimStore(ctx: CoreContext, store: string): Promise<Claim> {
  const no = (why: string, done = false): Claim => ({ claimed: false, why, done, claim: null });
  return inTransaction(ctx.db, async (tx) => {
    if (!/^[a-z]{2,20}$/.test(store)) throw new Error(`"${store}" is not a store`);
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${job(store, '')}, 0))`);
    const now = ctx.now();
    const runDate = easternDay(now);
    const last = await newestClaim(tx, like(r.job, job(store, '%')));
    if (last) {
      const minutes = (since: Date) => Math.floor((now.getTime() - since.getTime()) / MIN);
      const tooSoon = now.getTime() - last.endedAt.getTime() < CLAIM_GAP_MS;
      if (last.status === 'failed' && (tooSoon || easternDay(last.endedAt) === runDate)) return no(`left alone today: ${last.error}`, true);
      if (last.status === 'succeeded' && last.runDate === runDate) return no('already read today', true);
      if (last.endedAt > now) return no(`being read since ${minutes(last.startedAt)} min ago`);
      if (tooSoon) return no(`read ${minutes(last.endedAt)} min ago (an hour apart at least)`);
    }
    const claim = randomUUID();
    await tx.insert(r).values({ job: job(store, claim), runDate, status: 'running', startedAt: now });
    return { claimed: true, why: null, done: false, claim };
  });
}

const notOpen = (store: string, claim: string) => new Error(`"${claim}" is not the open claim on ${store} (ops stock:claim ${store}). Nothing was changed.`);

/** End the reading. `failed`: the store asked for a human check, refused us or said to slow down, so nobody reads it again today. */
export async function endClaim(ctx: CoreContext, store: string, claim: string, status: Ended, why: string | null, report: Report = {}): Promise<void> {
  const now = ctx.now();
  const ended = await ctx.db
    .update(r)
    .set({ status, finishedAt: now, error: why?.slice(0, 200) ?? null, report })
    .where(and(eq(r.job, job(store, claim)), report.result ? inArray(r.status, ['running', 'held']) : and(eq(r.status, 'running'), sql`${r.startedAt} > ${new Date(now.getTime() - CLAIM_HELD_MS).toISOString()}::timestamptz`)))
    .returning({ id: r.id });
  if (!ended.length) throw notOpen(store, claim);
}

/** Every product the check reads at this store, by key: its category and the catalog's regular price. And all it reads anywhere: key to store. */
async function readProducts(ctx: CoreContext, store: string) {
  const here = new Map<string, { category: string; cents: bigint }>();
  const stores = new Map<string, string>();
  for (const catalog of await loadCatalogs(ctx.registry, undefined, (id) => CATEGORIES.has(id))) {
    for (const c of Object.values(catalog.pools).flat()) {
      const { retailer, retailerSku } = c.unitAttributes(0) as { retailer: string; retailerSku: string };
      const sku = READABLE_SKU[retailer];
      if (sku && !new RegExp(sku).test(retailerSku)) continue;
      stores.set(c.key, retailer);
      if (retailer === store) here.set(c.key, { category: catalog.categoryId, cents: c.valueCents });
    }
  }
  return { here, stores };
}

/** Those of them in packs on sale, with the price we hold. Not one priced by a person's override. */
const onSale = (ctx: CoreContext, keys: string[]) =>
  ctx.db
    .selectDistinctOn([i.productKey], { key: i.productKey, price: p })
    .from(i)
    .innerJoin(e, and(eq(e.itemId, i.id), eq(e.status, 'active')))
    .innerJoin(packs, and(eq(packs.id, e.packId), eq(packs.status, 'active')))
    .leftJoin(p, eq(p.productKey, i.productKey))
    .where(and(isNull(i.fmvOverrideCents), inArray(i.productKey, keys)))
    .orderBy(i.productKey);

export interface StoreUpload {
  store: string;
  claim: string;
  /** What was read: a feed whose as_of is its claim and the seconds since ("<claim>+90"), so the Mac's clock doesn't matter. */
  csv: string;
  /** The store then blocked us, and how: prices apply, nothing leaves, and it is left alone today. */
  blocked?: string;
  acceptRemovals?: boolean;
  dryRun?: boolean;
}
type Answer = Result & { report: RebalanceReport | null; notes: string[] };

/**
 * Take what one Mac read at one store. Its prices apply. If enough of the store was read, products whose
 * own price is too old leave their packs and the store is done for today. Safe to send again: the claim
 * stays open until every pack succeeded, and is answered the same after that.
 */
export const uploadStore = (ctx: CoreContext, actor: Actor, u: StoreUpload): Promise<Answer> =>
  withPriceLock(ctx, () => {
    // One time for all of it: a clock set back half way would make readings it already took look like ones still to come.
    const now = ctx.now();
    return upload({ ...ctx, now: () => now }, actor, u);
  });

/** Ops hear once that an upload under this claim failed: the check sends it again. */
async function failedOnce(ctx: CoreContext, run: { id: string; error: string | null }, message: string) {
  if (run.error) return;
  await ctx.alerts.send({ severity: 'warning', code: 'store_check_failed', message });
  await ctx.db.update(r).set({ error: message.slice(0, 200) }).where(eq(r.id, run.id));
}

const OWED = 'store_alert:';
/**
 * Send what ops are still owed about most of a store leaving at once. It is noted with the readings it is about (`failed`: not
 * sent yet), as sending it may fail and nothing would show it later. Once a claim.
 */
export async function sendOwedAlerts(ctx: CoreContext): Promise<void> {
  const now = ctx.now();
  // `running`: being sent, unless whoever did died.
  const owed = await ctx.db
    .update(r)
    .set({ status: 'running', startedAt: now })
    .where(and(like(r.job, `${OWED}%`), or(eq(r.status, 'failed'), and(eq(r.status, 'running'), lte(r.startedAt, new Date(now.getTime() - SENDING_MS))))))
    .returning({ id: r.id, alert: r.report });
  for (const { id, alert } of owed) {
    const sent = await sendAlertSafely(ctx.alerts, alert as unknown as Alert, () => undefined);
    await ctx.db.update(r).set(sent ? { status: 'succeeded', finishedAt: now } : { status: 'failed' }).where(eq(r.id, id));
  }
}

/** What a store says of the stock of prizes that may only be won while it has them: noted first, and what it doesn't have leaves. */
async function takeStock(ctx: CoreContext, actor: Actor, run: { id: string; runDate: string; error: string | null }, { store, claim, dryRun }: StoreUpload, read: FeedRow[], products: number, notes: string[]) {
  if (!read.length) return;
  const now = ctx.now();
  const no = read.filter((x) => x.inStock === false).map((x) => x.productKey);
  if (dryRun) return void (no.length && notes.push(`Not in stock, would leave their packs: ${no.join(', ')}`));
  /** Most of a store at once is more likely its site than its shelves. */
  const most = (code: string, keys: string[], what: string): Alert | null =>
    keys.length * 2 <= products ? null : {
      severity: 'critical',
      code,
      message: `${keys.length} of the ${products} products we read at ${store} ${what}, so they left their packs. The store may have changed its site: check it, and tools/stock-check/gaming.mjs (docs/stock-check.md). ${keys.slice(0, 10).join(', ')}${keys.length > 10 ? `, and ${keys.length - 10} more` : ''}.`,
      data: { store, productKeys: keys },
    };
  await inTransaction(ctx.db, async (tx) => {
    const before = await stockReadings(tx, no);
    await recordStockWithin(tx, read.flatMap((x) => (x.inStock === null ? [] : [{ productKey: x.productKey, source: x.source, inStock: x.inStock, readAt: x.asOf }])), now);
    const alert = most('store_check_gone', read.filter((x) => x.gone).map((x) => x.productKey), 'have no page there any more') ?? most('store_check_sold_out', no.filter((key) => before.get(key)?.inStock), 'were in stock and are not any more');
    if (alert) await tx.insert(r).values({ job: OWED + claim, runDate: run.runDate, status: 'failed', startedAt: now, report: { ...alert } }).onConflictDoNothing();
  }).catch(async (err: Error) => {
    const message = `The ${store} upload was not applied: what it says of the stock could not be saved (${err.message}). ${no.length ? `Sold out or gone: ${no.slice(0, 10).join(', ')}${no.length > 10 ? `, and ${no.length - 10} more` : ''}. ` : ''}The claim is still open: send the same upload again.`;
    // The database may be what failed: that must not hide why.
    await failedOnce(ctx, run, message).catch(() => undefined);
    throw new Error(message, { cause: err });
  });
  // One that can't be sent now goes with the next tick.
  await sendOwedAlerts(ctx).catch(() => undefined);
  await dropUnprovenStock(ctx, actor);
}

async function upload(ctx: CoreContext, actor: Actor, u: StoreUpload): Promise<Answer> {
  const { store, claim } = u;
  const now = ctx.now();
  const run = await newestClaim(ctx.db, eq(r.job, job(store, claim)));
  if (!run) throw notOpen(store, claim);
  const feed = createHash('sha256').update(u.csv).digest('hex');
  if (run.report.feed && run.report.feed !== feed) throw new Error(`This claim on ${store} already sent a different file. Nothing was changed.`);
  const { result, until } = run.report;
  if (result && !(until && u.acceptRemovals)) {
    await sendOwedAlerts(ctx).catch(() => undefined);
    return { ...result, report: null, notes: ['Already uploaded.'] };
  }
  if (until && now > new Date(until)) throw new Error(`This upload could be accepted until ${utc(until)}. Nothing was changed.`);
  if (!result && (run.status !== 'running' || run.endedAt <= now)) throw notOpen(store, claim);

  const { here, stores } = await readProducts(ctx, store);
  // Where only what stores have may be won (soldOutLeaves), what they say of their stock counts whatever comes of the rest of
  // this upload, and "sold out" is always believed: a misread page takes a prize out, never leaves one in.
  const strict = new Set(ctx.registry.list().filter((c) => c.soldOutLeaves).map((c) => c.id));
  const isStrict = (key: string) => strict.has(here.get(key)?.category ?? '');
  const strictHere = [...here.keys()].filter(isStrict).length;
  // One we don't know (this Mac has another catalog) is ignored below, but only where everything is Gaming's may it lack a price.
  const stockOnly = (key: string) => (here.has(key) ? isStrict(key) : strictHere > 0 && strictHere === here.size && !stores.has(key));
  const sent = parseFeedCsv(u.csv, { id: claim, at: run.startedAt, stockOnly });
  const foreign = sent.filter((x) => x.source !== `store-check:${store}` || (stores.get(x.productKey) ?? store) !== store);
  if (foreign.length) throw new Error(`These rows are not ${store}'s: ${foreign.map((x) => x.productKey).join(', ')}. Nothing was changed.`);

  const save = async (more: Report) => void (await ctx.db.update(r).set({ report: Object.assign(run.report, more) }).where(eq(r.id, run.id)));
  // Stock is judged by when this file was first taken, however often it is sent: nothing in it was read after that, so a later
  // try must not make its "in stock" newer than a "sold out" from in between. One refused at first was read before that, too.
  const first = run.report.at ? new Date(run.report.at) : now;
  const readBy = run.report.refused?.feed === feed ? new Date(run.report.refused.at) : first;
  // The API's clocks may differ by a little: no "sold out" is lost to that.
  const isFresh = (x: FeedRow) => x.asOf.getTime() >= now.getTime() - DAY_MS && x.asOf.getTime() <= (isStrict(x.productKey) ? first.getTime() + STOCK_AHEAD_MS : now.getTime());
  const ours = sent.filter((x) => here.has(x.productKey));
  const lost = ours.filter((x) => isStrict(x.productKey) && x.inStock === false && !isFresh(x)).map((x) => x.productKey);
  if (lost.length) {
    const message = `The ${store} upload was not applied: it says these are sold out or gone, at a time that can't be right: ${lost.slice(0, 10).join(', ')}${lost.length > 10 ? `, and ${lost.length - 10} more` : ''}. Nothing was changed. Send it again; if it stays, check the clocks.`;
    if (!u.dryRun) {
      if (!run.report.feed && run.report.refused?.feed !== feed) await save({ refused: { feed, at: now.toISOString() } });
      await failedOnce(ctx, run, message);
    }
    throw new Error(message);
  }
  if (!u.dryRun && !run.report.feed) await save({ feed, at: now.toISOString() });

  const fresh = ours.filter(isFresh).map((x) => {
    const latest = x.inStock === false ? first : readBy;
    return isStrict(x.productKey) && x.asOf > latest ? { ...x, asOf: latest } : x;
  });
  const notes: string[] = [];
  const note = (what: string, keys: string[]) => void (keys.length && notes.push(`${what}: ${keys.join(', ')}`));
  note('Ignored, not a product we read there', sent.filter((x) => !here.has(x.productKey)).map((x) => x.productKey));
  note('Ignored, not read under this claim', ours.filter((x) => !isFresh(x)).map((x) => x.productKey));

  const stock = fresh.filter((x) => isStrict(x.productKey));
  const stockRead = stock.filter((x) => x.retailCents > 0n).length;
  const scant = stockRead * 100 < strictHere * MIN_STOCK_READ;
  if (scant) note('Not believed to be in stock, too few read', stock.filter((x) => x.inStock).map((x) => x.productKey));
  await takeStock(ctx, actor, run, u, stock.map((x) => (scant && x.inStock ? { ...x, inStock: null } : x)), strictHere, notes);
  // One that only says the stock is no price.
  const priced = fresh.filter((x) => x.retailCents > 0n);
  const lenient = priced.filter((x) => !isStrict(x.productKey));
  const soldOut = lenient.filter((x) => x.inStock === false).length;
  const misread = soldOut * 100 > lenient.length * MAX_SOLD_OUT;
  const rows = priced.map((x) => {
    const { category, cents } = here.get(x.productKey)!;
    return { ...x, inStock: misread && !isStrict(x.productKey) ? null : x.inStock, catalogCents: CATEGORIES.get(category)!.salePriced ? cents : undefined };
  });

  const asked = await onSale(ctx, [...here.keys()]);
  const listed = new Set(rows.map((x) => x.productKey));
  /** Not read enough of (`partly`): nothing leaves, for any reason. */
  const reprice = async (partly: boolean, dryRun: boolean) => {
    const done = await repriceAndRebalance(ctx, actor, { feed: { name: `store-check-${store}`, rows }, onlyListed: true, dryRun, ...(partly ? { keepHeld: true } : { storeRead: { store, at: now } }) });
    const failed = done.packs.filter((x) => x.outcome === 'error').map((x) => `${x.slug} (${x.note})`);
    if (done.aborted || failed.length) throw new Error(done.aborted ?? `these packs failed: ${failed.join(', ')}`);
    return done;
  };
  /** Why the store doesn't count as read, or null. */
  const unread = (plan: RebalanceReport, heldCounts: boolean) => {
    if (u.blocked) return u.blocked;
    if (scant) return `only ${stockRead} of the ${strictHere} products we read there got a price`;
    if (misread) return `${soldOut} of ${lenient.length} read as sold out: stock not believed`;
    const refused = new Set([...(heldCounts ? [] : plan.held.filter((x) => !x.stays)), ...(plan.older ?? [])].map((x) => x.productKey));
    const read = asked.filter((x) => listed.has(x.key!) && !refused.has(x.key!)).length;
    return rows.length && read * 100 >= asked.length * MIN_READ ? null : `only ${read} of its ${asked.length} products in packs got a price`;
  };
  // From a strict category's packs they always leave, however many, and the pack pauses if it must: ops hear of it from
  // the rebalance. Waiting for a person would drop the readings too, and keep selling what nobody can buy.
  const strictPacks = new Set(strict.size ? (await ctx.db.select({ id: packs.id }).from(packs).where(inArray(packs.categoryId, [...strict]))).map((x) => x.id) : []);
  const removed = (plan: RebalanceReport) => [...new Set(plan.packs.filter((x) => !strictPacks.has(x.packId)).flatMap((x) => x.pulled.map((y) => y.productKey!)))];
  const paused = (plan: RebalanceReport) => plan.packs.filter((x) => x.statusAfter === 'paused' && x.statusBefore !== 'paused' && !strictPacks.has(x.packId)).map((x) => x.slug);
  const isTooMany = (plan: RebalanceReport) => !u.acceptRemovals && (removed(plan).length > MAX_REMOVED || paused(plan).length > 0);

  // Run it dry first: what would leave, for any reason?
  let plan: RebalanceReport;
  let why: string | null;
  let partly = false;
  try {
    plan = await reprice(false, true);
    why = unread(plan, true);
    // Many held at once is for a person to see, not a store read too little.
    if (!why && !u.acceptRemovals && !isTooMany(plan)) why = unread(plan, false);
    if (why) plan = await reprice((partly = true), true);
  } catch (err) {
    const message = `The ${store} upload was not applied, its preview failed: ${(err as Error).message}. Nothing was changed.`;
    if (!u.dryRun) await failedOnce(ctx, run, message);
    throw new Error(message);
  }
  const out = removed(plan);
  const pausing = paused(plan);
  if (isTooMany(plan)) {
    why = `it would ${[out.length > MAX_REMOVED && `take ${out.length} products out of their packs`, pausing.length && `pause ${pausing.join(', ')}`].filter(Boolean).join(' and ')}`;
    // Its oldest reading is a day old then.
    const until = u.blocked ? undefined : new Date(Math.min(...rows.map((x) => x.asOf.getTime())) + DAY_MS).toISOString();
    notes.push(`NOTHING WAS CHANGED: ${why}${out.length ? ` (${out.join(', ')})` : ''}.${until ? ` If that is right, until ${utc(until)}: ops stock:upload ${store} ${claim} --feed <the Mac's feeds/<day>-${store}.csv> --accept-removals` : ''}`);
    const answer = { done: false, why };
    if (!u.dryRun) {
      await ctx.alerts.send({ severity: 'warning', code: 'store_check_leaving', message: `The ${store} upload was not applied. ${notes.at(-1)}` });
      await endClaim(ctx, store, claim, u.blocked ? 'failed' : 'held', u.blocked ?? why, { ...run.report, result: answer, until });
    }
    return { ...answer, report: plan, notes };
  }
  if (!why) note('In packs but never read, still at their catalog price', asked.filter((x) => !x.price && !listed.has(x.key!)).map((x) => x.key!));
  const answer = { done: !why, why };
  if (u.dryRun) return { ...answer, report: plan, notes };

  const readAt = why ? undefined : now.toISOString();
  // Before the packs: should one fail, what is too old is so for all of them all the same.
  if (readAt) await save({ readAt });
  const report = await reprice(partly, false).catch((err: Error) => {
    throw new Error(`${err.message}. The claim is still open: send the same upload again.`);
  });
  await endClaim(ctx, store, claim, u.blocked ? 'failed' : why ? 'released' : 'succeeded', u.blocked ?? why, { ...run.report, result: answer, readAt, until: undefined });
  return { ...answer, report, notes };
}
