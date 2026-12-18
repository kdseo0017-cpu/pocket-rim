import type { BuildConfig, ResourceAmounts, StructureSpec } from '../sim/map/types';

/**
 * Construction registry (GDD Block 3-6 tier 0: wall, door, basic floor, roof designation, wire) and the week-2
 * building registry (MAP-50). SSOT: `docs/spec/map.md` §6 (MAP-20, MAP-25, MAP-26, MAP-50).
 *
 * OQ-106 (2026-11-30): week 1 registers wall / door / floor / roof; W2-0 adds the outdoor power wire (MAP-55,
 * GDD tier 0 "전선") and the week-2 buildings (metadata; power / temperature / food / research logic is W2-1~5).
 *
 * Structural rules (contract, not balance): wall/door = building layer and room boundary, only the
 * wall blocks movement, the roof needs no material ("지붕 지정"), the wire has its own layer.
 * OQ-120 (2026-12-02): walls, floors, doors, wires and powered buildings conduct power; roofs and beds
 * do not.
 *
 * GDD (Block 1 power table, research tree; ⚡ values are GDD 잠정 기준):
 * - power panel 1x1, one per base, ⚡0, tier 0 / research bench (기초 연구대) ⚡20 tier 0 / bed tier 0
 *   (overhaul R0 deletes the lamp, the table and the sandbag)
 * - wood generator ⚡+100 (목재 화력 발전) / solar panel ⚡+160 daytime peak (태양광 발전) / battery ⚡0
 *   (unlocked with 태양광 발전 — 풍력 is week 4, OQ-125) / hvac (냉·난방 공조) /
 *   electric stove ⚡-30 (전기 조리)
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
 *   (≈ 6 s) · barricade 600 (2x wall, ≈ 20 s) · (firing platform 150 — removed in S2) · every building 150 (half a
 *   wall; one HP pool per building). Floor / roof / wire have no HP (interpretation a). Rampart / gate values = S2.
 * - door enemyPassable false: colonists walk through, enemies must break it (interpretation c′).
 * - roof supports: wall · door (+ the rock objects in mapConfig); range [T 6]
 *   Euclidean tiles (OQ-336 decision 5).
 * - structure repair speed ratio [T 2] (full repair = half the build work, interpretation d / WLD-151).
 *
 * PR-S S2 (OQ-336 decisions 6 · 7 · 8 · 9 + added decision D, director message Y 2026-12-14 — MAP-75 / 78):
 * - the firing platform is removed (the rampart top inherits its stand cover / accuracy bonus, CMB-12).
 * - ramparts 방벽 / gates 성문 per material tier, upgraded by ADDING material (wood → +stone → +steel). [T] 1A
 *   candidates (used without director confirmation, message Y): maxHp 1500 / 3000 / 6000 (5 · 10 · 20 x a wall —
 *   ≈ 48 · 97 · 194 s under the 3-raider ≈ 31 /s focus), wood rampart wood 4 · work 100 per tile (a 2-thick ring of
 *   ≈ 180 tiles = wood 720), stone upgrade stone 6 · work 120, steel upgrade steel 4 · work 160. Gate cost = the
 *   same-tier rampart cost × gateCostMultiplier [T 2] (decision 7 "재료는 더 든다"), same work and HP (interpretation o).
 * - every fortification: passable (colonists walk the top / through the gate), enemyPassable false (enemies break it),
 *   not a room boundary (a walled courtyard stays outdoors), conducts power from the wood tier (decision 9), roof
 *   support (MAP-72), defence (STY-30), skill hurdle 0. Research: the wood / stone tiers need none (decision 6
 *   "어디든, 처음부터"); the steel tier is behind baseDefense (2026-12-14 correction, revamp spec Q10).
 */
const GATE_COST_MULTIPLIER = 2;

const RAMPART_WOOD_COST: ResourceAmounts = { wood: 4 };
const RAMPART_STONE_COST: ResourceAmounts = { stone: 6 };
const RAMPART_STEEL_COST: ResourceAmounts = { steel: 4 };

/** Gate cost of a tier = that tier's rampart cost × GATE_COST_MULTIPLIER, per resource (MAP-75). */
function gateCost(rampartCost: ResourceAmounts): ResourceAmounts {
  const out: Partial<Record<keyof ResourceAmounts, number>> = {};
  for (const [resource, amount] of Object.entries(rampartCost)) {
    out[resource as keyof ResourceAmounts] = (amount ?? 0) * GATE_COST_MULTIPLIER;
  }
  return out;
}

/** Properties shared by every rampart / gate (MAP-75) — structural, not balance (the steel tier overrides the research). */
const FORTIFICATION_BASE = {
  layer: 'building',
  skillHurdle: 0,
  passable: true,
  roomBoundary: false,
  conductsPower: true,
  requiredResearch: null,
  defense: true,
  enemyPassable: false,
  roofSupport: true,
} as const satisfies Partial<StructureSpec>;

/** Overhaul R3 MAP-110 field tile [F]: cost {} · work 0 · no maxHp · not conducting (SSOT Q2-1). */
const FIELD_BASE = {
  layer: 'building',
  cost: {},
  workTicks: 0,
  skillHurdle: 0,
  passable: true,
  roomBoundary: false,
  conductsPower: false,
  fieldSite: true,
} as const;

/** Overhaul R3 MAP-110 rack tile: passable shelf on the building layer, maxHp [T 80]. */
const RACK_BASE = {
  layer: 'building',
  skillHurdle: 0,
  passable: true,
  roomBoundary: false,
  maxHp: 80,
} as const;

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
    // (OQ-334). barricade = baseDefense (overhaul R0 deletes the sandbag). (PR-S S2: the firing
    // platform row is removed — OQ-336 decision 8.)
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
    // PR-S S2 MAP-75 ramparts (raised, two-tile thick lines) and gates (2x2, ground) per material tier.
    rampartWood: { ...FORTIFICATION_BASE, fortification: 'rampart', cost: RAMPART_WOOD_COST, workTicks: 100, maxHp: 1500 },
    rampartStone: {
      ...FORTIFICATION_BASE,
      fortification: 'rampart',
      upgradeOf: 'rampartWood',
      cost: RAMPART_STONE_COST,
      workTicks: 120,
      maxHp: 3000,
    },
    rampartSteel: {
      ...FORTIFICATION_BASE,
      fortification: 'rampart',
      upgradeOf: 'rampartStone',
      // 2026-12-14 correction (revamp spec Q10 "baseDefense: T2 강철 방벽"): only the steel tier is research-gated.
      requiredResearch: 'baseDefense',
      cost: RAMPART_STEEL_COST,
      workTicks: 160,
      maxHp: 6000,
    },
    gateWood: { ...FORTIFICATION_BASE, fortification: 'gate', cost: gateCost(RAMPART_WOOD_COST), workTicks: 100, maxHp: 1500 },
    gateStone: {
      ...FORTIFICATION_BASE,
      fortification: 'gate',
      upgradeOf: 'gateWood',
      cost: gateCost(RAMPART_STONE_COST),
      workTicks: 120,
      maxHp: 3000,
    },
    gateSteel: {
      ...FORTIFICATION_BASE,
      fortification: 'gate',
      upgradeOf: 'gateStone',
      requiredResearch: 'baseDefense',
      cost: gateCost(RAMPART_STEEL_COST),
      workTicks: 160,
      maxHp: 6000,
    },
    // Overhaul R3 MAP-110 1×1 module tiles (row drag placement, building layer, passable, not a room boundary).
    // Fields [F]: cost {} · work 0 · no maxHp (never attacked) · no power — placed instantly (MAP-111).
    riceField: { ...FIELD_BASE, crop: 'rice' },
    sweetPotatoField: { ...FIELD_BASE, crop: 'sweetPotato' },
    // Racks: cost / work / HP [T] (message AF 1A), conduct / power / research [F] (SSOT Q2-1 · Q10-3).
    storageRack: {
      ...RACK_BASE,
      cost: { wood: 10 },
      workTicks: 60,
      conductsPower: false,
      shelf: { perishableRank: 1, nonPerishableRank: 2, cooling: false },
      roomFixture: 'other',
    },
    freezerRack: {
      ...RACK_BASE,
      cost: { steel: 10, parts: 1 },
      workTicks: 120,
      conductsPower: true,
      requiredResearch: 'climateControl',
      shelf: { perishableRank: 3, nonPerishableRank: null, cooling: true },
      tilePower: { demand: 4, shedKey: 'freezerRack', manualToggle: false },
      roomFixture: 'freezerRack',
    },
    mushroomRack: {
      ...RACK_BASE,
      cost: { wood: 10, steel: 5 },
      workTicks: 100,
      conductsPower: true,
      crop: 'mushroom',
      tilePower: { demand: 10, shedKey: 'mushroomRack', manualToggle: true },
      roomFixture: 'other',
    },
  },
  buildings: {
    powerPanel: {
      size: { w: 1, h: 1 },
      rotatable: false,
      passable: false,
      roomBoundary: false,
      conductsPower: true,
      powerDelta: 0,
      cost: { steel: 10 },
      workTicks: 100,
      skillHurdle: 0,
      requiredResearch: 'woodFiredPower',
      maxPerBase: 1,
      // 개편 R5 MAP-120: maxHp is kept for the type only — invulnerable buildings have no HP feature (MAP-121).
      maxHp: 150,
      // 개편 R5 MAP-120 [F] (SSOT Q7-1 "상징 건물"): never damaged, never demolished — only [이설].
      invulnerable: true,
      relocatableOnly: true,
    },
    woodGenerator: {
      size: { w: 2, h: 2 },
      rotatable: false,
      passable: false,
      roomBoundary: false,
      conductsPower: true,
      powerDelta: 100,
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
      conductsPower: true,
      powerDelta: 160,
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
      conductsPower: true,
      powerDelta: 0,
      cost: { steel: 30, parts: 3 },
      workTicks: 300,
      skillHurdle: 0,
      requiredResearch: 'woodFiredPower',
      maxPerBase: null,
      maxHp: 150,
    },
    hvac: {
      roomFixture: 'hvac',
      dynamicLoad: 'hvac',
      size: { w: 1, h: 1 },
      rotatable: false,
      passable: false,
      roomBoundary: false,
      conductsPower: true,
      requiresIndoorFloor: true,
      // Dynamic demand is supplied by HvacCoverageCache.
      powerDelta: 0,
      cost: { steel: 20, parts: 1 },
      workTicks: 200,
      skillHurdle: 0,
      requiredResearch: 'climateControl',
      maxPerBase: null,
      maxHp: 150,
    },
    electricStove: {
      roomFixture: 'electricStove',
      size: { w: 2, h: 1 },
      rotatable: true,
      passable: false,
      roomBoundary: false,
      conductsPower: true,
      powerDelta: -30,
      cost: { steel: 30, parts: 2 },
      workTicks: 300,
      skillHurdle: 0,
      requiredResearch: 'electricCooking',
      maxPerBase: null,
      maxHp: 150,
    },
    researchBench: {
      roomFixture: 'researchBench',
      size: { w: 2, h: 1 },
      rotatable: true,
      passable: false,
      roomBoundary: false,
      conductsPower: true,
      powerDelta: -20,
      cost: { wood: 40, steel: 10 },
      workTicks: 300,
      skillHurdle: 0,
      requiredResearch: null,
      maxPerBase: null,
      maxHp: 150,
    },
    bed: {
      roomFixture: 'bed',
      size: { w: 1, h: 2 },
      rotatable: true,
      passable: true,
      roomBoundary: false,
      conductsPower: false,
      powerDelta: 0,
      cost: { wood: 30 },
      workTicks: 200,
      skillHurdle: 0,
      requiredResearch: null,
      maxPerBase: null,
      maxHp: 150,
    },
    medicalBed: {
      roomFixture: 'medicalBed',
      size: { w: 1, h: 2 },
      rotatable: true,
      passable: true,
      roomBoundary: false,
      conductsPower: false,
      powerDelta: 0,
      cost: { wood: 20, steel: 20, textile: 10 },
      workTicks: 200,
      skillHurdle: 0,
      requiredResearch: null,
      maxPerBase: null,
      maxHp: 150,
    },

    // Shared large combat locker (ORD-36): PR-W3-2A 2x4, rotatable (director 2026-12-08 — 8 colonists swap in 1~2
    // turns; was 2x2, 1x1). Tier 0 (research.md RES-05). Cost / work [T] 1B candidates (OQ-333);
    // gear swap = WLD-134.
    // 개편 R5 MAP-120 / PWR-72 [F] SSOT Q7-1 / Q10-3: T1 = wood 20 + stone 10, tier 0, one per base, the symbolic hub
    // (invulnerable · relocatableOnly), conducts power (T2+ draws ⚡ through it — dynamicLoad 'combatLocker').
    combatLocker: {
      size: { w: 2, h: 4 },
      rotatable: true,
      passable: false,
      roomBoundary: false,
      conductsPower: true,
      powerDelta: 0,
      dynamicLoad: 'combatLocker',
      cost: { wood: 20, stone: 10 },
      // [T 300] kept from PR-W3-2A.
      workTicks: 300,
      skillHurdle: 0,
      requiredResearch: null,
      maxPerBase: 1,
      maxHp: 150,
      invulnerable: true,
      relocatableOnly: true,
      // 개편 R5 MAP-125 / WLD-201: tier 1 + two empty craft slots at completion.
      initialState: {
        tier: 1,
        craft0Recipe: null,
        craft1Recipe: null,
        craft0Count: 0,
        craft1Count: 0,
        craft0WorkDone: 0,
        craft1WorkDone: 0,
      },
    },
    // PR-W3-2A MAP-58 alarm radar: ⚡[T -2 (-2~-3)] (OQ-307), 1x1, powered consumer (conducts), unlocked by
    // warningRadar. Cost / work / one per base [T] 1B candidates (OQ-334).
    alarmRadar: {
      size: { w: 1, h: 1 },
      rotatable: false,
      passable: false,
      roomBoundary: false,
      conductsPower: true,
      powerDelta: -20,
      cost: { steel: 30, parts: 3 },
      workTicks: 300,
      skillHurdle: 0,
      requiredResearch: 'warningRadar',
      maxPerBase: 1,
      maxHp: 150,
    },
    // 개편 R7 MAP-127 old-world relay: [F] ⚡100 while activated (SSOT Q10-1), loadShed priority 1 (powerConfig);
    // [T] 2x2, cost / work / HP (R7 1B candidates). latchActivation: completes off, [가동] only, never off again (MAP-128).
    oldWorldRelay: {
      size: { w: 2, h: 2 },
      rotatable: false,
      passable: false,
      roomBoundary: false,
      conductsPower: true,
      powerDelta: -100,
      cost: { steel: 60, parts: 12, textile: 10 },
      workTicks: 1200,
      skillHurdle: 0,
      requiredResearch: 'oldWorldRelay',
      maxPerBase: 1,
      maxHp: 400,
      latchActivation: true,
    },
  },
  demolish: {
    workRatio: 0.5,
    refundRatio: 0.5,
  },
  roofSupport: {
    rangeTiles: 6,
  },
  gateCostMultiplier: GATE_COST_MULTIPLIER,
  // 개편 R5 MAP-123 [T 0.5]: moving a hub costs no material, half its build work.
  relocation: {
    workRatio: 0.5,
  },
  // 개편 R5 MAP-125 (SSOT Q7-1 / Q10-3): T2 = stone + steel [T 20 / 30], never parts [F], after the power panel [F];
  // T3 (act 2) is listed for the save shape only [T] — maxTierAct1 [T 2] stops it.
  lockerTiers: {
    kinds: ['combatLocker'],
    maxTierAct1: 2,
    requiresPowerPanelTiers: [2],
    tiers: {
      2: { cost: { stone: 20, steel: 30 }, workTicks: 300 },
      3: { cost: { stone: 30, steel: 50 }, workTicks: 400 },
    },
  },
  structureRepair: {
    speedRatio: 2,
  },
};
