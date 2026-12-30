/**
 * Port of Sounds.swift: the opening's sound effects through Web Audio. Each file is fetched and
 * decoded once; the context is unlocked by the first tap or key press (the "Rip pack" tap), as
 * browsers require. The Sound switch lives in localStorage `rip.sound` (on unless set off).
 */

export type Sound =
  | 'mine1' | 'mine2' | 'mine3'
  | 'tick0' | 'tick1' | 'tick2' | 'tick3'
  | 'drone' | 'charge' | 'blast'
  | 'tier1' | 'tier2' | 'tier3' | 'tier4'
  | 'reveal0' | 'reveal1' | 'reveal2' | 'reveal3' | 'reveal4'
  | 'count0' | 'count1' | 'count2' | 'count3' | 'count4'
  | 'land-win' | 'land-even'
  | 'light-hum' | 'bolt-on' | 'heartbeat' | 'lamp' | 'ignition';

const ALL: Sound[] = [
  'mine1', 'mine2', 'mine3', 'tick0', 'tick1', 'tick2', 'tick3', 'drone', 'charge', 'blast',
  'tier1', 'tier2', 'tier3', 'tier4', 'reveal0', 'reveal1', 'reveal2', 'reveal3', 'reveal4',
  'count0', 'count1', 'count2', 'count3', 'count4', 'land-win', 'land-even',
  'light-hum', 'bolt-on', 'heartbeat', 'lamp', 'ignition',
];

const OFF_VALUES = new Set(['0', 'off', 'false']);

function readSwitch(key: string): boolean {
  try {
    const v = localStorage.getItem(key);
    return v === null || !OFF_VALUES.has(v);
  } catch {
    return true;
  }
}

interface Voice {
  source: AudioBufferSourceNode;
  gain: GainNode;
}

class SoundBank {
  private ctx: AudioContext | null = null;
  private buffers = new Map<Sound, AudioBuffer>();
  private loading: Promise<void> | null = null;
  private voices = new Map<Sound, Voice>();

  get isOn(): boolean {
    return readSwitch('rip.sound');
  }

  private context(): AudioContext | null {
    if (this.ctx) return this.ctx;
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    // Ambient, like the app's AVAudioSession: Safari on iPhone then respects the silent switch and
    // mixes with music or a call instead of interrupting it (Audio Session API, Safari 16.4+).
    const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
    if (session) {
      try {
        session.type = 'ambient';
      } catch {
        // A browser without this type keeps its default.
      }
    }
    try {
      this.ctx = new Ctor({ latencyHint: 'interactive' });
    } catch {
      return null;
    }
    return this.ctx;
  }

  /** The shared AudioContext (made on first ask), for the score (audio/engine.ts). */
  audio(): AudioContext | null {
    return this.isOn ? this.context() : null;
  }

  /** Call from a user gesture: browsers keep audio locked until one. */
  unlock(): void {
    if (!this.isOn) return;
    const ctx = this.context();
    if (!ctx) return;
    if (ctx.state !== 'running') void ctx.resume().catch(() => undefined);
    // A silent blip: older WebKit only unlocks once something actually plays.
    try {
      const b = ctx.createBuffer(1, 1, 22_050);
      const s = ctx.createBufferSource();
      s.buffer = b;
      s.connect(ctx.destination);
      s.start(0);
    } catch {
      /* ignore */
    }
  }

  /** The gesture hook: only does anything while audio is still locked. */
  unlockIfNeeded(): void {
    if (!this.isOn || this.ctx?.state === 'running') return;
    this.unlock();
  }

  /** Fetches and decodes every sound, so the first one doesn't arrive late. Cheap to call again. */
  prepare(): Promise<void> {
    if (!this.isOn) return Promise.resolve();
    if (this.loading) return this.loading;
    const ctx = this.context();
    if (!ctx) return Promise.resolve();
    this.loading = Promise.all(
      ALL.map(async (name) => {
        try {
          const res = await fetch(`/sounds/${name}.m4a`);
          if (!res.ok) return;
          const data = await res.arrayBuffer();
          const buf = await ctx.decodeAudioData(data);
          this.buffers.set(name, buf);
        } catch {
          /* a missing sound stays silent */
        }
      }),
    ).then(() => undefined);
    return this.loading;
  }

  private mayPlay(): boolean {
    return this.isOn && this.ctx !== null && this.ctx.state === 'running';
  }

  private start(name: Sound, volume: number, loop: boolean): Voice | null {
    if (!this.mayPlay()) return null;
    void this.prepare();
    const ctx = this.ctx!;
    const buffer = this.buffers.get(name);
    if (!buffer) return null;
    this.halt(name);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = loop;
    const gain = ctx.createGain();
    gain.gain.value = volume;
    source.connect(gain).connect(ctx.destination);
    source.start();
    const voice = { source, gain };
    this.voices.set(name, voice);
    source.onended = () => {
      if (this.voices.get(name) === voice) this.voices.delete(name);
    };
    return voice;
  }

  play(name: Sound, volume = 1): void {
    this.start(name, volume, false);
  }

  /** Starts a sound looping, fading up from silence. */
  loop(name: Sound, volume: number, fade: number): void {
    const v = this.start(name, 0, true);
    if (!v) return;
    const t = this.ctx!.currentTime;
    v.gain.gain.setValueAtTime(0, t);
    v.gain.gain.linearRampToValueAtTime(volume, t + fade);
  }

  /** Moves a playing sound to a new volume. */
  fade(name: Sound, volume: number, over: number): void {
    const v = this.voices.get(name);
    if (!v || !this.ctx) return;
    const t = this.ctx.currentTime;
    v.gain.gain.cancelScheduledValues(t);
    v.gain.gain.setValueAtTime(v.gain.gain.value, t);
    v.gain.gain.linearRampToValueAtTime(volume, t + over);
  }

  /** A loop played like an instrument: started if it isn't sounding, then led to a volume and a pitch. */
  hold(name: Sound, volume: number, rate = 1): void {
    if (!this.mayPlay()) return;
    const v = this.voices.get(name) ?? this.start(name, 0, true);
    if (!v) return;
    const t = this.ctx!.currentTime;
    v.gain.gain.setTargetAtTime(volume, t, 0.06);
    v.source.playbackRate.setTargetAtTime(rate, t, 0.12);
  }

  stop(name: Sound, fade = 0.08): void {
    const v = this.voices.get(name);
    if (!v || !this.ctx) return;
    const t = this.ctx.currentTime;
    v.gain.gain.cancelScheduledValues(t);
    v.gain.gain.setValueAtTime(v.gain.gain.value, t);
    v.gain.gain.linearRampToValueAtTime(0, t + fade);
    try {
      v.source.stop(t + fade + 0.02);
    } catch {
      /* already stopped */
    }
    this.voices.delete(name);
  }

  /** Everything off now (the switch turned off, the stage closed). */
  stopAll(): void {
    for (const name of [...this.voices.keys()]) this.stop(name, 0.05);
  }

  private halt(name: Sound) {
    const v = this.voices.get(name);
    if (!v) return;
    try {
      v.source.stop();
    } catch {
      /* already stopped */
    }
    this.voices.delete(name);
  }
}

export const Sounds = new SoundBank();

/**
 * Taps and key presses unlock audio (until it's running), so the "Rip pack" tap does it. Not on
 * the Packs shelf, which makes no sound: starting the audio engine held the first tap there (a
 * switch to the Vault) for 80 ms (13 Dec 2026).
 */
if (typeof window !== 'undefined') {
  const unlock = () => {
    const path = location.pathname.replace(/\/+$/, '');
    if (path === '' || path === '/packs') return;
    Sounds.unlockIfNeeded();
  };
  for (const type of ['pointerdown', 'pointerup', 'touchend', 'keydown'] as const) window.addEventListener(type, unlock, true);
}
