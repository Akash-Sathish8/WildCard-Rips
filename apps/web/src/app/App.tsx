import { Suspense, useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate, useParams } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import type { PackSummary } from '../api/types';
import { changeLook, currentLook, isVanity, type Look } from '../lib/look';
import { shelfKey } from '../lib/categories';
import { PrimaryButton } from '../design/components';
import { SlowNote } from '../design/SlowNote';
import { OfflineIcon } from '../design/icons';
import { CollectionTabIcon, PacksTabIcon, ProfileTabIcon, WalletTabIcon } from './tabIcons';
import { EarlyPage, earlyKind } from './EarlyPage';
import { useIntro } from './intro';
import { useApp } from './model';
import { ErrorBoundary } from './ErrorBoundary';
import { lazyRetry as lazy, preloadWhenIdle } from './recovery';
import { AccountGate, SignedOutPanel } from '../features/auth/AccountGate';
import { useScrollMemory } from './scrollMemory';
import { useNavFocus } from './navFocus';
import { sectionTitle } from '../lib/title';
import { canNavTransition, navTransition } from '../lib/navTransition';
import { namesShelf, requestHome } from '../lib/home';

const TermsUpdate = lazy(() => import('../features/onboarding/TermsUpdate'));
const PacksView = lazy(() => import('../features/packs/PacksView'));
const PackDetailView = lazy(() => import('../features/packs/PackDetailView'));
const NotFoundPage = lazy(() => import('../features/packs/NotFoundPage'));
const CollectionView = lazy(() => import('../features/collection/CollectionView'));
const SignedOutCollection = lazy(() => import('../features/collection/SignedOutCollection'));
const CollectorSearch = lazy(() => import('../features/collectors/CollectorSearch').then((m) => ({ default: m.CollectorSearch })));
const WalletView = lazy(() => import('../features/wallet/WalletView'));
const WalletReturn = lazy(() => import('../features/wallet/WalletReturn'));
const ProfileView = lazy(() => import('../features/profile/ProfileView'));
const SignedOutProfile = lazy(() => import('../features/profile/SignedOutProfile'));
/** Unlinked preview: three.js and the physics load only here. */
const ThreePage = lazy(() => import('../features/three/ThreePage'));
const GoogleCallback = lazy(() => import('../features/auth/GoogleCallback'));

/** The code of the screen this address opens, asked for by main.tsx alongside the session check. */
export function preloadScreen(path: string): void {
  const kind = earlyKind(path);
  if (kind) void (kind === 'pack' ? PackDetailView : PacksView).preload();
}

/** RipApp.swift RootView: one screen per session phase. */
export function App() {
  const { phase, user, retryLaunch } = useApp();
  const intro = useIntro();
  // Google's sign-in popup returns here; it only talks to the window that opened it.
  if (location.pathname === '/auth/google/callback') {
    return (
      <Lazy>
        <GoogleCallback />
      </Lazy>
    );
  }
  // The packs' intro is playing: the page is put together once they have landed, not while they fall.
  if (intro && earlyKind(location.pathname) === 'shelf') return <EarlyPage kind="shelf" />;
  switch (phase) {
    case 'launching': {
      const kind = earlyKind(location.pathname);
      if (kind) return <EarlyPage kind={kind} />;
      // A slow first answer shows the brand, not a black screen with a lone spinner (chaos-08).
      return (
        <div className="center-screen launch-screen" aria-busy="true">
          <img className="launch-mark" src="/img/brand/wordmark-holo-2x.webp" alt="" />
          <span className="spinner tertiary" />
          <SlowNote />
        </div>
      );
    }
    case 'unreachable':
      return (
        <div className="center-screen">
          <div className="unavailable">
            <OfflineIcon size={44} />
            <h1>{navigator.onLine ? 'Something went wrong' : 'Can’t connect'}</h1>
            <p>{navigator.onLine ? 'It’s on our side. Try again in a moment.' : 'This opens when you’re back online.'}</p>
            <PrimaryButton onClick={() => void retryLaunch()}>Try again</PrimaryButton>
          </div>
        </div>
      );
    default:
      // The Terms changed since this user accepted them: ask again before anything else.
      if (phase === 'signedIn' && user?.termsCurrent === false) {
        return (
          <Lazy>
            <TermsUpdate />
          </Lazy>
        );
      }
      // Signed in or not, the same app: everything is open to look at, and the account gate asks
      // for an account only to rip, add funds or open a personal tab.
      return (
        <AccountGate>
          <MainTabs />
        </AccountGate>
      );
  }
}

/** A personal tab: its screen once there's an account, a Sign in panel before. */
function Personal({ title, line, children }: { title: string; line: string; children: ReactNode }) {
  const { phase } = useApp();
  return phase === 'signedOut' ? <SignedOutPanel title={title} line={line} /> : <>{children}</>;
}

/**
 * Collection: yours once there's an account. Signed out, a shared link (`?collector=<name>`) still
 * opens that person's public shelves; closing it goes to the packs.
 */
function CollectionRoute() {
  const { phase } = useApp();
  const { search } = useLocation();
  const navigate = useNavigate();
  if (phase === 'signedOut' && new URLSearchParams(search).has('collector')) {
    return (
      <>
        <SignedOutCollection />
        <CollectorSearch open onClose={() => navigate('/packs', { replace: true })} />
      </>
    );
  }
  return phase === 'signedOut' ? <SignedOutCollection /> : <CollectionView />;
}

/** Profile: the account's screen, or Sign in and How it works before there is one. */
function ProfileRoute() {
  const { phase } = useApp();
  return phase === 'signedOut' ? <SignedOutProfile /> : <ProfileView />;
}

/** A lazy screen: blank while its chunk loads, Reload if it can't (reset by moving to another route). */
function Lazy({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const early = earlyKind(pathname);
  return (
    <ErrorBoundary resetKey={pathname}>
      <Suspense fallback={early ? <EarlyPage kind={early} /> : <div className="center-screen" aria-busy="true"><SlowNote /></div>}>{children}</Suspense>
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

/** navigator.onLine, kept current. */
function useOnline(): boolean {
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  return online;
}

/** True at desktop/tablet width (`min-width: 768px`), where the top tab bar stays visible on pushed routes. */
function useWide(): boolean {
  const [wide, setWide] = useState(() => (typeof matchMedia === 'undefined' ? true : matchMedia('(min-width: 768px)').matches));
  useEffect(() => {
    if (typeof matchMedia === 'undefined') return;
    const mq = matchMedia('(min-width: 768px)');
    const on = () => setWide(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return wide;
}

/** MainTabs: Packs, Collection, Wallet, Profile. A floating tab bar on phones, a top bar on wide screens. */
function MainTabs() {
  useEffect(() => preloadWhenIdle([PacksView, PackDetailView, CollectionView, WalletView, ProfileView, SignedOutCollection, SignedOutProfile]), []);
  // The pack screen is the likeliest next tap: its code comes as soon as the page has loaded, not
  // after the idle wait, so an early View pack doesn't slide over a copy of the shelf (speed-02).
  useEffect(() => {
    const go = () => void PackDetailView.preload();
    if (document.readyState === 'complete') go();
    else window.addEventListener('load', go, { once: true });
    return () => window.removeEventListener('load', go);
  }, []);
  const { pathname } = useLocation();
  useScrollMemory();
  useNavFocus();
  // Before the screens' own effects, so a pack's title (usePageTitle) wins.
  useLayoutEffect(() => {
    document.title = sectionTitle(pathname);
  }, [pathname]);
  const navigate = useNavigate();
  const qc = useQueryClient();
  /** The look a tab will be in: Packs is in its remembered shelf's (when the shelf is known), the rest dark. */
  const lookOf = (to: string): Look | null => {
    if (!to.startsWith('/packs')) return 'dark';
    if (pathname.startsWith('/packs')) return null;
    let key: string | null = null;
    try {
      key = localStorage.getItem('packs.shelf');
    } catch {
      // Private mode: no remembered shelf.
    }
    const pack = qc.getQueryData<{ packs: PackSummary[] }>(['packs'])?.packs.find((p) => shelfKey(p) === key);
    return pack ? (isVanity(pack.palette) ? 'vanity' : 'dark') : null;
  };
  /** A tab that changes the look (into or out of For Her): the old screen cross-fades into the new one. */
  const tabLook = (to: string) => (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const look = lookOf(to);
    if (look === null || look === currentLook()) return;
    e.preventDefault();
    changeLook(look, () => navigate(to));
  };
  const online = useOnline();
  const wide = useWide();
  const pushed = PUSHED.test(pathname);
  const showTabs = wide || !pushed;
  /**
   * The selection capsule: one shape that slides from tab to tab (as iOS 26's bar does), not one
   * per tab that fades. Placed on the selected tab after every route change and resize; the
   * first placement doesn't slide.
   */
  const capsuleRef = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    if (!showTabs) return;
    const cap = capsuleRef.current;
    const bar = cap?.parentElement;
    if (!cap || !bar) return;
    const place = () => {
      const tab = bar.querySelector<HTMLElement>('.tab[aria-current="page"]');
      if (!tab || tab.offsetWidth === 0) {
        cap.style.opacity = '0';
        return;
      }
      const first = cap.dataset.placed === undefined;
      if (first) cap.style.transition = 'none';
      // Wider than its slot on phones (94pt over ~86pt), as iOS draws it.
      const grow = wide ? 0 : 4.2;
      cap.style.width = `${tab.offsetWidth + grow * 2}px`;
      cap.style.height = `${tab.offsetHeight}px`;
      cap.style.transform = `translate(${tab.offsetLeft - grow}px, ${tab.offsetTop}px)`;
      cap.style.opacity = '1';
      if (first) {
        cap.dataset.placed = '';
        void cap.offsetWidth;
        cap.style.transition = '';
      }
    };
    place();
    const ro = new ResizeObserver(place);
    ro.observe(bar);
    // The wide bar keeps its size as the window changes while its tabs move with the centred
    // column, so the bar's own size never changes: the window's does (desktop-01).
    window.addEventListener('resize', place);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', place);
    };
  }, [pathname, showTabs, wide]);
  /** A link into a pushed screen (a profile row, Provable Odds): pushed in, as iOS does (phones). */
  const pushLinks = (e: MouseEvent<HTMLDivElement>) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = (e.target as Element).closest?.('a[href]') as HTMLAnchorElement | null;
    if (!a || (a.target && a.target !== '_self') || a.hasAttribute('download')) return;
    const url = new URL(a.href, location.href);
    if (url.origin !== location.origin || !PUSHED.test(url.pathname) || PUSHED.test(pathname) || !canNavTransition()) return;
    e.preventDefault();
    navTransition('push', () => void navigate(url.pathname + url.search + url.hash));
  };
  return (
    <div className={pushed ? 'app pushed-route' : 'app'} onClickCapture={pushLinks}>
      {/* First in the page, so the keyboard reaches the tabs before the screen (desktop-09); fixed, so where it sits in the page changes nothing on screen. */}
      {showTabs && (
        <nav className="tabbar" aria-label="Main">
          {/* The logo goes home from anywhere: Packs at its start (lib/home.ts). */}
          <Link
            to="/packs"
            className="tabbar-brand"
            aria-label="Wildcard, home"
            onClick={(e) => {
              if (e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) requestHome();
              tabLook('/packs')(e);
            }}
          >
            {/* Lazy: the tab bar hides the logo on a phone, and a hidden lazy image isn't fetched. */}
            <img
              src="/img/brand/lockup-compact-holo.png"
              srcSet="/img/brand/lockup-compact-holo.png 1x, /img/brand/lockup-compact-holo@2x.png 2x, /img/brand/lockup-compact-holo@3x.png 3x"
              alt="Wildcard"
              width={133}
              height={36}
              loading="lazy"
            />
          </Link>
          <span ref={capsuleRef} className="tabbar-capsule" aria-hidden="true" />
          {TABS.map(({ to, label, Icon }) => (
            <NavLink key={to} to={to} className="tab" onClick={tabLook(to)}>
              <Icon />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>
      )}
      {/* While there's no connection: a small pill under the top edge (the app's matches). */}
      <div className="offline-pill" role="status" hidden={online}>
        <OfflineIcon size={14} />
        You’re offline
      </div>
      <Lazy>
        <Routes>
          <Route path="/" element={<ToPacks />} />
          <Route path="/packs" element={<PacksView />} />
          <Route path="/packs/:slug" element={<PackDetailView />} />
          <Route path="/collection" element={<CollectionRoute />} />
          <Route path="/u/:name" element={<CollectorLink />} />
          <Route
            path="/wallet"
            element={
              <Personal title="Wallet" line="Sign in to see your balance.">
                <WalletView />
              </Personal>
            }
          />
          <Route path="/wallet/return" element={<WalletReturn />} />
          <Route path="/profile/*" element={<ProfileRoute />} />
          <Route path="/joker" element={<ThreePage key="joker" joker />} />
          <Route path="/3d" element={<ThreePage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </Lazy>
      {/* The bar edges on a phone (shell.css): real elements, so iPhone Safari carries them under its bars. */}
      <div className="edge-top" aria-hidden="true" />
      <div className="edge-bottom" aria-hidden="true" />
    </div>
  );
}

/** A shared shelves link, ripwildcard.com/u/<name>: that collector's shelves on Collection. */
/** The bare domain opens the packs on For Him - Fragrances, keeping the link's query (a creator's tracked link) and hash. */
function ToPacks() {
  const { search, hash } = useLocation();
  const linked = namesShelf(search);
  useLayoutEffect(() => {
    if (!linked) requestHome();
  }, [linked]);
  return <Navigate to={`/packs${search}${hash}`} replace />;
}

function CollectorLink() {
  const { name = '' } = useParams();
  return <Navigate to={`/collection?collector=${encodeURIComponent(name)}`} replace />;
}
