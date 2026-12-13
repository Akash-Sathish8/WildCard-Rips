/**
 * The shelf and the pack page show the same pack the same way. From the 12 Dec 2026 user test
 * (speed-09, desktop-04, bottles-07, sizes-09): in 7 of 8 packs the page's top bottles (and the
 * bottle in the box) differed from the shelf's, and Top pulls listed one fragrance twice.
 * Straight from the API, on the full seeded catalog (both shelves, all eight packs).
 */
import { expect, test } from '@playwright/test';
import { API_URL, DEV_REGION } from './env';

interface Card {
  id: string;
  title: string;
  imageUrl: string | null;
  display: { brand: string; name: string };
}
interface Pack {
  id: string;
  slug: string;
  topItems: Card[];
}

const get = async <T>(path: string): Promise<T> => {
  const res = await fetch(`${API_URL}${path}`, { headers: { 'x-dev-region': DEV_REGION } });
  expect(res.status, path).toBe(200);
  return (await res.json()) as T;
};

test.beforeEach(() => {
  // No browser in this one: once is enough.
  test.skip(test.info().project.name !== 'chromium-phone', 'API only');
});

test('every pack: the page leads with the shelf\'s bottles, each fragrance once', async () => {
  const { packs } = await get<{ packs: Pack[] }>('/packs');
  expect(packs.length).toBeGreaterThanOrEqual(8);
  for (const pack of packs) {
    const page = await get<Pack>(`/packs/${pack.id}`);
    expect(page.topItems.map((i) => i.title), `${pack.slug}: page vs shelf`).toEqual(pack.topItems.map((i) => i.title));
    const names = pack.topItems.map((i) => `${i.display.brand} ${i.display.name}`.toLowerCase());
    expect(new Set(names).size, `${pack.slug}: ${names.join(', ')}`).toBe(names.length);
    expect(pack.topItems).toHaveLength(3);
  }
});
