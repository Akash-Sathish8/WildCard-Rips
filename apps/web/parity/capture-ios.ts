/**
 * Capture the iOS reference screenshots: Debug build in the simulator, live mode against the
 * parity API, signed in as the parity account, one launch per state and theme.
 *
 *   npx tsx parity/capture-ios.ts [stateId ...]      (build once with --build)
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { DEVICE, STATES, THEMES } from './states';

const IOS = fileURLToPath(new URL('../../ios/', import.meta.url));
const OUT = fileURLToPath(new URL('./out/ios/', import.meta.url));
const BUNDLE = 'dev.akash.Rip';
const session = JSON.parse(readFileSync(new URL('./out/session.json', import.meta.url), 'utf8')) as {
  sessions: Record<'parity' | 'fresh' | 'eligible', string>;
  api: string;
};

const args = process.argv.slice(2);
const build = args.includes('--build');
const only = args.filter((a) => !a.startsWith('--'));
const sh = (cmd: string, argv: string[], env?: NodeJS.ProcessEnv) => execFileSync(cmd, argv, { stdio: 'pipe', env: { ...process.env, ...env } }).toString();
const sleep = (s: number) => new Promise((r) => setTimeout(r, s * 1000));

// One simulator, several people capturing: take a lock (a directory; mkdir is atomic) first.
const LOCK = fileURLToPath(new URL('./out/ios.lock', import.meta.url));
mkdirSync(fileURLToPath(new URL('./out/', import.meta.url)), { recursive: true });
for (let waited = 0; ; waited++) {
  try {
    mkdirSync(LOCK);
    break;
  } catch {
    if (waited === 0) console.log('waiting for the simulator lock…');
    if (waited > 600) throw new Error(`simulator lock held for 10 minutes: ${LOCK}`);
    await sleep(1);
  }
}
const release = () => {
  try {
    rmdirSync(LOCK);
  } catch {
    /* already gone */
  }
};
process.on('exit', release);
process.on('SIGINT', () => process.exit(130));

const udid = JSON.parse(sh('xcrun', ['simctl', 'list', 'devices', 'available', '-j']))
  .devices as Record<string, { name: string; udid: string; state: string }[]>;
const device = Object.values(udid).flat().find((d) => d.name === DEVICE.simulator);
if (!device) throw new Error(`No simulator named "${DEVICE.simulator}"`);
if (device.state !== 'Booted') {
  sh('xcrun', ['simctl', 'boot', device.udid]);
  sh('xcrun', ['simctl', 'bootstatus', device.udid, '-b']);
}

if (build) {
  console.log('building Debug for the simulator…');
  sh('xcodegen', ['generate', '--spec', `${IOS}project.yml`, '--project', IOS]);
  sh('xcodebuild', ['-project', `${IOS}Rip.xcodeproj`, '-scheme', 'Rip', '-configuration', 'Debug', '-destination', `id=${device.udid}`, '-derivedDataPath', `${IOS}build/parity`, '-quiet', 'build']);
  sh('xcrun', ['simctl', 'install', device.udid, `${IOS}build/parity/Build/Products/Debug-iphonesimulator/Rip.app`]);
}

// The same status bar in every shot.
sh('xcrun', ['simctl', 'status_bar', device.udid, 'override', '--time', '9:41', '--batteryState', 'charged', '--batteryLevel', '100', '--cellularBars', '4', '--wifiBars', '3']);
mkdirSync(OUT, { recursive: true });

for (const state of STATES.filter((s) => only.length === 0 || only.includes(s.id))) {
  for (const theme of THEMES) {
    sh('xcrun', ['simctl', 'ui', device.udid, 'appearance', theme]);
    try {
      sh('xcrun', ['simctl', 'terminate', device.udid, BUNDLE]);
    } catch {
      /* not running */
    }
    // Reduce Motion, as the state asks (Settings > Accessibility > Motion).
    sh('xcrun', ['simctl', 'spawn', device.udid, 'defaults', 'write', 'com.apple.Accessibility', 'ReduceMotionEnabled', '-bool', state.reducedMotion ? 'YES' : 'NO']);
    const who = state.session ?? 'parity';
    if (who === 'none') {
      // Signed out: drop whatever session the app kept in the Keychain.
      sh('xcrun', ['simctl', 'uninstall', device.udid, BUNDLE]);
      sh('xcrun', ['simctl', 'install', device.udid, `${IOS}build/parity/Build/Products/Debug-iphonesimulator/Rip.app`]);
    }
    const env: NodeJS.ProcessEnv = {
      SIMCTL_CHILD_RIP_API_MODE: 'live',
      SIMCTL_CHILD_RIP_API_BASE_URL: session.api,
      SIMCTL_CHILD_RIP_SESSION_TOKEN: who === 'none' ? '' : session.sessions[who],
    };
    for (const [k, v] of Object.entries(state.ios)) env[`SIMCTL_CHILD_${k}`] = v;
    sh('xcrun', ['simctl', 'launch', device.udid, BUNDLE], env);
    await sleep(state.settle ?? 2.5);
    const file = `${OUT}${state.id}-${theme}.png`;
    sh('xcrun', ['simctl', 'io', device.udid, 'screenshot', '--type=png', file]);
    console.log(`ios  ${state.id} ${theme}`);
  }
}
