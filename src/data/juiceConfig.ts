/**
 * PR-W3-3A combat juice (render / host only — never a simulation input, ARCH-04 / ARCH-16). Self-contained types
 * (ARCH-01: src/data imports no render / ui code).
 *
 * [F] director PR-W3-3A order (2026-12-09): muzzle flash 0.08 s, white hit flash 2 frames, camera shake by trauma²
 *     decay (gunfire 1~2 px, breach / pulse 5~7 px), micro hitstop 0.08~0.1 s on a commander kill, a strong pulse and a
 *     contact breach.
 * [T] Claude proposal (director confirmation pending): every other duration, the per-event trauma, the decay rate,
 *     the shake frequency, the effect cap and the bleed render scale.
 *
 * Trauma model: each event raises trauma to at least its own value (never adds — continuous gunfire cannot stack up);
 * trauma falls linearly at `decayPerSecond`; the shake offset = maxOffsetPx × trauma² × a deterministic wave of the
 * frame clock. So gunfire 0.45 -> 0.2 × 7 ≈ 1.4 px, a breach 0.9 -> ≈ 5.7 px, a strong pulse 1.0 -> 7 px.
 */
export interface JuiceConfig {
  readonly durationsMs: {
    /** [T 140] tracer travel + fade. */
    readonly tracer: number;
    /** [F 80] muzzle flash. */
    readonly muzzleFlash: number;
    /** [T 220] impact sparks / miss dust. */
    readonly impact: number;
    /** [F 33] white hit flash (2 frames at 60 fps). */
    readonly hitFlash: number;
    /** [T 520] EMP shockwave ring. */
    readonly empRing: number;
    /** [T 600] breach burst. */
    readonly breachBurst: number;
    /** [T 360] kill pop; the commander pop is twice as long. */
    readonly killBurst: number;
    /** 개편 R8 WRP-21 [T 600] base-wide blackout dim when the combat power lever is pulled. */
    readonly blackout: number;
  };
  /** 개편 R8 WRP-21 [T 0.55] peak darkness (0..1) of the blackout dim. */
  readonly blackoutAlpha: number;
  readonly shake: {
    /** [F 7] offset at trauma 1 (px). */
    readonly maxOffsetPx: number;
    /** [T 1.8] trauma lost per real second. */
    readonly decayPerSecond: number;
    /** [T 23] shake wave frequency (Hz). */
    readonly frequencyHz: number;
    /** [T] trauma each event raises the camera to (see the file comment for the px results). */
    readonly trauma: {
      readonly gunfire: number;
      readonly breach: number;
      readonly weakPulse: number;
      readonly strongPulse: number;
      readonly commanderKill: number;
    };
  };
  /** [F 80~100] hitstop per event (ms). Events not listed here never freeze the clock. */
  readonly hitStopMs: {
    readonly commanderKill: number;
    readonly strongPulse: number;
    readonly breach: number;
  };
  /** [T 160] live effects kept at most (the oldest are dropped first). */
  readonly maxEffects: number;
  /** [T 0.6] tiles a miss lands beside its target (deterministic direction from the event id). */
  readonly missOffsetTiles: number;
  /**
   * [T 150] bleed rate (blood / game hour — `getBleedRatePerHour`, HLT max blood loss 1500) drawn at full blood-dot
   * intensity. PR-W3-3B fix: the PR-W3-3A value 2 read the rate as HP / h, so any bleed saturated at intensity 1.
   */
  readonly bleedRefRatePerHour: number;
  /** [T 40] a smoke cloud fades out over its last this many ticks (render only; CMB-53 keeps the area to expiry). */
  readonly smokeFadeTicks: number;
}

export const JUICE_CONFIG: JuiceConfig = {
  durationsMs: {
    tracer: 140,
    muzzleFlash: 80,
    impact: 220,
    hitFlash: 33,
    empRing: 520,
    breachBurst: 600,
    killBurst: 360,
    blackout: 600,
  },
  blackoutAlpha: 0.55,
  shake: {
    maxOffsetPx: 7,
    decayPerSecond: 1.8,
    frequencyHz: 23,
    trauma: {
      gunfire: 0.45,
      breach: 0.9,
      weakPulse: 0.85,
      strongPulse: 1,
      commanderKill: 0.8,
    },
  },
  hitStopMs: {
    commanderKill: 100,
    strongPulse: 90,
    breach: 80,
  },
  maxEffects: 160,
  missOffsetTiles: 0.6,
  bleedRefRatePerHour: 150,
  smokeFadeTicks: 40,
};
