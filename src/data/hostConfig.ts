import { WORLD_CONFIG } from './worldConfig';

/**
 * Host (render loop / save / debug) settings for the browser app. Not simulation balance: nothing here
 * changes a simulation result (ARCH-04 — speeds only change how many `stepWorld` calls run per second).
 * Self-contained types (ARCH-01: src/data imports no render / ui code).
 *
 * [F] from WORLD_CONFIG: 10 ticks per real second at 1x, 375 ticks per game hour (ARCH-04), and the WLD-16 calendar
 *     (24 game hours per day, day 1 starts at startHour) — the host calendar reuses the simulation calendar.
 * [F] week-1 directive: 3 rolling auto slots + 2 manual slots, autosave every game day.
 * [F] GDD Block 6-3 / UX-06 (2026-12-01 v2): a frame whose simulation steps take more than 8 ms drops the
 *     speed one gear (12x -> 6x -> 3x -> 1x); there is no automatic speed-up.
 * [T] Tunable (Claude proposal, director confirmation pending):
 * - frame spike clamp 250 ms, HUD refresh 200 ms, FPS window 500 ms
 * - debug: skip +1 h / +6 h / +1 day, +50 resources, 10 damage, default seed 1
 * - speed guard: 3 consecutive over-budget frames before one downshift (a single GC / tab spike never
 *   downshifts) (Claude proposal 2026-12-02)
 * - developer tools (≡ › 시스템 › 개발자) shown in every build until a release build flag exists
 * - PR-W3-3A hitstop cap 150 ms: one hitstop request never freezes the simulation clock longer than this (the combat
 *   juice asks for 80~100 ms; the cap keeps a bad request from stalling the game) (Claude proposal 2026-12-09)
 * - PR-W3-3B procedural SFX recipes (HostConfig.audio): restrained hard-SF tone, every sound synthesised from
 *   oscillators / filtered noise (no sample files). Levels, envelopes and rate limits are Claude proposals (2026-12-10).
 */

/** PR-W3-3B one synthesis layer of a cue: an oscillator or filtered white noise with an attack / decay envelope. */
export type AudioLayerConfig = AudioToneLayerConfig | AudioNoiseLayerConfig;

export interface AudioToneLayerConfig extends AudioLayerShape {
  readonly source: 'sine' | 'triangle' | 'square' | 'sawtooth';
  /** Oscillator frequency glide [onset, end] in Hz (exponential). */
  readonly freqHz: readonly [number, number];
}

/** White noise (shape it with `filter`). */
export interface AudioNoiseLayerConfig extends AudioLayerShape {
  readonly source: 'noise';
}

export interface AudioLayerShape {
  /** Optional biquad filter after the source; cutoff / centre glides [onset, end] in Hz (exponential). */
  readonly filter?: {
    readonly type: 'lowpass' | 'highpass' | 'bandpass';
    readonly freqHz: readonly [number, number];
    readonly q: number;
  };
  /** Seconds after the cue starts before this layer sounds. */
  readonly delayS: number;
  /** Linear rise to `gain` (s). */
  readonly attackS: number;
  /** Exponential fall to silence after the attack (s). */
  readonly decayS: number;
  /** Peak level of the layer (0..1, before the master gain). */
  readonly gain: number;
}

/** PR-W3-3B one sound: its layers and the shortest gap between two plays (rapid repeats are dropped). */
export interface AudioCueConfig {
  readonly minIntervalMs: number;
  readonly layers: readonly AudioLayerConfig[];
}

export interface HostConfig {
  /** Ticks per real second at 1x (= WorldConfig.ticksPerRealSecond1x). */
  readonly ticksPerSecond1x: number;
  /** Ticks per game hour (= WorldConfig.ticksPerGameHour). */
  readonly ticksPerGameHour: number;
  /** Game hours per game day (= WorldConfig.hoursPerGameDay, WLD-16 calendar + autosave period). */
  readonly hoursPerGameDay: number;
  /** Clock hour of tick 0 on day 1 (= WorldConfig.startHour, WLD-16). */
  readonly startHour: number;
  /** A real frame delta above this (ms) is clamped (tab switch / GC spike guard). */
  readonly maxFrameDeltaMs: number;
  /** Minimum interval (ms) between two periodic HUD snapshot publications. */
  readonly hudRefreshMs: number;
  /** FPS is measured over windows of at least this length (ms). */
  readonly fpsWindowMs: number;
  readonly saves: {
    readonly autoSlotCount: number;
    readonly manualSlotCount: number;
    /** Autosave whenever the WLD-16 calendar day number crosses a multiple of this many days. */
    readonly autosaveEveryGameDays: number;
  };
  /** Automatic speed downshift under load (src/host/speedGuard.ts). */
  readonly speedGuard: {
    /** Simulation time (ms, stepWorld calls of one animation frame) above which the frame is over budget. */
    readonly frameBudgetMs: number;
    /** Consecutive over-budget frames that trigger one downshift. */
    readonly overBudgetFrames: number;
  };
  /** PR-W3-3A combat hitstop (src/host/runtime.ts `hitStop`): render-only freeze, the frame time is dropped. */
  readonly hitStop: {
    /** Longest freeze (ms) one request can ask for; longer requests are clamped. */
    readonly maxMs: number;
  };
  /**
   * PR-W3-3A Android haptics (src/platform WebHapticAdapter, `navigator.vibrate` where it exists — iOS Safari has none):
   * one vibration pattern (ms on / off / on ...) per HapticPatternId. [T] Claude proposal.
   */
  readonly haptics: {
    readonly patternsMs: {
      readonly tap: readonly number[];
      readonly confirm: readonly number[];
      readonly reject: readonly number[];
      readonly impactLight: readonly number[];
      readonly impactHeavy: readonly number[];
      readonly success: readonly number[];
      readonly warning: readonly number[];
    };
  };
  /**
   * PR-W3-3B procedural SFX (src/platform WebAudioAdapter, ARCH-18): one recipe per AudioCueId. [T] Claude proposal.
   * `maxVoices` caps the cues sounding at once (a volley never stacks into a wall of noise).
   */
  readonly audio: {
    readonly masterGain: number;
    readonly maxVoices: number;
    readonly cues: {
      readonly tap: AudioCueConfig;
      readonly confirm: AudioCueConfig;
      readonly reject: AudioCueConfig;
      readonly alert: AudioCueConfig;
      readonly allyShot: AudioCueConfig;
      readonly enemyShot: AudioCueConfig;
      readonly impact: AudioCueConfig;
      readonly kill: AudioCueConfig;
      readonly breach: AudioCueConfig;
      readonly empWeak: AudioCueConfig;
      readonly empStrong: AudioCueConfig;
      readonly raidAlarm: AudioCueConfig;
      readonly victory: AudioCueConfig;
    };
  };
  readonly debug: {
    /** Shows the developer page (debug tools) in the management hub (UX-13: dev / preview builds only). */
    readonly devTools: boolean;
    /** Time-skip buttons, in game hours. */
    readonly skipHours: readonly number[];
    readonly resourceAmount: number;
    readonly damageAmount: number;
    readonly defaultSeed: number;
  };
}

export const HOST_CONFIG: HostConfig = {
  ticksPerSecond1x: WORLD_CONFIG.ticksPerRealSecond1x,
  ticksPerGameHour: WORLD_CONFIG.ticksPerGameHour,
  hoursPerGameDay: WORLD_CONFIG.hoursPerGameDay,
  startHour: WORLD_CONFIG.startHour,
  maxFrameDeltaMs: 250,
  hudRefreshMs: 200,
  fpsWindowMs: 500,
  saves: {
    autoSlotCount: 3,
    manualSlotCount: 2,
    autosaveEveryGameDays: 1,
  },
  speedGuard: {
    frameBudgetMs: 8,
    overBudgetFrames: 3,
  },
  hitStop: {
    maxMs: 150,
  },
  haptics: {
    patternsMs: {
      tap: [8],
      confirm: [15],
      reject: [30, 40, 30],
      impactLight: [12],
      impactHeavy: [40],
      success: [20, 60, 20],
      warning: [60, 80, 60],
    },
  },
  audio: {
    masterGain: 0.5,
    maxVoices: 10,
    cues: {
      tap: { minIntervalMs: 40, layers: [{ source: 'sine', freqHz: [1100, 900], delayS: 0, attackS: 0.002, decayS: 0.035, gain: 0.08 }] },
      confirm: {
        minIntervalMs: 80,
        layers: [{ source: 'sine', freqHz: [620, 880], delayS: 0, attackS: 0.004, decayS: 0.09, gain: 0.12 }],
      },
      reject: {
        minIntervalMs: 120,
        layers: [
          {
            source: 'square',
            freqHz: [220, 170],
            filter: { type: 'lowpass', freqHz: [900, 600], q: 0.7 },
            delayS: 0,
            attackS: 0.004,
            decayS: 0.14,
            gain: 0.1,
          },
        ],
      },
      alert: {
        minIntervalMs: 600,
        layers: [
          { source: 'sine', freqHz: [740, 740], delayS: 0, attackS: 0.008, decayS: 0.14, gain: 0.14 },
          { source: 'sine', freqHz: [740, 740], delayS: 0.2, attackS: 0.008, decayS: 0.14, gain: 0.14 },
        ],
      },
      // Solid low-mid punch + a short bright noise snap.
      allyShot: {
        minIntervalMs: 45,
        layers: [
          { source: 'triangle', freqHz: [190, 70], delayS: 0, attackS: 0.002, decayS: 0.1, gain: 0.55 },
          {
            source: 'noise',
            filter: { type: 'bandpass', freqHz: [2400, 900], q: 0.9 },
            delayS: 0,
            attackS: 0.001,
            decayS: 0.05,
            gain: 0.4,
          },
        ],
      },
      // Rougher, lower: a filtered saw growl + darker noise.
      enemyShot: {
        minIntervalMs: 45,
        layers: [
          {
            source: 'sawtooth',
            freqHz: [130, 55],
            filter: { type: 'lowpass', freqHz: [1200, 300], q: 1.2 },
            delayS: 0,
            attackS: 0.002,
            decayS: 0.13,
            gain: 0.4,
          },
          {
            source: 'noise',
            filter: { type: 'lowpass', freqHz: [1500, 500], q: 0.7 },
            delayS: 0,
            attackS: 0.001,
            decayS: 0.08,
            gain: 0.45,
          },
        ],
      },
      // Metal / cover impact: a short ringing tick over a high noise click.
      impact: {
        minIntervalMs: 35,
        layers: [
          {
            source: 'square',
            freqHz: [1500, 1100],
            filter: { type: 'bandpass', freqHz: [1800, 1400], q: 6 },
            delayS: 0,
            attackS: 0.001,
            decayS: 0.06,
            gain: 0.18,
          },
          {
            source: 'noise',
            filter: { type: 'highpass', freqHz: [3200, 2600], q: 0.7 },
            delayS: 0,
            attackS: 0.001,
            decayS: 0.03,
            gain: 0.25,
          },
        ],
      },
      // Enemy down (UX_V1 5-2 kill cue): a muffled low thump.
      kill: {
        minIntervalMs: 80,
        layers: [
          { source: 'sine', freqHz: [110, 45], delayS: 0, attackS: 0.004, decayS: 0.26, gain: 0.38 },
          {
            source: 'noise',
            filter: { type: 'lowpass', freqHz: [900, 200], q: 0.8 },
            delayS: 0,
            attackS: 0.002,
            decayS: 0.12,
            gain: 0.3,
          },
        ],
      },
      // Contact breach: low rumble + debris crack.
      breach: {
        minIntervalMs: 150,
        layers: [
          { source: 'sine', freqHz: [72, 30], delayS: 0, attackS: 0.006, decayS: 0.9, gain: 0.75 },
          {
            source: 'noise',
            filter: { type: 'lowpass', freqHz: [700, 120], q: 0.8 },
            delayS: 0,
            attackS: 0.004,
            decayS: 1.0,
            gain: 0.6,
          },
          {
            source: 'noise',
            filter: { type: 'highpass', freqHz: [2600, 1800], q: 0.7 },
            delayS: 0.04,
            attackS: 0.002,
            decayS: 0.18,
            gain: 0.32,
          },
        ],
      },
      // EMP: a low rising charge, then a clean discharge — a hiss (쉭) over a falling hum (웅).
      empWeak: {
        minIntervalMs: 200,
        layers: [
          { source: 'sine', freqHz: [90, 260], delayS: 0, attackS: 0.22, decayS: 0.04, gain: 0.22 },
          {
            source: 'noise',
            filter: { type: 'bandpass', freqHz: [3600, 700], q: 1.4 },
            delayS: 0.24,
            attackS: 0.006,
            decayS: 0.26,
            gain: 0.3,
          },
          { source: 'sine', freqHz: [170, 70], delayS: 0.24, attackS: 0.01, decayS: 0.45, gain: 0.4 },
        ],
      },
      empStrong: {
        minIntervalMs: 200,
        layers: [
          {
            source: 'sawtooth',
            freqHz: [55, 190],
            filter: { type: 'lowpass', freqHz: [300, 900], q: 1.5 },
            delayS: 0,
            attackS: 0.42,
            decayS: 0.05,
            gain: 0.26,
          },
          {
            source: 'noise',
            filter: { type: 'bandpass', freqHz: [4800, 420], q: 1.2 },
            delayS: 0.45,
            attackS: 0.008,
            decayS: 0.42,
            gain: 0.42,
          },
          { source: 'sine', freqHz: [130, 42], delayS: 0.45, attackS: 0.012, decayS: 0.85, gain: 0.6 },
        ],
      },
      // Raid alarm: two restrained radar beeps, the second lower.
      raidAlarm: {
        minIntervalMs: 1000,
        layers: [
          { source: 'sine', freqHz: [880, 880], delayS: 0, attackS: 0.012, decayS: 0.18, gain: 0.22 },
          { source: 'sine', freqHz: [660, 660], delayS: 0.3, attackS: 0.012, decayS: 0.24, gain: 0.22 },
        ],
      },
      // Victory / repelled: a short, stable open chord (D - A - D, a soft F# on top).
      victory: {
        minIntervalMs: 1000,
        layers: [
          { source: 'triangle', freqHz: [146.83, 146.83], delayS: 0, attackS: 0.05, decayS: 1.2, gain: 0.2 },
          { source: 'triangle', freqHz: [220, 220], delayS: 0, attackS: 0.05, decayS: 1.2, gain: 0.16 },
          { source: 'sine', freqHz: [293.66, 293.66], delayS: 0.08, attackS: 0.05, decayS: 1.1, gain: 0.14 },
          { source: 'sine', freqHz: [369.99, 369.99], delayS: 0.16, attackS: 0.06, decayS: 1.0, gain: 0.09 },
        ],
      },
    },
  },
  debug: {
    devTools: true,
    skipHours: [1, 6, 24],
    resourceAmount: 50,
    damageAmount: 10,
    defaultSeed: 1,
  },
};
