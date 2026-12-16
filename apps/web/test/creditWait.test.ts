import { describe, expect, it } from 'vitest';
import { waitForCredit } from '../src/lib/creditWait';

const sleep = () => Promise.resolve();

describe('waiting for a wallet deposit to be credited', () => {
  it('credits once the deposit succeeds', async () => {
    const answers = [null, { status: 'pending', balanceCents: '0' }, { status: 'succeeded', balanceCents: '2500' }];
    const out = await waitForCredit({ here: () => true, status: async () => answers.shift() ?? null, sleep });
    expect(out).toEqual({ kind: 'succeeded', balanceCents: '2500' });
  });

  it('says failed when the payment failed', async () => {
    expect(await waitForCredit({ here: () => true, status: async () => ({ status: 'failed', balanceCents: '0' }), sleep })).toEqual({ kind: 'failed' });
  });

  it('the sheet closed mid-wait: "left", so the app keeps watching the deposit', async () => {
    let open = true;
    let asked = 0;
    const out = await waitForCredit({
      here: () => open,
      status: async () => {
        asked++;
        open = false; // the player taps the dim area while it's processing
        return { status: 'pending', balanceCents: '0' };
      },
      sleep,
    });
    expect(out).toEqual({ kind: 'left' });
    expect(asked).toBe(1);
  });

  it('still pending after every try: "slow"', async () => {
    expect(await waitForCredit({ here: () => true, status: async () => ({ status: 'pending', balanceCents: '0' }), sleep, attempts: 3 })).toEqual({ kind: 'slow' });
  });
});
