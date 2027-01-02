/**
 * Port of apps/ios/Rip/Features/Onboarding/AccountStep.swift: create an account or sign in. Each is its
 * own screen (`way`): its title, its buttons and its password field say which, and one line leads to the other.
 * On the web it's Apple (when VITE_APPLE_SERVICES_ID is set), Google and email; email is a password, then a
 * 6-digit code. A wrong password is only reported after the code (the API never says up front
 * whether an email has an account), and sends the user back to the password. "Forgot?" (email →
 * 8-digit code + new password) and the invite gate (INVITE_REQUIRED, from Google) as on iOS.
 */
import { IN_APP } from './inApp';
import { OpenInBrowser } from './OpenInBrowser';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { ApiError, api } from '../../api/client';
import type { User } from '../../api/types';
import { useApp } from '../../app/model';
import { PrimaryButton, SecondaryButton } from '../../design/components';
import { isAbroad } from '../../lib/rules';
import { waapiEasing } from '../../design/motion';
import { Motion } from '../vault/curves';
import { BrandHero } from './BrandHero';
import { takeOutcome } from './google';
import { clearCodeStep, readCodeStep, saveCodeStep } from './codeStep';
import { refusedInApp } from './refused';
import { GoogleButton } from './GoogleButton';
import { AppleButton, type AppleCredential } from './AppleButton';
import { APPLE_SERVICES_ID } from './apple';
import { GOOGLE_CLIENT_ID } from './google';
import { ExclamationCircleFill } from './icons';
import { LINKS } from './links';
import type { AccountWay } from './way';
import './auth.css';


type Mode = 'providers' | 'email' | 'code' | 'forgot' | 'reset' | 'invite';
type Method = 'apple' | 'google' | 'email';

const PASSWORD_MIN = 8;
/** Sign-in codes are 6 digits, reset codes 8. */
const codeLength = (mode: Mode) => (mode === 'reset' ? 8 : 6);

/** `?step=email` (or `code`) opens that step directly, like iOS's DEMO_ONBOARDING_STEP. */
function initialMode(): Mode {
  const step = new URLSearchParams(location.search).get('step');
  if (step !== 'email' && step !== 'code' && savedCodeEmail()) return 'code';
  return step === 'email' ? 'email' : step === 'code' ? 'code' : 'providers';
}

/** The email this tab was waiting on a code for before a reload (codeStep.ts). */
function savedCodeEmail(): string | null {
  try {
    return readCodeStep(sessionStorage);
  } catch {
    return null;
  }
}

const tabStore = (): Storage | null => {
  try {
    return sessionStorage;
  } catch {
    return null;
  }
};

/**
 * Development only: "user" / "pwd" signs straight in as the seeded demo account (iOS DevLogin).
 * Compiled out of production builds, so a shipped app has no fixed login.
 */
const DevLogin = {
  matches: (email: string, password: string) => import.meta.env.DEV && email.trim().toLowerCase() === 'user' && password === 'pwd',
  async signIn(): Promise<User> {
    const email = 'demo@rip.local';
    const start = await api.startEmailAuth(email, 'wildcard-demo');
    if (!start.devCode) throw new Error('Dev login needs the local API with console email.');
    return (await api.verifyEmailAuth(email, start.devCode, 'wildcard-demo')).user;
  },
};

/** Stagger index for the entrance (Motion.entrance's `index`). */
const stagger = (i: number) => ({ '--i': i }) as CSSProperties;

const messageOf = (e: unknown) => refusedInApp(e, IN_APP) ?? (e instanceof Error ? e.message : 'Something went wrong. Try again.');

/** Sign in's titles by what the visitor was doing when it asked. A new account's is always the same. */
const SHEET_TITLE = { rip: 'Sign in to rip', funds: 'Sign in to add funds', verify: 'Sign in to verify', account: 'Sign in' } as const;

/**
 * `variant="sheet"`: inside the account gate (AccountGate.tsx) over the page the visitor was on,
 * without the full-screen hero.
 */
export function AccountStep({
  variant = 'page',
  reason = 'account',
  way,
  onWay,
}: {
  variant?: 'page' | 'sheet';
  reason?: keyof typeof SHEET_TITLE;
  way: AccountWay;
  onWay: (way: AccountWay) => void;
}) {
  const signup = way === 'signup';
  const sheet = variant === 'sheet';
  const { didSignIn } = useApp();
  // Email is the only way in here (no Apple or Google, or a creator's link opened inside Instagram or
  // TikTok): the sheet opens on it, not on a screen whose one button leads to it.
  const emailFirst = sheet && (IN_APP || !(GOOGLE_CLIENT_ID || APPLE_SERVICES_ID));
  const [mode, setMode] = useState<Mode>(() => (emailFirst && initialMode() === 'providers' ? 'email' : initialMode()));
  /** Opened on the email step: no keyboard over the sheet before it has been read. */
  const opening = useRef(emailFirst);
  const [email, setEmail] = useState(() => savedCodeEmail() ?? (initialMode() === 'code' ? 'you@example.com' : ''));
  const [password, setPassword] = useState('');
  // first-timer-16: see what you typed.
  const [showPassword, setShowPassword] = useState(false);
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [working, setWorking] = useState<Method | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [invite, setInvite] = useState<string>('');
  const workingRef = useRef<Method | null>(null);

  // Leaving the first step, the hero fades and shrinks where it stood (iOS: .opacity +
  // .scale(0.96, anchor: .top)) while the column below moves up into its place on
  // Motion.standard; coming back, the reverse. Worked out during render, so the hero is never
  // unmounted for a frame between the two.
  const [seenMode, setSeenMode] = useState(mode);
  const [heroLeaving, setHeroLeaving] = useState(false);
  const [heroReturning, setHeroReturning] = useState(false);
  if (mode !== seenMode) {
    setSeenMode(mode);
    setHeroLeaving(seenMode === 'providers' && mode !== 'providers');
    setHeroReturning(mode === 'providers');
  }
  const heroRef = useRef<HTMLDivElement>(null);
  const heroBox = useRef<{ top: number; left: number; width: number; height: number } | null>(null);
  const columnRef = useRef<HTMLDivElement>(null);
  const columnAt = useRef<{ mode: Mode; top: number } | null>(null);
  useLayoutEffect(() => {
    // Where the hero stands while it's in the flow: where it fades out from when it leaves.
    const hero = heroRef.current;
    if (hero && !heroLeaving) {
      const parent = hero.offsetParent as HTMLElement | null;
      const r = hero.getBoundingClientRect();
      const p = parent?.getBoundingClientRect();
      heroBox.current = { top: r.top - (p?.top ?? 0), left: r.left - (p?.left ?? 0), width: r.width, height: r.height };
    }
    // The column: from where it was to where the new step puts it (FLIP, on the compositor).
    const column = columnRef.current;
    if (!column) return;
    const top = column.getBoundingClientRect().top;
    const before = columnAt.current;
    columnAt.current = { mode, top };
    if (!before || before.mode === mode || Math.abs(before.top - top) < 0.5) return;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const spring = Motion.standard();
    column.animate([{ transform: `translateY(${before.top - top}px)` }, { transform: 'none' }], {
      duration: spring.duration * 1000,
      easing: waapiEasing(spring),
    });
  });

  const emailField = useRef<HTMLInputElement>(null);
  const passwordField = useRef<HTMLInputElement>(null);
  const codeField = useRef<HTMLInputElement>(null);
  /** Back on the email step after a wrong password: land in the password field, not the email. */
  const focusPassword = useRef(false);

  const normalizedEmail = email.trim().toLowerCase();

  const begin = (m: Method) => {
    workingRef.current = m;
    setWorking(m);
    setError(null);
  };
  const end = () => {
    workingRef.current = null;
    setWorking(null);
  };

  const switchTo = useCallback((next: Mode) => {
    setError(null);
    setMode(next);
  }, []);

  // Waiting on a code: kept for this tab, so a reload (Safari dropping the tab while the player is
  // in Mail) comes back to "Check your email". Anything else: forgotten.
  useEffect(() => {
    const store = tabStore();
    if (!store) return;
    if (mode === 'code' && email.includes('@')) saveCodeStep(store, email.trim().toLowerCase());
    else if (mode !== 'code') clearCodeStep(store);
  }, [mode, email]);
  // Closed (the sheet dismissed, or signed in): nothing to come back to. A reload never runs this.
  useEffect(
    () => () => {
      const store = tabStore();
      if (store) clearCodeStep(store);
    },
    [],
  );

  // A Google sign-in that finished on the callback page (popup blocked) left word of how it went.
  useEffect(() => {
    let outcome = null;
    try {
      outcome = takeOutcome(sessionStorage);
    } catch {
      outcome = null;
    }
    if (outcome?.kind === 'invite') {
      setInvite(outcome.message);
      setMode('invite');
    } else if (outcome?.kind === 'error') {
      setError(outcome.message);
    }
  }, []);

  // Focus the step's first field, like iOS's @FocusState on appear and on each switch.
  useEffect(() => {
    if (opening.current) {
      opening.current = false;
      if (mode === 'email') return;
    }
    if (mode === 'email' && focusPassword.current) passwordField.current?.focus({ preventScroll: true });
    else if (mode === 'email' || mode === 'forgot') emailField.current?.focus({ preventScroll: true });
    else if (mode === 'code' || mode === 'reset') codeField.current?.focus({ preventScroll: true });
    focusPassword.current = false;
  }, [mode]);

  /** Errors that change the screen (the invite gate, a wrong password) or show under the buttons. */
  const fail = (e: unknown) => {
    if (e instanceof ApiError && e.code === 'INVITE_REQUIRED') {
      setInvite(e.message);
      switchTo('invite');
      return;
    }
    if (e instanceof ApiError && e.code === 'WRONG_PASSWORD') {
      // The code was right, the password wasn't: type it again (that sends a new code).
      setCode('');
      setPassword('');
      if (mode === 'email') passwordField.current?.focus({ preventScroll: true });
      else focusPassword.current = true;
      switchTo('email');
      if (signup) {
        // Creating one with an email that has one already: the same form, as Sign in, with its own password.
        onWay('signin');
        setError('You may already have an account with this email. Sign in with its password, or tap Forgot?');
        return;
      }
    }
    setError(messageOf(e));
  };

  const signedIn = async (user: User) => {
    const store = tabStore();
    if (store) clearCodeStep(store);
    await didSignIn(user);
  };

  // MARK: Apple

  const apple = async (credential: AppleCredential) => {
    if (workingRef.current) return;
    begin('apple');
    try {
      const res = await api.signInWithApple(credential);
      await signedIn(res.user);
    } catch (e) {
      fail(e);
    } finally {
      end();
    }
  };

  // MARK: Google

  const google = async (idToken: string, rawNonce: string) => {
    if (workingRef.current) return;
    begin('google');
    try {
      const res = await api.signInWithGoogle(idToken, rawNonce);
      await signedIn(res.user);
    } catch (e) {
      fail(e);
    } finally {
      end();
    }
  };

  // MARK: Email

  const canSendCode =
    // Any name is let through: a demo account signs in with a login name instead of an email.
    DevLogin.matches(email, password) || (email.trim().length > 0 && password.length >= PASSWORD_MIN);

  const sendCode = async (): Promise<boolean> => {
    if (workingRef.current || !canSendCode) return false;
    begin('email');
    try {
      if (DevLogin.matches(email, password)) {
        await signedIn(await DevLogin.signIn());
        return true;
      }
      const res = await api.startEmailAuth(normalizedEmail, password);
      // A demo account is signed in straight away: there's no code to enter.
      if (res.user) {
        await signedIn(res.user);
        return true;
      }
      // The local API hands back the code (no inbox in development).
      setCode(res.devCode ?? '');
      switchTo('code');
      return true;
    } catch (e) {
      fail(e);
      return false;
    } finally {
      end();
    }
  };

  /** A code that didn't arrive (spam, a slow inbox): another, without typing everything again. */
  const [resent, setResent] = useState(false);
  const resendCode = async () => {
    setResent(false);
    if (await sendCode()) setResent(true);
  };

  const verifyCode = async (value = code) => {
    if (workingRef.current || value.length !== 6) return;
    begin('email');
    try {
      const res = await api.verifyEmailAuth(normalizedEmail, value, password);
      await signedIn(res.user);
    } catch (e) {
      fail(e);
    } finally {
      end();
    }
  };

  const onCodeInput = (raw: string) => {
    const digits = raw.replace(/\D/g, '').slice(0, codeLength(mode));
    setCode(digits);
    // Sign-in submits on the sixth digit.
    if (digits.length === 6 && mode === 'code') void verifyCode(digits);
  };

  // MARK: Forgot password

  const startReset = async () => {
    if (workingRef.current || !email.includes('@')) return;
    begin('email');
    try {
      const res = await api.startPasswordReset(normalizedEmail);
      setCode(res.devCode ?? '');
      setNewPassword('');
      switchTo('reset');
    } catch (e) {
      fail(e);
    } finally {
      end();
    }
  };

  const canFinishReset = code.length === codeLength('reset') && newPassword.length >= PASSWORD_MIN;

  const finishReset = async () => {
    if (workingRef.current || !canFinishReset) return;
    begin('email');
    try {
      const res = await api.finishPasswordReset(normalizedEmail, code, newPassword);
      await signedIn(res.user);
    } catch (e) {
      fail(e);
    } finally {
      end();
    }
  };

  // Each step from its top: with the keyboard up, one scrolled to its button left the next one half out of sight.
  useLayoutEffect(() => {
    if (sheet) columnRef.current?.closest('.sheet')?.scrollTo(0, 0);
  }, [mode, sheet]);

  // What went wrong, brought into view: how far the sheet was scrolled differs by browser, and by the reader.
  const errorRef = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    if (sheet && error) errorRef.current?.scrollIntoView({ block: 'nearest' });
  }, [error, sheet]);

  const submit = (fn: () => Promise<void>) => (e: FormEvent) => {
    e.preventDefault();
    void fn();
  };

  // MARK: View

  const ways = signup ? 'Create your account' : SHEET_TITLE[reason];
  /** The other way in, in the line under the title: where someone on the wrong one looks first. */
  const other = (
    <>
      {signup ? 'Already have an account?' : 'New to Wildcard?'}{' '}
      <button
        type="button"
        className="acct-link"
        disabled={working !== null}
        onClick={() => {
          setError(null);
          onWay(signup ? 'signin' : 'signup');
        }}
      >
        {signup ? 'Sign in' : 'Create an account'}
      </button>
    </>
  );

  const title = {
    providers: sheet ? (
      ways
    ) : (
      <>
        Pull your next
        <br />
        signature scent.
      </>
    ),
    email: ways,
    code: 'Check your email',
    forgot: 'Reset your password',
    reset: 'Check your email',
    invite: 'You’re early.',
  }[mode];

  const subtitle = {
    providers: sheet ? other : 'Keep, sell back, or ship.',
    email: other,
    code: `Check ${normalizedEmail} for a 6-digit code.`,
    forgot: "We'll email you a code to set a new password.",
    reset: `If ${normalizedEmail} has an account, we sent it a code. Enter it and choose a new password.`,
    invite: invite || "Wildcard is invite-only for now. You're on the list, and we'll email you when it's your turn.",
  }[mode];

  // Right under the button they pressed, not under the other choices below it: there, with the keyboard up, it was behind it.
  const inForm = mode === 'code' || mode === 'forgot' || mode === 'reset';
  const errorLine = error && (
    <p ref={errorRef} className="acct-error" role="alert">
      <ExclamationCircleFill size={13} />
      <span>{error}</span>
    </p>
  );

  return (
    <div className={`acct ${sheet ? 'in-sheet' : mode === 'providers' ? 'has-hero' : ''}`}>
      {!sheet && (mode === 'providers' || heroLeaving) && (
        <div
          ref={heroRef}
          className={`acct-hero-frame${heroLeaving ? ' leaving' : heroReturning ? ' returning' : ''}`}
          style={heroLeaving && heroBox.current ? { position: 'absolute', ...heroBox.current } : undefined}
          onAnimationEnd={(e) => {
            if (e.animationName === 'acct-hero-out') setHeroLeaving(false);
          }}
        >
          <BrandHero className={`acct-hero${heroReturning || heroLeaving ? '' : ' enter'}`} />
        </div>
      )}

      <div ref={columnRef} className="acct-column">
        <h1 key={`t-${mode}-${way}`} className="acct-title enter" style={stagger(1)}>
          {title}
        </h1>
        <p key={`s-${mode}-${way}`} className="acct-subtitle enter" style={stagger(2)}>
          {subtitle}
        </p>
        {/* Before they sign up, not at "Where do you live?" after it. */}
        {(mode === 'providers' || mode === 'email') && isAbroad() && <p className="acct-abroad">You need to live in the US to use Wildcard.</p>}

        {/* The sign-in options sit at the bottom, in thumb reach; the space above flexes. */}
        <div className="acct-spacer" />

        <div key={mode} className="acct-actions enter swap" style={stagger(3)}>
          {mode === 'providers' && IN_APP && (
            <div className="acct-stack">
              <PrimaryButton disabled={working !== null} onClick={() => switchTo('email')}>
                Continue with email
              </PrimaryButton>
              <OpenInBrowser />
            </div>
          )}
          {mode === 'providers' && !IN_APP && (
            <div className="acct-stack">
              <AppleButton
                label={signup ? 'Sign up with Apple' : 'Sign in with Apple'}
                loading={working === 'apple'}
                disabled={working !== null}
                onCredential={(c) => void apple(c)}
                onError={(m) => setError(m)}
              />
              <GoogleButton
                label={signup ? 'Sign up with Google' : 'Sign in with Google'}
                loading={working === 'google'}
                disabled={working !== null}
                onCredential={(token, nonce) => void google(token, nonce)}
                onError={(m) => setError(m)}
              />
              {GOOGLE_CLIENT_ID || APPLE_SERVICES_ID ? (
                <SecondaryButton type="button" disabled={working !== null} onClick={() => switchTo('email')}>
                  {signup ? 'Sign up with email' : 'Sign in with email'}
                </SecondaryButton>
              ) : (
                // Email is the only way in (no Apple or Google client here): it is the main action, not a link.
                <PrimaryButton disabled={working !== null} onClick={() => switchTo('email')}>
                  Continue with email
                </PrimaryButton>
              )}
            </div>
          )}

          {mode === 'email' && (
            <form className="acct-stack" onSubmit={submit(async () => void (await sendCode()))} noValidate>
              {/* username + current-password let the browser offer saved logins; new-password, a strong new one. */}
              <input
                ref={emailField}
                className="input"
                type="email"
                name="username"
                placeholder="Email"
                aria-label="Email"
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint="next"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    passwordField.current?.focus();
                  }
                }}
              />
              <div className="acct-password">
                <input
                  ref={passwordField}
                  className="input"
                  type={showPassword ? 'text' : 'password'}
                  name="password"
                  placeholder={signup ? 'Create a password' : 'Password'}
                  aria-label={signup ? 'Create a password' : 'Password'}
                  autoComplete={signup ? 'new-password' : 'current-password'}
                  enterKeyHint="go"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <div className="acct-password-actions">
                  <button
                    type="button"
                    className="acct-eye"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    aria-pressed={showPassword}
                    onClick={() => setShowPassword((v) => !v)}
                  >
                    <EyeIcon open={!showPassword} />
                  </button>
                  {!signup && (
                    <button type="button" className="acct-forgot" aria-label="Forgot password?" onClick={() => switchTo('forgot')}>
                      Forgot?
                    </button>
                  )}
                </div>
              </div>
              <p className={`acct-hint${password.length > 0 && password.length < PASSWORD_MIN ? ' short' : ''}`} aria-live="polite">
                {signup ? `At least ${PASSWORD_MIN} characters. We’ll email you a code next.` : password.length > 0 && password.length < PASSWORD_MIN ? `At least ${PASSWORD_MIN} characters.` : 'We’ll email you a 6-digit code.'}
              </p>
              <PrimaryButton type="submit" loading={working === 'email'} disabled={working !== null || !canSendCode}>
                Continue
              </PrimaryButton>
              {!emailFirst ? (
                <button type="button" className="acct-text-btn" onClick={() => switchTo('providers')}>
                  Other options
                </button>
              ) : IN_APP ? (
                <OpenInBrowser />
              ) : null}
            </form>
          )}

          {mode === 'code' && (
            <form className="acct-stack" onSubmit={submit(() => verifyCode())} noValidate>
              <input
                ref={codeField}
                className="input"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]*"
                maxLength={6}
                placeholder="6-digit code"
                aria-label="6-digit code"
                value={code}
                onChange={(e) => onCodeInput(e.target.value)}
              />
              <PrimaryButton type="submit" loading={working === 'email'} disabled={working !== null || code.length < 6}>
                {signup ? 'Create account' : 'Sign in'}
              </PrimaryButton>
              {errorLine}
              {/* The password is still here unless the tab was reloaded on this step: then Change email. */}
              {canSendCode && (
                <button type="button" className="acct-text-btn" disabled={working !== null || resent} onClick={() => void resendCode()}>
                  {resent ? 'New code sent. Check spam too.' : 'Send a new code'}
                </button>
              )}
              <button
                type="button"
                className="acct-text-btn"
                onClick={() => {
                  setCode('');
                  setPassword('');
                  setResent(false);
                  switchTo('email');
                }}
              >
                Change email
              </button>
            </form>
          )}

          {mode === 'forgot' && (
            <form className="acct-stack" onSubmit={submit(startReset)} noValidate>
              <input
                ref={emailField}
                className="input"
                type="email"
                name="username"
                placeholder="Email"
                aria-label="Email"
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint="send"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
              <PrimaryButton type="submit" loading={working === 'email'} disabled={working !== null || !email.includes('@')}>
                Send code
              </PrimaryButton>
              {errorLine}
              <button type="button" className="acct-text-btn" onClick={() => switchTo('email')}>
                Back to sign in
              </button>
            </form>
          )}

          {mode === 'reset' && (
            <form className="acct-stack" onSubmit={submit(finishReset)} noValidate>
              <input
                ref={codeField}
                className="input"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]*"
                maxLength={8}
                placeholder="8-digit code"
                aria-label="8-digit code"
                value={code}
                onChange={(e) => onCodeInput(e.target.value)}
              />
              <input
                className="input"
                type="password"
                name="new-password"
                placeholder="New password"
                aria-label="New password"
                autoComplete="new-password"
                enterKeyHint="go"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
              />
              <p className="acct-hint">At least {PASSWORD_MIN} characters.</p>
              <PrimaryButton type="submit" loading={working === 'email'} disabled={working !== null || !canFinishReset}>
                Set password
              </PrimaryButton>
              {errorLine}
              <button
                type="button"
                className="acct-text-btn"
                onClick={() => {
                  setCode('');
                  switchTo('forgot');
                }}
              >
                Change email
              </button>
            </form>
          )}

          {mode === 'invite' && (
            <div className="acct-stack">
              {/* The sign-up attempt was the request (ops invite:requests): nothing else to fill in. */}
              <button type="button" className="btn btn-primary" onClick={() => switchTo('providers')}>
                <span>Back to sign in</span>
              </button>
            </div>
          )}
        </div>

        {!inForm && errorLine}

        {/* You agree on the next screen (one switch for 18+ and the Terms); the links are here to read first. */}
        <p className="acct-footer">
          18+. Availability varies by state.
          <br />
          <a href={LINKS.terms} target="_blank" rel="noopener noreferrer">
            Terms
          </a>
          {' · '}
          <a href={LINKS.privacy} target="_blank" rel="noopener noreferrer">
            Privacy Policy
          </a>
        </p>
      </div>
    </div>
  );
}

/** eye / eye.slash, 20pt. */
function EyeIcon({ open }: { open: boolean }) {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true" focusable="false">
      <path d="M1.8 10S4.7 4.5 10 4.5 18.2 10 18.2 10 15.3 15.5 10 15.5 1.8 10 1.8 10Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
      <circle cx="10" cy="10" r="2.6" stroke="currentColor" strokeWidth="1.5" />
      {!open && <path d="M3.5 3.5l13 13" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />}
    </svg>
  );
}
