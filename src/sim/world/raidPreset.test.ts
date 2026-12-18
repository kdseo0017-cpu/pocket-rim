/**
 * PR-W3-3A WLD-140 "습격 직전 완성 기지" preset (docs/spec/world.md WLD-140). Values are read from RAID_PRESET_CONFIG /
 * SIM_CONFIG; the director's ranges (day 5~6, 🔋 2000~2200, arrival 30~45 s, 5~6 raiders incl. a commander, the five
 * research nodes) are fixed here once as the scene spec.
 * PR-S S2 (WLD-140 revised): the defence is a closed 2-tile wooden rampart ring + an east 2x2 wooden gate (MAP-75 / 77),
 * no firing platform (MAP-56), formation slots on the east outer row; the world is a Save v13 world (WLD-98).
 */
import { describe, expect, it } from 'vitest';
import { RAID_PRESET_CONFIG } from '../../data/raidPresetConfig';
import { SIM_CONFIG } from '../../data/worldConfig';
import { getBuildingFootprint, isTilePassable, toIndex, toTilePos } from '../map';
import { CARDINAL_BIT, STRUCTURE_KINDS } from '../map/types';
import { readPowerSlots } from '../power';
import {
  createRaidPresetWorld,
  createWorld,
  deserializeSave,
  getGameTime,
  isAlarmRadarOperating,
  isColonyDefeated,
  serializeWorld,
  stepWorld,
} from './index';
import type { RaidPresetConfig, SimEvent, WorldState } from './types';

const cfg = SIM_CONFIG;
const P = RAID_PRESET_CONFIG;
const W = createRaidPresetWorld(cfg, P);
const width = W.map.width;
const hatch = toTilePos(width, W.map.hatchIndex);
const fromHatch = (dx: number, dy: number): number => toIndex(width, hatch.x + dx, hatch.y + dy);
const tps = cfg.world.ticksPerRealSecond1x;

function run(world: WorldState, ticks: number): { world: WorldState; events: SimEvent[] } {
  let current = world;
  const events: SimEvent[] = [];
  for (let i = 0; i < ticks; i++) {
    const r = stepWorld(current, [], cfg);
    events.push(...r.events);
    current = r.world;
  }
  return { world: current, events };
}

describe('WLD-140 raid preset config (director scene spec)', () => {
  it('seed 1, four colonists, day 5~6, the five director research nodes, 5~6 raiders incl. one commander', () => {
    expect(P.seed).toBe(1);
    expect(P.colonistCount).toBe(4);
    expect(P.day).toBeGreaterThanOrEqual(5);
    expect(P.day).toBeLessThanOrEqual(6);
    for (const node of ['baseDefense', 'warningRadar', 't2LightArms', 't2BasicArmor'] as const) {
      expect(P.research).toContain(node);
    }
    expect(P.enemyKinds.length).toBeGreaterThanOrEqual(5);
    expect(P.enemyKinds.length).toBeLessThanOrEqual(6);
    expect(P.enemyKinds.filter((k) => k === 'raiderCommander')).toHaveLength(1);
    expect(P.arrivalRealSeconds).toBeGreaterThanOrEqual(30);
    expect(P.arrivalRealSeconds).toBeLessThanOrEqual(45);
    expect(P.outfit).toEqual({ weapon: 'carbine', armor: ['lightArmor', 'lightHelmet'] });
    expect(P.base.colonistTiles).toHaveLength(P.colonistCount);
    expect(P.defense.formationSlots).toHaveLength(P.colonistCount);
  });

  it('every research node comes after its prerequisites; every placed kind and the outfit are unlocked', () => {
    P.research.forEach((node, i) => {
      for (const pre of cfg.research.nodes[node].prerequisites) expect(P.research.slice(0, i)).toContain(pre);
    });
    const unlocked = new Set<string>(P.research);
    for (const b of P.base.buildings) {
      const need = cfg.build.buildings[b.kind].requiredResearch;
      if (need !== null) expect(unlocked.has(need)).toBe(true);
    }
    expect(STRUCTURE_KINDS).not.toContain('firingPlatform');
    for (const kind of ['barricade', 'rampartWood', 'gateWood', 'wall', 'door', 'floor', 'roof'] as const) {
      const need = cfg.build.structures[kind].requiredResearch ?? null;
      if (need !== null) expect(unlocked.has(need)).toBe(true);
    }
    const weaponNode = cfg.combatWorld.outfitResearch.weapons[P.outfit.weapon];
    expect(weaponNode).not.toBeUndefined();
    if (weaponNode) expect(unlocked.has(weaponNode)).toBe(true);
    for (const armor of P.outfit.armor) {
      const node = cfg.combatWorld.outfitResearch.armor[armor];
      expect(node).not.toBeUndefined();
      if (node) expect(unlocked.has(node)).toBe(true);
    }
  });
});

describe('WLD-140 createRaidPresetWorld', () => {
  it('is deterministic and never mutates its inputs', () => {
    const presetCopy = JSON.parse(JSON.stringify(P)) as RaidPresetConfig;
    const again = createRaidPresetWorld(cfg, P);
    expect(serializeWorld(again)).toEqual(serializeWorld(W));
    expect(P).toEqual(presetCopy);
  });

  it('leaves the normal start world of the seed unchanged (normal entry / audit path)', () => {
    const before = serializeWorld(createWorld(P.seed, cfg));
    createRaidPresetWorld(cfg, P);
    expect(serializeWorld(createWorld(P.seed, cfg))).toEqual(before);
    expect(createWorld(P.seed, cfg).colonistIds).toHaveLength(cfg.world.colonistCount);
  });

  it('is a valid Save v13 world (serialize -> deserialize round trip is identical)', () => {
    const raw = JSON.parse(JSON.stringify(serializeWorld(W))) as unknown;
    const back = deserializeSave(raw, cfg);
    expect(serializeWorld(back)).toEqual(serializeWorld(W));
  });

  it('starts at the preset day / hour, unpaused at the first speed', () => {
    const time = getGameTime(W.tick, cfg.world);
    expect(time.day).toBe(P.day);
    expect(time.hour).toBe(P.hour);
    expect(time.minute).toBe(0);
    expect(W.paused).toBe(false);
  });

  it('builds one closed indoor room around the hatch with floor + roof inside and the door on the ring', () => {
    const roomId = W.map.roomIdByTile[W.map.hatchIndex] ?? -1;
    expect(roomId).toBeGreaterThanOrEqual(0);
    expect(W.map.rooms[roomId]?.indoor).toBe(true);
    const { x0, y0, x1, y1 } = P.base.interior;
    expect(W.map.rooms[roomId]?.tileCount).toBe((x1 - x0 + 1) * (y1 - y0 + 1));
    for (const door of P.base.doors) expect(W.map.structures.building[fromHatch(door.dx, door.dy)]).toBe('door');
    expect(W.map.structures.building[fromHatch(x0 - 1, y0 - 1)]).toBe('wall');
    expect(W.map.structures.building[fromHatch(x1 + 1, y1 + 1)]).toBe('wall');
    expect(W.map.structures.floor[fromHatch(x0, y0)]).toBe('floor');
    expect(W.map.structures.roof[fromHatch(x1, y1)]).toBe('roof');
    expect(W.map.objects[W.map.hatchIndex]).toBe('shelterHatch');
    expect(W.map.dirtyFlags).toEqual({ nav: false, room: false, power: false, hvac: false, safeZone: false });
    expect(W.map.blueprints).toEqual({});
  });

  it('places every preset building at its anchor, on one power net, with the locker and the radar', () => {
    const buildings = Object.values(W.map.buildingsById);
    expect(buildings).toHaveLength(P.base.buildings.length);
    P.base.buildings.forEach((spec, i) => {
      const b = buildings[i];
      expect(b?.kind).toBe(spec.kind);
      expect(b?.anchorTile).toBe(fromHatch(spec.dx, spec.dy));
      expect(b?.enabled).toBe(true);
    });
    const nets = new Set(buildings.map((b) => W.powerGrid.netByTile[b.anchorTile]));
    expect(nets.size).toBe(1);
    expect([...nets][0]).toBeGreaterThanOrEqual(0);
    const locker = buildings.find((b) => cfg.combatWorld.lockerKinds.includes(b.kind));
    expect(locker).toBeDefined();
    if (locker) {
      const size = cfg.build.buildings[locker.kind].size;
      expect(getBuildingFootprint(W.map, locker.kind, toTilePos(width, locker.anchorTile), 0, cfg.build)).toHaveLength(size.w * size.h);
    }
    expect(buildings.filter((b) => b.kind === 'bed')).toHaveLength(4);
    expect(buildings.filter((b) => b.kind === 'solarPanel')).toHaveLength(2);
    expect(buildings.filter((b) => b.kind === 'battery')).toHaveLength(2);
  });

  it('charges the batteries to 2000~2200 🔋 in total and the alarm radar is operating', () => {
    const batteries = Object.values(W.map.buildingsById).filter((b) => b.kind === 'battery');
    const total = batteries.reduce((sum, b) => sum + readPowerSlots(b, cfg.power).stored, 0);
    expect(total).toBe(P.batteryStored * batteries.length);
    expect(total).toBeGreaterThanOrEqual(2000);
    expect(total).toBeLessThanOrEqual(2200);
    for (const b of batteries) expect(readPowerSlots(b, cfg.power).stored).toBeLessThanOrEqual(cfg.power.batteries.battery?.capacity ?? 0);
    expect(isAlarmRadarOperating(W, cfg)).toBe(true);
  });

  it('PR-S S2 / R0 WLD-168: builds a closed 2-tile wooden rampart ring with the north 2x2 gate, outer faces out, the gate opening north', () => {
    const { ringInner: inner, ringThickness: t } = P.defense;
    expect(t).toBe(2);
    expect(P.defense.gates).toHaveLength(1);
    const gate = P.defense.gates[0]!;
    expect([gate.x1 - gate.x0 + 1, gate.y1 - gate.y0 + 1]).toEqual([2, 2]);
    // the gate sits on the north band of the ring (overhaul R0: the raid enters from the north edge)
    expect(gate.y0).toBe(inner.y0 - t);
    expect(gate.y1).toBe(inner.y0 - 1);
    const inGate = (dx: number, dy: number): boolean => dx >= gate.x0 && dx <= gate.x1 && dy >= gate.y0 && dy <= gate.y1;
    const ox0 = inner.x0 - t;
    const oy0 = inner.y0 - t;
    const ox1 = inner.x1 + t;
    const oy1 = inner.y1 + t;
    let ramparts = 0;
    for (let dy = oy0; dy <= oy1; dy++) {
      for (let dx = ox0; dx <= ox1; dx++) {
        const band = dx < inner.x0 || dx > inner.x1 || dy < inner.y0 || dy > inner.y1;
        const tile = fromHatch(dx, dy);
        const label = `${dx},${dy}`;
        if (!band) {
          expect(W.map.facingByTile[String(tile)], label).toBeUndefined();
          continue;
        }
        const want =
          (dy === oy0 ? CARDINAL_BIT.north : 0) |
          (dx === ox1 ? CARDINAL_BIT.east : 0) |
          (dy === oy1 ? CARDINAL_BIT.south : 0) |
          (dx === ox0 ? CARDINAL_BIT.west : 0);
        if (inGate(dx, dy)) {
          expect(W.map.structures.building[tile], label).toBe('gateWood');
          expect(W.map.facingByTile[String(tile)], label).toBe(CARDINAL_BIT.north);
        } else {
          ramparts++;
          expect(W.map.structures.building[tile], label).toBe('rampartWood');
          expect(W.map.facingByTile[String(tile)], label).toBe(want);
        }
      }
    }
    expect(ramparts).toBe((ox1 - ox0 + 1) * (oy1 - oy0 + 1) - (inner.x1 - inner.x0 + 1) * (inner.y1 - inner.y0 + 1) - 4);
    // every facing entry belongs to a fortification tile of the ring (MAP-76 invariant)
    for (const key of Object.keys(W.map.facingByTile)) {
      const kind = W.map.structures.building[Number(key)];
      expect(kind === 'rampartWood' || kind === 'gateWood', key).toBe(true);
    }
  });

  it('PR-S S2: second cover line inside the gate, the lane through the gate left open, no firing platform (overhaul R0: no sandbags)', () => {
    expect('sandbags' in P.defense).toBe(false);
    expect(W.map.structures.building.includes('sandbag' as never)).toBe(false);
    for (const o of P.defense.barricades) expect(W.map.structures.building[fromHatch(o.dx, o.dy)]).toBe('barricade');
    // Overhaul R0: the lane from the gate down to the room's north wall stays open.
    const gate = P.defense.gates[0]!;
    for (let dy = gate.y1 + 1; dy < P.base.interior.y0 - 1; dy++) {
      for (let dx = gate.x0; dx <= gate.x1; dx++) {
        expect(isTilePassable(W.map, fromHatch(dx, dy), cfg.map, cfg.build), `${dx},${dy}`).toBe(true);
      }
    }
    expect(W.map.structures.building.includes('firingPlatform' as never)).toBe(false);
  });

  it('completes the research list in order with nothing active', () => {
    expect(W.research).toEqual({ completed: [...P.research], progressById: {}, activeId: null });
  });

  it('spawns the colonists inside the room with the combat outfit set and one formation slot each', () => {
    expect(W.colonistIds).toHaveLength(P.colonistCount);
    const roomId = W.map.roomIdByTile[W.map.hatchIndex];
    W.colonistIds.forEach((id, i) => {
      const p = W.positionById[id];
      expect(p).toBeDefined();
      if (!p) return;
      const tile = toIndex(width, Math.floor(p.x), Math.floor(p.y));
      expect(W.map.roomIdByTile[tile]).toBe(roomId);
      expect(isTilePassable(W.map, tile, cfg.map, cfg.build)).toBe(true);
      expect(W.combat.colonistById[id]?.combatOutfit).toEqual(P.outfit);
      const slot = W.battleFormation.preset.find((s) => s.colonistId === id);
      const o = P.defense.formationSlots[i];
      expect(slot).toBeDefined();
      if (slot && o) {
        expect(slot.tile).toEqual({ x: hatch.x + o.dx, y: hatch.y + o.dy });
        const slotTile = toIndex(width, slot.tile.x, slot.tile.y);
        expect(isTilePassable(W.map, slotTile, cfg.map, cfg.build)).toBe(true);
        // PR-S S2: the slot is a firing spot = an outer-row rampart tile facing north (overhaul R0: toward the raid)
        expect(W.map.structures.building[slotTile]).toBe('rampartWood');
        expect((W.map.facingByTile[String(slotTile)] ?? 0) & CARDINAL_BIT.north).toBe(CARDINAL_BIT.north);
      }
    });
    expect(W.battleFormation.active).toBe(false);
    expect(W.battleFormation.drafted).toEqual([]);
  });

  it('stocks the storage, including one emergency smoke per colonist', () => {
    for (const [kind, n] of Object.entries(P.storage)) expect(W.storage[kind as keyof typeof W.storage]).toBe(n);
    expect(W.storage.emergencySmoke ?? 0).toBeGreaterThanOrEqual(P.colonistCount);
    expect(W.storageFreshness.simpleMeal).toBe(1);
    expect(W.storageFreshness.preservedMeal).toBeUndefined();
  });

  it('plans the raid: radar warning now, detector warning, arrival 30~45 s later, then the normal raid starts', () => {
    const plan = W.storyteller.plannedRaid;
    expect(plan).not.toBeNull();
    if (!plan) return;
    expect(plan.arrivalTick - W.tick).toBe(P.arrivalRealSeconds * tps);
    expect(plan.arrivalTick - plan.detectorWarningTick).toBe(P.detectorLeadRealSeconds * tps);
    expect(plan.radarWarningTick).toBe(W.tick);
    expect(plan.enemyKinds).toEqual(P.enemyKinds);
    expect(plan.raidId).toBe(W.storyteller.raidsLaunched + 1);
    expect(W.combat.raid).toBeNull();

    const first = run(W, 1);
    const warnings = first.events.filter((e) => e.kind === 'raidWarning');
    expect(warnings.map((e) => (e.kind === 'raidWarning' ? e.payload.source : null))).toEqual(['radar']);

    const toArrival = run(first.world, plan.arrivalTick - W.tick);
    const detector = toArrival.events.filter((e) => e.kind === 'raidWarning');
    expect(detector).toHaveLength(1);
    expect(detector[0]?.tick).toBe(plan.detectorWarningTick);
    const started = toArrival.events.filter((e) => e.kind === 'raidStarted');
    expect(started).toHaveLength(1);
    expect(started[0]?.tick).toBe(plan.arrivalTick);
    expect(toArrival.world.combat.enemies).toHaveLength(P.enemyKinds.length);
  });

  it('개편 R8 WLD-168 regression: mustered at the start of the warning (before arrival), the raid still ends within a game day without a defeat', () => {
    // R7 4-way spawn (side middle): the 6-raider preset wave won the long-range firefight against an early muster and
    // wiped the colony (the raid then never ended). The 5-raider wave (director scene spec 5~6) is held at every muster time.
    let world = stepWorld(W, [{ type: 'musterBattleFormation', combatPowerSwitch: false, evacuateNonCombatants: true }], cfg).world;
    const limit = cfg.world.hoursPerGameDay * cfg.world.ticksPerGameHour;
    let raided = false;
    for (let i = 0; i < limit && !(raided && world.combat.raid === null); i++) {
      world = stepWorld(world, [], cfg).world;
      if (world.combat.raid !== null) raided = true;
    }
    expect(raided).toBe(true);
    expect(world.combat.raid).toBeNull();
    expect(isColonyDefeated(world)).toBe(false);
  });

  it('overhaul R0 WLD-168 regression: mustered at the north firing spots, the colonists engage the raid and it ends within a game day', () => {
    // Before the fix the defence faced east (old canyon mouth): the raid broke in from the north, waited beside the
    // hatch out of sight, no shot was fired and the mustered colonists collapsed from exhaustion days later.
    const plan = W.storyteller.plannedRaid;
    if (!plan) throw new Error('setup: no planned raid');
    const atArrival = run(W, plan.arrivalTick - W.tick).world;
    let world = stepWorld(atArrival, [{ type: 'musterBattleFormation', combatPowerSwitch: false, evacuateNonCombatants: true }], cfg).world;
    const events: SimEvent[] = [];
    const limit = cfg.world.hoursPerGameDay * cfg.world.ticksPerGameHour;
    for (let i = 0; i < limit && world.combat.raid !== null; i++) {
      const r = stepWorld(world, [], cfg);
      events.push(...r.events);
      world = r.world;
    }
    expect(world.combat.raid).toBeNull();
    expect(events.some((e) => e.kind === 'shotResolved' && world.colonistIds.includes(e.payload.shooterId as never))).toBe(true);
    expect(events.filter((e) => e.kind === 'enemyKilled').length).toBeGreaterThan(0);
    expect(events.some((e) => e.kind === 'raidEnded')).toBe(true);
  });

  it('throws blockedTile when the layout needs a tile that cannot be cleared (the hatch)', () => {
    expect(() =>
      createRaidPresetWorld(cfg, { ...P, base: { ...P.base, buildings: [{ kind: 'hvac', dx: 0, dy: 0, rotation: 0 }] } }),
    ).toThrow('blockedTile');
  });
});
