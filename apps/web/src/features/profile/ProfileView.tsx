/**
 * Profile, ported from apps/ios/Rip/Features/Profile/ProfileView.swift. Renders its own
 * sub-routes the way the iOS NavigationStack pushes them: fairness, username, shipments and
 * address (a sheet on iOS; a pushed page here).
 */
import { useCallback, useLayoutEffect, useState } from 'react';
import { Link, Navigate, Route, Routes, useNavigate, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { ApiError, api } from '../../api/client';
import type { User } from '../../api/types';
import { useApp } from '../../app/model';
import { SIGN_OUT_FAILED } from '../../lib/signOut';
import { UsernameEditor } from '../collectors/UsernameEditor';
import { HowItWorksSheet } from '../onboarding/HowItWorksSheet';
import { AddressForm } from '../shipping/AddressForm';
import ShipmentsView from '../shipping/ShipmentsView';
import { DeleteAccountConfirmation } from './DeleteAccount';
import FairnessView from './FairnessView';
import {
  AtIcon,
  BoxIcon,
  HapticsIcon,
  MapPinIcon,
  PeopleIcon,
  ShieldCheckIcon,
  SpeakerIcon,
} from './icons';
import { HowItWorksRow, SupportLinks } from './ProfileLinks';
import { useFeedbackSetting } from './settings';
import { Disclosure, FooterError, ListSection, NavBar, RowLabel, Switch, useBack } from './ui';
import './profile.css';
import { useNoun } from '../../lib/categories';

export default function ProfileView() {
  return (
    <Routes>
      <Route index element={<ProfileHome />} />
      <Route path="fairness" element={<FairnessView />} />
      <Route path="username" element={<UsernameScreen />} />
      <Route path="shipments" element={<ShipmentsScreen />} />
      <Route path="address" element={<AddressScreen />} />
      <Route path="*" element={<Navigate to="/profile" replace />} />
    </Routes>
  );
}

function displayName(user: User | null): string {
  if (!user) return '';
  if (user.username) return `@${user.username}`;
  if (user.legalName) return `${user.legalName.first} ${user.legalName.last}`;
  return user.displayName ?? user.email;
}

function kycLabel(user: User | null): string {
  switch (user?.kycStatus) {
    case 'verified':
      return 'Identity verified';
    case 'pending':
      return 'Verification in review';
    case 'rejected':
      return 'Verification needs attention';
    default:
      return 'Identity not verified yet';
  }
}

function ProfileHome() {
  const noun = useNoun();
  const app = useApp();
  const user = app.user;
  const [params, setParams] = useSearchParams();
  // `?sheet=how-it-works` opens it once (a deep link); the sheet's own history entry does the rest.
  const [showHowItWorks, setShowHowItWorks] = useState(() => params.get('sheet') === 'how-it-works');
  const [savingVisibility, setSavingVisibility] = useState(false);
  const [visibilityError, setVisibilityError] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);
  const [sound, setSound] = useFeedbackSetting('rip.sound');
  const [haptics, setHaptics] = useFeedbackSetting('rip.haptics');
  // A mouse and keyboard can't buzz: the switch is only offered on touch screens.
  const [touch] = useState(() => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches);

  // Withdrawals on or off (the wallet says); the identity row only shows while they're on.
  const walletFlags = useQuery({ queryKey: ['wallet-flags'], queryFn: () => api.wallet(), staleTime: 60_000 });
  const withdrawals = walletFlags.data?.withdrawalsEnabled === true;
  const name = displayName(user);
  // The initial of the name shown beside it (not of the email under it).
  const initial = name.replace(/^@/, '').slice(0, 1).toUpperCase() || '?';
  // The city alone: with its state, "Chapel Hill, NC" was cut to "Chapel Hill, …" on a phone.
  const address = user?.address?.city ?? 'Add';
  const isPublic = user?.collectionPublic ?? false;

  // Before the sheet adds its history entry (a passive effect), so Back lands on a clean URL.
  useLayoutEffect(() => {
    if (!params.has('sheet')) return;
    setParams(
      (p) => {
        p.delete('sheet');
        return p;
      },
      { replace: true },
    );
    // Mount only: the link has been read.
  }, []);
  const closeHowItWorks = useCallback(() => setShowHowItWorks(false), []);

  async function setPublic(next: boolean) {
    setSavingVisibility(true);
    setVisibilityError(null);
    try {
      const res = await api.setCollectionPublic(next);
      app.updateUser(res.user);
    } catch (err) {
      setVisibilityError(err instanceof ApiError ? err.message : 'Something went wrong. Try again.');
    } finally {
      setSavingVisibility(false);
    }
  }

  let visibilityFooter;
  if (visibilityError) visibilityFooter = <FooterError>{visibilityError}</FooterError>;
  else if (!user?.username) visibilityFooter = 'Choose a username to share your collection.';
  else visibilityFooter = isPublic ? `Anyone can see your ${noun.many} at ripwildcard.com/u/${user.username}.` : `Only you can see your ${noun.many}.`;

  return (
    <main className="page profile-column">
      <h1 className="page-title">Profile</h1>

      <ListSection>
        <div className="ls-row profile-header">
          <span className="profile-avatar" aria-hidden="true">
            {initial}
          </span>
          <div className="profile-who">
            <span className="profile-name">{name}</span>
            {name !== user?.email && <span className="profile-email">{user?.email ?? ''}</span>}
            {/* Identity only matters for withdrawals: shown while they're on. */}
            {withdrawals && user?.kycStatus === 'verified' && <span className="profile-kyc">{kycLabel(user)}</span>}
          </div>
        </div>
        {withdrawals && user && user.kycStatus !== 'verified' && (
          <Link to="/wallet?sheet=verify" className="ls-row">
            <RowLabel icon={<ShieldCheckIcon />}>Verify your ID</RowLabel>
            {user.kycStatus !== 'none' && <span className="ls-value tertiary">{user.kycStatus === 'pending' ? 'In review' : 'Needs attention'}</span>}
            <Disclosure />
          </Link>
        )}
      </ListSection>

      <ListSection footer={visibilityFooter}>
        <Link to="username" className="ls-row">
          <RowLabel icon={<AtIcon />}>Username</RowLabel>
          <span className="ls-value">{user?.username ? `@${user.username}` : 'Choose'}</span>
          <Disclosure />
        </Link>
        <div className="ls-row">
          <RowLabel icon={<PeopleIcon />}>
            <label htmlFor="profile-public">Public collection</label>
          </RowLabel>
          <Switch
            id="profile-public"
            label="Public collection"
            checked={isPublic}
            disabled={!user?.username || savingVisibility}
            onChange={(v) => void setPublic(v)}
          />
        </div>
      </ListSection>

      <ListSection>
        <div className="ls-row">
          <RowLabel icon={<SpeakerIcon />}>
            <label htmlFor="profile-sound">Sound</label>
          </RowLabel>
          <Switch id="profile-sound" label="Sound" checked={sound} onChange={setSound} />
        </div>
        {touch && (
          <div className="ls-row">
            <RowLabel icon={<HapticsIcon />}>
              <label htmlFor="profile-haptics">Haptics</label>
            </RowLabel>
            <Switch
              id="profile-haptics"
              label="Haptics"
              checked={haptics}
              onChange={(on) => {
                setHaptics(on);
                if (on) navigator.vibrate?.(10);
              }}
            />
          </div>
        )}
      </ListSection>

      <ListSection>
        <HowItWorksRow onClick={() => setShowHowItWorks(true)} />
        <Link to="fairness" className="ls-row">
          <RowLabel icon={<ShieldCheckIcon />}>Provable Odds</RowLabel>
          <Disclosure />
        </Link>
        <Link to="address" className="ls-row tinted">
          <RowLabel icon={<MapPinIcon />}>Shipping address</RowLabel>
          <span className="ls-value tertiary">{address}</span>
          <Disclosure />
        </Link>
        <Link to="shipments" className="ls-row">
          <RowLabel icon={<BoxIcon />}>Shipments</RowLabel>
          <Disclosure />
        </Link>
      </ListSection>

      <ListSection>
        <SupportLinks />
      </ListSection>

      <ListSection footer={signOutError ? <span role="alert"><FooterError>{signOutError}</FooterError></span> : undefined}>
        <button
          type="button"
          className="ls-row no-icon tinted"
          aria-busy={signingOut || undefined}
          onClick={() => {
            if (signingOut) return;
            setSigningOut(true);
            setSignOutError(null);
            void app.signOut().then((ok) => {
              setSigningOut(false);
              if (!ok) setSignOutError(SIGN_OUT_FAILED);
            });
          }}
        >
          <span className="ls-title">{signingOut ? 'Signing out…' : 'Sign out'}</span>
        </button>

        <button type="button" className="ls-row no-icon destructive" onClick={() => setConfirmingDelete(true)}>
          <span className="ls-title">Delete account</span>
        </button>
      </ListSection>

      <DeleteAccountConfirmation open={confirmingDelete} onClose={() => setConfirmingDelete(false)} />

      <HowItWorksSheet open={showHowItWorks} onClose={closeHowItWorks} />
    </main>
  );
}

function UsernameScreen() {
  const back = useBack('/profile');
  return (
    <>
      <NavBar title="Username" inline />
      <main className="page pushed profile-column">
        <UsernameEditor onDone={back} />
      </main>
    </>
  );
}

function ShipmentsScreen() {
  return (
    <>
      <NavBar title="Shipments" />
      <main className="page pushed-large profile-column">
        <h1 className="page-title">Shipments</h1>
        <ShipmentsView />
      </main>
    </>
  );
}

function AddressScreen() {
  const app = useApp();
  const navigate = useNavigate();
  const back = useBack('/profile');
  return (
    <>
      <NavBar title="Shipping address" />
      <main className="page pushed-large profile-column">
        <h1 className="page-title">Shipping address</h1>
        <AddressForm
          askRecipient
          saveTitle="Save"
          onSaved={(user) => {
            app.updateUser(user);
            void navigate('/profile', { replace: true });
          }}
          onCancel={back}
        />
      </main>
    </>
  );
}
