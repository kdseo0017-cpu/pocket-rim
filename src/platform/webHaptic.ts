import type { HapticPatternId, HapticPort } from './ports';

/** The part of the browser environment the haptic adapter reads (injected for tests). */
export interface VibrateEnv {
  readonly navigator?: {
    readonly vibrate?: (pattern: number | number[]) => boolean;
    /** User Activation v2: Chrome refuses (and logs a console error for) vibrate before the first user gesture. */
    readonly userActivation?: { readonly hasBeenActive: boolean };
  };
}

/**
 * PR-W3-3A Android haptics (ARCH-18): `navigator.vibrate(pattern)` when the browser has it (Android Chrome), otherwise
 * nothing (iOS Safari, desktop). Patterns come from HostConfig.haptics; a throwing / refusing vibrate is ignored, and
 * no call is made before the page's first user gesture (Chrome would refuse it with a console intervention error —
 * e.g. the raid warning cue of the `?preset=raid` entry fires before any tap).
 */
export class WebHapticAdapter implements HapticPort {
  constructor(
    private readonly patterns: Readonly<Record<HapticPatternId, readonly number[]>>,
    private readonly env: VibrateEnv = globalThis,
  ) {}

  pulse(pattern: HapticPatternId): void {
    const vibrate = this.env.navigator?.vibrate;
    if (typeof vibrate !== 'function') return;
    if (this.env.navigator?.userActivation?.hasBeenActive === false) return;
    try {
      vibrate.call(this.env.navigator, [...this.patterns[pattern]]);
    } catch {
      // Vibration is a best-effort cue (blocked before the first user gesture, unsupported hardware).
    }
  }
}
