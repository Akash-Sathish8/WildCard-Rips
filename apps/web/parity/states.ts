/**
 * Screen states compared between the iOS app (simulator) and the web app. Each names the iOS
 * launch flags (apps/ios/Rip/App/Demo.swift) and the web route that show the same thing.
 * Every state is captured in light and dark.
 */
export interface ParityState {
  id: string;
  /** DEMO_* launch flags for the iOS app (Debug build, live mode). */
  ios: Record<string, string>;
  /** Web path (the parity query string is added by the capture). */
  web: string;
  /** Seconds to let the screen settle before capturing (data loads, entrance animations). */
  settle?: number;
  /** Max share of differing pixels to pass. Default 0.005 (0.5%). */
  budget?: number;
  /** Who is signed in: the onboarded parity account (default), a fresh or eligible account, or nobody. */
  session?: 'parity' | 'fresh' | 'eligible' | 'none';
  /** Capture with Reduce Motion on (both apps hold idle animations still), e.g. the sign-in turntable. */
  reducedMotion?: boolean;
  /**
   * Regions (points, full-screen coordinates) left out of the comparison because they differ by
   * decision, each with the reason. They're shown hatched in the report.
   */
  ignore?: { x: number; y: number; w: number; h: number; why: string }[];
}


import { APPLE_BUTTON } from './regions';
import { ART_STATES } from './states-art';
import { COLLECTION_STATES } from './states-collection';
import { ONBOARDING_STATES } from './states-onboarding';
import { PACKS_STATES } from './states-packs';
import { PROFILE_STATES } from './states-profile';
import { RIP_STATES } from './states-rip';
import { WALLET_STATES } from './states-wallet';

const BASE_STATES: ParityState[] = [
  { id: 'packs', ios: { DEMO_SCREEN: 'packs', DEMO_AUDIENCE: 'him' }, web: '/packs' },
  { id: 'packs-her', ios: { DEMO_SCREEN: 'packs', DEMO_AUDIENCE: 'her' }, web: '/packs?audience=her' },
  { id: 'pack', ios: { DEMO_SCREEN: 'pack', DEMO_PACK: 'daily-wear' }, web: '/packs/daily-wear', settle: 3 },
  { id: 'pack-odds', ios: { DEMO_SCREEN: 'pack', DEMO_PACK: 'daily-wear', DEMO_SHEET: 'odds' }, web: '/packs/daily-wear?sheet=odds', settle: 4 },
  { id: 'collection', ios: { DEMO_SCREEN: 'collection' }, web: '/collection' },
  { id: 'collection-item', ios: { DEMO_SCREEN: 'collection', DEMO_SHEET: 'item' }, web: '/collection?sheet=item', settle: 4 },
  { id: 'wallet', ios: { DEMO_SCREEN: 'wallet' }, web: '/wallet' },
  { id: 'wallet-deposit', ios: { DEMO_SCREEN: 'wallet', DEMO_SHEET: 'deposit' }, web: '/wallet?sheet=deposit', settle: 3 },
  { id: 'profile', ios: { DEMO_SCREEN: 'profile' }, web: '/profile' },
  { id: 'fairness', ios: { DEMO_SCREEN: 'fairness' }, web: '/profile/fairness', settle: 3 },
  { id: 'username', ios: { DEMO_SCREEN: 'username' }, web: '/profile/username' },
  { id: 'shipments', ios: { DEMO_SCREEN: 'shipments' }, web: '/profile/shipments' },
  { id: 'how-it-works', ios: { DEMO_SCREEN: 'how-it-works' }, web: '/profile?sheet=how-it-works', settle: 3 },
  { id: 'proof', ios: { DEMO_SCREEN: 'fairness', DEMO_SHEET: 'proof' }, web: '/profile/fairness?sheet=proof', settle: 4 },
  { id: 'collection-ship', ios: { DEMO_SCREEN: 'collection', DEMO_SHEET: 'ship' }, web: '/collection?sheet=ship', settle: 5 },
  { id: 'collector-search', ios: { DEMO_SCREEN: 'collection', DEMO_SHEET: 'collector' }, web: '/collection?sheet=collector', settle: 3 },
  // Onboarding
  { id: 'onboarding-account', session: 'none', ios: {}, web: '/', settle: 3, ignore: [APPLE_BUTTON] },
  { id: 'onboarding-email', session: 'none', ios: { DEMO_SCREEN: 'onboarding', DEMO_ONBOARDING_STEP: 'email' }, web: '/?step=email', settle: 3 },
  { id: 'onboarding-eligibility', session: 'fresh', ios: {}, web: '/', settle: 3 },
  { id: 'onboarding-explainer', session: 'eligible', ios: {}, web: '/', settle: 3 },
];

export const STATES: ParityState[] = [
  ...BASE_STATES,
  ...ART_STATES,
  ...PACKS_STATES,
  ...COLLECTION_STATES,
  ...WALLET_STATES,
  ...PROFILE_STATES,
  ...ONBOARDING_STATES,
  ...RIP_STATES,
];

export const THEMES = ['light', 'dark'] as const;
export type Theme = (typeof THEMES)[number];

/** iPhone 17 Pro: 402×874 points at 3x, safe areas 62 (top) and 34 (bottom). */
export const DEVICE = { width: 402, height: 874, scale: 3, safeTop: 62, safeBottom: 34, simulator: 'Rip iPhone 17 Pro' };
