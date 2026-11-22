import { Suspense, useEffect, type ReactNode } from 'react';
import { NavLink, Navigate, Route, Routes, useLocation } from 'react-router';
import { PrimaryButton } from '../design/components';
import { OfflineIcon } from '../design/icons';
import { CollectionTabIcon, PacksTabIcon, ProfileTabIcon, WalletTabIcon } from './tabIcons';
import { useApp } from './model';
import { ErrorBoundary } from './ErrorBoundary';
import { lazyRetry as lazy, preloadWhenIdle } from './recovery';

const OnboardingFlow = lazy(() => import('../features/onboarding/OnboardingFlow'));
const TermsUpdate = lazy(() => import('../features/onboarding/TermsUpdate'));
const PacksView = lazy(() => import('../features/packs/PacksView'));
const PackDetailView = lazy(() => import('../features/packs/PackDetailView'));
const CollectionView = lazy(() => import('../features/collection/CollectionView'));
const WalletView = lazy(() => import('../features/wallet/WalletView'));
const WalletReturn = lazy(() => import('../features/wallet/WalletReturn'));
const ProfileView = lazy(() => import('../features/profile/ProfileView'));
const GoogleCallback = lazy(() => import('../features/auth/GoogleCallback'));

/** RipApp.swift RootView: one screen per session phase. */
export function App() {
  const { phase, user, retryLaunch } = useApp();
  // Google's sign-in popup returns here; it only talks to the window that opened it.
  if (location.pathname === '/auth/google/callback') {
    return (
      <Lazy>
        <GoogleCallback />
      </Lazy>
    );
  }
  switch (phase) {
    case 'launching':
      return <div className="center-screen" aria-busy="true"><span className="spinner tertiary" /></div>;
    case 'signedOut':
    case 'onboarding':
      return (
        <Lazy>
          <OnboardingFlow />
        </Lazy>
      );
    case 'unreachable':
      return (
        <div className="center-screen">
          <div className="unavailable">
            <OfflineIcon size={44} />
            <h1>Can’t connect</h1>
            <p>Check your connection and try again.</p>
            <PrimaryButton onClick={() => void retryLaunch()}>Try again</PrimaryButton>
          </div>
        </div>
      );
    case 'signedIn':
      // The Terms changed since this user accepted them: ask again before anything else.
      if (user?.termsCurrent === false) {
        return (
          <Lazy>
            <TermsUpdate />
          </Lazy>
        );
      }
      return <MainTabs />;
  }
}

/** A lazy screen: blank while its chunk loads, Reload if it can't (reset by moving to another route). */
function Lazy({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  return (
    <ErrorBoundary resetKey={pathname}>
      <Suspense fallback={<div className="center-screen" aria-busy="true" />}>{children}</Suspense>
    </ErrorBoundary>
  );
}

const TABS = [
  { to: '/packs', label: 'Packs', Icon: PacksTabIcon },
  { to: '/collection', label: 'Collection', Icon: CollectionTabIcon },
  { to: '/wallet', label: 'Wallet', Icon: WalletTabIcon },
  { to: '/profile', label: 'Profile', Icon: ProfileTabIcon },
] as const;

/**
 * Pushed detail screens (a pack, Username, Provable Odds, Shipments, Shipping address): on phones
 * the floating tab bar steps aside, as a pushed screen hides it on iOS, so their own bottom bar
 * (Rip pack, Save) sits at the bottom instead of stacked on the tabs.
 */
const PUSHED = /^\/(packs\/[^/]+|profile\/(username|fairness|shipments|address))\/?$/;

/** MainTabs: Packs, Collection, Wallet, Profile. A floating tab bar on phones, a top bar on wide screens. */
function MainTabs() {
  useEffect(() => preloadWhenIdle([PacksView, PackDetailView, CollectionView, WalletView, ProfileView]), []);
  const { pathname } = useLocation();
  return (
    <div className={PUSHED.test(pathname) ? 'app pushed-route' : 'app'}>
      <Lazy>
        <Routes>
          <Route path="/" element={<Navigate to="/packs" replace />} />
          <Route path="/packs" element={<PacksView />} />
          <Route path="/packs/:slug" element={<PackDetailView />} />
          <Route path="/collection" element={<CollectionView />} />
          <Route path="/wallet" element={<WalletView />} />
          <Route path="/wallet/return" element={<WalletReturn />} />
          <Route path="/profile/*" element={<ProfileView />} />
          <Route path="*" element={<Navigate to="/packs" replace />} />
        </Routes>
      </Lazy>
      <nav className="tabbar" aria-label="Main">
        <span className="tabbar-brand">
          <img
            src="/img/brand/lockup-compact-holo.png"
            srcSet="/img/brand/lockup-compact-holo.png 1x, /img/brand/lockup-compact-holo@2x.png 2x, /img/brand/lockup-compact-holo@3x.png 3x"
            alt="Wildcard"
            width={133}
            height={36}
          />
          {/* The ivory look (For Her): the lockup set in ink and gold, since the holo one is drawn for black. */}
          <span className="tabbar-brand-ivory" aria-hidden="true">
            <span className="tabbar-brand-card">W</span>
            <span>WILD</span>
            <span className="gold">CARD</span>
          </span>
        </span>
        {TABS.map(({ to, label, Icon }) => (
          <NavLink key={to} to={to} className="tab">
            <Icon />
            <span>{label}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
