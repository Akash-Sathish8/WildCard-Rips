import { and, eq } from 'drizzle-orm';
import { expectedValue, formatUsd, offerVersionOf, poolAt, STORE_CHECK_STALE_MS, VOLATILITIES, type CoreContext, type EvEntry } from '@rip/core';
import { schema } from '@rip/db';

type MixRow = EvEntry & { productKey: string | null; title: string; asOf: Date | null; costCents: bigint | null };
const ppm = (part: bigint, total: bigint) => Number(part * 1_000_000n / total);

/** Two independent draws on one offer. Combine units before squaring, even at different values. */
export function packMix(price: bigint, rows: MixRow[], now: Date) {
  const ev = expectedValue(rows);
  if (!ev) return null;
  const { weightedSum, totalWeight: total } = ev;
  const products = new Map<string, { title: string; weight: bigint }>();
  const losses: { cents: bigint; weight: bigint }[] = [];
  let below = 0n;
  let oldest: Date | null = null;
  let missing = 0;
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
    if (!row.asOf) missing++;
    else if (!oldest || row.asOf < oldest) oldest = row.asOf;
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
  if (repeatPpm >= 100_000) review.push('repeat');
  if (topPpm >= 250_000) review.push('concentration');
  if (belowPpm >= 800_000) review.push('below price');
  if (medianShortfallCents !== null && 2n * medianShortfallCents >= price) review.push('shortfall');
  if (missing) review.push('missing price date');
  if (oldest && now.getTime() - oldest.getTime() >= STORE_CHECK_STALE_MS) review.push('stale price');
  if (grossMarginPpm === null) review.push('missing cost');
  else if (grossMarginPpm < 50_000) review.push('margin');
  return {
    offerVersion: offerVersionOf(price, rows), evCents: ev.evCents, evPpm: ppm(weightedSum, ticket),
    repeatPpm, mostLikely: top.title, topPpm, belowPpm, medianShortfallCents,
    oldestPrice: oldest?.toISOString() ?? null, missingPriceDates: missing, grossMarginPpm, review,
  };
}

export async function collectPackMix(db: CoreContext['db'], now: Date) {
  const { packs: p, poolEntries: e, items: i, productPrices: q } = schema;
  const entries = await db.select({
    slug: p.slug, price: p.priceCents, itemId: i.id, productKey: i.productKey, title: i.title,
    weight: e.weight, weightSteady: e.weightSteady, weightWild: e.weightWild, fmvCents: i.fmvCents,
    asOf: q.asOf, costCents: q.costCents, override: i.fmvOverrideCents, overrideAt: i.fmvOverrideAt,
  }).from(p)
    .innerJoin(e, and(eq(e.packId, p.id), eq(e.status, 'active')))
    .innerJoin(i, eq(i.id, e.itemId))
    .leftJoin(q, eq(q.productKey, i.productKey))
    .where(eq(p.status, 'active')).orderBy(p.slug, i.title);
  const pools = new Map<string, typeof entries>();
  for (const row of entries) {
    const pool = pools.get(row.slug) ?? [];
    pool.push({ ...row, asOf: row.override === null ? row.asOf : row.overrideAt });
    pools.set(row.slug, pool);
  }
  return [...pools].flatMap(([slug, pool]) => VOLATILITIES.flatMap((level) => {
    const rows = poolAt(pool, level);
    const priceCents = pool[0]!.price;
    return rows ? [{ slug, level, priceCents, mix: packMix(priceCents, rows, now) }] : [];
  }));
}

export type PackMixReport = Awaited<ReturnType<typeof collectPackMix>>;
const pct = (value: number) => (value / 10_000).toFixed(4) + '%';

export function formatPackMix(report: PackMixReport): string[] {
  return [
    'Pack mix by offer (gross margin before fees and delivery, median shortfall on below-price pulls)',
    '  Review at repeat ≥10%, top ≥25%, below ≥80%, shortfall ≥50% of price, price age ≥3 days, margin <5% or missing data.',
    ...report.map(({ slug, level, priceCents, mix: m }) => {
      const pack = `  ${slug} ${level} ${formatUsd(priceCents)}`;
      if (!m) return pack + ' REVIEW unpriced';
      const gap = m.medianShortfallCents === null ? 'n/a' : formatUsd(m.medianShortfallCents);
      const margin = m.grossMarginPpm === null ? 'unknown' : pct(m.grossMarginPpm);
      const review = m.review.length ? ' REVIEW ' + m.review.join(', ') : '';
      return `${pack} [${m.offerVersion.slice(0, 10)}] EV ${pct(m.evPpm)}, repeat ${pct(m.repeatPpm)}, ` +
        `top ${m.mostLikely} ${pct(m.topPpm)}, below ${pct(m.belowPpm)}, median gap ${gap}, ` +
        `oldest ${m.oldestPrice ?? 'unknown'}, margin ${margin}${review}`;
    }),
  ];
}
