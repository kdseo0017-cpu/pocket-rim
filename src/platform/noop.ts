import type { AudioCueId, AudioPort, HapticPatternId, HapticPort } from './ports';

/** Silent AudioPort (web build until real audio exists). */
export class NoopAudioAdapter implements AudioPort {
  play(_cue: AudioCueId): void {}

  setMuted(_muted: boolean): void {}
}

/** No-vibration HapticPort (web build without navigator.vibrate). */
export class NoopHapticAdapter implements HapticPort {
  pulse(_pattern: HapticPatternId): void {}
}
