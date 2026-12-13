import type { BuildConfig } from '../sim/map/types';

/**
 * Construction registry (GDD Block 3-6 tier 0: wall, door, basic floor, roof designation, wire) and the week-2
 * building registry (MAP-50). SSOT: `docs/spec/map.md` §6 (MAP-20, MAP-25, MAP-26, MAP-50).
 *
 * OQ-106 (2026-11-30): week 1 registers wall / door / floor / roof; W2-0 adds the outdoor power wire (MAP-55,
 * GDD tier 0 "전선") and the week-2 buildings (metadata; power / temperature / food / research logic is W2-1~5).
 *
 * Structural rules (contract, not balance): wall/door = building layer and room boundary, only the
 * wall blocks movement, the roof needs no material ("지붕 지정"), the wire has its own layer.
 * OQ-120 (2026-12-02): walls, floors, doors, wires and powered buildings conduct power; roofs, beds and tables
 * do not. OQ-122: cooler / vent are wall-embedded 1x1 room boundaries working on their front / back tiles.
 *
 * GDD (Block 1 power table, research tree; ⚡ values are GDD 잠정 기준):
 * - power panel 1x1, one per base, ⚡0, tier 0 / lamp ⚡-1 tier 0 / research bench (기초 연구대) ⚡0 tier 0 /
 *   bed, table tier 0 / vent ⚡0
 * - wood generator ⚡+10 (목재 화력 발전) / solar panel ⚡+16 daytime peak (태양광 발전) / battery ⚡0
 *   (unlocked with 태양광 발전 — 풍력 is week 4, OQ-125) / cooler, heater ⚡-3 and vent (냉·난방 공조) /
 *   electric stove ⚡-3 (전기 조리)
 *
 * [T] Tunable initial values (Claude proposal, director confirmation pending):
 * - wall: stone 5, work 150 / door: wood 10, work 200 / floor: stone 2, work 60 / roof: none, work 40 /
 *   wire: steel 1, work 20
 * - building sizes (director W2-0 list), passability, rotatable, costs and work below; skill hurdle 0 for all
 * - demolish: work x0.5 of the built structures / building, refund 50% (floored)
 * - battery cost parts 2 → [T 3] (range 3~4, director 2026-12-07 PR-W3-0.5: first economic brake on act-1
 *   battery spam, together with the PWR-16 self-discharge)
 *
 * PR-R (OQ-336 decision 5 + added decisions 2026-12-13 — structure HP · roof support, MAP-20 / 50 / 70~74):
 * - maxHp [T]: wall 300 (3 reference raiders ≈ 31 structure damage/s focus it down in ≈ 10 s at 1x) · door 180
 *   (≈ 6 s) · sandbag 250 · barricade 600 (2x wall, ≈ 20 s) · firing platform 150 · every building 150 (half a
 *   wall; one HP pool per building). Floor / roof / wire have no HP (interpretation a). Rampart / gate values = S2.
 * - door enemyPassable false: colonists walk through, enemies must break it (interpretation c′).
 * - roof supports: wall · door · the wall-embedded cooler / vent (+ the rock objects in mapConfig); range [T 6]
 *   Euclidean tiles (OQ-336 decision 5).
 * - structure repair speed ratio [T 2] (full repair = half the build work, interpretation d / WLD-151).
 */
export const BUILD_CONFIG: BuildConfig = {
  structures: {
    wall: {
      layer: 'building',
      cost: { stone: 5 },
      workTicks: 150,
      skillHurdle: 0,
      passable: false,
      roomBoundary: true,
      conductsPower: true,
      maxHp: 300,
      roofSupport: true,
    },
    door: {
      layer: 'building',
      cost: { wood: 10 },
      workTicks: 200,
      skillHurdle: 0,
      passable: true,
      roomBoundary: true,
      conductsPower: true,
      maxHp: 180,
      enemyPassable: false,
      roofSupport: true,
    },
    floor: {
      layer: 'floor',
      cost: { stone: 2 },
      workTicks: 60,
      skillHurdle: 0,
      passable: true,
      roomBoundary: false,
      conductsPower: true,
    },
    roof: {
      layer: 'roof',
      cost: {},
      workTicks: 40,
      skillHurdle: 0,
      passable: true,
      roomBoundary: false,
      conductsPower: false,
    },
    wire: {
      layer: 'wire',
      cost: { steel: 1 },
      workTicks: 20,
      skillHurdle: 0,
      passable: true,
      roomBoundary: false,
      conductsPower: true,
    },
    // PR-W3-2A MAP-56 defence structures (building layer, row placement like walls). Cover values live in
    // combatConfig (CMB-12); the combat grid table maps these kinds to them (CMB-05). Cost / work [T] 1B candidates
    // (OQ-334). sandbag = tier 0, costs textile (OQ-325 textile use); barricade / firingPlatform = baseDefense.
    sandbag: {
      layer: 'building',
      cost: { textile: 2 },
      workTicks: 120,
      skillHurdle: 0,
      passable: true,
      roomBoundary: false,
      conductsPower: false,
      requiredResearch: null,
      defense: true,
      maxHp: 250,
    },
    barricade: {
      layer: 'building',
      cost: { stone: 10, steel: 5 },
      workTicks: 300,
      skillHurdle: 0,
      passable: false,
      roomBoundary: false,
      conductsPower: false,
      requiredResearch: 'baseDefense',
      defense: true,
      maxHp: 600,
    },
    firingPlatform: {
      layer: 'building',
      cost: { wood: 15 },
      workTicks: 200,
      skillHurdle: 0,
      passable: true,
      roomBoundary: false,
      conductsPower: false,
      requiredResearch: 'baseDefense',
      defense: true,
      maxHp: 150,
    },
  },
  buildings: {
    powerPanel: {
      size: { w: 1, h: 1 },
      rotatable: false,
      passable: false,
      roomBoundary: false,
      wallEmbedded: false,
      conductsPower: true,
      powerDelta: 0,
      cost: { steel: 10 },
      workTicks: 100,
      skillHurdle: 0,
      requiredResearch: null,
      maxPerBase: 1,
      maxHp: 150,
    },
    woodGenerator: {
      size: { w: 2, h: 2 },
      rotatable: false,
      passable: false,
      roomBoundary: false,
      wallEmbedded: false,
      conductsPower: true,
      powerDelta: 10,
      cost: { steel: 40, parts: 2 },
      workTicks: 400,
      skillHurdle: 0,
      requiredResearch: 'woodFiredPower',
      maxPerBase: null,
      maxHp: 150,
    },
    solarPanel: {
      size: { w: 2, h: 2 },
      rotatable: false,
      passable: false,
      roomBoundary: false,
      wallEmbedded: false,
      conductsPower: true,
      powerDelta: 16,
      cost: { steel: 30, parts: 2 },
      workTicks: 300,
      skillHurdle: 0,
      requiredResearch: 'solarPower',
      maxPerBase: null,
      maxHp: 150,
    },
    battery: {
      size: { w: 1, h: 2 },
      rotatable: true,
      passable: false,
      roomBoundary: false,
      wallEmbedded: false,
      conductsPower: true,
      powerDelta: 0,
      cost: { steel: 30, parts: 3 },
      workTicks: 300,
      skillHurdle: 0,
      requiredResearch: 'solarPower',
      maxPerBase: null,
      maxHp: 150,
    },
    cooler: {
      size: { w: 1, h: 1 },
      rotatable: true,
      passable: false,
      roomBoundary: true,
      wallEmbedded: true,
      conductsPower: true,
      powerDelta: -3,
      cost: { steel: 20, parts: 1 },
      workTicks: 250,
      skillHurdle: 0,
      requiredResearch: 'climateControl',
      maxPerBase: null,
      maxHp: 150,
      roofSupport: true,
    },
    heater: {
      size: { w: 1, h: 1 },
      rotatable: false,
      passable: false,
      roomBoundary: false,
      wallEmbedded: false,
      conductsPower: true,
      powerDelta: -3,
      cost: { steel: 20, parts: 1 },
      workTicks: 200,
      skillHurdle: 0,
      requiredResearch: 'climateControl',
      maxPerBase: null,
      maxHp: 150,
    },
    vent: {
      size: { w: 1, h: 1 },
      rotatable: true,
      passable: false,
      roomBoundary: true,
      wallEmbedded: true,
      conductsPower: true,
      powerDelta: 0,
      cost: { steel: 10 },
      workTicks: 120,
      skillHurdle: 0,
      requiredResearch: 'climateControl',
      maxPerBase: null,
      maxHp: 150,
      roofSupport: true,
    },
    electricStove: {
      size: { w: 2, h: 1 },
      rotatable: true,
      passable: false,
      roomBoundary: false,
      wallEmbedded: false,
      conductsPower: true,
      powerDelta: -3,
      cost: { steel: 30, parts: 2 },
      workTicks: 300,
      skillHurdle: 0,
      requiredResearch: 'electricCooking',
      maxPerBase: null,
      maxHp: 150,
    },
    researchBench: {
      size: { w: 2, h: 1 },
      rotatable: true,
      passable: false,
      roomBoundary: false,
      wallEmbedded: false,
      conductsPower: true,
      powerDelta: 0,
      cost: { wood: 40, steel: 10 },
      workTicks: 300,
      skillHurdle: 0,
      requiredResearch: null,
      maxPerBase: null,
      maxHp: 150,
    },
    lamp: {
      size: { w: 1, h: 1 },
      rotatable: false,
      passable: false,
      roomBoundary: false,
      wallEmbedded: false,
      conductsPower: true,
      powerDelta: -1,
      cost: { steel: 5 },
      workTicks: 60,
      skillHurdle: 0,
      requiredResearch: null,
      maxPerBase: null,
      maxHp: 150,
    },
    bed: {
      size: { w: 1, h: 2 },
      rotatable: true,
      passable: true,
      roomBoundary: false,
      wallEmbedded: false,
      conductsPower: false,
      powerDelta: 0,
      cost: { wood: 30 },
      workTicks: 200,
      skillHurdle: 0,
      requiredResearch: null,
      maxPerBase: null,
      maxHp: 150,
    },
    table: {
      size: { w: 2, h: 2 },
      rotatable: false,
      passable: false,
      roomBoundary: false,
      wallEmbedded: false,
      conductsPower: false,
      powerDelta: 0,
      cost: { wood: 30 },
      workTicks: 200,
      skillHurdle: 0,
      requiredResearch: null,
      maxPerBase: null,
      maxHp: 150,
    },
    // Shared large combat locker (ORD-36): PR-W3-2A 2x4, rotatable (director 2026-12-08 — 8 colonists swap in 1~2
    // turns; was 2x2, 1x1). Unlocked by basicCrafting (research.md RES-05). Cost / work [T] 1B candidates (OQ-333);
    // gear swap = WLD-134.
    combatLocker: {
      size: { w: 2, h: 4 },
      rotatable: true,
      passable: false,
      roomBoundary: false,
      wallEmbedded: false,
      conductsPower: false,
      powerDelta: 0,
      cost: { steel: 40 },
      workTicks: 300,
      skillHurdle: 0,
      requiredResearch: 'basicCrafting',
      maxPerBase: null,
      maxHp: 150,
    },
    // PR-W3-2A MAP-58 alarm radar: ⚡[T -2 (-2~-3)] (OQ-307), 1x1, powered consumer (conducts), unlocked by
    // warningRadar. Cost / work / one per base [T] 1B candidates (OQ-334).
    alarmRadar: {
      size: { w: 1, h: 1 },
      rotatable: false,
      passable: false,
      roomBoundary: false,
      wallEmbedded: false,
      conductsPower: true,
      powerDelta: -2,
      cost: { steel: 30, parts: 3 },
      workTicks: 300,
      skillHurdle: 0,
      requiredResearch: 'warningRadar',
      maxPerBase: 1,
      maxHp: 150,
    },
  },
  demolish: {
    workRatio: 0.5,
    refundRatio: 0.5,
  },
  roofSupport: {
    rangeTiles: 6,
  },
  structureRepair: {
    speedRatio: 2,
  },
};
