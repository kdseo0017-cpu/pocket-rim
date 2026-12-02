import { describe, expect, it } from 'vitest';
import { WORLD_CONFIG } from '../data/worldConfig';
import { hubCloseCommands, hubOpenCommands } from './hub';

const [S1, S3, , S12] = WORLD_CONFIG.speedOptions as readonly [number, number, number, number];

describe('UX-13/UX-14 management hub: auto pause on open, previous time state on close', () => {
  it('H1 opening pauses a running world; an already paused world gets no command', () => {
    expect(hubOpenCommands({ paused: false, speed: S3 })).toEqual([{ type: 'togglePause' }]);
    expect(hubOpenCommands({ paused: true, speed: S3 })).toEqual([]);
  });

  it('H2 closing restores the speed, then the pause state, from before the hub opened', () => {
    // Opened while running at 3x -> paused inside -> close resumes.
    expect(hubCloseCommands({ paused: true, speed: S3 }, { paused: false, speed: S3 })).toEqual([{ type: 'togglePause' }]);
    // Opened while paused -> stays paused.
    expect(hubCloseCommands({ paused: true, speed: S3 }, { paused: true, speed: S3 })).toEqual([]);
    // A save loaded inside the hub changed the speed: speed first, then the pause state.
    expect(hubCloseCommands({ paused: true, speed: S12 }, { paused: false, speed: S1 })).toEqual([
      { type: 'setSpeed', speed: S1 },
      { type: 'togglePause' },
    ]);
    // Loaded world is running although the pre-hub state was paused.
    expect(hubCloseCommands({ paused: false, speed: S1 }, { paused: true, speed: S1 })).toEqual([{ type: 'togglePause' }]);
  });

  it('never mutates its inputs', () => {
    const a = { paused: true, speed: S12 };
    const b = { paused: false, speed: S1 };
    const fa = JSON.stringify(a);
    const fb = JSON.stringify(b);
    hubOpenCommands(b);
    hubCloseCommands(a, b);
    expect(JSON.stringify(a)).toBe(fa);
    expect(JSON.stringify(b)).toBe(fb);
  });
});
