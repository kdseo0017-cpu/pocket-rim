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
    },
    door: {
      layer: 'building',
      cost: { wood: 10 },
      workTicks: 200,
      skillHurdle: 0,
      passable: true,
      roomBoundary: true,
      conductsPower: true,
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
    },
    // PR-W3-1: shared large combat locker 2x2 (ORD-36, director 2026-12-08 — was 1x1). Unlocked by basicCrafting
    // (research.md RES-05). Cost / work [T] 1B candidates (OQ-333); gear swap itself is PR-W3-2.
    combatLocker: {
      size: { w: 2, h: 2 },
      rotatable: false,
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
    },
  },
  demolish: {
    workRatio: 0.5,
    refundRatio: 0.5,
  },
};
