import type { ParityState } from './states';

/** Extra parity states owned by the collection port. Capture their iOS references with capture-ios.ts <id> (it waits for the simulator lock). */
export const COLLECTION_STATES: ParityState[] = [
  // Find a collector -> @nobody: the pushed page with "No public collection with that username."
  {
    id: 'collector-missing',
    ios: { DEMO_SCREEN: 'collection', DEMO_SHEET: 'collector', DEMO_COLLECTOR: 'nobody' },
    web: '/collection?sheet=collector&collector=nobody',
    settle: 3,
  },
];
