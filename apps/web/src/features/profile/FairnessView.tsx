/**
 * Profile > Provable Odds (FairnessView in apps/ios/Rip/Features/Profile/ProfileView.swift): the
 * active commitment, the client seed, rotate-and-reveal, and recent pulls checked in the browser.
 * `?sheet=proof` opens the first pull's proof (iOS DEMO_SHEET=proof).
 */
import { isValidClientSeed, sha256Hex } from '@rip/fairness';
import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { ApiError, api } from '../../api/client';
import type { PullView } from '../../api/types';
import { useApp } from '../../app/model';
import { rarityColor } from '../../lib/rarity';
import { ProofRow, VerifyRow, useVerification } from '../fairness/ProofRow';
import { PullFairnessSheet } from '../fairness/PullFairnessSheet';
import '../fairness/fairness.css';
import { CheckCircleFillIcon, XOctagonFillIcon } from './icons';
import { ListSection, NavBar } from './ui';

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
  const [pulls, setPulls] = useState<PullView[]>([]);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [proof, setProof] = useState<PullView | null>(null);
  // The pull the proof sheet shows: kept while it animates away after closing.
  const [proofShown, setProofShown] = useState<PullView | null>(null);
  if (proof && proof !== proofShown) setProofShown(proof);

  const loadPulls = useCallback(async () => {
    try {
      const res = await api.pulls(30);
      setPulls(res.pulls);
      return res.pulls;
    } catch {
      setPulls([]);
      return [];
    }
  }, []);

  // The seed field starts from the current seed once the session has it.
  useEffect(() => {
    if (fairness) setClientSeed((s) => (s === '' ? fairness.clientSeed : s));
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
    try {
      app.applyFairness(await api.setClientSeed(clientSeed));
      setError(null);
    } catch (err) {
      setError(message(err));
    } finally {
      setWorking(false);
    }
  }

  async function rotate() {
    setWorking(true);
    try {
      const res = await api.rotateSeed();
      setRevealed(res.revealed);
      setRevealedOk((await sha256Hex(res.revealed.serverSeed)) === res.revealed.serverSeedHash);
      app.applyFairness(res.next);
      setClientSeed(res.next.clientSeed);
      await loadPulls();
      setError(null);
    } catch (err) {
      setError(message(err));
    } finally {
      setWorking(false);
    }
  }

  return (
    <>
      <NavBar title="Provable Odds" inline />
      <main className="page pushed profile-column">
        <ListSection header="Your seeds" footer="Rotating reveals your current seed so you can check past pulls, then starts a new one.">
          {fairness && (
            <>
              <ProofRow label="Active server seed hash" value={fairness.serverSeedHash} />
              <ProofRow label="Next nonce" value={String(fairness.nextNonce)} />
            </>
          )}
          <form
            className="ls-row no-icon seed-row"
            onSubmit={(e) => {
              e.preventDefault();
              void saveSeed();
            }}
          >
            <input
              className="seed-input"
              value={clientSeed}
              onChange={(e) => setClientSeed(e.target.value)}
              placeholder="Client seed"
              aria-label="Client seed"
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
          </form>
          <button type="button" className="ls-row no-icon tinted" disabled={working} onClick={() => void rotate()}>
            <span className="ls-title">Rotate and reveal server seed</span>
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
          {pulls.length === 0 && <p className="ls-row no-icon fair-empty">No pulls yet</p>}
          {pulls.map((pull) => (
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
  else {
    const ok = report?.valid ?? false;
    status = (
      <span className={`pull-status ${ok ? 'ok' : 'bad'}`}>
        {ok ? <CheckCircleFillIcon size={13} /> : <XOctagonFillIcon size={13} />}
        {ok ? 'Verified' : 'Mismatch'}
      </span>
    );
  }
  return (
    <button type="button" className="ls-row pull-row" onClick={onOpen}>
      <span className="pull-dot" style={{ background: rarityColor(pull.rarity) }} aria-hidden="true" />
      <span className="pull-text">
        <span className="pull-title">{pull.item.title}</span>
        <span className="pull-nonce">Nonce {pull.fairness.nonce}</span>
      </span>
      {status}
    </button>
  );
}
