import type { ParityState } from './states';

/**
 * Extra parity states owned by the art port. Capture their iOS references with capture-ios.ts <id> (it waits for the simulator lock).
 *
 * art-drawn-<n>: the collection's item card with a drawn bottle (no photo). iOS runs its
 * in-memory mock API without the dev photos, seeded with n pulls; the card opens on the newest,
 * an unsteered draw from pack n-6 (7 = Jack, 8 = King, 9 = Ace), so the bottle varies per launch
 * (steering it with DEMO_ITEM re-rolls the seeded pulls for minutes). After a capture, record
 * the bottles shown in src/art/preview/mock-items.json (key "<id>-<theme>"). The web side is the
 * art preview page, which lays the card out where the sheet puts it; compare by region with
 * `node src/art/preview/compare.mjs drawn` (the rest of the screen is the collection port's
 * sheet), so the whole-screen budget doesn't apply here.
 */
const drawn = (n: number): ParityState => ({
  id: `art-drawn-${n}`,
  ios: { RIP_API_MODE: 'mock', DEMO_NO_DEV_PHOTOS: '1', DEMO_SEED_PULLS: String(n), DEMO_SCREEN: 'collection', DEMO_SHEET: 'item' },
  web: `/src/art/preview/index.html?state=card&mock=art-drawn-${n}`,
  settle: 8,
  budget: 1,
});

export const ART_STATES: ParityState[] = [drawn(7), drawn(8), drawn(9)];
