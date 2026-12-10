import type { AudioLayerConfig, HostConfig } from '../data/hostConfig';
import type { AudioCueId, AudioPort } from './ports';

/*
 * Minimal structural views of the Web Audio API (the real AudioContext satisfies them; tests pass a recording fake).
 */
export interface AudioParamLike {
  value: number;
  setValueAtTime(value: number, time: number): unknown;
  linearRampToValueAtTime(value: number, time: number): unknown;
  exponentialRampToValueAtTime(value: number, time: number): unknown;
}

export interface AudioNodeLike {
  connect(destination: AudioNodeLike): unknown;
}

export interface GainNodeLike extends AudioNodeLike {
  readonly gain: AudioParamLike;
}

export interface BiquadFilterNodeLike extends AudioNodeLike {
  type: string;
  readonly frequency: AudioParamLike;
  readonly Q: AudioParamLike;
}

export interface OscillatorNodeLike extends AudioNodeLike {
  type: string;
  readonly frequency: AudioParamLike;
  start(when?: number): void;
  stop(when?: number): void;
}

export interface AudioBufferLike {
  readonly duration: number;
  getChannelData(channel: number): Float32Array;
}

export interface AudioBufferSourceNodeLike extends AudioNodeLike {
  buffer: AudioBufferLike | null;
  loop: boolean;
  start(when?: number, offset?: number): void;
  stop(when?: number): void;
}

export interface AudioContextLike {
  readonly currentTime: number;
  readonly sampleRate: number;
  readonly state: string;
  readonly destination: AudioNodeLike;
  resume(): Promise<void>;
  createGain(): GainNodeLike;
  createOscillator(): OscillatorNodeLike;
  createBiquadFilter(): BiquadFilterNodeLike;
  createBuffer(channels: number, length: number, sampleRate: number): AudioBufferLike;
  createBufferSource(): AudioBufferSourceNodeLike;
}

/** The part of the browser environment the audio adapter reads (injected for tests). */
export interface WebAudioEnv {
  readonly AudioContext?: new () => AudioContextLike;
  /** Safari before 14.1. */
  readonly webkitAudioContext?: new () => AudioContextLike;
}

/** Envelope floor: exponential ramps cannot reach 0. */
const SILENCE = 0.0001;
/** Sources stop a little after their envelope reaches the floor. */
const STOP_PAD_S = 0.03;
/** Length of the shared white-noise buffer (s); noise layers loop it. */
const NOISE_SECONDS = 1;
/** Successive noise layers start this fraction of the buffer later (golden ratio — no two shots sound alike). */
const NOISE_OFFSET_STEP = 0.6180339887;

/**
 * PR-W3-3B procedural SFX (ARCH-18 — the only Web Audio user). Every cue is synthesised from HostConfig.audio recipes
 * (oscillators / looped white noise through a biquad filter, attack-decay envelopes), no sample files.
 *
 * - Autoplay policy (iOS Safari, Chrome): nothing is created before `unlock()`, which the app calls from its first
 *   pointerdown / keydown; `play` before that, while muted or while the context is not running is silently dropped
 *   (never queued — a resumed context would otherwise burst stale cues).
 * - Rate limits: a cue repeated within its `minIntervalMs` is dropped (one sound per volley), and at most `maxVoices`
 *   cues sound at once.
 * - Best effort: a missing Web Audio API or a throwing call disables / skips audio, never throws to the caller.
 */
export class WebAudioAdapter implements AudioPort {
  private ctx: AudioContextLike | null = null;
  private master: GainNodeLike | null = null;
  private noise: AudioBufferLike | null = null;
  private unavailable = false;
  private muted = false;
  private noiseCursor = 0;
  private readonly lastPlayedS = new Map<AudioCueId, number>();
  private voiceEnds: number[] = [];

  constructor(
    private readonly config: HostConfig['audio'],
    private readonly env: WebAudioEnv = globalThis,
  ) {}

  unlock(): void {
    const ctx = this.ensureContext();
    if (ctx === null || ctx.state === 'running') return;
    try {
      ctx.resume().catch(() => undefined);
    } catch {
      // Resume refused outside a gesture: the next gesture retries.
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.master !== null) this.master.gain.value = muted ? 0 : this.config.masterGain;
  }

  isMuted(): boolean {
    return this.muted;
  }

  play(cue: AudioCueId): void {
    const ctx = this.ctx;
    const master = this.master;
    if (this.muted || ctx === null || master === null || ctx.state !== 'running') return;
    const recipe = this.config.cues[cue];
    const now = ctx.currentTime;
    const last = this.lastPlayedS.get(cue);
    if (last !== undefined && (now - last) * 1000 < recipe.minIntervalMs) return;
    this.voiceEnds = this.voiceEnds.filter((end) => end > now);
    if (this.voiceEnds.length >= this.config.maxVoices) return;
    try {
      let end = now;
      for (const layer of recipe.layers) end = Math.max(end, this.scheduleLayer(ctx, master, layer, now));
      this.lastPlayedS.set(cue, now);
      this.voiceEnds.push(end);
    } catch {
      // A failed node graph only loses this cue.
    }
  }

  private ensureContext(): AudioContextLike | null {
    if (this.ctx !== null || this.unavailable) return this.ctx;
    const Ctor = this.env.AudioContext ?? this.env.webkitAudioContext;
    if (typeof Ctor !== 'function') {
      this.unavailable = true;
      return null;
    }
    try {
      const ctx = new Ctor();
      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : this.config.masterGain;
      master.connect(ctx.destination);
      this.noise = createNoiseBuffer(ctx);
      this.ctx = ctx;
      this.master = master;
    } catch {
      this.unavailable = true;
      this.ctx = null;
      this.master = null;
    }
    return this.ctx;
  }

  /** Schedules one layer starting at `now + delayS`; returns the time its source stops. */
  private scheduleLayer(ctx: AudioContextLike, master: GainNodeLike, layer: AudioLayerConfig, now: number): number {
    const start = now + layer.delayS;
    const peak = start + layer.attackS;
    const end = peak + layer.decayS;
    const stopAt = end + STOP_PAD_S;

    const envelope = ctx.createGain();
    envelope.gain.value = 0;
    envelope.gain.setValueAtTime(SILENCE, start);
    envelope.gain.linearRampToValueAtTime(layer.gain, peak);
    envelope.gain.exponentialRampToValueAtTime(SILENCE, end);
    envelope.connect(master);

    let input: AudioNodeLike = envelope;
    if (layer.filter !== undefined) {
      const filter = ctx.createBiquadFilter();
      filter.type = layer.filter.type;
      filter.Q.value = layer.filter.q;
      filter.frequency.setValueAtTime(layer.filter.freqHz[0], start);
      filter.frequency.exponentialRampToValueAtTime(layer.filter.freqHz[1], end);
      filter.connect(envelope);
      input = filter;
    }

    if (layer.source === 'noise') {
      const source = ctx.createBufferSource();
      source.buffer = this.noise;
      source.loop = true;
      source.connect(input);
      const duration = this.noise?.duration ?? NOISE_SECONDS;
      this.noiseCursor = (this.noiseCursor + NOISE_OFFSET_STEP) % 1;
      source.start(start, this.noiseCursor * duration);
      source.stop(stopAt);
    } else {
      const osc = ctx.createOscillator();
      osc.type = layer.source;
      osc.frequency.setValueAtTime(layer.freqHz[0], start);
      osc.frequency.exponentialRampToValueAtTime(layer.freqHz[1], end);
      osc.connect(input);
      osc.start(start);
      osc.stop(stopAt);
    }
    return stopAt;
  }
}

/** Deterministic white noise (xorshift32), one channel of NOISE_SECONDS. */
function createNoiseBuffer(ctx: AudioContextLike): AudioBufferLike {
  const length = Math.max(1, Math.floor(ctx.sampleRate * NOISE_SECONDS));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let x = 0x9e3779b9;
  for (let i = 0; i < data.length; i++) {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    data[i] = ((x >>> 0) / 0xffffffff) * 2 - 1;
  }
  return buffer;
}
