/**
 * Plays the score (cues.ts) sample-accurately: every cue is scheduled ahead on the AudioContext's
 * own clock, not fired from animation frames, so sound and picture can't drift and a busy frame
 * can't make a clank late.
 *
 *   sources → bus (room | mech | music | impact) → dry ─┬→ compressor → limiter → out
 *                                                      └→ convolver (vault-ir) ─┘
 *
 * When the timeline is rebuilt (the pull lands, a skip, a failed purchase, the bottle leaving),
 * the new cue list is diffed against what's scheduled: cues already sounding keep sounding, cues
 * that no longer exist are cancelled if they haven't started, new ones are added, and loops get
 * their new stop time.
 */
import { Sounds } from '../sounds';
import type { Bus, Cue } from './cues';

const BUSES: Bus[] = ['room', 'mech', 'music', 'impact'];
/** How much of each bus goes to the room's reverb. */
const SEND: Record<Bus, number> = { room: 0.05, mech: 0.35, music: 0.28, impact: 0.22 };
const LEVEL: Record<Bus, number> = { room: 0.55, mech: 0.85, music: 0.8, impact: 1 };

export interface Plan {
  /** Scheduled and still wanted, same as before. */
  keep: string[];
  /** Scheduled and still wanted, but the loop's stop time moved. */
  restop: string[];
  /** Scheduled, not wanted any more, and not started yet: cancel. */
  cancel: string[];
  /** Scheduled, not wanted any more, already sounding: a loop is faded out, a one-shot rings on. */
  release: string[];
  /** New. */
  add: Cue[];
}

/**
 * What changes when `next` replaces `prev` at timeline time `now`. Pure.
 * Cues in the past that aren't scheduled yet are skipped (a late join doesn't replay them), except
 * loops that should still be sounding.
 */
export function planSchedule(prev: Map<string, Cue>, next: Cue[], now: number): Plan {
  const plan: Plan = { keep: [], restop: [], cancel: [], release: [], add: [] };
  const wanted = new Map(next.map((c) => [c.key, c]));
  for (const [key, old] of prev) {
    const fresh = wanted.get(key);
    if (!fresh) {
      if (old.at > now) plan.cancel.push(key);
      else plan.release.push(key);
    } else if (old.loop && old.stopAt !== fresh.stopAt) {
      plan.restop.push(key);
    } else {
      plan.keep.push(key);
    }
  }
  for (const c of next) {
    if (prev.has(c.key)) continue;
    const live = c.loop && (c.stopAt === undefined || c.stopAt > now);
    if (c.at >= now - 0.02 || live) plan.add.push(c);
  }
  return plan;
}

interface Voice {
  cue: Cue;
  source: AudioBufferSourceNode;
  gain: GainNode;
  /** AudioContext time the cue starts. */
  start: number;
}

class Score {
  /**
   * `audio` gives the context to play on (the app's shared one, or an OfflineAudioContext for
   * rendering); `allowed` says whether it may play right now.
   */
  constructor(
    private readonly audio: () => BaseAudioContext | null = () => Sounds.audio(),
    private readonly allowed: (ctx: BaseAudioContext) => boolean = (ctx) => Sounds.isOn && ctx.state === 'running',
  ) {}

  private ctx: BaseAudioContext | null = null;
  private out: { buses: Record<Bus, GainNode>; ducked: GainNode[] } | null = null;
  private buffers = new Map<string, AudioBuffer | null>();
  private loading = new Map<string, Promise<AudioBuffer | null>>();
  private voices = new Map<string, Voice>();
  private cues = new Map<string, Cue>();
  /** AudioContext time at timeline time 0. */
  private origin = 0;

  /** True when the score can play (sound on, context unlocked). */
  get ready(): boolean {
    const ctx = this.audio();
    return ctx !== null && this.allowed(ctx);
  }

  private graph(ctx: BaseAudioContext) {
    if (this.out && this.ctx === ctx) return this.out;
    this.ctx = ctx;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -1.5;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.001;
    limiter.release.value = 0.08;
    limiter.connect(ctx.destination);
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.knee.value = 8;
    comp.ratio.value = 3;
    comp.attack.value = 0.005;
    comp.release.value = 0.2;
    comp.connect(limiter);
    // The master's tone, from tools/sounds/check.py: phone speakers can't play much under
    // 120 Hz, so rumble there is wasted (and boomy on headphones). Trim, high-pass, shelf.
    const shelf = ctx.createBiquadFilter();
    shelf.type = 'lowshelf';
    shelf.frequency.value = 120;
    shelf.gain.value = -4;
    shelf.connect(comp);
    const highpass = ctx.createBiquadFilter();
    highpass.type = 'highpass';
    highpass.frequency.value = 45;
    highpass.Q.value = 0.7;
    highpass.connect(shelf);
    const trim = ctx.createGain();
    trim.gain.value = 0.75;
    trim.connect(highpass);
    const verb = ctx.createConvolver();
    const verbOut = ctx.createGain();
    verbOut.gain.value = 0.9;
    verb.connect(verbOut).connect(trim);
    // Already loaded (the offline render loads it first): attach now, before anything renders.
    const ir = this.buffers.get('vault-ir');
    if (ir) verb.buffer = ir;
    else
      void this.load('vault-ir', 'wav').then((buf) => {
        if (buf) verb.buffer = buf;
      });
    const buses = {} as Record<Bus, GainNode>;
    for (const b of BUSES) {
      const g = ctx.createGain();
      g.gain.value = LEVEL[b];
      g.connect(trim);
      const send = ctx.createGain();
      send.gain.value = SEND[b];
      g.connect(send).connect(verb);
      buses[b] = g;
    }
    this.out = { buses, ducked: [buses.room, buses.music] };
    return this.out;
  }

  /** Fetches and decodes one stem (m4a unless told otherwise). A missing file stays silent. */
  load(name: string, ext: 'm4a' | 'wav' = 'm4a'): Promise<AudioBuffer | null> {
    const hit = this.loading.get(name);
    if (hit) return hit;
    const ctx = this.audio();
    if (!ctx) return Promise.resolve(null);
    const job = fetch(`/sounds/${name}.${ext}`)
      .then((r) => (r.ok ? r.arrayBuffer() : null))
      .then((data) => (data ? ctx.decodeAudioData(data) : null))
      .catch(() => null)
      .then((buf) => {
        this.buffers.set(name, buf);
        return buf;
      });
    this.loading.set(name, job);
    return job;
  }

  /** Loads every stem a cue list needs, ahead of time. */
  prepare(cues: Cue[]): Promise<void> {
    return Promise.all([...new Set(cues.map((c) => c.sound))].map((s) => this.load(s))).then(() => undefined);
  }

  /**
   * Schedules `cues` with timeline time `now` happening at the context's current time. Call
   * again whenever the timeline is rebuilt; the plan keeps what's already right.
   */
  schedule(cues: Cue[], now: number) {
    const ctx = this.audio();
    if (!ctx || !this.ready) return;
    const { buses, ducked } = this.graph(ctx);
    // A sound is heard its output latency after it's scheduled (Bluetooth, some Androids): start
    // it that much earlier so it lands with the frame it belongs to.
    this.origin = ctx.currentTime - now - latencyOf(ctx);
    const plan = planSchedule(this.cues, cues, now);
    const toCtx = (t: number) => this.origin + t;

    for (const key of plan.cancel) {
      const v = this.voices.get(key);
      if (v) this.kill(v, ctx.currentTime, 0);
      this.voices.delete(key);
      this.cues.delete(key);
    }
    for (const key of plan.release) {
      const v = this.voices.get(key);
      if (v?.cue.loop) this.kill(v, ctx.currentTime, 0.25);
      this.voices.delete(key);
      this.cues.delete(key);
    }
    const next = new Map(cues.map((c) => [c.key, c]));
    for (const key of plan.restop) {
      const v = this.voices.get(key);
      const c = next.get(key)!;
      this.cues.set(key, c);
      if (!v) continue;
      v.cue = c;
      if (c.stopAt !== undefined) this.kill(v, Math.max(ctx.currentTime, toCtx(c.stopAt)), c.fadeOut ?? 0.1);
    }
    for (const c of plan.add) {
      const buf = this.buffers.get(c.sound);
      // Not loaded yet (or missing): leave it unscheduled, so the next call can still add it.
      if (!buf) continue;
      this.cues.set(c.key, c);
      const start = Math.max(ctx.currentTime, toCtx(c.at));
      const source = ctx.createBufferSource();
      source.buffer = buf;
      source.loop = !!c.loop;
      const rate = c.rate ?? 1;
      source.playbackRate.setValueAtTime(rate, start);
      if (c.rateTo !== undefined) source.playbackRate.linearRampToValueAtTime(c.rateTo, start + buf.duration / ((rate + c.rateTo) / 2));
      const gain = ctx.createGain();
      if (c.loop) {
        gain.gain.setValueAtTime(0, start);
        gain.gain.linearRampToValueAtTime(c.gain, start + (c.fadeIn ?? 0.1));
        if (c.rampTo !== undefined && c.rampAt !== undefined) gain.gain.linearRampToValueAtTime(c.rampTo, Math.max(start + (c.fadeIn ?? 0.1), toCtx(c.rampAt)));
      } else {
        gain.gain.setValueAtTime(c.gain, start);
      }
      const pan = ctx.createStereoPanner();
      pan.pan.value = c.pan;
      source.connect(gain).connect(pan).connect(buses[c.bus]);
      // A loop that joined late starts partway through, where it would have been.
      const offset = c.loop ? Math.max(0, ctx.currentTime - toCtx(c.at)) % buf.duration : 0;
      source.start(start, offset);
      const v: Voice = { cue: c, source, gain, start };
      if (c.loop && c.stopAt !== undefined) this.kill(v, Math.max(start, toCtx(c.stopAt)), c.fadeOut ?? 0.1);
      source.onended = () => {
        if (this.voices.get(c.key) === v) this.voices.delete(c.key);
      };
      this.voices.set(c.key, v);
    }

    // Ducking: rebuilt from the cue list for everything still ahead.
    const t0 = ctx.currentTime;
    for (const g of ducked) {
      const base = g === buses.room ? LEVEL.room : LEVEL.music;
      g.gain.cancelScheduledValues(t0);
      g.gain.setValueAtTime(base, t0);
      for (const c of cues) {
        if (!c.duck || toCtx(c.at) < t0) continue;
        const at = toCtx(c.at);
        g.gain.setTargetAtTime(base * (1 - c.duck), at, 0.015);
        g.gain.setTargetAtTime(base, at + (c.duckFor ?? 1), 0.35);
      }
    }
  }

  /** Fades a voice out from `at` over `fade` seconds and stops it. */
  private kill(v: Voice, at: number, fade: number) {
    const g = v.gain.gain;
    g.cancelScheduledValues(at);
    g.setValueAtTime(g.value, at);
    g.linearRampToValueAtTime(0, at + Math.max(0.005, fade));
    try {
      v.source.stop(at + Math.max(0.005, fade) + 0.02);
    } catch {
      /* already stopped */
    }
  }

  /** Everything off now (the stage closed, sound switched off). */
  stopAll(fade = 0.1) {
    const ctx = this.ctx;
    if (!ctx) return;
    for (const v of this.voices.values()) this.kill(v, ctx.currentTime, fade);
    this.voices.clear();
    this.cues.clear();
  }
}

export const VaultScore = new Score();

/**
 * Renders a whole opening offline through the same graph (buses, reverb, compressor, limiter)
 * the app plays live. Development and the sound checks (tools/sounds/check.py) only.
 */
export async function renderScore(cues: Cue[], seconds: number, sampleRate = 44_100): Promise<AudioBuffer> {
  const ctx = new OfflineAudioContext(2, Math.ceil(seconds * sampleRate), sampleRate);
  const score = new Score(() => ctx, () => true);
  await score.prepare(cues);
  await score.load('vault-ir', 'wav');
  score.schedule(cues, 0);
  return ctx.startRendering();
}

/** How long after scheduling a sound is heard (an offline context has none). */
function latencyOf(ctx: BaseAudioContext): number {
  if (typeof AudioContext === 'undefined' || !(ctx instanceof AudioContext)) return 0;
  const l = ctx.outputLatency || ctx.baseLatency || 0;
  return Number.isFinite(l) ? Math.min(l, 0.3) : 0;
}
