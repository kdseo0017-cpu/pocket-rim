/**
 * PWR — power domain contract (W2-1). SSOT: `docs/spec/power.md`.
 *
 * Headless and pure (ARCH-01/03/05): no DOM, timers, randomness or global state; inputs are never mutated.
 * Every balance number comes from `PowerConfig` (src/data/powerConfig.ts) or the building registry
 * (`BuildConfig.buildings[kind].powerDelta`, src/data/buildConfig.ts).
 *
 * Per-building runtime state lives in the building's own `BuildingInstance.state` slots (MAP-51) so that removing a
 * building removes its state too (OQ-108: a deconstructed battery loses its stored energy). `readPowerSlots` gives
 * the typed view with defaults; writers return a new BuildingInstance whose `state` is `{ ...old, ...patch }`.
 */

import type {
  BuildConfig,
  BuildingId,
  BuildingInstance,
  BuildingKindId,
  MapState,
  ResourceAmounts,
  TileIndex,
} from '../map/types';

/** PWR-02 power net id: 0, 1, 2, ... in ascending order of each net's smallest tile index (ARCH-10). */
export type PowerNetId = number;

/** PWR-02 one connected component of conducting tiles. */
export interface PowerNet {
  readonly id: PowerNetId;
  readonly tileCount: number;
  /** Smallest tile index of the net (row-major first tile). */
  readonly firstTile: TileIndex;
  /**
   * Every building whose spec has `conductsPower` and whose footprint lies in this net, ascending id. A conducting
   * building's footprint always lies in exactly one net (its tiles are 4-connected and all conduct).
   */
  readonly buildingIds: readonly BuildingId[];
  /** Overhaul R3 PWR-60 `tilePower` structure tiles in this net, ascending tile index. */
  readonly tileModuleTiles: readonly TileIndex[];
  /** PWR-03: the shelter hatch tile is in this net. */
  readonly hasHatch: boolean;
  /**
   * 개편 R6 PWR-80 (revised 2026-12-18, independent review B-1): the net holds at least one battery-role building
   * (`PowerConfig.batteries`, any enabled / broken state). Only fortifications on such a net are spell platforms.
   */
  readonly hasBattery: boolean;
  /**
   * PWR-22 load-shedding reference tile: the anchor tile of the net's lowest-id building whose kind is in
   * `PowerConfig.loadShed.referenceKinds` (the power panel; `maxPerBase` 1 keeps it to one), else the hatch tile
   * when `hasHatch`, else `firstTile`.
   */
  readonly referenceTile: TileIndex;
}

/** PWR-02 derived grid cache (ARCH-13: never saved, rebuilt from the map on load and when dirtyFlags.power). */
export interface PowerGrid {
  /** Net id per tile, -1 = the tile does not conduct (PWR-01). Length width * height. */
  readonly netByTile: Readonly<Int32Array>;
  /** Ordered by id. */
  readonly nets: readonly PowerNet[];
}

/**
 * 개편 R6 PWR-80~82 powered fortification cache (derived, never saved): completed rampart / gate tiles whose tile
 * conducts power (netByTile >= 0), plus the nearest powered fortification tile within the BFS range for every tile.
 */
export interface PoweredFortCache {
  /** Powered completed rampart / gate tiles, ascending. */
  readonly poweredTiles: readonly TileIndex[];
  /** Nearest powered fortification tile within maxRangeTiles (4-dir BFS distance), -1 when none. Length width * height. */
  readonly nearestTileByTile: Readonly<Int32Array>;
  /** 4-dir BFS distance to that tile, -1 when none. Length width * height. */
  readonly distanceByTile: Readonly<Int32Array>;
}

/** 개편 R6 PWR-80~82 fortification power helpers (implemented in ./grid.ts, re-exported from ./index.ts). */
export interface FortPowerApi {
  /** Powered fortification cache (multi-source BFS from every powered rampart / gate, maxRangeTiles inclusive). */
  computePoweredFortCache(
    map: MapState,
    grid: PowerGrid,
    buildConfig: BuildConfig,
    maxRangeTiles: number,
  ): PoweredFortCache;
  /** nearestTileByTile of computePoweredFortCache (PWR-81). */
  nearestPoweredRampartByTile(
    map: MapState,
    grid: PowerGrid,
    buildConfig: BuildConfig,
    maxRangeTiles: number,
  ): Int32Array;
  /**
   * Connected fortification segment from `startTile` (PWR-82): completed rampart tiles, plus gates when includeGates,
   * in the same power net, 4-connected, up to maxLength tiles, sorted ascending. [] when startTile is not eligible.
   */
  getConnectedFortSegment(
    map: MapState,
    grid: PowerGrid,
    buildConfig: BuildConfig,
    startTile: TileIndex,
    maxLength: number,
    includeGates: boolean,
  ): readonly TileIndex[];
}

/**
 * PWR-05 typed view of the power slots of `BuildingInstance.state` (keys are exactly these field names).
 * Missing / wrongly typed slots read as the default noted on each field.
 */
export interface PowerSlots {
  /** Fuel generator: fuel units in the tank (default 0). */
  readonly fuel: number;
  /** Fuel generator: emergency overdrive toggle (default false). */
  readonly overdrive: boolean;
  /** Fuel generator: colonists refuel it automatically (default `config.autoRefuelDefault`). */
  readonly autoRefuel: boolean;
  /** Fuel generator: heat stress 0..1 (default 0). */
  readonly heat: number;
  /** Battery: stored energy in 🔋 = ⚡·game hours (default 0). */
  readonly stored: number;
  /** Durability 0..1 (default 1). Repair restores it to 1 (PWR-31). */
  readonly durability: number;
  /** Protective shutdown that needs a repair: generator overheat (PWR-14). Default false. */
  readonly broken: boolean;
  /** A repair was designated (PWR-31). Default false. */
  readonly repairRequested: boolean;
  /** Consumer: received power at the last dispatch (default false). */
  readonly powered: boolean;
  /** Consumer: cut off by load shedding at the last dispatch (default false). */
  readonly shed: boolean;
  /** Consumer: earliest tick at which a shed consumer may be powered again (PWR-23, default 0). */
  readonly restartTick: number;
  readonly hvacCooldownUntilTick: number;
  /** Producer: ⚡ produced at the last dispatch (default 0). */
  readonly output: number;
}

export type PowerSlotKey = keyof PowerSlots;

/** Role of a building in the power balance, from the registries (ARCH-18 — never from the id itself). */
export type PowerRole = 'fuelGenerator' | 'solar' | 'battery' | 'consumer' | 'none';

// ---------------------------------------------------------------------------
// Events (ARCH-12/17: identifier keys only; the world adds tick, id and causeKey 'power')
// ---------------------------------------------------------------------------

/** Anchor-tile coordinates of the building an event is about (camera jump target, UX-05). */
interface At {
  readonly x: number;
  readonly y: number;
}

export type PowerEventDraft =
  | { readonly kind: 'shelterBatteryLow'; readonly payload: { readonly hoursLeft: number } }
  | { readonly kind: 'shelterBatteryDepleted'; readonly payload: Readonly<Record<string, never>> }
  | {
      readonly kind: 'powerShed';
      readonly payload: At & { readonly buildingId: BuildingId; readonly building: BuildingKindId };
    }
  | {
      readonly kind: 'powerRestored';
      readonly payload: At & { readonly buildingId: BuildingId; readonly building: BuildingKindId };
    }
  | { readonly kind: 'generatorOutOfFuel'; readonly payload: At & { readonly buildingId: BuildingId } }
  | {
      readonly kind: 'generatorOverheatWarning';
      readonly payload: At & { readonly buildingId: BuildingId; readonly heat: number };
    }
  | { readonly kind: 'generatorOverheated'; readonly payload: At & { readonly buildingId: BuildingId } }
  | {
      readonly kind: 'batteryLow';
      readonly payload: At & { readonly buildingId: BuildingId; readonly stored: number; readonly capacity: number };
    };

export type PowerEventKind = PowerEventDraft['kind'];

// ---------------------------------------------------------------------------
// Config (values live in src/data/powerConfig.ts)
// ---------------------------------------------------------------------------

/** PWR-12/14 fuel-burning generator. Base output = the building's `powerDelta` (⚡, > 0). */
export interface FuelGeneratorSpec {
  /** Item burned as fuel (taken from the shelter storage by refuel jobs, PWR-15). */
  readonly fuelItem: 'wood';
  /** [T] tank capacity, fuel units. */
  readonly fuelCapacity: number;
  /** [T] fuel burned per game hour at normal output. */
  readonly fuelPerHour: number;
  /** [T] auto-refuel starts when fuel < fuelCapacity * refuelBelowRatio. */
  readonly refuelBelowRatio: number;
  readonly overdrive: {
    /** [T 1.4] output multiplier (⚡100 -> ⚡140, +40%). */
    readonly outputMultiplier: number;
    /** [T 2] fuel burn multiplier. */
    readonly fuelMultiplier: number;
    /** [T] heat stress gained per game hour of overdrive running. */
    readonly heatPerHour: number;
  };
  /** [T] heat stress lost per game hour when not running in overdrive. */
  readonly heatRecoveryPerHour: number;
  /** [T 0.8] warning threshold (heat >= this). Heat >= 1 = protective shutdown. */
  readonly heatWarnRatio: number;
}

/** PWR-13 solar panel. Peak output = the building's `powerDelta` (⚡160). */
export interface SolarSpec {
  /** [T 6] first hour of daylight (factor 0 at this hour). */
  readonly sunriseHour: number;
  /** [T 18] end of daylight (factor 0 at this hour). */
  readonly sunsetHour: number;
}

/**
 * PWR-16 battery (OQ-108, revised 2026-12-07 — PR-W3-0.5). Energy unit 🔋 = ⚡·game hour (1 🔋 = 1 ⚡·h).
 * Natural equilibrium ceiling under a steady surplus S ⚡: E_eq = efficiency × S / selfDischargePerHour (PWR-16).
 */
export interface BatterySpec {
  /** [F 1200] 🔋 (⚡·game hours). */
  readonly capacity: number;
  /** [F 1] charge efficiency η (stored += energy × efficiency). Discharge is lossless. */
  readonly efficiency: number;
  /**
   * [F 0.02] self-discharge ('누전') k per game hour: prorated over each integration step, before charge / discharge, every
   * battery of the kind (on, off or broken) keeps `stored × (1 − k × dtHours)`, snapped to [0, capacity] (PWR-16 / PWR-20 c).
   * An empty battery loses nothing.
   */
  readonly selfDischargePerHour: number;
  /** [T 0.2] net battery ratio at or below which `batteryLow` fires (on crossing). */
  readonly lowWarnRatio: number;
  /**
   * [F 0.20] PWR-35 base-support reserve: a combat `[기지 지원]` discharge never takes a working battery below
   * `capacity × supportReserveRatio` (battery 1200 → at most 960 🔋 per battery for combat).
   */
  readonly supportReserveRatio: number;
}

export interface PowerConfig {
  /**
   * W2-4.5 [F 1e-9] IEEE 754 boundary snap (`BOUNDARY_SNAP_EPSILON`): after an accumulate / decrement step a guarded
   * value v with |v − b| ≤ ε for one of its boundaries b is written as b exactly. Guarded: battery `stored` (0, capacity), generator `fuel` (0) — PWR-12 / PWR-20.
   */
  readonly boundarySnapEpsilon: number;
  /** PWR-10 shelter battery pack (OQ-121). */
  readonly shelterBattery: {
    /** [F 100] ⚡ supplied to the hatch net while time is left. */
    readonly output: number;
    /** [F 360] game hours (15 days = 135,000 ticks), fixed, never recharged. */
    readonly durationHours: number;
    /** [T 72, 24] `shelterBatteryLow` fires at a bucket where hoursLeft equals one of these. */
    readonly warnHoursLeft: readonly number[];
  };
  readonly fuelGenerators: Readonly<Partial<Record<BuildingKindId, FuelGeneratorSpec>>>;
  readonly solarPanels: Readonly<Partial<Record<BuildingKindId, SolarSpec>>>;
  readonly batteries: Readonly<Partial<Record<BuildingKindId, BatterySpec>>>;
  readonly lighting: {
    readonly startHour: number;
    readonly endHour: number;
    readonly tilesPerLamp: number;
    readonly powerPerLamp: number;
    readonly darkWorkMultiplier: number;
  };
  readonly loadShed: {
    /** [T 1] game hours a shed consumer stays off before it may restart (OQ-108). */
    readonly restartCooldownHours: number;
    readonly priority: Readonly<Record<PriorityKey, ShedPriority>>;
    /** [F] OQ-120: kinds whose anchor is a net's load-shedding reference tile (the power panel, ARCH-18). */
    readonly referenceKinds: readonly BuildingKindId[];
  };
  /** PWR-31 repair of a broken building. */
  readonly repair: {
    /** [T] taken from the shelter storage when the repair completes. */
    readonly cost: ResourceAmounts;
    /** [T] work (work speed 1.0 for 1 tick = 1). */
    readonly workTicks: number;
  };
  /** [T true] autoRefuel of a new fuel generator. */
  readonly autoRefuelDefault: boolean;
  /**
   * 개편 R5 PWR-72 combat locker demand (⚡) by tier (keys 1, 2, 3). `combat` = while combatPowerMode (priority
   * loadShed.priority.combatLockerCombat): T1 [F 0] · T2 [T 25] · T3 [T 45]. `craft` = peace + a crafting reservation
   * (priority combatLockerCraft): T1 [F 0] · T2 [F 20] · T3 [F 30].
   */
  readonly lockerLoad: {
    readonly combat: Readonly<Record<number, number>>;
    readonly craft: Readonly<Record<number, number>>;
  };
}

/** Rain solar effect (weatherConfig values the power hour needs). */
export interface RainPowerEffects {
  /** [T 0.8] solar output multiplier while raining (OQ-110 ③). */
  readonly solarMultiplier: number;
}

// ---------------------------------------------------------------------------
// Hourly balance (PWR-20)
// ---------------------------------------------------------------------------

export interface PowerHourInput {
  /** Current map (buildingsById, structures.roof, hatchIndex, width). */
  readonly map: MapState;
  /** Grid of this map (PWR-02). */
  readonly grid: PowerGrid;
  /** The tick being simulated (a `power` bucket tick, WLD-17). */
  readonly tick: number;
  /** Calendar hour 0..23 at `tick` (WLD-16 `getGameTime(tick).hour`). */
  readonly hourOfDay: number;
  /** Rain is falling at `tick` (TMP-05). */
  readonly raining: boolean;
  /** [F 375] ticks per game hour. */
  readonly ticksPerGameHour: number;
}

export interface PowerHourConfig {
  readonly power: PowerConfig;
  readonly build: BuildConfig;
  readonly rain: RainPowerEffects;
}

export interface PowerHourResult {
  /**
   * `map.buildingsById` with the slots this hour changed. The same object when nothing changed; unchanged
   * buildings keep their object (ARCH-03).
   */
  readonly buildingsById: Readonly<Record<BuildingId, BuildingInstance>>;
  /** In emission order (PWR-20 step order). */
  readonly events: readonly PowerEventDraft[];
}

// ---------------------------------------------------------------------------
// Base support discharge (PWR-35, PR-W3-0.5 — the combat `[기지 지원]` draws fixed 🔋 from the batteries)
// ---------------------------------------------------------------------------

/** PWR-35 rejection keys (ARCH-17: keys only). */
export type SupportDischargeRejectReason =
  /** `amount` is not a finite number > 0. */
  | 'invalidAmount'
  /** `amount` > getSupportAvailableEnergy (no partial discharge). */
  | 'insufficientEnergy';

export type SupportDischargeResult =
  | {
      readonly ok: true;
      /** `map.buildingsById` with the discharged batteries replaced (unchanged buildings keep their object). */
      readonly buildingsById: Readonly<Record<BuildingId, BuildingInstance>>;
      /** === the requested amount (🔋). */
      readonly spent: number;
      /** getSupportAvailableEnergy of the map after the discharge (🔋). */
      readonly remainingAvailable: number;
    }
  | {
      readonly ok: false;
      readonly reason: SupportDischargeRejectReason;
      /** `map.buildingsById` itself (=== — nothing discharged). */
      readonly buildingsById: Readonly<Record<BuildingId, BuildingInstance>>;
      /** getSupportAvailableEnergy of the (unchanged) map (🔋). */
      readonly available: number;
    };

/** PWR-40 HUD summary (UX-02 `⚡ 사용/총`), derived from the last balance — never saved. */
export interface PowerSummary {
  /** ⚡ produced at the last balance: shelter battery (when time is left) + every producer's `output`. */
  readonly supply: number;
  /** ⚡ drawn by consumers that are `powered`. */
  readonly demand: number;
  /** Σ stored of every working battery (enabled, not broken), ⚡·h. */
  readonly stored: number;
  /** Σ capacity of those batteries, ⚡·h. */
  readonly capacity: number;
  /** Consumers currently `shed`. */
  readonly shedCount: number;
  /** Buildings currently `broken`. */
  readonly brokenCount: number;
  /** PWR-10 shelter battery hours left. */
  readonly shelterHoursLeft: number;
}

// ---------------------------------------------------------------------------
// Public API (implemented under ./, re-exported from ./index.ts)
// ---------------------------------------------------------------------------

export interface PowerApi {
  /**
   * PWR-01: tile `index` conducts iff its `building` layer structure, `floor` layer structure or `wire` layer
   * structure has `conductsPower` (BuildConfig.structures), or a completed building covering it
   * (`map.buildingIdByTile`) has `conductsPower`, or it is `map.hatchIndex`. Roofs never conduct (their spec says so).
   */
  conductsAt(map: MapState, index: TileIndex, buildConfig: BuildConfig): boolean;

  /**
   * PWR-02: 4-direction connected components of conducting tiles. Net ids 0, 1, 2, ... in ascending order of each
   * net's smallest tile (row-major scan, BFS neighbour order up, left, right, down — ARCH-09/10). Fills
   * `buildingIds`, `hasHatch` and `referenceTile` (PowerNet, `config.loadShed.referenceKinds`). Pure; `netByTile` is
   * a new Int32Array.
   */
  computePowerGrid(map: MapState, buildConfig: BuildConfig, config: PowerConfig): PowerGrid;

  /** PWR-04: the building's role (fuelGenerator / solar / battery from PowerConfig, consumer = dynamic hvac or powerDelta < 0). */
  getPowerRole(kind: BuildingKindId, config: PowerConfig, buildConfig: BuildConfig): PowerRole;

  /** PWR-05 typed slots with defaults (see PowerSlots). Never throws. */
  readPowerSlots(building: BuildingInstance, config: PowerConfig): PowerSlots;

  /** PWR-05: a new instance whose state is `{ ...building.state, ...patch }` (building itself when nothing changes). */
  writePowerSlots(building: BuildingInstance, patch: Partial<PowerSlots>): BuildingInstance;

  /**
   * PWR-10: max(0, durationHours - floor(tick / ticksPerGameHour)). The shelter battery supplies the hatch net iff
   * this is > 0.
   */
  shelterBatteryHoursLeft(tick: number, ticksPerGameHour: number, config: PowerConfig): number;

  /**
   * PWR-13: sin(pi * (hour - sunriseHour) / (sunsetHour - sunriseHour)) for sunriseHour <= hour <= sunsetHour,
   * else 0 (so exactly 1 at the midpoint, 0 at both ends and at night). `hour` = calendar hour 0..23.
   */
  solarFactor(hour: number, spec: SolarSpec): number;

  /**
   * PWR-22: the load-shedding order of `buildingIds` (consumers of one net), first = shed first:
   * Priority descending, Manhattan distance descending, then larger anchor tile index first
   * (row-major reverse: larger y, then larger x). Unknown ids are dropped. Pure (input not sorted in place).
   */
  getShedOrder(
    buildingIds: readonly BuildingId[],
    referenceTile: TileIndex,
    map: MapState,
    config: PowerConfig,
  ): readonly BuildingId[];

  /** PWR-20 hourly test / bench adapter. Production uses dispatchPower. */
  runPowerHour(input: PowerHourInput, config: PowerHourConfig): PowerHourResult;

  /**
   * PWR-35: over every working battery of the map (role battery, enabled, not broken — any net):
   * max(0, Σ stored − Σ capacity × supportReserveRatio) in 🔋. Pure.
   */
  getSupportAvailableEnergy(map: MapState, config: PowerConfig, buildConfig: BuildConfig): number;

  /**
   * PWR-35: spend exactly `amount` 🔋 from the working batteries, or nothing. `amount` not finite or <= 0 →
   * `invalidAmount`; `amount` > getSupportAvailableEnergy → `insufficientEnergy` (both: buildingsById === map's).
   * Otherwise water-filling over each working battery's givable energy g = max(0, stored − capacity ×
   * supportReserveRatio): ascending g (ties id ascending), the k-th of n gives min(g, remaining / (n − k)); stored is
   * snapped to [0, capacity] (boundarySnapEpsilon). Pure: the input map is never mutated.
   */
  dischargeBatteriesForSupport(
    map: MapState,
    amount: number,
    config: PowerConfig,
    buildConfig: BuildConfig,
  ): SupportDischargeResult;

  /** PWR-40. */
  getPowerSummary(
    map: MapState,
    tick: number,
    ticksPerGameHour: number,
    config: PowerConfig,
buildConfig: BuildConfig,
    realtime?: RealtimeLoads,
  ): PowerSummary;
}

export interface RealtimeLoads {
 readonly hvacCoverage: import('../temp/types').HvacCoverageCache;
 readonly functionalRooms: import('../map/types').FunctionalRoomCache;
 readonly roomLights: RoomLightCache;
}

export type PowerConsumerTarget =
  | { readonly kind: 'building'; readonly buildingId: BuildingId; readonly tile: TileIndex }
  | { readonly kind: 'tileModule'; readonly tile: TileIndex; readonly structureKind: 'freezerRack' | 'mushroomRack' }
  | { readonly kind: 'roomLight'; readonly roomId: number; readonly tile: TileIndex };
export type ShedPriority = 0 | 1 | 2 | 3 | 4 | 5;
export type PriorityKey = 'combatLockerCombat' | 'oldWorldRelay' | 'autoTurret' | 'alarmRadar' | 'hvac'
  | 'freezerRack' | 'mushroomRack' | 'electricStove' | 'researchBench' | 'combatLockerCraft' | 'roomLight';
export interface PowerConsumer {
  readonly target: PowerConsumerTarget;
  readonly priority: ShedPriority;
  readonly demand: number;
}
export type PowerDispatchMode = 'integrate' | 'dispatchOnly';
export type RoomLightCache = Readonly<Record<number, { readonly powered: boolean; readonly restartTick: number }>>;
/** Overhaul R3 PWR-60 one tile module's power state (`world.tileModulePower["<tile>"]`). */
export interface TileModulePowerState {
  readonly powered: boolean;
  /** Integer >= 0; after a shed the module stays off while tick < restartTick (0 = no lock). */
  readonly restartTick: number;
}
/** Overhaul R3 PWR-60 every `tilePower` tile's last dispatch result; a tilePower tile without an entry = not powered. */
export type TileModulePowerCache = Readonly<Record<string, TileModulePowerState>>;
export interface PowerDispatchInput extends Omit<PowerHourInput, 'raining'> {
  readonly mode: PowerDispatchMode;
  readonly ticksPerStep: number;
  readonly weather: import('../temp/types').WeatherKind;
  readonly hvac: import('../temp/types').HvacCoverageCache;
  readonly rooms: import('../map/types').FunctionalRoomCache;
  readonly lights: RoomLightCache;
  /**
   * PWR-41 / 개편 R5 PWR-70: the world's `combat.combatPowerMode` (R2 left it fixed false). true => room lights off,
   * priority-4 building consumers stopped (PWR-71), combat lockers at their combat demand (PWR-72).
   */
  readonly combatPowerMode: boolean;
  /**
   * 개편 R5 PWR-72 ids of the combat lockers whose craft slot is reserved by >= 1 colonist (`craftSlot:<id>:<slot>`,
   * computed by the world — WLD-206). Absent / [] = none crafting.
   */
  readonly craftingLockerIds?: readonly BuildingId[];
  /** Overhaul R3 PWR-60 previous tile module states (restart locks). */
  readonly tileModules: TileModulePowerCache;
}
export interface PowerDispatchResult extends PowerHourResult {
  readonly lights: RoomLightCache;
  /**
   * Overhaul R3 PWR-60 one entry per `tilePower` tile of a net (structure on `map.structures.building` with
   * `tilePower`): powered = in a net, not in `map.disabledTileModules`, tick >= restartTick and not shed by the single
   * loadShed pass (target `tileModule`, priority = loadShed.priority[tilePower.shedKey], demand = tilePower.demand).
   * A shed module gets restartTick = tick + ceil(restartCooldownHours × tph). Entries of vanished tiles are dropped.
   */
  readonly tileModules: TileModulePowerCache;
  readonly hvacDirty: boolean;
}
export interface RealtimePowerApi {
  dispatchPower(input: PowerDispatchInput, config: {
    readonly power: PowerConfig; readonly build: BuildConfig; readonly weather: import('../temp/types').WeatherConfig;
  }): PowerDispatchResult;
  loadShed(consumers: readonly PowerConsumer[], available: number, referenceTile: TileIndex,
    width: number): readonly PowerConsumerTarget[];
  darknessMultiplier(hour: number, lit: boolean, activity: 'domestic' | 'combat' | 'firstAid' | 'treatment',
    lighting: PowerConfig['lighting']): number;
}

// ---------------------------------------------------------------------------
// 개편 R5 combat locker load (PWR-70~74). A separate interface so the existing conformance keeps compiling; implemented
// in ./lockerLoad.ts, re-exported from ./index.ts. dispatchPower (RealtimePowerApi) applies these rules:
// - getPowerRole: `dynamicLoad: 'combatLocker'` => 'consumer'.
// - PWR-71: combatPowerMode true => every building consumer whose shed priority (loadShed.priority[kind], or for a combat
//   locker getCombatLockerLoad(...).priority) is 4 gets { powered: false, shed: false } (restartTick untouched) and is
//   neither a loadShed candidate nor counted in the demand. Back to false => an ordinary candidate at the next dispatch.
// - PWR-72: a combat locker's demand / priority = getCombatLockerLoad(getHubTier(b), combatPowerMode,
//   craftingLockerIds includes b.id, config). Demand 0 => { powered: false, shed: false }, not a candidate. Otherwise a
//   loadShed candidate like any building consumer (enabled / broken / restart-lock rules unchanged).
// ---------------------------------------------------------------------------

/** PWR-72 a combat locker's current load. */
export interface CombatLockerLoad {
  /** ⚡ demand (>= 0). */
  readonly demand: number;
  readonly priority: ShedPriority;
}

export interface CombatLockerPowerApi {
  /**
   * PWR-72. combatPowerMode => { demand: lockerLoad.combat[tier] ?? 0, priority: loadShed.priority.combatLockerCombat };
   * else crafting => { demand: lockerLoad.craft[tier] ?? 0, priority: combatLockerCraft }; else { demand: 0, priority:
   * combatLockerCraft }.
   */
  getCombatLockerLoad(tier: number, combatPowerMode: boolean, crafting: boolean, config: PowerConfig): CombatLockerLoad;

  /** PWR-74 the locker received power at the last dispatch = readPowerSlots(building, config).powered. */
  isCombatLockerPowered(building: BuildingInstance, config: PowerConfig): boolean;
}
