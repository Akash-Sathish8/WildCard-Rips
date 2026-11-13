import type { ParityState } from './states';

/**
 * Extra parity states owned by the rip port. Capture their iOS references with capture-ios.ts <id> (it waits for the simulator lock).
 *
 * The rip runs on its own against a stand-in server on both sides, so nothing is bought from the
 * parity account: iOS DEMO_SCREEN=rip-stage (the mock server, whatever the API mode), the web
 * the dev preview page (src/features/rip/preview). DEMO_FREEZE_AT / ?freeze= hold the vault
 * opening at one moment, every animation and effect drawn as it stands then.
 *
 * Timeline (the pull in by the end of the countdown): mines land at 0.79, 1.41, 1.97; armed
 * 2.33; countdown 2.89–4.935; held breath to 5.375; blast; door gone 6.04; then the climb
 * (rank × the climb gaps), the reveal (common 7.34, legendary 9.06), the caption 0.54 s later,
 * and the panel after the hold (common 8.73, legendary 11.25).
 */

const PACK = 'niche-reserve';
/** One bottle per tier from the Ace pack, each its own rarity there. */
const BOTTLES = {
  common: 'givenchy-gentleman-society-edp-100',
  uncommon: 'tom-ford-oud-minerale-edp-100',
  rare: 'creed-santal-edp-100',
  epic: 'roja-diaghilev-parfum-100',
  legendary: 'creed-aventus-edp-250-2010',
} as const;
type Tier = keyof typeof BOTTLES;

const PREVIEW = '/src/features/rip/preview/index.html';

function rip(id: string, tier: Tier, freeze: number, opts: { settle?: number; budget?: number; stage?: string } = {}): ParityState {
  const ios: Record<string, string> = {
    DEMO_SCREEN: 'rip-stage',
    DEMO_PACK: PACK,
    DEMO_ITEM: BOTTLES[tier],
    DEMO_RARITY: tier,
    DEMO_FREEZE_AT: String(freeze),
  };
  let web = `${PREVIEW}?pack=${PACK}&item=${BOTTLES[tier]}&rarity=${tier}&freeze=${freeze}`;
  if (opts.stage) {
    ios.DEMO_RIP_STAGE = opts.stage;
    web += `&stage=${opts.stage}`;
  }
  return { id, ios, web, settle: opts.settle ?? 5, budget: opts.budget ?? 0.02 };
}

/** Act 1 (set) and act 2 (tension) look the same whatever was pulled. */
const SET = [0.3, 0.6, 0.7, 0.8, 0.95, 1.3, 1.45, 1.8, 2.0, 2.35, 2.5, 2.8];
const TENSION = [3.0, 3.3, 3.6, 3.9, 4.2, 4.5, 4.7, 4.9, 5.0, 5.15, 5.3, 5.37];
/**
 * Act 3: the blast, the smoke and the shape, the climb, the reveal.
 *
 * The blast frames with the door in flight (5.45, 5.55) can't be judged here: Playwright's WebKit
 * (headless or headed) draws a CSS perspective() transform differently from its own DOMMatrix,
 * from Chromium and from Mobile Safari. The door's transform matches SwiftUI's math exactly;
 * checked against SwiftUI's own render (ImageRenderer) and in the iOS Simulator's Safari, where
 * 5.45 matches the iOS reference to 0.05% over the vault (2026-11-13). Here they read 5-17%.
 */
const RELEASE_COMMON = [5.4, 5.45, 5.55, 5.7, 5.9, 6.1, 6.4, 6.9, 7.2, 7.45, 7.7, 8.2];
const RELEASE_LEGENDARY = [5.4, 5.55, 5.9, 6.4, 7.0, 7.5, 8.0, 8.5, 9.1, 9.3, 9.7, 10.5];
/** Around each reveal, where the light surges (common 7.34, legendary 9.06). */
const REVEAL_COMMON = [7.38, 7.55];
const REVEAL_LEGENDARY = [9.0, 9.2, 9.4, 9.6];

const name = (s: number) => s.toFixed(2).replace('.', '_');

export const RIP_STATES: ParityState[] = [
  ...SET.map((s) => rip(`rip-set-${name(s)}`, 'legendary', s, { settle: 4 })),
  ...TENSION.map((s) => rip(`rip-tension-${name(s)}`, 'legendary', s, { settle: 4 })),
  ...RELEASE_COMMON.map((s) => rip(`rip-common-${name(s)}`, 'common', s)),
  ...RELEASE_LEGENDARY.map((s) => rip(`rip-legendary-${name(s)}`, 'legendary', s)),
  ...REVEAL_COMMON.map((s) => rip(`rip-common-${name(s)}`, 'common', s)),
  ...REVEAL_LEGENDARY.map((s) => rip(`rip-legendary-${name(s)}`, 'legendary', s)),
  // The decision panel, once the value has counted up, per tier.
  ...(Object.keys(BOTTLES) as Tier[]).map((tier) => rip(`rip-decision-${tier}`, tier, 12, { settle: 9 })),
  // The purchase refused (no balance): the mines stand down, Add funds.
  rip('rip-error', 'legendary', 3, { stage: 'error', settle: 5 }),
  // Sold and kept: the bottle gone, the outcome and Done / Open another.
  rip('rip-sold', 'rare', 12, { stage: 'sold', settle: 14 }),
  rip('rip-kept', 'epic', 12, { stage: 'vaulted', settle: 14 }),
];
