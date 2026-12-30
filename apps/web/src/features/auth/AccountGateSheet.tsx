import { Suspense } from 'react';
import { PackBox } from '../../art/PackBox';
import { cents, formatMoney } from '../../lib/money';
import { useApp } from '../../app/model';
import { lazyRetry } from '../../app/recovery';
import { GlassButton, PrimaryButton, Sheet, SheetBar } from '../../design/components';
import { XMark } from '../rip/icons';
import type { GatePack, GateReason } from './AccountGate';
import './auth.css';

// Only for someone signing in: every first page waited for them too.
export const AccountStep = lazyRetry(() => import('./AccountStep').then((m) => ({ default: m.AccountStep })));
export const EligibilityStep = lazyRetry(() => import('../onboarding/EligibilityStep').then((m) => ({ default: m.EligibilityStep })));
const wait = (className = '') => (
  <div className={`gate-finishing ${className}`} aria-busy="true">
    <span className="spinner tertiary" role="status" aria-label="Loading" />
  </div>
);

export function AccountGateSheet({
  open,
  onClose,
  onExited,
  step,
  reason,
  pack,
  error,
  onRetry,
}: {
  open: boolean;
  onClose: () => void;
  onExited: () => void;
  step: 'account' | 'eligibility' | 'finishing';
  reason: GateReason;
  pack: GatePack | null;
  error: string | null;
  onRetry: () => void;
}) {
  const app = useApp();
  return (
    <Sheet open={open} onClose={onClose} onExited={onExited} label={step === 'eligibility' ? 'Before you rip' : 'Sign in'} className="gate-sheet">
      <SheetBar
        className="gate-bar"
        trailing={
          <GlassButton icon className="gate-close" aria-label="Close" onClick={onClose}>
            <XMark size={15} />
          </GlassButton>
        }
      />
      {pack && <GatePackBar pack={pack} step={step === 'account' ? 0 : step === 'eligibility' ? 1 : 2} />}
      <div className="gate-body">
        {step === 'account' ? (
          <div className="sheet-step" key="account">
            {/* As tall as the step: the sheet doesn't jump under a finger when it arrives. */}
            <Suspense fallback={wait('for-account')}>
              <AccountStep variant="sheet" reason={reason} />
            </Suspense>
          </div>
        ) : step === 'eligibility' ? (
          <div className="gate-eligibility step-fade" key="eligibility">
            <Suspense fallback={wait()}>
              <EligibilityStep onSaved={(user) => app.updateUser(user)} />
            </Suspense>
          </div>
        ) : (
          <div className="gate-finishing step-fade" key="finishing" aria-busy={error ? undefined : true}>
            {error ? (
              <>
                <h2 className="t-headline">Couldn’t finish</h2>
                <p className="acct-error" role="alert">
                  <span>{error}</span>
                </p>
                {/* Clearing the error runs the finish again. */}
                <PrimaryButton onClick={onRetry}>Try again</PrimaryButton>
              </>
            ) : (
              <span className="spinner tertiary" role="status" aria-label="Signing in" />
            )}
          </div>
        )}
      </div>
    </Sheet>
  );
}

const STEPS = ['Account', 'State', 'Pay'] as const;

/** What the sign-up is for, and how much of it is left. */
function GatePackBar({ pack, step }: { pack: GatePack; step: 0 | 1 | 2 }) {
  return (
    <div className="gate-pack">
      <div className="gate-pack-row">
        <span className="gate-pack-box" aria-hidden="true">
          <PackBox pack={pack} front={pack.topItems[0] ?? null} style={{ width: '100%' }} />
        </span>
        <span className="gate-pack-text">
          <span className="gate-pack-name">{pack.name}</span>
          <span className="gate-pack-price">{formatMoney(cents(pack.priceCents))}</span>
        </span>
      </div>
      <ol className="gate-steps" aria-label={`Step ${step + 1} of ${STEPS.length}`}>
        {STEPS.map((name, i) => (
          <li key={name} className={i < step ? 'done' : undefined} aria-current={i === step ? 'step' : undefined}>
            {name}
          </li>
        ))}
      </ol>
    </div>
  );
}
