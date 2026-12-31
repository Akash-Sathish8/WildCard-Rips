import { and, eq } from 'drizzle-orm';
import { bandFor, checkEvBand, expectedValue, itemCard, formatUsd, offerVersionOf, poolAt, STORE_CHECK_STALE_MS, VOLATILITIES, type CoreContext, type EvEntry } from '@rip/core';
import { schema } from '@rip/db';

type MixRow = EvEntry & { productKey: string | null; title: string; asOf: Date | null; costCents: bigint | null; pinned?: boolean; manualFeed?: string | null };
type Design = { repeatPpm: number; topPpm: number; belowPpm: number; medianShortfallCents: bigint | null };
const ppm = (part: bigint, total: bigint) => Number(part * 1_000_000n / total);

/** Two independent draws on one offer. Combine units before squaring, even at different values. */
export function packMix(price: bigint, rows: MixRow[], now: Date, design?: Design | null) {
  const ev = expectedValue(rows);
  if (!ev) return null;
  const { weightedSum, totalWeight: total } = ev;
  const products = new Map<string, { title: string; weight: bigint }>();
  const losses: { cents: bigint; weight: bigint }[] = [];
  let below = 0n;
  let oldest: Date | null = null;
  let missing = 0;
  let stale = 0n;
  const staleByFeed = new Map<string, bigint>();
  let pinned = 0n;
  for (const row of rows) {
    const weight = BigInt(row.weight);
    const key = row.productKey ?? row.title;
    const product = products.get(key) ?? { title: row.title, weight: 0n };
    product.weight += weight;
    products.set(key, product);
    if (row.fmvCents! < price) {
      below += weight;
      losses.push({ cents: price - row.fmvCents!, weight });
    }
    if (row.pinned) {
      pinned += weight;
      continue;
    }
    if (!row.asOf) missing++;
    else if (!oldest || row.asOf < oldest) oldest = row.asOf;
    if (!row.asOf || now.getTime() - row.asOf.getTime() >= STORE_CHECK_STALE_MS) {
      stale += weight;
      const feed = row.manualFeed ?? '';
      staleByFeed.set(feed, (staleByFeed.get(feed) ?? 0n) + weight);
    }
  }
  let squares = 0n;
  let top = { title: '', weight: 0n };
  for (const product of products.values()) {
    squares += product.weight ** 2n;
    if (product.weight > top.weight) top = product;
  }
  // Lower weighted median among pulls strictly below price.
  losses.sort((a, b) => a.cents < b.cents ? -1 : a.cents > b.cents ? 1 : 0);
  let cumulative = 0n;
  const medianShortfallCents = losses.find((loss) => {
    cumulative += loss.weight;
    return 2n * cumulative >= below;
  })?.cents ?? null;
  const repeatPpm = ppm(squares, total ** 2n);
  const topPpm = ppm(top.weight, total);
  const belowPpm = ppm(below, total);
  const ticket = price * total;
  const cost = expectedValue(rows.map((r) => ({ ...r, fmvCents: r.costCents })));
  const grossMarginPpm = cost ? ppm(ticket - cost.weightedSum, ticket) : null;
  const review: string[] = [];
  if (design) {
    if (repeatPpm - design.repeatPpm >= 50_000) review.push('repeat');
    if (topPpm - design.topPpm >= 100_000) review.push('concentration');
    if (belowPpm - design.belowPpm >= 100_000) review.push('below price');
    if (medianShortfallCents !== null && 5n * (medianShortfallCents - (design.medianShortfallCents ?? 0n)) >= price) review.push('shortfall');
  }
  const staleManualFeeds: string[] = [];
  for (const [feed, weight] of staleByFeed) {
    if (10n * weight < total) continue;
    if (feed) staleManualFeeds.push(feed);
    else review.push('stale price');
  }
  if (grossMarginPpm === null) review.push('missing cost');
  else if (grossMarginPpm < 50_000) review.push('margin');
  return {
    offerVersion: offerVersionOf(price, rows), evCents: ev.evCents, evPpm: ppm(weightedSum, ticket),
    repeatPpm, mostLikely: top.title, topPpm, belowPpm, medianShortfallCents,
    staleManualFeeds, stalePpm: ppm(stale, total), pinnedPpm: ppm(pinned, total), oldestPrice: oldest?.toISOString() ?? null, missingPriceDates: missing, grossMarginPpm, review,
  };
}

export async function collectPackMix(ctx: CoreContext, now: Date) {
  const { db } = ctx;
  const { packs: p, poolEntries: e, items: i, productPrices: q, packOddsRevisions: r } = schema;
  // Compare like offers, using the first active revision with today's pack terms.
  const revisions = await db.selectDistinctOn([r.packId], { slug: p.slug, revision: r.revision, createdAt: r.createdAt, entries: r.entries })
    .from(r).innerJoin(p, eq(p.id, r.packId))
    .where(and(eq(p.status, 'active'), eq(r.status, 'active'), eq(r.priceCents, p.priceCents),
      eq(r.targetEvBps, p.targetEvBps), eq(r.classicShape, p.classicShape)))
    .orderBy(r.packId, r.revision);
  const designs = new Map(revisions.map((r) => [r.slug, r]));
  const entries = await db.select({
    slug: p.slug, priceCents: p.priceCents, targetEvBps: p.targetEvBps, evBandLowBps: p.evBandLowBps, evBandHighBps: p.evBandHighBps,
    itemId: i.id, productKey: i.productKey, title: i.title, categoryId: i.categoryId, attributes: i.attributes,
    weight: e.weight, weightSteady: e.weightSteady, weightWild: e.weightWild, fmvCents: i.fmvCents,
    asOf: q.asOf, priceAsOf: q.priceAsOf, costCents: q.costCents, source: q.source, override: i.fmvOverrideCents,
    intakeAt: i.oracleFmvAt, intakeCost: i.costBasisCents,
  }).from(p)
    .innerJoin(e, and(eq(e.packId, p.id), eq(e.status, 'active')))
    .innerJoin(i, eq(i.id, e.itemId))
    .leftJoin(q, eq(q.productKey, i.productKey))
    .where(eq(p.status, 'active')).orderBy(p.slug, i.title);
  const pools = new Map<string, (typeof entries[number] & { pinned: boolean; manualFeed: string | null })[]>();
  for (const row of entries) {
    const pool = pools.get(row.slug) ?? [];
    pool.push({
      ...row, title: itemCard(ctx, { ...row, id: row.itemId, photos: [], photoCredit: null }).display.fullLabel,
      // The monthly FragranceNet file covers both shelves. A store check or automated supplier feed has its own source.
      manualFeed: row.categoryId === 'fragrances' && (!row.source || row.source === 'fragrancenet') ? 'FragranceNet' : null,
      pinned: row.override !== null || !!row.source?.endsWith('-fixed'),
      asOf: row.priceAsOf && row.asOf && row.priceAsOf > row.asOf ? row.priceAsOf : (row.asOf ?? row.intakeAt), costCents: row.source === null ? row.intakeCost : row.costCents,
    });
    pools.set(row.slug, pool);
  }
  return [...pools].flatMap(([slug, pool]) => VOLATILITIES.flatMap((level) => {
    const rows = poolAt(pool, level);
    if (!rows) return [];
    const pack = pool[0]!;
    const { priceCents } = pack;
    const revision = designs.get(slug);
    const original = revision && poolAt(revision.entries, level);
    const design = original && packMix(priceCents, original.map((e) => ({
      ...e, productKey: null, fmvCents: e.fmvCents === null ? null : BigInt(e.fmvCents), asOf: null, costCents: null,
    })), now);
    const mix = packMix(priceCents, rows, now, design);
    if (mix && !checkEvBand(bandFor(pack, level), rows).ok) mix.review.push('outside EV band');
    return [{ slug, level, priceCents, mix,
      before: design ? { repeatPpm: design.repeatPpm, topPpm: design.topPpm, belowPpm: design.belowPpm, medianShortfallCents: design.medianShortfallCents } : null,
      designRevision: design ? revision!.revision : null, designDate: design ? revision!.createdAt.toISOString().slice(0, 10) : null,
    }];
  }));
}

export type PackMixReport = Awaited<ReturnType<typeof collectPackMix>>;
const pct = (value: number) => (value / 10_000).toFixed(4) + '%';

export function staleManualFeeds(report: PackMixReport): string[] {
  return [...new Set(report.flatMap((r) => r.mix?.staleManualFeeds ?? []))].sort();
}

export function formatPackMix(report: PackMixReport): string[] {
  return [
    'Pack mix by offer (gross margin before fees and delivery, median shortfall on below-price pulls)',
    '  Review increases from the first matching revision: repeat ≥5 points, top or below ≥10 points, median gap ≥20% of price.',
    '  Also review outside the EV band, missing cost, margin <5%, or ≥10% chance of an undated or ≥3-day-old price (excluding pinned prices).',
    ...staleManualFeeds(report).map((feed) => `  REVIEW stale price feed: ${feed} (manual refresh)`),
    ...report.map(({ slug, level, priceCents, before, designRevision, designDate, mix: m }) => {
      const pack = `  ${slug} ${level} ${formatUsd(priceCents)}`;
      if (!m) return pack + ' REVIEW unpriced';
      const baseline = designRevision === null ? 'unavailable' : `revision ${designRevision} (${designDate} UTC)`;
      const gap = m.medianShortfallCents === null ? 'n/a' : formatUsd(m.medianShortfallCents);
      const margin = m.grossMarginPpm === null ? 'unknown' : pct(m.grossMarginPpm);
      const was: Record<string, string> = before ? {
        repeat: pct(before.repeatPpm), concentration: pct(before.topPpm), 'below price': pct(before.belowPpm),
        shortfall: before.medianShortfallCents === null ? 'none' : formatUsd(before.medianShortfallCents),
      } : {};
      const review = m.review.length ? ' REVIEW ' + m.review.map((r) => (was[r] ? `${r} (was ${was[r]})` : r)).join(', ') : '';
      return `${pack} [${m.offerVersion.slice(0, 10)}] EV ${pct(m.evPpm)}, repeat ${pct(m.repeatPpm)}, ` +
        `top ${m.mostLikely} ${pct(m.topPpm)}, below ${pct(m.belowPpm)}, median gap ${gap}, ` +
        `stale ${pct(m.stalePpm)}, pinned ${pct(m.pinnedPpm)}, margin ${margin}, baseline ${baseline}${review}`;
    }),
  ];
}
