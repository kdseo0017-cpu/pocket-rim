/**
 * PR-W3-3A Android haptics (ARCH-18): WebHapticAdapter calls navigator.vibrate with the HostConfig pattern of the cue,
 * and does nothing (never throws) where vibrate is missing or fails.
 */
import { describe, expect, it } from 'vitest';
import { HOST_CONFIG } from '../data/hostConfig';
import { HAPTIC_PATTERN_IDS } from './ports';
import { WebHapticAdapter } from './webHaptic';

describe('PR-W3-3A WebHapticAdapter', () => {
  it('every cue has a non-empty pattern of positive durations', () => {
    expect(Object.keys(HOST_CONFIG.haptics.patternsMs).sort()).toEqual([...HAPTIC_PATTERN_IDS].sort());
    for (const id of HAPTIC_PATTERN_IDS) {
      const pattern = HOST_CONFIG.haptics.patternsMs[id];
      expect(pattern.length, id).toBeGreaterThan(0);
      expect(pattern.every((ms) => ms > 0), id).toBe(true);
    }
  });

  it('vibrates with the pattern of the cue (a copy — the config is never handed out)', () => {
    const calls: unknown[] = [];
    const navigator = {
      vibrate(this: unknown, pattern: number | number[]): boolean {
        expect(this).toBe(navigator);
        calls.push(pattern);
        return true;
      },
    };
    const adapter = new WebHapticAdapter(HOST_CONFIG.haptics.patternsMs, { navigator });
    adapter.pulse('impactHeavy');
    adapter.pulse('warning');
    expect(calls).toEqual([[...HOST_CONFIG.haptics.patternsMs.impactHeavy], [...HOST_CONFIG.haptics.patternsMs.warning]]);
    expect(calls[0]).not.toBe(HOST_CONFIG.haptics.patternsMs.impactHeavy);
  });

  it('no vibrate (iOS Safari / desktop) or a throwing vibrate: nothing happens, no error', () => {
    expect(() => new WebHapticAdapter(HOST_CONFIG.haptics.patternsMs, {}).pulse('success')).not.toThrow();
    expect(() => new WebHapticAdapter(HOST_CONFIG.haptics.patternsMs, { navigator: {} }).pulse('success')).not.toThrow();
    const throwing = {
      navigator: {
        vibrate: (): boolean => {
          throw new Error('blocked');
        },
      },
    };
    expect(() => new WebHapticAdapter(HOST_CONFIG.haptics.patternsMs, throwing).pulse('impactLight')).not.toThrow();
  });

  it('before the first user gesture (userActivation.hasBeenActive false) no vibrate call is made; after it, the cue plays', () => {
    const calls: unknown[] = [];
    const userActivation = { hasBeenActive: false };
    const navigator = {
      userActivation,
      vibrate: (pattern: number | number[]): boolean => {
        calls.push(pattern);
        return true;
      },
    };
    const adapter = new WebHapticAdapter(HOST_CONFIG.haptics.patternsMs, { navigator });
    adapter.pulse('warning');
    expect(calls).toEqual([]);
    userActivation.hasBeenActive = true;
    adapter.pulse('warning');
    expect(calls).toEqual([[...HOST_CONFIG.haptics.patternsMs.warning]]);
  });
});
