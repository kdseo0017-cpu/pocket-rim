/**
 * PR-W3-3B combat SFX mapping (ARCH-12): the runtime's SimEvents decide which procedural cues play; one batch asks for
 * each cue at most once (the adapter's rate limit then drops volley repeats across frames).
 */
import { describe, expect, it } from 'vitest';
import type { SimEvent } from '../sim/world/types';
import { audioCuesForEvents } from './audioCues';

let seq = 0;
const ev = (draft: object): SimEvent => ({ id: ++seq, tick: 0, causeKey: 'combat', ...draft }) as SimEvent;
const WORLD = { colonistIds: ['c1', 'c2'] };
const shot = (shooterId: string, hit: boolean): SimEvent =>
  ev({
    kind: 'shotResolved',
    payload: { shooterId, targetId: 'x', weapon: 'carbine', p: 0.5, hit, part: null, damage: hit ? 3 : 0, prdStreak: null },
  });

describe('PR-W3-3B audioCuesForEvents', () => {
  it('raid warning -> alarm; raid end (any outcome) -> victory', () => {
    const warning = ev({ kind: 'raidWarning', payload: { raidId: 1, source: 'detector', arrivalTick: 400, enemyCount: 6 } });
    expect(audioCuesForEvents([warning], WORLD)).toEqual(['raidAlarm']);
    for (const outcome of ['repelled', 'retreated', 'moppedUp']) {
      expect(audioCuesForEvents([ev({ kind: 'raidEnded', payload: { raidId: 1, outcome } })], WORLD)).toEqual(['victory']);
    }
  });

  it('a colonist shot is an ally shot, any other shooter an enemy shot; a hit adds the impact', () => {
    expect(audioCuesForEvents([shot('c1', false)], WORLD)).toEqual(['allyShot']);
    expect(audioCuesForEvents([shot('raid1-e3', false)], WORLD)).toEqual(['enemyShot']);
    expect(audioCuesForEvents([shot('c2', true)], WORLD)).toEqual(['allyShot', 'impact']);
    expect(audioCuesForEvents([shot('raid1-e3', true)], WORLD)).toEqual(['enemyShot', 'impact']);
  });

  it('a volley in one batch is one cue each, in first-occurrence order', () => {
    const events = [shot('c1', false), shot('c1', true), shot('c2', true), shot('e1', false), shot('c1', false)];
    expect(audioCuesForEvents(events, WORLD)).toEqual(['allyShot', 'impact', 'enemyShot']);
  });

  it('kill, breach (PR-R: structureDestroyed) and the two pulse strengths', () => {
    const pulse = (supportKind: string): SimEvent =>
      ev({ kind: 'baseSupportUsed', payload: { supportKind, spent: 25, remainingAvailable: 0, centerTile: 0, affectedIds: [] } });
    expect(
      audioCuesForEvents(
        [
          ev({ kind: 'enemyKilled', payload: { raidId: 1, enemyId: 'e1', kind: 'raiderShooter', x: 1, y: 1 } }),
          ev({ kind: 'structureDestroyed', payload: { enemyId: 'e2', kind: 'wall', tiles: [3] } }),
          pulse('weakPulse'),
          pulse('strongPulse'),
        ],
        WORLD,
      ),
    ).toEqual(['kill', 'breach', 'empWeak', 'empStrong']);
  });

  it('non-combat events and an empty batch play nothing', () => {
    expect(audioCuesForEvents([], WORLD)).toEqual([]);
    expect(audioCuesForEvents([ev({ kind: 'researchCompleted', causeKey: 'labor', payload: { nodeId: 'x' } })], WORLD)).toEqual([]);
  });
});
