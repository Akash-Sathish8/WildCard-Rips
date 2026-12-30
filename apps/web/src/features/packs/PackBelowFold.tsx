import type { PackDetail } from '../../api/types';
import { ChevronRight } from '../../design/icons';
import { BeforeYouPay } from '../trust/BeforeYouPay';
import { PackExplorer } from './PackExplorer';
import { OddsPanel } from './VolatilityBoard';

/** Below-the-fold pack detail sections: deferred past the first paint so the Rip button is ready first. */
export function PackBelowFold({ detail, newcomer, onFairness }: { detail: PackDetail | null; newcomer: boolean; onFairness: () => void }) {
  return (
    <>
      {newcomer && <BeforeYouPay />}
      {detail && (
        <>
          <OddsPanel detail={detail} />

          <PackExplorer key={detail.id} detail={detail} />

          {/* How the odds on the board are locked and checked. */}
          <button type="button" className="pk-odds-link" onClick={onFairness} aria-description="How pulls are verified">
            <span>Provable Odds</span>
            <ChevronRight size={14} />
          </button>
        </>
      )}
    </>
  );
}
