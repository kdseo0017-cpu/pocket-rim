/**
 * 개편 R6 world integration — spells, [엄폐], [지혈], emergency force field, 2-step shelter refresh and save
 * validation (1B RED tests).
 */
import { describe, expect, it } from 'vitest';
import { RAID_PRESET_CONFIG } from '../../data/raidPresetConfig';
import { createHealthState, scaleHealthConfig } from '../health';
import type { HealthState } from '../health/types';
import { shouldAutoDeploySmoke } from '../combat';
import { classifyFortEdge, damageStructureAt, getStructureHealthAt, toIndex } from '../map';
import { computeCitadelStatus } from '../orders';
import type { TileIndex, TilePos } from '../map/types';
import { readPowerSlots } from '../power';
import {
  buildOrdersGrid,
  createRaidPresetWorld,
  createWorld,
  deserializeSave,
  getFortDerived,
  serializeWorld,
} from './index';
import { isColonistHidden } from './combatGating';
import { refreshCombatNav, runEnemyPhase } from './combatStep';
import type {
  ColonistId,
  SimCommand,
  SimEvent,
  WorldEnemy,
  WorldState,
} from './types';
import {
  at,
  cfg,
  eventsOf,
  idxOf,
  must,
  step,
  W0,
  withBuildings,
  withBuilt,
  withSkill,
  withSlots,
  withoutRaids,
  withoutWork,
} from './testHelpers';

const C1 = must(W0.colonistIds[0]);
const C2 = must(W0.colonistIds[1]);

function withPosition(w: WorldState, id: ColonistId, p: TilePos): WorldState {
  return { ...w, positionById: { ...w.positionById, [id]: { x: p.x + 0.5, y: p.y + 0.5 } } };
}

function enemy(id: string, kind: WorldEnemy['kind'], tile: TileIndex, patch: Partial<WorldEnemy> = {}): WorldEnemy {
  const scale = cfg.combat.enemies[kind].healthScale;
  const health: HealthState = createHealthState(scale === 1 ? cfg.health : scaleHealthConfig(cfg.health, scale));
  return {
    id,
    kind,
    raidId: 1,
    tile,
    health,
    aiState: 'skirmish',
    pressure: { noTargetTicks: 0 },
    advancePath: [],
    moveProgress: 0,
    nextShotTick: 0,
    disruptedUntilTick: 0,
    ...patch,
  };
}

function withRaid(w: WorldState, enemies: readonly WorldEnemy[]): WorldState {
  const initialPower = enemies.reduce((s, e) => s + cfg.combat.enemies[e.kind].baseEhp, 0);
  return {
    ...w,
    storyteller: { ...w.storyteller, raidsLaunched: 1, nextRaidTick: null, plannedRaid: null },
    combat: {
      ...w.combat,
      raid: {
        raidId: 1,
        startedAtTick: w.tick,
        morale: { raidId: 1, initialPower, commanderKillIds: [], retreatTriggered: false },
        mopUpTriggered: false,
      },
      enemies,
      nextEnemySeq: enemies.length + 1,
    },
  };
}

/** A powered rampart line west of the hatch: hatch ← wire −1..−4 ← rampart −5..−7 ← gate −8; battery at (1,0). */
function fortBase(): WorldState {
  let w = withBuilt(withoutRaids({ ...W0, tick: 10 }), 'wire', [at(-1, 0), at(-2, 0), at(-3, 0), at(-4, 0)], false);
  w = withBuilt(w, 'rampartWood', [at(-5, 0), at(-6, 0), at(-7, 0)], false);
  w = withBuilt(w, 'gateWood', [at(-8, 0)], false);
  const facingByTile: Record<string, number> = { ...w.map.facingByTile };
  for (const p of [at(-5, 0), at(-6, 0), at(-7, 0)]) facingByTile[String(idxOf(p))] = 0;
  facingByTile[String(idxOf(at(-8, 0)))] = 2; // east bit for the gate
  w = { ...w, map: { ...w.map, facingByTile } };
  const built = withBuildings(w, [{ kind: 'battery', pos: at(1, 0) }]);
  return withSlots(built.world, built.ids[0]!, { stored: 1200 });
}

const rejected = (events: readonly SimEvent[], command: SimCommand['type']) =>
  eventsOf(events, 'commandRejected')
    .filter((e) => e.payload.command === command)
    .map((e) => e.payload.reason);

const aim = (shape: 'circleAttack' | 'rampartSegment', patch: Partial<{ tile: number | null; segment: readonly number[] | null }> = {}) => ({
  shape,
  tile: null,
  targetId: null,
  dir: null,
  segment: null,
  ...patch,
});

describe('WLD-220 / CMB-94 createWorld R6 combat defaults', () => {
  it('spell cooldowns / force fields / cover / self-tend start empty or false; spawn and remove keep per-colonist maps', () => {
    const w = createWorld(1, cfg);
    expect(w.combat.spellReadyAtTick).toEqual({ empPulse: 0, rampartPulse: 0, emergencyReinforce: 0 });
    expect(w.combat.reinforceFields).toEqual([]);
    expect(w.combat.coveredById).toEqual(Object.fromEntries(w.colonistIds.map((id) => [id, false])));
    expect(w.combat.selfTendById).toEqual({});
  });
});

describe('WLD-223 / CMB-90~92 setColonistCover', () => {
  it('rejects unknown / incapacitated / non-rampart colonists; toggles cover on a rampart', () => {
    let w = fortBase();
    w = withoutWork(w, w.colonistIds);
    w = withPosition(w, C1, at(-6, 0)); // rampart tile
    w = withPosition(w, C2, at(3, 0)); // ground
    const bad = step(w, [
      { type: 'setColonistCover', colonistId: 'ghost', covered: true },
      { type: 'setColonistCover', colonistId: C2, covered: true },
    ]);
    expect(rejected(bad.events, 'setColonistCover')).toEqual(['unknownColonist', 'notOnRampart']);
    const on = step(w, [{ type: 'setColonistCover', colonistId: C1, covered: true }]);
    expect(rejected(on.events, 'setColonistCover')).toEqual([]);
    expect(on.world.combat.coveredById[C1]).toBe(true);
    const off = step(on.world, [{ type: 'setColonistCover', colonistId: C1, covered: false }]);
    expect(off.world.combat.coveredById[C1]).toBe(false);
  });

  it('a covered colonist is not an enemy target and does not shoot; turning cover off resumes both', () => {
    let w = fortBase();
    w = withoutWork(w, w.colonistIds);
    w = withPosition(w, C1, at(-6, 0));
    for (const id of w.colonistIds) if (id !== C1) w = withPosition(w, id, at(50, 40));
    w = withSkill(w, C1, 'medicine', { level: 0 });
    const foe = enemy('e1', 'raiderShooter', idxOf(at(-6, -1)), { nextShotTick: 0 });
    w = withRaid(w, [foe]);
    w = { ...w, battleFormation: { ...w.battleFormation, drafted: [C1] } };
    w = {
      ...w,
      combat: {
        ...w.combat,
        coveredById: { ...w.combat.coveredById, [C1]: true },
        colonistById: { ...w.combat.colonistById, [C1]: { ...must(w.combat.colonistById[C1]), nextShotTick: 0 } },
      },
    };
    const covered = step(w);
    expect(eventsOf(covered.events, 'shotResolved')).toEqual([]);
    const open = step({ ...w, combat: { ...w.combat, coveredById: { ...w.combat.coveredById, [C1]: false } } });
    expect(eventsOf(open.events, 'shotResolved').some((e) => e.payload.shooterId === C1 || e.payload.targetId === C1)).toBe(true);
  });
});

describe('WLD-224~225 / CMB-93~95 startSelfTend', () => {
  it('rejects a colonist who is not bleeding; completes in 45 ticks at Lv0 and 20 at Lv12, stops bleed and trains medicine', () => {
    let w = fortBase();
    w = withoutWork(w, w.colonistIds);
    w = withPosition(w, C1, at(-6, 0));
    w = withPosition(w, C2, at(50, 40));
    expect(rejected(step(w, [{ type: 'startSelfTend', colonistId: C1 }]).events, 'startSelfTend')).toEqual(['notBleeding']);
    const bleeding: WorldState = {
      ...w,
      healthById: { ...w.healthById, [C1]: { ...must(w.healthById[C1]), hp: 80, bleedRatePerHour: 10 } },
    };
    const started = step(bleeding, [{ type: 'startSelfTend', colonistId: C1 }]);
    expect(rejected(started.events, 'startSelfTend')).toEqual([]);
    expect(started.world.combat.selfTendById[C1]).toMatchObject({
      startedAtTick: bleeding.tick,
      completeAtTick: bleeding.tick + cfg.combat.selfTend.maxTicks,
      postureCovered: false,
    });
    let cur = started.world;
    for (let i = 0; i < cfg.combat.selfTend.maxTicks; i++) cur = step(cur).world;
    expect(must(cur.healthById[C1]).bleedRatePerHour).toBe(0);
    expect(cur.combat.selfTendById[C1]).toBeUndefined();
    expect(must(cur.skillXpById[C1]).medicine).toBeGreaterThan(0);
    const fast = withSkill(bleeding, C1, 'medicine', { level: 12 });
    const startedFast = step(fast, [{ type: 'startSelfTend', colonistId: C1 }]);
    expect(must(startedFast.world.combat.selfTendById[C1]).completeAtTick - bleeding.tick).toBe(cfg.combat.selfTend.minTicks);
  });

  it('posture restore: covered stays covered; on a rampart without cover it is hidden while tending and resumes shooting after', () => {
    let w = fortBase();
    w = withoutWork(w, w.colonistIds);
    w = withPosition(w, C1, at(-6, 0));
    w = withPosition(w, C2, at(50, 40));
    w = { ...w, battleFormation: { ...w.battleFormation, drafted: [C1] } };
    w = {
      ...w,
      healthById: { ...w.healthById, [C1]: { ...must(w.healthById[C1]), hp: 80, bleedRatePerHour: 10 } },
      combat: { ...w.combat, coveredById: { ...w.combat.coveredById, [C1]: true } },
    };
    const started = step(w, [{ type: 'startSelfTend', colonistId: C1 }]);
    expect(started.world.combat.selfTendById[C1]?.postureCovered).toBe(true);
    expect(started.world.combat.coveredById[C1]).toBe(true);
    let cur = started.world;
    for (let i = 0; i < cfg.combat.selfTend.maxTicks + 1; i++) cur = step(cur).world;
    expect(cur.combat.selfTendById[C1]).toBeUndefined();
    expect(cur.combat.coveredById[C1]).toBe(true);
  });
});

describe('WLD-222 / CMB-80~86 activateSpell in the world', () => {
  it('empPulse discharges the battery, damages/stuns the enemy and sets the cooldown; a second cast is coolingDown', () => {
    let w = fortBase();
    w = withoutWork(w, w.colonistIds);
    const foe = enemy('e1', 'raiderShooter', idxOf(at(-4, 1)), { nextShotTick: 1_000_000 });
    w = withRaid(w, [foe]);
    const batteryId = Number(Object.keys(w.map.buildingsById).find((id) => w.map.buildingsById[Number(id)]?.kind === 'battery'));
    const before = readPowerSlots(must(w.map.buildingsById[batteryId]), cfg.power).stored;
    const cmd: SimCommand = { type: 'activateSpell', kind: 'empPulse', aim: aim('circleAttack', { tile: idxOf(at(-4, 0)) }) };
    const r = step(w, [cmd]);
    expect(rejected(r.events, 'activateSpell')).toEqual([]);
    expect(readPowerSlots(must(r.world.map.buildingsById[batteryId]), cfg.power).stored).toBeCloseTo(before - cfg.combat.spells.empPulse.cost, 6);
    expect(r.world.combat.spellReadyAtTick.empPulse).toBe(w.tick + cfg.combat.spells.empPulse.cooldownTicks);
    const after = must(r.world.combat.enemies[0]);
    expect(after.health.hp).toBeCloseTo(cfg.health.maxHp * cfg.combat.enemies.raiderShooter.healthScale - cfg.combat.spells.empPulse.damage, 6);
    expect(after.stunnedUntilTick).toBe(w.tick + cfg.combat.spells.empPulse.stunTicks);
    expect(after.slowedUntilTick).toBe(w.tick + cfg.combat.spells.empPulse.stunTicks + cfg.combat.spells.empPulse.slowTicks);
    expect(eventsOf(r.events, 'baseSupportUsed')[0]?.payload).toMatchObject({ supportKind: 'empPulse' });
    const again = step(r.world, [cmd]);
    expect(rejected(again.events, 'activateSpell')).toEqual(['coolingDown']);
  });

  it('emergencyReinforce adds a field that reduces enemy structure damage, and expired fields are removed in stage 5', () => {
    // Four rampart tiles box the hatch; a raider north of the north tile must break it to reach the hatch.
    let w = withBuilt(withoutRaids({ ...W0, tick: 10 }), 'rampartWood', [at(-1, 0), at(1, 0), at(0, -1), at(0, 1)], false);
    w = withoutWork(w, w.colonistIds);
    w = withPosition(w, C1, at(50, 40));
    w = withPosition(w, C2, at(52, 40));
    const target = idxOf(at(0, -1));
    const maxHp = must(cfg.build.structures.rampartWood.maxHp);
    const foe = enemy('e1', 'raiderShooter', idxOf(at(0, -2)), { aiState: 'approach', nextShotTick: 0 });
    const noField = step(withRaid(w, [foe]));
    const hpWithout = must(getStructureHealthAt(noField.world.map, target, cfg.build)).hp;
    const perCycle = cfg.combat.weapons.carbine.shotsPerCycle * cfg.combat.weapons.carbine.structureDamage;
    expect(hpWithout).toBeCloseTo(maxHp - perCycle, 6);

    const withField: WorldState = {
      ...w,
      combat: {
        ...w.combat,
        reinforceFields: [{ tiles: [target], expiresAtTick: w.tick + 70, structureDamageMultiplier: cfg.combat.spells.emergencyReinforce.structureDamageMultiplier }],
      },
    };
    const reduced = step(withRaid(withField, [foe]));
    const hpReduced = must(getStructureHealthAt(reduced.world.map, target, cfg.build)).hp;
    expect(hpReduced).toBeCloseTo(maxHp - perCycle * cfg.combat.spells.emergencyReinforce.structureDamageMultiplier, 6);

    // expiry: a field ending this tick disappears in stage 5
    const expiring: WorldState = {
      ...w,
      combat: { ...w.combat, reinforceFields: [{ tiles: [target], expiresAtTick: w.tick, structureDamageMultiplier: 0.35 }] },
    };
    expect(step(expiring).world.combat.reinforceFields).toEqual([]);
  });
});

describe('WLD-221 / ORD-80~81 2-step shelter refresh on dirty safeZone', () => {
  it('the raid preset citadel seals the whole interior; a breach on the next step falls back to the indoor zone', () => {
    const P = createRaidPresetWorld(cfg, RAID_PRESET_CONFIG);
    const on = step(P, [{ type: 'setShelterActive', active: true }]).world;
    const courtyard = idxOf(at(8, 0));
    expect(on.shelter.safeZone.some((p) => toIndex(on.map.width, p.x, p.y) === courtyard)).toBe(true);
    // break both tiles of the 2-thick east rampart band (a breach)
    let brokenMap = on.map;
    for (const p of [at(12, 0), at(13, 0)]) {
      const tile = on.map.structures.building.findIndex((k, i) => k === 'rampartWood' && i === idxOf(p));
      expect(tile).toBeGreaterThanOrEqual(0);
      brokenMap = damageStructureAt(brokenMap, tile, 99999, cfg.map, cfg.build).map;
    }
    const after = step({ ...on, map: brokenMap }).world;
    expect(after.shelter.safeZone.some((p) => toIndex(after.map.width, p.x, p.y) === courtyard)).toBe(false);
    expect(after.shelter.safeZone.some((p) => toIndex(after.map.width, p.x, p.y) === after.map.hatchIndex)).toBe(true);
  });
});

describe('WLD-228 R6 combat state save round trip and validation', () => {
  it('round-trips spellReadyAtTick / reinforceFields / coveredById / selfTendById and rejects malformed fields', () => {
    let w = fortBase();
    w = {
      ...w,
      combat: {
        ...w.combat,
        spellReadyAtTick: { empPulse: 100, rampartPulse: 200, emergencyReinforce: 300 },
        reinforceFields: [{ tiles: [idxOf(at(-6, 0))], expiresAtTick: 400, structureDamageMultiplier: 0.35 }],
        coveredById: { ...w.combat.coveredById, [C1]: true },
        selfTendById: { [C1]: { startedAtTick: 10, completeAtTick: 55, postureCovered: true } },
      },
    };
    const loaded = deserializeSave(JSON.parse(JSON.stringify(serializeWorld(w))), cfg);
    expect(loaded.combat).toEqual(w.combat);
    // WLD-230: the fortification cache is rebuilt on load (never saved) and matches a fresh computation
    expect('fortCache' in serializeWorld(w).world).toBe(false);
    expect(loaded.fortCache).toEqual(getFortDerived(w, cfg));
    expect(loaded.fortCache?.poweredTiles.length).toBeGreaterThan(0);
    const raw = JSON.parse(JSON.stringify(serializeWorld(w))) as { world: { combat: Record<string, unknown>; colonistIds: string[] } };
    const bad: readonly [string, Record<string, unknown>][] = [
      ['spellReadyAtTick missing key', { ...raw.world.combat, spellReadyAtTick: { empPulse: 0, rampartPulse: 0 } }],
      ['reinforceFields bad tile', { ...raw.world.combat, reinforceFields: [{ tiles: [999999], expiresAtTick: 1, structureDamageMultiplier: 0.35 }] }],
      ['coveredById missing colonist', { ...raw.world.combat, coveredById: {} }],
      ['selfTendById bad value', { ...raw.world.combat, selfTendById: { [C1]: { startedAtTick: 1.5, completeAtTick: 2, postureCovered: false } } }],
    ];
    for (const [label, combat] of bad) {
      const mutated = { ...raw, world: { ...raw.world, combat } };
      expect(() => deserializeSave(mutated, cfg), label).toThrow('invalidSave');
    }
  });
});

// ---------------------------------------------------------------------------
// 개편 R6 independent review B-8 — the invariants and integrations the 1B suite missed
// ---------------------------------------------------------------------------

function draftedOnRampart(base: WorldState): WorldState {
  let w = withoutWork(base, base.colonistIds);
  w = withPosition(w, C1, at(-6, 0));
  for (const id of w.colonistIds) if (id !== C1) w = withPosition(w, id, at(50, 40));
  w = withSkill(w, C1, 'medicine', { level: 0 });
  w = { ...w, battleFormation: { ...w.battleFormation, drafted: [C1] } };
  return {
    ...w,
    combat: {
      ...w.combat,
      colonistById: { ...w.combat.colonistById, [C1]: { ...must(w.combat.colonistById[C1]), nextShotTick: 0 } },
    },
  };
}

const shotsBy = (events: readonly SimEvent[], id: string) =>
  eventsOf(events, 'shotResolved').filter((e) => e.payload.shooterId === id).length;

describe('R6 invariant ① (review B-8-1): a breach never blocks climbing between the remaining ramparts and their inner ground', () => {
  it('after the east band is broken the citadel is open (hatch outside), yet inner ground ↔ rampart still climbs / descends', () => {
    const P = createRaidPresetWorld(cfg, RAID_PRESET_CONFIG);
    let map = P.map;
    for (const p of [at(12, 0), at(13, 0)]) map = damageStructureAt(map, idxOf(p), 99999, cfg.map, cfg.build).map;
    const status = computeCitadelStatus(buildOrdersGrid(map, cfg));
    expect(status.sealed).toBe(false);
    expect(status.outsideCitadelMask[map.hatchIndex]).toBe(1);
    // A remaining east-band tile (inner column x 12) next to the courtyard (x 11).
    const inner = idxOf(at(11, 5));
    const rampart = idxOf(at(12, 5));
    const outerRampart = idxOf(at(13, 5));
    const outside = idxOf(at(14, 5));
    expect(map.structures.building[rampart]).toBe('rampartWood');
    expect(classifyFortEdge(map, inner, rampart, cfg.build)).toBe('climb');
    expect(classifyFortEdge(map, rampart, inner, cfg.build)).toBe('descend');
    // the outer face stays closed (facingByTile is untouched by the breach)
    expect(classifyFortEdge(map, outside, outerRampart, cfg.build)).toBe('blocked');
  });
});

describe('R6 invariant ③ (review B-8-3): the force field shields structures only', () => {
  it('a colonist standing in a live emergencyReinforce field takes exactly the same hits as without it', () => {
    const base = draftedOnRampart(fortBase());
    const foe = enemy('e1', 'raiderShooter', idxOf(at(-6, -3)), { nextShotTick: 0 });
    const field = {
      tiles: [idxOf(at(-5, 0)), idxOf(at(-6, 0)), idxOf(at(-7, 0))],
      expiresAtTick: base.tick + 10_000,
      structureDamageMultiplier: cfg.combat.spells.emergencyReinforce.structureDamageMultiplier,
    };
    let plain = withRaid(base, [foe]);
    let shielded = withRaid({ ...base, combat: { ...base.combat, reinforceFields: [field] } }, [foe]);
    const hp0 = must(plain.healthById[C1]).hp;
    for (let i = 0; i < 120; i++) {
      plain = step(plain).world;
      shielded = step(shielded).world;
    }
    expect(must(plain.healthById[C1]).hp).toBeLessThan(hp0);
    expect(must(shielded.healthById[C1])).toEqual(must(plain.healthById[C1]));
  });
});

describe('R6 invariant ④ (review B-8-4): AST-06 personal smoke guard', () => {
  it('shouldAutoDeploySmoke is false whenever covered is true, and true for the same hit without cover', () => {
    const input = {
      hitThisTick: true,
      incapacitated: false,
      smokeCharges: 2,
      autoReflexEnabled: true,
      tile: 5,
      width: 20,
      smokeAreas: [],
      tick: 100,
    };
    expect(shouldAutoDeploySmoke({ ...input, covered: true })).toBe(false);
    expect(shouldAutoDeploySmoke({ ...input, covered: false })).toBe(true);
    expect(shouldAutoDeploySmoke(input)).toBe(true);
  });
});

describe('R6 tend × cover integration (review B-8-4)', () => {
  const bleedingC1 = (w: WorldState): WorldState => ({
    ...w,
    healthById: { ...w.healthById, [C1]: { ...must(w.healthById[C1]), hp: 90, bleedRatePerHour: 6 } },
  });

  it('tending on an UNcovered rampart: 100% hidden and silent while tending, shoots again once done (cover stays off)', () => {
    const foe = enemy('e1', 'raiderShooter', idxOf(at(-6, -4)), { nextShotTick: 1_000_000 });
    const w = withRaid(bleedingC1(draftedOnRampart(fortBase())), [foe]);
    let cur = step(w, [{ type: 'startSelfTend', colonistId: C1 }]).world;
    expect(cur.combat.selfTendById[C1]?.postureCovered).toBe(false);
    let shotsWhileTending = 0;
    while (cur.combat.selfTendById[C1] !== undefined) {
      expect(isColonistHidden(cur, C1, cfg)).toBe(true);
      const r = step(cur);
      // the completing step may already fire again (CMB-92 "완료 시 자동 사격 재개"); count only still-tending steps
      if (r.world.combat.selfTendById[C1] !== undefined) shotsWhileTending += shotsBy(r.events, C1);
      cur = r.world;
    }
    expect(shotsWhileTending).toBe(0);
    expect(cur.combat.coveredById[C1]).toBe(false);
    expect(isColonistHidden(cur, C1, cfg)).toBe(false);
    let shotsAfter = 0;
    for (let i = 0; i < 60; i++) {
      const r = step(cur);
      shotsAfter += shotsBy(r.events, C1);
      cur = r.world;
    }
    expect(shotsAfter).toBeGreaterThan(0);
  });

  it('choosing [엄폐] during the tend keeps the colonist covered after the tend completes', () => {
    const w = bleedingC1(draftedOnRampart(fortBase()));
    let cur = step(w, [{ type: 'startSelfTend', colonistId: C1 }]).world;
    cur = step(cur, [{ type: 'setColonistCover', colonistId: C1, covered: true }]).world;
    while (cur.combat.selfTendById[C1] !== undefined) cur = step(cur).world;
    expect(cur.combat.coveredById[C1]).toBe(true);
    expect(must(cur.healthById[C1]).bleedRatePerHour).toBe(0);
  });

  it('in the open field a hit during the tend does not cancel it', () => {
    let w = draftedOnRampart(fortBase());
    w = { ...w, healthById: { ...w.healthById, [C1]: { ...must(w.healthById[C1]), hp: 100, bleedRatePerHour: 1 } } };
    w = withPosition(w, C1, at(3, 3));
    // one shooter right next to the colonist: a hit lands inside the tend window without downing the colonist
    const foes = [enemy('e1', 'raiderShooter', idxOf(at(3, 2)), { nextShotTick: 0 })];
    let cur = step(withRaid(w, foes), [{ type: 'startSelfTend', colonistId: C1 }]).world;
    const completeAt = must(cur.combat.selfTendById[C1]).completeAtTick;
    let hitWhileTending = false;
    for (let i = 0; i < 200 && cur.combat.selfTendById[C1] !== undefined; i++) {
      const r = step(cur);
      if (eventsOf(r.events, 'shotResolved').some((e) => e.payload.targetId === C1 && e.payload.hit)) hitWhileTending = true;
      cur = r.world;
      // never cleared before the step that processes completeAtTick
      if (cur.tick <= completeAt) {
        expect(must(cur.healthById[C1]).hp, 'the colonist stays up in this window').toBeGreaterThan(0);
        expect(cur.combat.selfTendById[C1], `tick ${cur.tick} bleed ${must(cur.healthById[C1]).bleedRatePerHour}`).toBeDefined();
      }
    }
    expect(hitWhileTending).toBe(true);
    expect(cur.combat.selfTendById[C1]).toBeUndefined();
    expect(cur.tick).toBe(completeAt + 1);
  });

  it('a covered colonist who leaves the rampart drops [엄폐] in stage 3', () => {
    let w = draftedOnRampart(fortBase());
    w = step(w, [{ type: 'setColonistCover', colonistId: C1, covered: true }]).world;
    expect(w.combat.coveredById[C1]).toBe(true);
    const moved = step(withPosition(w, C1, at(-6, 2))).world;
    expect(moved.combat.coveredById[C1]).toBe(false);
  });
});

describe('R6 enemy stun / slow / knockback / death in the world (review B-4 / B-8-5)', () => {
  it('all colonists covered → the enemy counts no-target ticks and advances (no permanent skirmish deadlock)', () => {
    let w = draftedOnRampart(fortBase());
    w = { ...w, combat: { ...w.combat, coveredById: Object.fromEntries(w.colonistIds.map((id) => [id, true])) } };
    for (const id of w.colonistIds) if (id !== C1) w = withPosition(w, id, at(-5, 0));
    const foe = enemy('e1', 'raiderShooter', idxOf(at(-6, -4)), { nextShotTick: 1_000_000 });
    let cur = withRaid(w, [foe]);
    let advanced = false;
    for (let i = 0; i < cfg.combat.pressure.noTargetTicks + 5 && !advanced; i++) {
      cur = step(cur).world;
      const e = cur.combat.enemies[0];
      if (e !== undefined && e.aiState !== 'skirmish') advanced = true;
    }
    expect(advanced).toBe(true);
  });

  it('a stunned enemy neither moves nor shoots; once the stun ends it does', () => {
    let w = draftedOnRampart(fortBase());
    const foe = enemy('e1', 'raiderShooter', idxOf(at(-6, -4)), { nextShotTick: 0, stunnedUntilTick: 0 });
    const stunned = withRaid(w, [{ ...foe, stunnedUntilTick: w.tick + 30 }]);
    let cur = stunned;
    let enemyShots = 0;
    for (let i = 0; i < 25; i++) {
      const r = step(cur);
      enemyShots += shotsBy(r.events, 'e1');
      cur = r.world;
    }
    expect(enemyShots).toBe(0);
    expect(cur.combat.enemies[0]?.tile).toBe(foe.tile);
    w = cur;
    for (let i = 0; i < 40; i++) {
      const r = step(w);
      enemyShots += shotsBy(r.events, 'e1');
      w = r.world;
    }
    expect(enemyShots).toBeGreaterThan(0);
  });

  it('a slowed enemy advances at × (1 − slowPenalty) per tick', () => {
    const base = withoutWork(fortBase(), fortBase().colonistIds);
    let w = base;
    for (const id of w.colonistIds) w = withPosition(w, id, at(50, 40));
    const far = enemy('e1', 'raiderAssault', idxOf(at(-20, -20)), { aiState: 'approach', nextShotTick: 1_000_000 });
    const normal = refreshCombatNav(withRaid(w, [far]), cfg);
    const slowed = refreshCombatNav(withRaid(w, [{ ...far, slowedUntilTick: w.tick + 100 }]), cfg);
    const a = must(runEnemyPhase(normal, cfg, normal.tick, []).world.combat.enemies[0]);
    const b = must(runEnemyPhase(slowed, cfg, slowed.tick, []).world.combat.enemies[0]);
    const penalty = Math.max(cfg.combat.spells.empPulse.slowPenalty, cfg.combat.spells.rampartPulse.slowPenalty);
    expect(a.moveProgress).toBeGreaterThan(0);
    expect(b.moveProgress).toBeCloseTo(a.moveProgress * (1 - penalty), 9);
  });

  it('an enemy already dead this tick (e.g. a stage-1 spell kill) does not move in the enemy phase', () => {
    let w = withoutWork(fortBase(), fortBase().colonistIds);
    for (const id of w.colonistIds) w = withPosition(w, id, at(50, 40));
    const alive = enemy('e1', 'raiderAssault', idxOf(at(-20, -20)), { aiState: 'approach', nextShotTick: 1_000_000 });
    const dead = enemy('e2', 'raiderAssault', idxOf(at(-22, -20)), {
      aiState: 'approach',
      nextShotTick: 1_000_000,
      health: { ...alive.health, hp: 0 },
    });
    const world = refreshCombatNav(withRaid(w, [alive, dead]), cfg);
    const out = runEnemyPhase(world, cfg, world.tick, []).world.combat.enemies;
    expect(must(out[0]).moveProgress).toBeGreaterThan(0);
    expect(out[1]).toEqual(dead);
  });

  it('rampartPulse in the world: knocks the assault enemy back, stuns it and clears its advance path / progress', () => {
    let w = withoutWork(fortBase(), fortBase().colonistIds);
    for (const id of w.colonistIds) w = withPosition(w, id, at(50, 40));
    const foe = enemy('e1', 'raiderAssault', idxOf(at(-6, -1)), {
      aiState: 'assault',
      advancePath: [idxOf(at(-6, 0))],
      moveProgress: 0.5,
      nextShotTick: 1_000_000,
    });
    const cmd: SimCommand = {
      type: 'activateSpell',
      kind: 'rampartPulse',
      aim: aim('rampartSegment', { tile: idxOf(at(-6, 0)), segment: [idxOf(at(-7, 0)), idxOf(at(-6, 0)), idxOf(at(-5, 0))] }),
    };
    const r = step(withRaid(w, [foe]), [cmd]);
    expect(rejected(r.events, 'activateSpell')).toEqual([]);
    const after = must(r.world.combat.enemies[0]);
    expect(after.tile).not.toBe(foe.tile);
    expect(after.advancePath).toEqual([]);
    expect(after.moveProgress).toBe(0);
    expect(after.stunnedUntilTick).toBe(w.tick + cfg.combat.spells.rampartPulse.infantryStunTicks);
  });

  it('emergencyReinforce in the world: the command appends a field on the recorded segment', () => {
    const w = withoutWork(fortBase(), fortBase().colonistIds);
    const segment = [idxOf(at(-8, 0)), idxOf(at(-7, 0)), idxOf(at(-6, 0))].sort((a, b) => a - b);
    const cmd: SimCommand = { type: 'activateSpell', kind: 'emergencyReinforce', aim: aim('rampartSegment', { tile: segment[0]!, segment }) };
    const r = step(w, [cmd]);
    expect(rejected(r.events, 'activateSpell')).toEqual([]);
    expect(r.world.combat.reinforceFields).toEqual([
      {
        tiles: segment,
        expiresAtTick: w.tick + cfg.combat.spells.emergencyReinforce.durationTicks,
        structureDamageMultiplier: cfg.combat.spells.emergencyReinforce.structureDamageMultiplier,
      },
    ]);
  });
});
