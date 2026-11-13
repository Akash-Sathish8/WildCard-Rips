import { lazy, Suspense, type ReactNode } from 'react';
import { NavLink, Navigate, Route, Routes } from 'react-router';
import { PrimaryButton } from '../design/components';
import { CollectionIcon, OfflineIcon, PacksIcon, ProfileIcon, WalletIcon } from '../design/icons';
import { useApp } from './model';

const OnboardingFlow = lazy(() => import('../features/onboarding/OnboardingFlow'));
const PacksView = lazy(() => import('../features/packs/PacksView'));
const PackDetailView = lazy(() => import('../features/packs/PackDetailView'));
const CollectionView = lazy(() => import('../features/collection/CollectionView'));
const WalletView = lazy(() => import('../features/wallet/WalletView'));
const WalletReturn = lazy(() => import('../features/wallet/WalletReturn'));
const ProfileView = lazy(() => import('../features/profile/ProfileView'));

/** RipApp.swift RootView: one screen per session phase. */
export function App() {
  const { phase, retryLaunch } = useApp();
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
      return <MainTabs />;
  }
}

function Lazy({ children }: { children: ReactNode }) {
  return <Suspense fallback={<div className="center-screen" aria-busy="true" />}>{children}</Suspense>;
}

const TABS = [
  { to: '/packs', label: 'Packs', Icon: PacksIcon },
  { to: '/collection', label: 'Collection', Icon: CollectionIcon },
  { to: '/wallet', label: 'Wallet', Icon: WalletIcon },
  { to: '/profile', label: 'Profile', Icon: ProfileIcon },
] as const;

/** MainTabs: Packs, Collection, Wallet, Profile. A floating tab bar on phones, a top bar on wide screens. */
function MainTabs() {
  return (
    <div className="app">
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
        <span className="tabbar-brand" aria-hidden="true">
          WildCard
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
