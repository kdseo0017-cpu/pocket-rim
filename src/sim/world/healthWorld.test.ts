/**
 * Overhaul R1 world integration of the single-HP health model (docs/spec/world.md WLD-170~175, health.md HLT-40~53,
 * DAG PR-R1 invariants ①~④). Oracles come from the health / combat / rng domain APIs and from config — never from the
 * world implementation under test.
 *
 * ① colonists are 'active' | 'incapacitated' only and never die (HP floor minHp); ② bleeding → natural recovery 0, thermal
 * damage never adds bleed; ③ at most one severe injury, only from a direct hit (here the WLD-172 debug hit); ④ the colony
 * is defeated the moment the active count becomes 0, and enemies never shoot an incapacitated colonist.
 */
import { describe, expect, it } from 'vitest';
import { computeArmorProfile } from '../combat';
import type { EnemyKindId } from '../combat/types';
import { applyDamage, createHealthState, scaleHealthConfig } from '../health';
import type { HealthContext, HealthDamageKind, HealthState } from '../health/types';
import { getBuildingFootprint, isTilePassable, placeBuildingBlueprint } from '../map';
import type { BuildingKindId, TileIndex, TilePos } from '../map';
import { nextFloat } from '../rng';
import {
  checkSave,
  deserializeSave,
  getGaitTilesPerTick,
  getMoveSpeed,
  getWorkSpeed,
  getWorkSpeedWithModifiers,
  isColonyDefeated,
  readSaveEnvelope,
  serializeWorld,
} from './index';
import { LIFE_STATES } from './types';
import type { ColonistId, LifeState, SimCommand, SimEvent, WorldEnemy, WorldState } from './types';
import { at, cfg, eventsOf, idxOf, must, run, runUntil, step, tileOfColonist, W0, withBuildings, withNeeds, withPriorities, withSkill } from './testHelpers';

// ---------------------------------------------------------------------------
// Local setup helpers (state writers / oracles only)
// ---------------------------------------------------------------------------

const H = cfg.health;
const tph = cfg.world.ticksPerGameHour;
/** Off every hourly bucket (power 0 / temp 75 / food 150 / needsMood 225 / storyteller 300). */
const B: WorldState = { ...W0, tick: 10 };
const [C1, C2, C3] = W0.colonistIds as [ColonistId, ColonistId, ColonistId];
const FULL: HealthState = createHealthState(H);
/** A physical hit far past the HP floor: the colonist ends at exactly minHp (HLT-42 clamp). */
const DOWNING = (H.maxHp - H.minHp) * 10;
/** A test bleed rate (any positive rate; below the cap so the cap never interferes). */
const BLEED = H.bleed.maxRatePerHour / 4;

const colonistCtx = (downed: boolean): HealthContext => ({ faction: 'colonist', activity: 'other', hoursSinceCombatEnded: null, downed });
const slotOf = (w: WorldState, id: ColonistId) => computeArmorProfile(must(w.combat.colonistById[id]).armor, cfg.combat).slotPhysical;
const hit = (colonistId: string, amount: number, damageKind: HealthDamageKind): SimCommand => ({
  type: 'debugDamageColonist',
  colonistId,
  amount,
  damageKind,
});
const healthOf = (w: WorldState, id: ColonistId): HealthState => must(w.healthById[id]);

function withHealth(w: WorldState, id: ColonistId, patch: Partial<HealthState>): WorldState {
  return { ...w, healthById: { ...w.healthById, [id]: { ...healthOf(w, id), ...patch } } };
}
function withLife(w: WorldState, id: ColonistId, life: LifeState): WorldState {
  return { ...w, lifeById: { ...w.lifeById, [id]: life } };
}
/** A colonist lying down at hp 0 with no bleed (the latch keeps him down: hp < wakeMinHp). */
function withDowned(w: WorldState, id: ColonistId, patch: Partial<HealthState> = {}): WorldState {
  return withLife(withHealth(w, id, { hp: 0, bleedRatePerHour: 0, ...patch }), id, 'incapacitated');
}
function withPosition(w: WorldState, id: ColonistId, p: TilePos): WorldState {
  return { ...w, positionById: { ...w.positionById, [id]: { x: p.x + 0.5, y: p.y + 0.5 } } };
}
const noDoctors = (w: WorldState): WorldState => withPriorities(w, { doctor: 0 });
const rejected = (events: readonly SimEvent[]) =>
  eventsOf(events, 'commandRejected')
    .filter((e) => e.payload.command === 'debugDamageColonist')
    .map((e) => e.payload.reason);

const passable = (w: WorldState, i: TileIndex): boolean => isTilePassable(w.map, i, cfg.map, cfg.build);

/** Free, passable, object-free tile near the hatch (row-major scan of the given offsets), never one of `avoid`. */
function freeTile(w: WorldState, dxs: readonly number[], dys: readonly number[], avoid: readonly TileIndex[] = []): TilePos {
  for (const dy of dys) {
    for (const dx of dxs) {
      const p = at(dx, dy);
      const i = idxOf(p);
      if (avoid.includes(i)) continue;
      if (w.map.objects[i] === null && passable(w, i) && !Object.values(w.items).some((it) => it.tile === i)) return p;
    }
  }
  throw new Error('no free tile');
}

/** A straight east-west row near the hatch whose tiles at dx = 1..len are all free (sight-clear). */
function clearRow(w: WorldState, len: number): number {
  for (const dy of [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6, -6]) {
    let ok = true;
    for (let dx = 1; dx <= len; dx++) {
      const i = idxOf(at(dx, dy));
      if (w.map.objects[i] !== null || !passable(w, i)) ok = false;
    }
    if (ok) return dy;
  }
  throw new Error('no clear row');
}

/** First anchor near the hatch where the building can be placed. */
function spotFor(w: WorldState, kind: BuildingKindId, from = 3): TilePos {
  for (let r = from; r < 20; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const pos = at(dx, dy);
        if (placeBuildingBlueprint(w.map, kind, pos, 0, cfg.map, cfg.build).placed !== null) return pos;
      }
    }
  }
  throw new Error(`no spot for ${kind}`);
}

/** A completed bed near the hatch and its footprint tiles. */
function withBed(w: WorldState): { readonly world: WorldState; readonly tiles: readonly TileIndex[] } {
  const pos = spotFor(w, 'bed');
  const r = withBuildings(w, [{ kind: 'bed', pos }]);
  return { world: r.world, tiles: must(getBuildingFootprint(r.world.map, 'bed', pos, 0, cfg.build)) };
}

/** CMB-71 / HLT-49: a raider's full health = its roster healthScale config. */
function fullEnemyHealth(kind: EnemyKindId): HealthState {
  const scale = cfg.combat.enemies[kind].healthScale;
  return createHealthState(scale === 1 ? H : scaleHealthConfig(H, scale));
}

function enemy(id: string, kind: EnemyKindId, tile: TileIndex): WorldEnemy {
  return {
    id,
    kind,
    raidId: 1,
    tile,
    health: fullEnemyHealth(kind),
    aiState: 'approach',
    pressure: { noTargetTicks: 0 },
    advancePath: [],
    moveProgress: 0,
    nextShotTick: 0,
    disruptedUntilTick: 0,
  };
}

/** An active raid 1 (already launched) with the given enemies. */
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

type Json = Record<string, unknown>;
type SavedJson = Json & { world: Json & { healthById: Record<string, Json>; lifeById: Json; combat: Json & { enemies: Json[] } } };
const saved = (w: WorldState): SavedJson => JSON.parse(JSON.stringify(serializeWorld(w))) as SavedJson;

// ---------------------------------------------------------------------------
// WLD-170 / invariant ①: two life states, colonists never die
// ---------------------------------------------------------------------------

describe('WLD-170 / invariant ① colonists never die — active | incapacitated only', () => {
  it('LIFE_STATES is exactly active · incapacitated (dead is deleted)', () => {
    expect([...LIFE_STATES]).toEqual(['active', 'incapacitated']);
    for (const id of W0.colonistIds) expect(W0.lifeById[id]).toBe('active');
  });

  it('a hit far past the floor: incapacitated (hpDepleted, causeKey injury) at exactly minHp, still a colonist; it stays so', () => {
    const r = step(noDoctors(B), [hit(C1, DOWNING, 'physical')]);
    expect(r.world.lifeById[C1]).toBe('incapacitated');
    expect(r.world.colonistIds).toEqual(B.colonistIds);
    expect(healthOf(r.world, C1).hp).toBe(H.minHp);
    const down = eventsOf(r.events, 'colonistIncapacitated');
    expect(down.map((e) => e.payload)).toEqual([{ colonistId: C1, causes: ['hpDepleted'] }]);
    expect(must(down[0]).causeKey).toBe('injury');
    expect(r.events.some((e) => (e.kind as string) === 'colonistDied')).toBe(false);
    // Untended at the floor: never below minHp, never removed, never another life state.
    let w = r.world;
    for (let i = 0; i < 200; i++) {
      w = step(w).world;
      expect(w.lifeById[C1]).toBe('incapacitated');
      expect(healthOf(w, C1).hp).toBe(H.minHp);
    }
    expect(w.colonistIds).toEqual(B.colonistIds);
  });

  it('an untended bleed walks hp down past 0 to the floor minHp and never below; downed on the way, never removed', () => {
    const startHp = H.maxHp * H.severeInjury.triggerHpRatio / 3;
    let w = withHealth(noDoctors(B), C1, { hp: startHp, bleedRatePerHour: H.bleed.maxRatePerHour });
    const ticks = Math.ceil(((startHp - H.minHp) / H.bleed.maxRatePerHour) * tph) + 20;
    const downTicks: number[] = [];
    for (let i = 0; i < ticks; i++) {
      const r = step(w);
      w = r.world;
      const h = healthOf(w, C1);
      expect(h.hp).toBeGreaterThanOrEqual(H.minHp);
      expect(LIFE_STATES).toContain(w.lifeById[C1]);
      if (h.hp <= 0) expect(w.lifeById[C1]).toBe('incapacitated');
      for (const e of eventsOf(r.events, 'colonistIncapacitated')) if (e.payload.colonistId === C1) downTicks.push(w.tick);
    }
    expect(healthOf(w, C1).hp).toBe(H.minHp);
    expect(w.lifeById[C1]).toBe('incapacitated');
    expect(downTicks).toHaveLength(1);
    expect(w.colonistIds).toEqual(B.colonistIds);
  });

  it('starvation / temperature / exhaustion thresholds incapacitate (no death); causeKey food > temp > injury', () => {
    const I = H.incapacitation;
    const cases: readonly (readonly [Partial<HealthState>, readonly string[], string])[] = [
      [{ malnutrition: I.starvation }, ['starvation'], 'food'],
      [{ hypothermia: I.temperature }, ['hypothermia'], 'temp'],
      [{ heatstroke: I.temperature }, ['heatstroke'], 'temp'],
      [{ exhaustion: I.exhaustion }, ['exhaustion'], 'injury'],
      [{ malnutrition: I.starvation, hypothermia: I.temperature }, ['starvation', 'hypothermia'], 'food'],
    ];
    // Empty hunger / rest gauges: malnutrition and exhaustion would otherwise recover a little this very tick (NDS).
    const starving = withNeeds(B, { hunger: 0, rest: 0 }, [C1]);
    for (const [patch, causes, causeKey] of cases) {
      const r = step(withHealth(starving, C1, patch));
      const label = JSON.stringify(patch);
      expect(r.world.lifeById[C1], label).toBe('incapacitated');
      expect(r.world.colonistIds, label).toEqual(B.colonistIds);
      const down = eventsOf(r.events, 'colonistIncapacitated');
      expect(down.map((e) => e.payload), label).toEqual([{ colonistId: C1, causes }]);
      expect(must(down[0]).causeKey, label).toBe(causeKey);
    }
  });

  it('latch: 0 < hp < wakeMinHp keeps an active colonist active and a downed one down (no event either way)', () => {
    const hp = H.incapacitation.wakeMinHp / 2;
    const active = step(withHealth(B, C1, { hp }));
    expect(active.world.lifeById[C1]).toBe('active');
    const downed = step(withDowned(B, C1, { hp }));
    expect(downed.world.lifeById[C1]).toBe('incapacitated');
    expect(eventsOf([...active.events, ...downed.events], 'colonistIncapacitated')).toEqual([]);
  });

  it('wake: a downed colonist meeting every wake condition becomes active with no event; still bleeding → stays down', () => {
    const woke = step(withDowned(B, C1, { hp: H.maxHp }));
    expect(woke.world.lifeById[C1]).toBe('active');
    expect(eventsOf(woke.events, 'colonistIncapacitated')).toEqual([]);
    const bleeding = step(withDowned(noDoctors(B), C1, { hp: H.maxHp, bleedRatePerHour: BLEED }));
    expect(bleeding.world.lifeById[C1]).toBe('incapacitated');
  });
});

// ---------------------------------------------------------------------------
// Invariant ②: bleeding → recovery exactly 0; thermal never adds bleed
// ---------------------------------------------------------------------------

describe('HLT-45 / invariant ② bleeding stops natural recovery', () => {
  it('an active bleeding colonist: hp strictly falls every tick while bleeding (never rises)', () => {
    let w = withHealth(noDoctors(B), C1, { hp: H.maxHp * 0.6, bleedRatePerHour: BLEED });
    let prev = healthOf(w, C1).hp;
    for (let i = 0; i < 400; i++) {
      w = step(w).world;
      const h = healthOf(w, C1);
      expect(h.bleedRatePerHour).toBe(BLEED);
      expect(h.hp).toBeLessThan(prev);
      prev = h.hp;
    }
  });

  it('a downed bleeding colonist lying on a bed loses exactly bleed / tph per tick (the bed rate is ignored)', () => {
    const bed = withBed(B);
    const startHp = -H.maxHp * 0.2;
    const lieAt = must(bed.tiles[0]);
    let w = withDowned(noDoctors(bed.world), C1, { hp: startHp, bleedRatePerHour: BLEED });
    w = { ...w, positionById: { ...w.positionById, [C1]: { x: (lieAt % w.map.width) + 0.5, y: Math.floor(lieAt / w.map.width) + 0.5 } } };
    const r = step(w);
    expect(tileOfColonist(r.world, C1)).toBe(lieAt);
    expect(healthOf(r.world, C1).hp).toBeCloseTo(startHp - BLEED / tph, 9);
  });

  it('once tended (bleed 0) recovery resumes', () => {
    let w = withHealth(B, C1, { hp: H.maxHp * 0.7, bleedRatePerHour: BLEED });
    w = withPriorities(w, { doctor: 0 }, [C1, C3]);
    w = withPriorities(w, { doctor: 1 }, [C2]);
    const tended = runUntil(w, (x) => healthOf(x, C1).bleedRatePerHour === 0, 1500).world;
    const later = run(tended, tph).world;
    expect(healthOf(later, C1).hp).toBeGreaterThan(healthOf(tended, C1).hp);
  });

  it('thermal damage never adds bleed (bleeding stays at its rate, a dry colonist stays dry)', () => {
    const amount = H.maxHp * 0.2;
    const wet = step(noDoctors(withHealth(B, C1, { bleedRatePerHour: BLEED })), [hit(C1, amount, 'thermal')]);
    expect(healthOf(wet.world, C1).bleedRatePerHour).toBe(BLEED);
    const dry = step(B, [hit(C1, amount, 'thermal')]);
    expect(healthOf(dry.world, C1).bleedRatePerHour).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// WLD-172 / invariant ③: debug damage, severe injury only from a direct hit
// ---------------------------------------------------------------------------

describe('WLD-172 / invariant ③ debug damage and the severe injury tag', () => {
  /** A physical amount that takes a full colonist across maxHp × triggerHpRatio but not to 0. */
  const CROSSING = H.maxHp * (1 - H.severeInjury.triggerHpRatio / 2);

  it('baseline: a step with no command leaves the combat stream untouched (the debug roll is the only draw)', () => {
    expect(step(B).world.rng.combat).toEqual(B.rng.combat);
  });

  it('a physical hit crossing the boundary adds exactly the tag applyDamage picks with one combat-stream roll and the colonist armour', () => {
    const roll = nextFloat(B.rng.combat);
    const expected = applyDamage(FULL, { amount: CROSSING, kind: 'physical', armor: slotOf(B, C1), injuryRoll: roll.value }, [], colonistCtx(false), H);
    expect(expected.severeInjury).not.toBeNull();
    expect(expected.bleedRatePerHour).toBeCloseTo(CROSSING * H.bleed.perPhysicalDamage, 9);
    const r = step(B, [hit(C1, CROSSING, 'physical')]);
    const h = healthOf(r.world, C1);
    expect(h.severeInjury).toBe(expected.severeInjury);
    expect(h.bleedRatePerHour).toBe(expected.bleedRatePerHour);
    expect(h.hp).toBeCloseTo(expected.hp - expected.bleedRatePerHour / tph, 9);
    expect(r.world.rng.combat).toEqual(roll.rng);
    expect(r.world.lifeById[C1]).toBe('active');
  });

  it('a thermal hit crossing the boundary: deepBurn, no bleed, the roll is still drawn once', () => {
    const roll = nextFloat(B.rng.combat);
    const expected = applyDamage(FULL, { amount: CROSSING, kind: 'thermal', armor: slotOf(B, C1), injuryRoll: roll.value }, [], colonistCtx(false), H);
    expect(expected.severeInjury).toBe('deepBurn');
    const r = step(B, [hit(C1, CROSSING, 'thermal')]);
    const h = healthOf(r.world, C1);
    expect(h.severeInjury).toBe('deepBurn');
    expect(h.bleedRatePerHour).toBe(0);
    // No bleed → the tick's recovery (whatever the rest kind) only adds hp, at most the bed rate.
    expect(h.hp).toBeGreaterThanOrEqual(expected.hp);
    expect(h.hp).toBeLessThanOrEqual(expected.hp + H.recovery.bedPerHour / tph + 1e-9);
    expect(r.world.rng.combat).toEqual(roll.rng);
  });

  it('a hit that stays above the boundary adds no tag but still draws the roll once', () => {
    const r = step(B, [hit(C1, H.maxHp * 0.1, 'physical')]);
    expect(healthOf(r.world, C1).severeInjury).toBeNull();
    expect(r.world.rng.combat).toEqual(nextFloat(B.rng.combat).rng);
  });

  it('unknownColonist is rejected and draws nothing', () => {
    const r = step(B, [hit('nobody', H.maxHp * 0.1, 'physical')]);
    expect(rejected(r.events)).toEqual(['unknownColonist']);
    expect(r.world.rng.combat).toEqual(B.rng.combat);
  });

  it('the bleed DoT crossing the boundary and 0 never adds a tag (downed with severeInjury null)', () => {
    const startHp = H.maxHp * H.severeInjury.triggerHpRatio + 1;
    let w = withHealth(noDoctors(B), C1, { hp: startHp, bleedRatePerHour: H.bleed.maxRatePerHour });
    const ticks = Math.ceil((startHp / H.bleed.maxRatePerHour) * tph) + 20;
    for (let i = 0; i < ticks; i++) {
      w = step(w).world;
      expect(healthOf(w, C1).severeInjury).toBeNull();
    }
    expect(healthOf(w, C1).hp).toBeLessThanOrEqual(0);
    expect(w.lifeById[C1]).toBe('incapacitated');
  });

  it('an existing tag is never replaced or added to: a downing hit on an arm-injured colonist keeps arm', () => {
    const w = withHealth(noDoctors(B), C1, { hp: H.maxHp * 0.2, severeInjury: 'arm' });
    const r = step(w, [hit(C1, DOWNING, 'physical')]);
    expect(healthOf(r.world, C1).severeInjury).toBe('arm');
    expect(r.world.lifeById[C1]).toBe('incapacitated');
  });
});

// ---------------------------------------------------------------------------
// WLD-171 / invariant ④: colony defeat
// ---------------------------------------------------------------------------

describe('WLD-171 / invariant ④ all colonists incapacitated → colonyDefeated', () => {
  it('everyone downed in one tick: colonistIncapacitated × n, then exactly one colonyDefeated; paused untouched; the core keeps ticking', () => {
    const r = step(noDoctors(B), B.colonistIds.map((id) => hit(id, DOWNING, 'physical')));
    const kinds = r.events.filter((e) => e.kind === 'colonistIncapacitated' || e.kind === 'colonyDefeated').map((e) => e.kind);
    expect(kinds).toEqual([...B.colonistIds.map(() => 'colonistIncapacitated'), 'colonyDefeated']);
    const defeated = eventsOf(r.events, 'colonyDefeated');
    expect(defeated.map((e) => e.payload)).toEqual([{ colonistCount: B.colonistIds.length }]);
    expect(must(defeated[0]).causeKey).toBe('injury');
    expect(isColonyDefeated(r.world)).toBe(true);
    expect(r.world.paused).toBe(B.paused);
    expect(r.world.colonistIds).toEqual(B.colonistIds);
    const later = run(r.world, 30);
    expect(later.world.tick).toBe(r.world.tick + 30);
    expect(eventsOf(later.events, 'colonyDefeated')).toEqual([]);
    expect(isColonyDefeated(later.world)).toBe(true);
  });

  it('while one colonist is active there is no defeat; the last one going down defeats the colony once', () => {
    const w = withDowned(withDowned(noDoctors(B), C2), C3);
    expect(isColonyDefeated(w)).toBe(false);
    const quiet = step(w);
    expect(eventsOf(quiet.events, 'colonyDefeated')).toEqual([]);
    expect(isColonyDefeated(quiet.world)).toBe(false);
    const r = step(w, [hit(C1, DOWNING, 'physical')]);
    expect(eventsOf(r.events, 'colonyDefeated').map((e) => e.payload)).toEqual([{ colonistCount: B.colonistIds.length }]);
    expect(isColonyDefeated(r.world)).toBe(true);
  });

  it('an already defeated world (a loaded save) raises no new colonyDefeated, yet isColonyDefeated holds; a wake lifts it', () => {
    const all = withDowned(withDowned(withDowned(noDoctors(B), C1), C2), C3);
    expect(isColonyDefeated(all)).toBe(true);
    const r = step(all);
    expect(eventsOf(r.events, 'colonyDefeated')).toEqual([]);
    expect(isColonyDefeated(r.world)).toBe(true);
    const woke = step(withHealth(all, C1, { hp: H.maxHp }));
    expect(woke.world.lifeById[C1]).toBe('active');
    expect(isColonyDefeated(woke.world)).toBe(false);
  });

  it('an enemy in range never shoots an incapacitated colonist (control: it does shoot active ones)', () => {
    const dy = clearRow(B, 6);
    const shotsAtColonists = (w0: WorldState): number => {
      let w = withRaid(withPosition(w0, C1, at(1, dy)), [enemy('e1', 'raiderShooter', idxOf(at(5, dy)))]);
      let n = 0;
      for (let i = 0; i < 60; i++) {
        const r = step(w);
        n += eventsOf(r.events, 'shotResolved').filter((e) => (B.colonistIds as readonly string[]).includes(e.payload.targetId)).length;
        w = r.world;
      }
      return n;
    };
    expect(shotsAtColonists(B)).toBeGreaterThan(0);
    expect(shotsAtColonists(withDowned(withDowned(withDowned(noDoctors(B), C1), C2), C3))).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// WLD-173 medicine: tend = stop the bleed, rescue kept, order ① → ② → ③
// ---------------------------------------------------------------------------

describe('WLD-173 medicine (tend = stop the bleed · rescue · Stabilize Here order)', () => {
  it('tend: another colonist with doctor work stops the bleed; medicineBonus = his medicine level × medicineBonusPerLevel', () => {
    const level = 6;
    let w = withHealth(B, C1, { hp: H.maxHp * 0.7, bleedRatePerHour: BLEED });
    w = withPriorities(w, { doctor: 0 }, [C1, C3]);
    w = withPriorities(w, { doctor: 1 }, [C2]);
    w = withSkill(w, C2, 'medicine', { level, xp: 0 });
    const done = runUntil(w, (x) => healthOf(x, C1).bleedRatePerHour === 0, 1500).world;
    expect(healthOf(done, C1).medicineBonus).toBeCloseTo(level * H.recovery.medicineBonusPerLevel, 12);
    expect(done.lifeById[C1]).toBe('active');
  });

  it('no self-tend: a bleeding colonist whose only doctor is himself keeps bleeding', () => {
    let w = withHealth(B, C1, { hp: H.maxHp * 0.9, bleedRatePerHour: BLEED });
    w = withPriorities(w, { doctor: 0 }, [C2, C3]);
    w = withPriorities(w, { doctor: 1 }, [C1]);
    expect(healthOf(run(w, 400).world, C1).bleedRatePerHour).toBe(BLEED);
  });

  it('Stabilize Here ①: a downed bleeding patient is tended where he lies, then rescued to a bed (②)', () => {
    const bed = withBed(B);
    const lieAt = freeTile(bed.world, [2, 3, -2, -3], [0, 1, -1], bed.tiles);
    let w = withPosition(withDowned(bed.world, C1, { hp: -H.maxHp * 0.1, bleedRatePerHour: BLEED }), C1, lieAt);
    w = withPriorities(w, { doctor: 0 }, [C1]);
    w = withPriorities(w, { doctor: 1 }, [C2, C3]);
    const tended = runUntil(w, (x) => healthOf(x, C1).bleedRatePerHour === 0, 1200).world;
    expect(tileOfColonist(tended, C1)).toBe(idxOf(lieAt));
    expect(tended.lifeById[C1]).toBe('incapacitated');
    const rescued = runUntil(tended, (x) => bed.tiles.includes(tileOfColonist(x, C1)), 2500).world;
    expect(bed.tiles).toContain(tileOfColonist(rescued, C1));
  });

  it('order ① before ③: with one doctor, the downed bleeding patient is tended before an active bleeding one', () => {
    let w = withDowned(B, C1, { hp: -H.maxHp * 0.1, bleedRatePerHour: BLEED });
    w = withHealth(w, C2, { hp: H.maxHp * 0.9, bleedRatePerHour: BLEED });
    w = withPriorities(w, { doctor: 0 }, [C1, C2]);
    w = withPriorities(w, { doctor: 1 }, [C3]);
    const first = runUntil(w, (x) => healthOf(x, C1).bleedRatePerHour === 0 || healthOf(x, C2).bleedRatePerHour === 0, 1500).world;
    expect(healthOf(first, C1).bleedRatePerHour).toBe(0);
    expect(healthOf(first, C2).bleedRatePerHour).toBe(BLEED);
  });

  it('order ② before ③: a downed (not bleeding) patient off a bed is rescued before an active bleeding colonist is tended', () => {
    const bed = withBed(B);
    const lieAt = freeTile(bed.world, [2, 3, -2, -3], [0, 1, -1], bed.tiles);
    let w = withPosition(withDowned(bed.world, C1, { hp: -H.maxHp * 0.1 }), C1, lieAt);
    w = withHealth(w, C2, { hp: H.maxHp * 0.9, bleedRatePerHour: BLEED });
    w = withPriorities(w, { doctor: 0 }, [C1, C2]);
    w = withPriorities(w, { doctor: 1 }, [C3]);
    const first = runUntil(w, (x) => bed.tiles.includes(tileOfColonist(x, C1)) || healthOf(x, C2).bleedRatePerHour === 0, 2500).world;
    expect(bed.tiles).toContain(tileOfColonist(first, C1));
    expect(healthOf(first, C2).bleedRatePerHour).toBe(BLEED);
  });
});

// ---------------------------------------------------------------------------
// WLD-174 rest kind → recovery rate; injury effects → move / work speed
// ---------------------------------------------------------------------------

describe('WLD-174 rest kind and speeds', () => {
  it('getWorkSpeed / getWorkSpeedWithModifiers / getMoveSpeed take the injury penalty (no capacities)', () => {
    const table = cfg.work.skillSpeedByLevel;
    const arm = H.severeInjury.effect.arm.workSpeed;
    const leg = H.severeInjury.effect.leg.moveSpeed;
    expect(arm).toBeGreaterThan(0);
    expect(leg).toBeGreaterThan(0);
    for (const level of [0, 5, table.length - 1]) {
      const base = must(table[level]);
      expect(getWorkSpeed(level, 0, cfg.work)).toBeCloseTo(Math.max(cfg.work.minWorkSpeed, base), 12);
      expect(getWorkSpeed(level, arm, cfg.work)).toBeCloseTo(Math.max(cfg.work.minWorkSpeed, base * (1 - arm)), 12);
      expect(getWorkSpeedWithModifiers(level, arm, 20, cfg.work)).toBeCloseTo(Math.max(cfg.work.minWorkSpeed, base * 1.2 * (1 - arm)), 12);
      expect(getWorkSpeedWithModifiers(level, 0, 0, cfg.work)).toBeCloseTo(getWorkSpeed(level, 0, cfg.work), 12);
    }
    for (const gait of ['stroll', 'walk', 'run'] as const) {
      expect(getMoveSpeed(0, 1, gait, cfg.movement)).toBeCloseTo(getGaitTilesPerTick(gait, cfg.movement), 12);
      expect(getMoveSpeed(leg, 0.5, gait, cfg.movement)).toBeCloseTo(getGaitTilesPerTick(gait, cfg.movement) * (1 - leg) * 0.5, 12);
    }
  });

  /** One tick of a downed, non-bleeding colonist at hp −50%: the hp delta per tick. */
  const downedDelta = (onBed: boolean, patch: Partial<HealthState> = {}): number => {
    const bed = withBed(B);
    const startHp = -H.maxHp * 0.5;
    let w = withDowned(noDoctors(bed.world), C1, { hp: startHp, ...patch });
    const tile = onBed ? must(bed.tiles[0]) : idxOf(freeTile(bed.world, [2, 3, -2, -3], [0, 1, -1], bed.tiles));
    w = { ...w, positionById: { ...w.positionById, [C1]: { x: (tile % w.map.width) + 0.5, y: Math.floor(tile / w.map.width) + 0.5 } } };
    const r = step(w);
    expect(tileOfColonist(r.world, C1)).toBe(tile);
    expect(r.world.lifeById[C1]).toBe('incapacitated');
    return healthOf(r.world, C1).hp - startHp;
  };

  it('a downed colonist on a bed recovers at bedPerHour; on the floor at max(activity rate, floorSleepMinPerHour)', () => {
    const R = H.recovery;
    expect(downedDelta(true)).toBeCloseTo(R.bedPerHour / tph, 9);
    expect(downedDelta(false)).toBeCloseTo(Math.max(R.awakePerHour, R.floorSleepMinPerHour) / tph, 9);
    // A severe injury makes the activity rate 0: the floor minimum holds, the bed rate is unchanged.
    expect(downedDelta(false, { severeInjury: 'leg' })).toBeCloseTo(R.floorSleepMinPerHour / tph, 9);
    expect(downedDelta(true, { severeInjury: 'leg' })).toBeCloseTo(R.bedPerHour / tph, 9);
    // The tend bonus multiplies the rate.
    const bonus = 4 * R.medicineBonusPerLevel;
    expect(downedDelta(true, { medicineBonus: bonus })).toBeCloseTo((R.bedPerHour * (1 + bonus)) / tph, 9);
  });

  it('an awake active colonist recovers at awakePerHour without a severe injury and not at all with one', () => {
    const startHp = H.maxHp * 0.5;
    const plain = step(withHealth(B, C1, { hp: startHp }));
    expect(plain.world.jobById[C1]?.kind).not.toBe('sleep');
    expect(healthOf(plain.world, C1).hp - startHp).toBeCloseTo(H.recovery.awakePerHour / tph, 9);
    const hurt = step(withHealth(B, C1, { hp: startHp, severeInjury: 'leg' }));
    expect(healthOf(hurt.world, C1).hp).toBe(startHp);
  });
});

// ---------------------------------------------------------------------------
// WLD-175 save health shape check
// ---------------------------------------------------------------------------

describe('WLD-175 save health shape check (R0 five-part saves → invalidSave, no crash)', () => {
  /** The overhaul R0 colonist health shape (five parts + blood): no hp / bleedRatePerHour / severeInjury. */
  const R0_HEALTH: Json = {
    partHp: { head: 10, torso: 40, leftArm: 20, rightArm: 20, legs: 30 },
    bloodLoss: 0,
    bleedingTended: false,
    malnutrition: 0,
    exhaustion: 0,
    hypothermia: 0,
    heatstroke: 0,
    climateExposure: 0,
  };
  const expectInvalid = (raw: unknown, label: string): void => {
    expect(() => readSaveEnvelope(raw), label).toThrow('invalidSave');
    expect(() => checkSave(raw), label).toThrow('invalidSave');
    expect(() => deserializeSave(raw, cfg), label).toThrow('invalidSave');
  };

  it('the current single-HP shape loads (negative hp, bleed, a tag, a tend bonus, incapacitated) and round-trips', () => {
    let w = withDowned(B, C1, { hp: -42.5, bleedRatePerHour: BLEED, severeInjury: 'rib', medicineBonus: 3 * H.recovery.medicineBonusPerLevel });
    const wounded = { ...enemy('e1', 'raiderCommander', B.map.hatchIndex), health: { ...fullEnemyHealth('raiderCommander'), hp: 12.5 } };
    w = withRaid(w, [wounded]);
    const back = deserializeSave(saved(w), cfg);
    expect(back.healthById).toEqual(w.healthById);
    expect(back.lifeById).toEqual(w.lifeById);
    expect(back.combat.enemies.map((e) => e.health)).toEqual(w.combat.enemies.map((e) => e.health));
  });

  it('a bad colonist health / life shape → invalidSave', () => {
    const raw = saved(B);
    const c1 = must(raw.world.healthById[C1]);
    const withC1Health = (h: unknown): SavedJson => ({ ...raw, world: { ...raw.world, healthById: { ...raw.world.healthById, [C1]: h as Json } } });
    const { climateExposure: _ce, ...noClimate } = c1;
    const { medicineBonus: _mb, ...noBonus } = c1;
    const { severeInjury: _si, ...noTag } = c1;
    const cases: readonly (readonly [string, unknown])[] = [
      ['R0 five-part health', withC1Health(R0_HEALTH)],
      ['no climateExposure', withC1Health(noClimate)],
      ['no medicineBonus', withC1Health(noBonus)],
      ['no severeInjury', withC1Health(noTag)],
      ['hp null (NaN in JSON)', withC1Health({ ...c1, hp: null })],
      ['hp string', withC1Health({ ...c1, hp: '50' })],
      ['bleed null', withC1Health({ ...c1, bleedRatePerHour: null })],
      ['severeInjury head', withC1Health({ ...c1, severeInjury: 'head' })],
      ['health null', withC1Health(null)],
      ['healthById array', { ...raw, world: { ...raw.world, healthById: [] } }],
      ['lifeById dead', { ...raw, world: { ...raw.world, lifeById: { ...raw.world.lifeById, [C1]: 'dead' } } }],
      ['lifeById array', { ...raw, world: { ...raw.world, lifeById: [] } }],
    ];
    for (const [label, bad] of cases) expectInvalid(bad, label);
  });

  it('a bad enemy health shape (the R0 five-part enemy) → invalidSave', () => {
    const raw = saved(withRaid(B, [enemy('e1', 'raiderShooter', B.map.hatchIndex)]));
    const e1 = must(raw.world.combat.enemies[0]);
    const withEnemyHealth = (h: unknown): SavedJson => ({
      ...raw,
      world: { ...raw.world, combat: { ...raw.world.combat, enemies: [{ ...e1, health: h }] } },
    });
    expectInvalid(withEnemyHealth(R0_HEALTH), 'R0 enemy health');
    expectInvalid(withEnemyHealth({ ...(e1.health as Json), severeInjury: 'legs' }), 'enemy tag legs');
    expectInvalid(withEnemyHealth(null), 'enemy health null');
  });
});
