/**
 * The page the pay check loads (paycheck/run.mjs): the app's real wallet button on its own, with
 * the app's own problem reporting on. Not part of the shipped app. Nothing here can pay: the
 * deposit it would make always fails.
 */
import { createRoot } from 'react-dom/client';
import '../src/design/base.css';
import '../src/design/components.css';
import '../src/features/wallet/wallet.css';
import WalletPay from '../src/features/wallet/WalletPay';
import { installProblemReports, payingNow } from '../src/app/problems';
import { cents } from '../src/lib/money';

const w = window as unknown as { __blocked: string[]; __events: string[] };
w.__blocked = [];
w.__events = [];
document.addEventListener('securitypolicyviolation', (e) => void w.__blocked.push(`${e.effectiveDirective} ${e.blockedURI}`));
installProblemReports();
payingNow();

createRoot(document.getElementById('root')!).render(
  <div style={{ maxWidth: 360, margin: '40px auto', padding: 16, background: '#1c1c1e', borderRadius: 16 }}>
    <WalletPay
      amount={cents('1500')}
      email="paycheck@example.com"
      disabled={false}
      onAvailable={(shown) => void w.__events.push(`available:${shown}`)}
      onStart={() => void w.__events.push('start')}
      createDeposit={async () => {
        w.__events.push('createDeposit');
        throw new Error('pay check: no deposit is ever made');
      }}
      onPaid={(id) => void w.__events.push(`paid:${id}`)}
      onFail={(m) => void w.__events.push(`fail:${m}`)}
    />
  </div>,
);
