/**
 * PR-W3-3B procedural SFX (ARCH-18): HostConfig.audio recipes are complete and synthesisable, and WebAudioAdapter
 * stays silent until a user-gesture unlock, honours mute, rate-limits repeats, caps voices and never throws.
 */
import { describe, expect, it } from 'vitest';
import { HOST_CONFIG } from '../data/hostConfig';
import { NoopAudioAdapter } from './noop';
import { AUDIO_CUE_IDS } from './ports';
import type {
  AudioBufferLike,
  AudioBufferSourceNodeLike,
  AudioContextLike,
  AudioNodeLike,
  AudioParamLike,
  BiquadFilterNodeLike,
  GainNodeLike,
  OscillatorNodeLike,
} from './webAudio';
import { WebAudioAdapter } from './webAudio';

class FakeParam implements AudioParamLike {
  value = 1;
  readonly ramps: (readonly [string, number, number])[] = [];
  setValueAtTime(value: number, time: number): void {
    this.ramps.push(['set', value, time]);
  }
  linearRampToValueAtTime(value: number, time: number): void {
    this.ramps.push(['linear', value, time]);
  }
  exponentialRampToValueAtTime(value: number, time: number): void {
    if (value <= 0) throw new RangeError('exponential ramp to a non-positive value');
    this.ramps.push(['exp', value, time]);
  }
}

class FakeNode implements AudioNodeLike {
  readonly outputs: AudioNodeLike[] = [];
  connect(destination: AudioNodeLike): void {
    this.outputs.push(destination);
  }
}

class FakeGain extends FakeNode implements GainNodeLike {
  readonly gain = new FakeParam();
}

class FakeFilter extends FakeNode implements BiquadFilterNodeLike {
  type = 'lowpass';
  readonly frequency = new FakeParam();
  readonly Q = new FakeParam();
}

class FakeSource extends FakeNode {
  started: number | null = null;
  offset: number | undefined;
  stopped: number | null = null;
  start(when?: number, offset?: number): void {
    this.started = when ?? 0;
    this.offset = offset;
  }
  stop(when?: number): void {
    this.stopped = when ?? 0;
  }
}

class FakeOscillator extends FakeSource implements OscillatorNodeLike {
  type = 'sine';
  readonly frequency = new FakeParam();
}

class FakeBufferSource extends FakeSource implements AudioBufferSourceNodeLike {
  buffer: AudioBufferLike | null = null;
  loop = false;
}

class FakeContext implements AudioContextLike {
  static instances: FakeContext[] = [];
  currentTime = 10;
  readonly sampleRate = 8000;
  state = 'suspended';
  readonly destination = new FakeNode();
  resumes = 0;
  readonly gains: FakeGain[] = [];
  readonly filters: FakeFilter[] = [];
  readonly sources: FakeSource[] = [];
  constructor() {
    FakeContext.instances.push(this);
  }
  resume(): Promise<void> {
    this.resumes += 1;
    this.state = 'running';
    return Promise.resolve();
  }
  createGain(): GainNodeLike {
    const node = new FakeGain();
    this.gains.push(node);
    return node;
  }
  createOscillator(): OscillatorNodeLike {
    const node = new FakeOscillator();
    this.sources.push(node);
    return node;
  }
  createBiquadFilter(): BiquadFilterNodeLike {
    const node = new FakeFilter();
    this.filters.push(node);
    return node;
  }
  createBuffer(_channels: number, length: number, sampleRate: number): AudioBufferLike {
    const data = new Float32Array(length);
    return { duration: length / sampleRate, getChannelData: () => data };
  }
  createBufferSource(): AudioBufferSourceNodeLike {
    const node = new FakeBufferSource();
    this.sources.push(node);
    return node;
  }
}

const AUDIO = HOST_CONFIG.audio;

function unlocked(): { adapter: WebAudioAdapter; ctx: FakeContext } {
  FakeContext.instances = [];
  const adapter = new WebAudioAdapter(AUDIO, { AudioContext: FakeContext });
  adapter.unlock();
  const ctx = FakeContext.instances[0] as FakeContext;
  return { adapter, ctx };
}

describe('PR-W3-3B HostConfig.audio recipes', () => {
  it('one recipe per AudioCueId, each with layers', () => {
    expect(Object.keys(AUDIO.cues).sort()).toEqual([...AUDIO_CUE_IDS].sort());
    for (const id of AUDIO_CUE_IDS) expect(AUDIO.cues[id].layers.length, id).toBeGreaterThan(0);
  });

  it('every layer is synthesisable: positive glide frequencies, envelope times and gains in range', () => {
    expect(AUDIO.masterGain).toBeGreaterThan(0);
    expect(AUDIO.masterGain).toBeLessThanOrEqual(1);
    expect(Number.isInteger(AUDIO.maxVoices) && AUDIO.maxVoices > 0).toBe(true);
    for (const id of AUDIO_CUE_IDS) {
      const cue = AUDIO.cues[id];
      expect(cue.minIntervalMs, id).toBeGreaterThanOrEqual(0);
      for (const layer of cue.layers) {
        expect(layer.delayS, id).toBeGreaterThanOrEqual(0);
        expect(layer.attackS, id).toBeGreaterThan(0);
        expect(layer.decayS, id).toBeGreaterThan(0);
        expect(layer.gain, id).toBeGreaterThan(0);
        expect(layer.gain, id).toBeLessThanOrEqual(1);
        const glides = [...(layer.source === 'noise' ? [] : [layer.freqHz]), ...(layer.filter ? [layer.filter.freqHz] : [])];
        for (const [a, b] of glides) expect(a > 0 && b > 0, id).toBe(true);
        if (layer.filter) expect(layer.filter.q, id).toBeGreaterThan(0);
      }
    }
  });

  it('the director-listed hard-SF set exists: shots, impact, breach, weak / strong EMP, raid alarm, victory', () => {
    for (const id of ['allyShot', 'enemyShot', 'impact', 'breach', 'empWeak', 'empStrong', 'raidAlarm', 'victory'] as const) {
      expect(AUDIO_CUE_IDS).toContain(id);
    }
    // EMP = low charge, then discharge: the strong pulse charges longer than the weak one.
    const discharge = (id: 'empWeak' | 'empStrong'): number => Math.max(...AUDIO.cues[id].layers.map((l) => l.delayS));
    expect(discharge('empWeak')).toBeGreaterThan(0);
    expect(discharge('empStrong')).toBeGreaterThan(discharge('empWeak'));
    // Raid alarm = two beeps.
    expect(new Set(AUDIO.cues.raidAlarm.layers.map((l) => l.delayS)).size).toBe(2);
  });
});

describe('PR-W3-3B WebAudioAdapter', () => {
  it('nothing is created or played before unlock (autoplay policy)', () => {
    FakeContext.instances = [];
    const adapter = new WebAudioAdapter(AUDIO, { AudioContext: FakeContext });
    adapter.play('allyShot');
    adapter.play('raidAlarm');
    expect(FakeContext.instances).toEqual([]);
  });

  it('unlock creates one context, resumes it and routes a master gain to the destination', () => {
    const { adapter, ctx } = unlocked();
    expect(ctx.resumes).toBe(1);
    const master = ctx.gains[0] as FakeGain;
    expect(master.gain.value).toBe(AUDIO.masterGain);
    expect(master.outputs).toEqual([ctx.destination]);
    adapter.unlock();
    expect(FakeContext.instances).toHaveLength(1);
    expect(ctx.resumes).toBe(1);
  });

  it('falls back to webkitAudioContext; no Web Audio at all = silent, never throws', () => {
    FakeContext.instances = [];
    const legacy = new WebAudioAdapter(AUDIO, { webkitAudioContext: FakeContext });
    legacy.unlock();
    expect(FakeContext.instances).toHaveLength(1);
    const none = new WebAudioAdapter(AUDIO, {});
    expect(() => {
      none.unlock();
      none.play('breach');
      none.setMuted(true);
    }).not.toThrow();
    class Throwing {
      constructor() {
        throw new Error('blocked');
      }
    }
    const broken = new WebAudioAdapter(AUDIO, { AudioContext: Throwing as unknown as new () => AudioContextLike });
    expect(() => {
      broken.unlock();
      broken.play('victory');
    }).not.toThrow();
  });

  it('a cue schedules one source per recipe layer with an attack / decay envelope into the master', () => {
    const { adapter, ctx } = unlocked();
    adapter.play('breach');
    const layers = AUDIO.cues.breach.layers;
    expect(ctx.sources).toHaveLength(layers.length);
    const master = ctx.gains[0] as FakeGain;
    layers.forEach((layer, i) => {
      const source = ctx.sources[i] as FakeSource;
      const start = ctx.currentTime + layer.delayS;
      expect(source.started).toBeCloseTo(start);
      expect(source.stopped as number).toBeGreaterThan(start + layer.attackS + layer.decayS);
      const envelope = ctx.gains[i + 1] as FakeGain;
      expect(envelope.outputs).toEqual([master]);
      expect(envelope.gain.ramps.map((r) => r[0])).toEqual(['set', 'linear', 'exp']);
      expect(envelope.gain.ramps[1]?.[1]).toBe(layer.gain);
      if (layer.source === 'noise') {
        expect(source).toBeInstanceOf(FakeBufferSource);
        expect((source as FakeBufferSource).loop).toBe(true);
        expect((source as FakeBufferSource).buffer).not.toBeNull();
      } else {
        expect((source as FakeOscillator).type).toBe(layer.source);
      }
    });
    expect(ctx.filters.map((f) => f.type)).toEqual(layers.flatMap((l) => (l.filter ? [l.filter.type] : [])));
  });

  it('mute: no new nodes while muted, the master gain drops to 0 and returns on unmute', () => {
    const { adapter, ctx } = unlocked();
    const master = ctx.gains[0] as FakeGain;
    adapter.setMuted(true);
    expect(adapter.isMuted()).toBe(true);
    expect(master.gain.value).toBe(0);
    adapter.play('allyShot');
    expect(ctx.sources).toHaveLength(0);
    adapter.setMuted(false);
    expect(adapter.isMuted()).toBe(false);
    expect(master.gain.value).toBe(AUDIO.masterGain);
    adapter.play('allyShot');
    expect(ctx.sources.length).toBeGreaterThan(0);
  });

  it('muted before unlock: the master starts at 0', () => {
    FakeContext.instances = [];
    const adapter = new WebAudioAdapter(AUDIO, { AudioContext: FakeContext });
    adapter.setMuted(true);
    adapter.unlock();
    expect((FakeContext.instances[0]?.gains[0] as FakeGain).gain.value).toBe(0);
  });

  it('a repeat inside minIntervalMs is dropped (one sound per volley); after the gap it plays again', () => {
    const { adapter, ctx } = unlocked();
    const perPlay = AUDIO.cues.allyShot.layers.length;
    adapter.play('allyShot');
    adapter.play('allyShot');
    expect(ctx.sources).toHaveLength(perPlay);
    adapter.play('enemyShot');
    expect(ctx.sources).toHaveLength(perPlay + AUDIO.cues.enemyShot.layers.length);
    ctx.currentTime += AUDIO.cues.allyShot.minIntervalMs / 1000 + 0.001;
    adapter.play('allyShot');
    expect(ctx.sources).toHaveLength(2 * perPlay + AUDIO.cues.enemyShot.layers.length);
  });

  it('at most maxVoices cues sound at once; a voice frees its slot once its sources have stopped', () => {
    FakeContext.instances = [];
    const adapter = new WebAudioAdapter({ ...AUDIO, maxVoices: 2 }, { AudioContext: FakeContext });
    adapter.unlock();
    const ctx = FakeContext.instances[0] as FakeContext;
    const plays = (id: (typeof AUDIO_CUE_IDS)[number]): boolean => {
      const before = ctx.sources.length;
      adapter.play(id);
      return ctx.sources.length > before;
    };
    expect([plays('breach'), plays('victory'), plays('raidAlarm')]).toEqual([true, true, false]);
    const stop = Math.max(...ctx.sources.map((s) => s.stopped ?? 0));
    ctx.currentTime = stop + 0.001;
    expect(plays('raidAlarm')).toBe(true);
  });

  it('a suspended context (e.g. iOS interruption) drops cues instead of queueing them', () => {
    const { adapter, ctx } = unlocked();
    ctx.state = 'suspended';
    adapter.play('victory');
    expect(ctx.sources).toHaveLength(0);
    adapter.unlock();
    expect(ctx.resumes).toBe(2);
  });

  it('noise layers start at varying buffer offsets (no two shots identical)', () => {
    const { adapter, ctx } = unlocked();
    adapter.play('allyShot');
    ctx.currentTime += 1;
    adapter.play('allyShot');
    const offsets = ctx.sources.filter((s) => s instanceof FakeBufferSource).map((s) => s.offset);
    expect(offsets).toHaveLength(2);
    expect(offsets[0]).not.toBe(offsets[1]);
  });

  it('NoopAudioAdapter keeps the mute flag (the settings toggle reads it back)', () => {
    const noop = new NoopAudioAdapter();
    expect(noop.isMuted()).toBe(false);
    noop.setMuted(true);
    expect(noop.isMuted()).toBe(true);
    expect(() => {
      noop.unlock();
      noop.play('raidAlarm');
    }).not.toThrow();
  });
});
