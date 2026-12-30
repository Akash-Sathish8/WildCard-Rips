/**
 * Profile > Provable Odds (FairnessView in apps/ios/Rip/Features/Profile/ProfileView.swift): the
 * active commitment, the client seed, rotate-and-reveal, and recent pulls checked in the browser.
 * `?sheet=proof` opens the first pull's proof (iOS DEMO_SHEET=proof).
 */
import { isValidClientSeed, sha256Hex } from '@rip/fairness';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { ApiError, api } from '../../api/client';
import type { PullView } from '../../api/types';
import { useApp } from '../../app/model';
import { rarityColor } from '../../lib/rarity';
import { clientSeedSourceNote, ensureDeviceClientSeed } from '../fairness/deviceSeed';
import { ProofRow, VerifyRow, useVerification } from '../fairness/ProofRow';
import { PullFairnessSheet } from '../fairness/PullFairnessSheet';
import '../fairness/fairness.css';
import { MinusCircleFillIcon, RotateSeedIcon, XOctagonFillIcon } from './icons';
import { fullItemLabel, keepUnits } from '../../lib/itemLabel';
import { ListSection, NavBar, RowLabel } from './ui';

interface Revealed {
  serverSeed: string;
  serverSeedHash: string;
  noncesUsed: number;
}

const message = (err: unknown) => (err instanceof ApiError ? err.message : 'Something went wrong. Try again.');

export default function FairnessView() {
  const app = useApp();
  const fairness = app.fairness;
  const [params, setParams] = useSearchParams();
  const [clientSeed, setClientSeed] = useState(fairness?.clientSeed ?? '');
  const [revealed, setRevealed] = useState<Revealed | null>(null);
  const [revealedOk, setRevealedOk] = useState<boolean | null>(null);
  // null while loading; `pullsFailed` when the last load failed (never shown as "No pulls yet").
  const [pulls, setPulls] = useState<PullView[] | null>(null);
  const [pullsFailed, setPullsFailed] = useState(false);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [proof, setProof] = useState<PullView | null>(null);
  // The pull the proof sheet shows: kept while it animates away after closing.
  const [proofShown, setProofShown] = useState<PullView | null>(null);
  if (proof && proof !== proofShown) setProofShown(proof);

  const loadPulls = useCallback(async () => {
    setPullsFailed(false);
    try {
      const res = await api.pulls(30);
      setPulls(res.pulls);
      return res.pulls;
    } catch {
      setPullsFailed(true);
      return [];
    }
  }, []);

  // The seed and next nonce as they are now: purchases since launch, or a rotate on another
  // device, have moved them on (the app only reloads /me on launch and on return to the tab).
  const { refresh } = app;
  useEffect(() => {
    void refresh();
  }, [refresh]);

  // The seed field starts from the current seed once the session has it, and follows it while
  // untouched (the device's own seed replaces the server's stand-in a moment after a new pair).
  const shownSeed = useRef(fairness?.clientSeed ?? '');
  useEffect(() => {
    if (!fairness) return;
    const last = shownSeed.current;
    shownSeed.current = fairness.clientSeed;
    setClientSeed((s) => (s === '' || s === last ? fairness.clientSeed : s));
  }, [fairness]);

  useEffect(() => {
    let live = true;
    void loadPulls().then((list) => {
      if (live && params.get('sheet') === 'proof' && list[0]) setProof(list[0]);
    });
    return () => {
      live = false;
    };
    // `params` is read once, on arrival: the deep-linked proof opens only then.
  }, [loadPulls]);

  const closeProof = useCallback(() => {
    setProof(null);
    if (params.get('sheet')) {
      setParams(
        (p) => {
          p.delete('sheet');
          return p;
        },
        { replace: true },
      );
    }
  }, [params, setParams]);

  /** ^[A-Za-z0-9_-]{1,64}$, the server's rule. */
  const seedValid = isValidClientSeed(clientSeed);

  async function saveSeed() {
    if (!seedValid) {
      setError('Use 1 to 64 letters, numbers, - or _.');
      return;
    }
    setWorking(true);
    const whose = app.pageUser;
    try {
      app.applyFairness(await api.setClientSeed(clientSeed, fairness?.serverSeedHash), whose);
      setError(null);
    } catch (err) {
      setError(message(err));
    } finally {
      setWorking(false);
    }
  }

  async function rotate() {
    setWorking(true);
    const whose = app.pageUser;
    try {
      const res = await api.rotateSeed();
      setRevealed(res.revealed);
      setRevealedOk((await sha256Hex(res.revealed.serverSeed)) === res.revealed.serverSeedHash);
      app.applyFairness(res.next, whose);
      // The Collection's pulls now have a revealed seed: let it reload them.
      app.holdingsChanged();
      setClientSeed(res.next.clientSeed);
      // The new pair is committed: now this device sends its own seed for it.
      const own = await ensureDeviceClientSeed(res.next, (seed, hash) => api.setDeviceClientSeed(seed, hash, whose));
      if (own) {
        app.applyFairness(own, whose);
        setClientSeed(own.clientSeed);
      }
      await loadPulls();
      setError(null);
    } catch (err) {
      setError(message(err));
      // Rotated or changed elsewhere at the same moment (409): show the seed as it is now.
      if (err instanceof ApiError && err.status === 409) {
        await app.refresh();
        await loadPulls();
      }
    } finally {
      setWorking(false);
    }
  }

  return (
    <>
      <NavBar title="Provable Odds" inline />
      <main className="page pushed profile-column">
        <ListSection header="Your seeds" footer={[clientSeedSourceNote(fairness), 'Starting a new seed reveals the old one so you can re-run your past draws.'].filter(Boolean).join(' ')}>
          {fairness && (
            <>
              <ProofRow label="Active server seed hash" value={fairness.serverSeedHash} />
              <ProofRow label="Next pull number" value={String(fairness.nextNonce)} />
            </>
          )}
          <form
            className="ls-row no-icon seed-row"
            onSubmit={(e) => {
              e.preventDefault();
              void saveSeed();
            }}
          >
            <label className="prf-label seed-label" htmlFor="client-seed">
              Client seed
            </label>
            <div className="seed-field">
              <input
                id="client-seed"
                className="input seed-input"
                value={clientSeed}
                onChange={(e) => setClientSeed(e.target.value)}
                placeholder="Your seed"
                aria-invalid={clientSeed !== '' && !seedValid}
                autoCapitalize="none"
                autoCorrect="off"
                autoComplete="off"
                spellCheck={false}
                maxLength={64}
              />
              <button type="submit" className="seed-save" disabled={clientSeed === '' || clientSeed === fairness?.clientSeed || working}>
                Save
              </button>
            </div>
          </form>
          <button type="button" className="ls-row seed-rotate" disabled={working} onClick={() => void rotate()}>
            <RowLabel icon={<RotateSeedIcon />}>Reveal seed and start a new one</RowLabel>
          </button>
          {error && (
            <p className="ls-row no-icon fair-error" role="alert">
              {error}
            </p>
          )}
        </ListSection>

        {revealed && (
          <ListSection header="Just revealed">
            <ProofRow label="Server seed" value={revealed.serverSeed} />
            {revealedOk !== null && <VerifyRow ok={revealedOk} text={`sha256 matches the hash you were shown (${revealed.noncesUsed} pulls)`} />}
          </ListSection>
        )}

        <ListSection header="Recent pulls">
          {pullsFailed ? (
            <div className="ls-row no-icon fair-empty fair-load-error" role="alert">
              <span className="verify-text">Couldn&apos;t load your pulls.</span>
              <button type="button" className="pf-retry" onClick={() => void loadPulls()}>
                Try again
              </button>
            </div>
          ) : pulls === null ? (
            <div className="ls-row verify-row" aria-busy="true">
              <span className="ls-icon">
                <span className="spinner pf-spinner" />
              </span>
              <span className="verify-text">Loading…</span>
            </div>
          ) : (
            pulls.length === 0 && <p className="ls-row no-icon fair-empty">No pulls yet</p>
          )}
          {pulls?.map((pull) => (
            <PullRow key={pull.id} pull={pull} onOpen={() => setProof(pull)} />
          ))}
        </ListSection>
      </main>
      {proofShown && (
        <PullFairnessSheet
          key={proofShown.id}
          pull={proofShown}
          open={proof === proofShown}
          onClose={closeProof}
          onExited={() => setProofShown((p) => (p === proofShown ? null : p))}
        />
      )}
    </>
  );
}

function PullRow({ pull, onOpen }: { pull: PullView; onOpen: () => void }) {
  const report = useVerification(pull.fairness);
  let status;
  if (!pull.fairness.serverSeed) status = <span className="pull-status">Seed active</span>;
  else if (report === undefined) status = <span className="pull-status">Checking…</span>;
  else if (report === null || report.status === 'incomplete') {
    // Couldn't be checked here (no pool on this pull): the proof sheet fetches it. Not a failure.
    status = (
      <span className="pull-status unknown">
        <MinusCircleFillIcon size={13} />
        Not checked
      </span>
    );
  } else {
    // Verified: the word, in green. A mismatch keeps its icon as well.
    status =
      report.status === 'verified' ? (
        <span className="pull-status ok">Verified</span>
      ) : (
        <span className="pull-status bad">
          <XOctagonFillIcon size={13} />
          Mismatch
        </span>
      );
  }
  return (
    <button type="button" className="ls-row pull-row" onClick={onOpen}>
      <span className="pull-dot" style={{ background: rarityColor(pull.rarity) }} aria-hidden="true" />
      <span className="pull-text">
        <span className="pull-title">{keepUnits(fullItemLabel(pull.item))}</span>
        <span className="pull-nonce">Pull number {pull.fairness.nonce}</span>
      </span>
      {status}
    </button>
  );
}
