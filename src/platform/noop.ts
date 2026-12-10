import type { AudioCueId, AudioPort, HapticPatternId, HapticPort } from './ports';

/** Silent AudioPort (no audio output available; tests). Remembers the mute flag so the UI toggle stays coherent. */
export class NoopAudioAdapter implements AudioPort {
  private muted = false;

  play(_cue: AudioCueId): void {}

  setMuted(muted: boolean): void {
    this.muted = muted;
  }

  isMuted(): boolean {
    return this.muted;
  }

  unlock(): void {}
}

/** No-vibration HapticPort (web build without navigator.vibrate). */
export class NoopHapticAdapter implements HapticPort {
  pulse(_pattern: HapticPatternId): void {}
}
