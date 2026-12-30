import { MIN_DEPOSIT_CENTS, SHIPPING_FEE_CENTS, solveVolatility, VOLATILITIES, type CatalogProduct, type ClassicShape } from '@rip/core';

const price = 500;
const delivery = Number(SHIPPING_FEE_CENTS);
const deposit = Number(MIN_DEPOSIT_CENTS);
const fee = (amount: number) => Math.ceil(37 + amount * 1.07 * 0.047);
const ticketFee = Math.ceil(fee(deposit) * price / deposit);
// Allow a second minimum deposit for delivery. Ignore any leftover credit as revenue.
const shippedFee = Math.max(fee(price + delivery), ticketFee + fee(Math.max(deposit, delivery)));
export const floorCents = 20;
export const freightCents: Record<string, number> = { fragrances: 895, golf: 899 };

export function jokerRows(pool: CatalogProduct[], costs: Map<string, bigint>, freight: number) {
  if (!Number.isSafeInteger(freight) || freight < 0) throw Error('Invalid freight');
  return pool.flatMap(item => {
    const cost = Number(costs.get(item.key) ?? item.costCents);
    if (!Number.isSafeInteger(cost) || cost <= 0) throw Error('Missing cost for ' + item.key);
    const sold = price - ticketFee - Number(item.valueCents);
    const shipped = price + delivery - shippedFee - Math.ceil((cost + freight) * 1075 / 1000);
    return Array.from({ length: item.units }, () => ({ value: item.valueCents, cost, sold, shipped }));
  });
}

export function scoreJoker(rows: ReturnType<typeof jokerRows>, targetEvBps: number, classicShape: ClassicShape) {
  const band = { priceCents: 500n, targetEvBps, evBandLowBps: targetEvBps - 500, evBandHighBps: targetEvBps + 500 };
  return VOLATILITIES.map(mode => {
    const result = solveVolatility(rows.map(r => r.value), band, mode, classicShape);
    if (!result.ok) return null;
    const total = result.weights.reduce((a, b) => a + b, 0);
    const mean = (f: (r: typeof rows[number]) => number) =>
      rows.reduce((sum, r, i) => sum + result.weights[i]! * f(r), 0) / total;
    return {
      mode, ev: mean(r => Number(r.value)), cost: mean(r => r.cost),
      hit: mean(r => Number(r.value >= 500n)), concentration: Math.max(...result.weights) / total,
      sell: mean(r => r.sold), ship: mean(r => r.shipped), worst: mean(r => Math.min(r.sold, r.shipped)),
    };
  });
}

// Maximize player EV within the pilot's range. For ties prefer the less concentrated distribution.
// Evaluate fixed, public odds for the whole pool. No user data or past results enter the calculation.
export function chooseJokerTerms(rows: ReturnType<typeof jokerRows>) {
  for (let targetEvBps = 8600; targetEvBps >= 7000; targetEvBps -= 10) {
    const feasible = (['standard', 'centered'] as const).flatMap(classicShape => {
      const scores = scoreJoker(rows, targetEvBps, classicShape);
      if (!scores.every(s => s && s.worst >= floorCents)) return [];
      return [{ classicShape, targetEvBps, concentration: scores.reduce((sum, s) => sum + s!.concentration, 0) }];
    });
    const best = feasible.sort((a, b) => a.concentration - b.concentration)[0];
    if (best) return { classicShape: best.classicShape, targetEvBps };
  }
  throw Error('No Joker configuration covers the contribution floor across all modes');
}
