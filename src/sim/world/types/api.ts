import type { AmmoKindId } from '../../combat/types';
import type { ColonistProfile, ScheduleSlot, SkillId, SkillTalent, SkillTalents } from '../../ai/types';
import type { HealthState } from '../../health/types';
import type { ItemKindId } from '../../items/types';
import type { BuildingId, GaitMode, MapState, MovementConfig, TileIndex } from '../../map/types';
import type { MoodFactor, MoodFactorInput } from '../../mood/types';
import type { NeedsActivity, SleepSurface } from '../../needs/types';
import type { FoodPolicy, OrdersGrid } from '../../orders/types';
import type { SimCommand } from './commands';
import type {
  CalendarConfig,
  GameTime,
  HourlyBucketId,
  HourlyConfig,
  RealtimeBucketId,
  RealtimeConfig,
  SimConfig,
  WorkConfig,
  WorldConfig,
} from './config';
import type { ColonistId, ItemId, Skills, Vec2, WorkTypeId } from './entities';
import type { SimEvent } from './events';
import type { Job, TravelCharacter } from './jobs';
import type { RleLayer, SaveEnvelope, SaveFile } from './save';
import type { CombatNavCache, NavCache, WorldCombatState, WorldState } from './state';

// ---------------------------------------------------------------------------
// Public API contract (implemented under ./, re-exported from ./index.ts)
// ---------------------------------------------------------------------------

export interface StepResult {
  readonly world: WorldState;
  readonly events: readonly SimEvent[];
}

export interface ColonistSpawnSpec {
  readonly position: Vec2;
  readonly skills: Skills;
  readonly health: HealthState;
  /** WLD-21 (W2-3) AI-30 talents; absent = every skill 'none'. */
  readonly talents?: SkillTalents;
  /** WLD-21 (W2-3) AI-31 profile; absent = null (no generation info). */
  readonly profile?: ColonistProfile | null;
}

export interface WorldApi {
  /**
   * WLD-20. seed = `seed >>> 0`, tick 0, not paused, speed = speedOptions[0], dirtyFlags all false with rooms + nav
   * computed, storageFreshness {}, nextEventSeq 1, eventLog [], powerGrid = computePowerGrid(map, build, power),
   * Clear weather and a zero thermal buffer at tick 0.
   * W2-2: storage = config.world.startingStorage (preservedMeal 15 included), needsById = createNeedsState() per
   * colonist, foodPolicyById {}, cropsByTile {}, berryRegrowByTile {},
   * billsByBuildingId {}, nextBillSeq 1.
   * W2-3 (WLD-20, AI-31/32): after generateMap the same mapGen stream generates config.world.colonistCount colonists in
   * order (c1, c2, c3): each = generateColonistProfile(stream) -> spawnColonist with its skills / talents / profile
   * (the stream continues from one colonist to the next; world.rng.mapGen = the state after the last colonist).
   * activityPolicyById {} (everyone 'normal'), XP all 0, workedSkillsById {} per colonist.
   * Overhaul R0 (WLD-20, MAP-90): the map is the generateMap 120x90 open map (no canyon / layout meta); colonists
   * start at the hatch in the map centre.
   */
  createWorld(seed: number, config: SimConfig): WorldState;

  /**
   * WLD-10/11: exactly one tick (plus WLD-14 skipped ticks). Every simulated tick ends with the WLD-70 stage-6
   * selective rebuild, except deferred HVAC invalidation after load shedding. Stage 6 also
   * numbers the tick's events (WLD-18) and appends the non-excluded ones to eventLog (WLD-19); the returned `events`
   * carry their ids (all of them, excluded kinds included).
   *
   * WLD-180: commands dispatch at zero dt. Rebuild dirty caches before the realtime buckets.
   * Power integrates at offset 0, residual heat and exposure at offset 5. Weather rolls hourly.
   * A shed hvac only invalidates coverage for the next tick, never the current dispatch.
   */
  stepWorld(world: WorldState, commands: readonly SimCommand[], config: SimConfig): StepResult;

  /**
   * WLD-17: true iff `tick mod ticksPerGameHour === hourlyOffsets[bucket]` (`tick` = the tick being simulated, an
   * integer >= 0). Every bucket is due exactly once per game hour and no two buckets share a tick.
   */
  isHourlyDue(tick: number, bucket: HourlyBucketId, config: HourlyConfig): boolean;

  /**
   * Overhaul R0 WLD-165: true iff `tick mod realtime.ticksPerStep === realtime.offsets[bucket]` (`tick` an integer
   * >= 0). Every bucket is due exactly once per step; no two buckets share a tick. Interface only in R0.
   */
  isRealtimeDue(tick: number, bucket: RealtimeBucketId, config: RealtimeConfig): boolean;

  /**
   * WLD-19: `[...log, ...kept]` (kept = `events` whose kind is not in EVENT_LOG_EXCLUDED_KINDS, order kept) pruned
   * for the stage-6 tick `tick`: keep only events with `tick - event.tick < maxAgeHours * ticksPerGameHour`, then only
   * the last `maxEntries`. Returns `log` itself when nothing is kept and nothing is pruned. Pure.
   */
  appendEventLog(log: readonly SimEvent[], events: readonly SimEvent[], tick: number, config: WorldConfig): readonly SimEvent[];

  /**
   * WLD-94: puts `amount` (integer >= 1) of `itemKind` into the shelter storage: `storage[itemKind] += amount`; for a
   * perishable kind `storageFreshness[itemKind]` becomes the count-weighted average of the stored and the deposited
   * freshness (the deposit alone when nothing was stored). The shelter has no stack limit. Pure.
   */
  depositToStorage(
    world: WorldState,
    itemKind: ItemKindId,
    amount: number,
    freshness: number | null,
    config: SimConfig,
  ): WorldState;

  /**
   * WLD-21. New id "c" + nextColonistSeq; lifeById 'active'; default priorities; no job/carry; empty path;
   * W2-2: needsById = createNeedsState() (no foodPolicyById entry = default policy).
   * W2-3: skillTalentsById = spec.talents ?? every skill 'none', skillXpById = every skill 0, profileById = spec.profile ??
   * null, workedSkillsById = {}; no activityPolicyById entry (normal activity).
   */
  spawnColonist(
    world: WorldState,
    spec: ColonistSpawnSpec,
    config: SimConfig,
  ): { readonly world: WorldState; readonly colonistId: ColonistId };

  /**
   * WLD-21 + WLD-51. Unknown id => world unchanged. W2-2: also deletes needsById / foodPolicyById entries. W2-3: also
   * activityPolicyById / skillTalentsById / skillXpById / profileById / workedSkillsById entries.
   */
  removeColonist(world: WorldState, colonistId: ColonistId): WorldState;

  /** Tile index of floor(x), floor(y) (WLD-22). */
  getColonistTile(world: WorldState, colonistId: ColonistId): TileIndex;

  /**
   * WLD-46 / WLD-174 (overhaul R1) with no percentage modifiers:
   * max(minWorkSpeed, workSpeedBySkillLevel[skillLevel] × (1 − injuryWorkPenalty)), injuryWorkPenalty =
   * evaluateHealth(...).injuryEffect.workSpeed (arm 0.15, else 0). Replaces the deleted capacities argument.
   */
  getWorkSpeed(skillLevel: number, injuryWorkPenalty: number, config: WorkConfig): number;

  /**
   * WLD-30 / WLD-174 (overhaul R1): `getGaitTilesPerTick(gait, config) × (1 − injuryMovePenalty) × tileSpeed`,
   * multiplied in that order. injuryMovePenalty = evaluateHealth(...).injuryEffect.moveSpeed (leg 0.25 · rib 0.10, else
   * 0) — replaces painPenalty.moveSpeed × capacities.moving. No % modifiers here (malnutrition NDS-42 and rain are
   * applied by the caller, ARCH-11). Injuries slow the same gait down; they never change it (principle ⑦).
   */
  getMoveSpeed(injuryMovePenalty: number, tileSpeed: number, gait: GaitMode, config: MovementConfig): number;

  /**
   * WLD-171 (overhaul R1) derived query: colonistIds is not empty and every lifeById value is 'incapacitated'.
   * The app shows the defeat banner while this holds (WLD-176) — a loaded defeated save shows it too.
   */
  isColonyDefeated(world: WorldState): boolean;

  /**
   * WLD-70/73 nav cache (TypedArrays) for the current map (ignores dirtyFlags). PR-R: regionByTile = computeRegions
   * (PTH-10 strongly connected regions), regionGraph = computeRegionGraph(nav, regionByTile) (PTH-11).
   */
  buildNav(map: MapState, config: SimConfig): NavCache;

  /** WLD-16. hoursPerGameDay * ticksPerGameHour. */
  ticksPerGameDay(config: CalendarConfig): number;

  /**
   * WLD-16. With D = ticksPerGameDay and t = tick + startHour * ticksPerGameHour (ticks since day 1 00:00):
   * day = floor(t / D) + 1, hour = floor((t mod D) / ticksPerGameHour),
   * minute = floor(((t mod D) mod ticksPerGameHour) * 60 / ticksPerGameHour). `tick` is an integer >= 0.
   */
  getGameTime(tick: number, config: CalendarConfig): GameTime;

  /**
   * Overhaul R0 WLD-164 (the former TMP-10 formula): continuous hour of day in [0, 24) =
   * `(((tick + startHour * tph) mod D) + D) mod D / tph` with D = ticksPerGameDay. Render lighting imports it from here.
   */
  hourOfDay(tick: number, config: CalendarConfig): number;

  /** WLD-81 canonical run-length encoding (see RleLayer). Pure. */
  encodeRle<T>(layer: readonly T[]): RleLayer<T>;

  /**
   * WLD-82 inverse of encodeRle for a layer of `length` cells. Throws Error('invalidSave') unless `layer` is a
   * plain object whose `values` / `runs` are arrays of equal length, every run is an integer >= 1 and the runs
   * sum to `length`. Adjacent equal values are accepted (decoding does not require canonical input).
   */
  decodeRle<T>(layer: unknown, length: number): T[];

  /**
   * Overhaul R0 WLD-160. `{ saveFormat: SAVE_FORMAT ('pocketRim_v2'), schemaVersion: CURRENT_SCHEMA_VERSION (1), world }`
   * where `world` is the input minus `nav`, `powerGrid`, `combatNav`, `map.roomIdByTile`, `map.rooms` and
   * `map.buildingIdByTile`, with `map.terrain` / `map.objects` as `encodeRle(...)` and each `map.structures[layer]`
   * (wire included) as a sparse record (non-null cells only, keys ascending). Every other field and value is unchanged
   * (`seed`, dirtyFlags, buildingsById, facingByTile, eventLog included). Pure.
   */
  serializeWorld(world: WorldState): SaveFile;

  /**
   * Overhaul R0 WLD-161 envelope classification (no conversion, no default filling):
   * - `raw` not a plain object → Error('invalidSave');
   * - `raw.saveFormat !== SAVE_FORMAT` and `raw.schemaVersion` an integer >= 1 (an old v1~v13 save) →
   *   `{ kind: 'legacySaveReset' }` (returned, never thrown, before any content check);
   * - `raw.saveFormat === SAVE_FORMAT` and `raw.schemaVersion === CURRENT_SCHEMA_VERSION` → the content checks below,
   *   then `{ kind: 'current', save: { saveFormat, schemaVersion, world } }`;
   * - anything else (format sentinel with another version, no integer version) → Error('invalidSave').
   * Content checks (invalidSave): `world` and `world.map` plain objects; `world.seed` an integer in [0, 2^32);
   * `world.rng` a plain object holding every RNG_STREAM_IDS stream as `{ s: uint32 }` (a missing stream is invalid —
   * no derivation); `world.climate`, `climate.weather`, `world.thermalBuffer` plain objects; `world.research` with array
   * `completed` and object `progressById`; `world.moodById` a plain object; the combat-world fields (validateCombatWorldSave
   * — former WLD-96); `map.structureHp` (former WLD-97: canonical in-grid tile keys naming an HP feature, finite values
   * > 0). The fortification / known-kind / autoClear checks need the config and live in deserializeSave.
   */
  readSaveEnvelope(raw: unknown): SaveEnvelope;

  /**
   * Overhaul R0 WLD-161: `readSaveEnvelope(raw)` as a throwing check — the current save, Error('legacySaveReset') for
   * an old save, Error('invalidSave') otherwise (replaces the S2 `migrateSave`).
   */
  checkSave(raw: unknown): SaveFile;

  /**
   * WLD-82/83 + overhaul R0 WLD-161: `checkSave(raw).world` decoded back to a WorldState: `terrain` / `objects` via
   * decodeRle, structure layers expanded to `width * height` arrays (null where absent; Error('invalidSave') when
   * `structures` or one of its four layers is not a plain object, or for a key that is not the decimal string of a tile
   * index in [0, width * height)), `buildingsById` must be a plain object (else invalidSave), then the derived caches
   * rebuilt from that map: `buildingIdByTile = computeBuildingIdByTile(map, config.build)` (its invalidSave propagates),
   * `{ ...map, ...computeRooms(map, config.map, config.build) }` (dirtyFlags kept as saved), `nav = buildNav(map,
   * config)` and `powerGrid = computePowerGrid(map, config.build, config.power)`; `combatNav` is never loaded. Throws
   * the same errors as `checkSave` and `decodeRle`. Former WLD-97: a structureHp entry whose value is >= the feature's
   * maxHp (config.build) is dropped. Former WLD-98 checks (invalidSave): every saved structure / blueprint kind is known
   * to the config; `map.facingByTile` a plain object whose keys are the canonical decimal strings of in-grid tiles
   * holding a building-layer fortification, values integers 0..15, a gate tile's value exactly one bit, every
   * fortification tile has an entry (MAP-76); a blueprint `facing` (when present) an integer 0..15; a movement
   * `edgeWait` (when present) has in-grid integer `from` / `to`, `kind` 'climb' | 'descend' and an integer
   * `readyAtTick`; a designation `autoClear` key (when present) is exactly `true` (MAP-82).
   */
  deserializeSave(raw: unknown, config: SimConfig): WorldState;
}

// ---------------------------------------------------------------------------
// W2-2 needs / food / stockpile world queries (WLD-100~112). A separate interface so the existing WorldApi conformance
// check keeps compiling until phase 2 implements them; `index.ts` re-exports the implementations.
// ---------------------------------------------------------------------------

/** WLD-100 derived supply claims (never stored). */
export interface SupplyClaims {
  /**
   * Units of each kind claimed from the hatch storage: deliver / refuel / unload in 'toStorage', eat in 'travel'
   * (1 unit), cook ingredients not yet fetched, and (W2-1 memo) every repair job's config.power.repair.cost (any stage,
   * consumed at completion).
   */
  readonly storage: Readonly<Partial<Record<ItemKindId, number>>>;
  /** Units claimed from each ground stack (same job stages with `source.kind === 'item'`). */
  readonly items: Readonly<Record<ItemId, number>>;
}

/** WLD-101 what a colonist is doing for the needs burn this tick. */
export interface ColonistActivity {
  readonly activity: NeedsActivity;
  /** 'bed' / 'floor' iff activity === 'sleep', else null. */
  readonly sleepSurface: SleepSurface | null;
}

export interface NeedsFoodWorldApi {
  /**
   * NDS-20 (overhaul R0 ORD-60): foodPolicyById[id] ?? config.needs.defaultPolicy (no override).
   */
  getColonistFoodPolicy(world: WorldState, colonistId: ColonistId, config: SimConfig): FoodPolicy;

  /**
   * WLD-101, first match: unknown -> null; incapacitated -> sleep / floor (collapsed); job 'sleep' in stage
   * 'sleep' -> sleep / (bedId !== null ? 'bed' : 'floor'); job 'eat' in stage 'eat' -> eat (even while holding the unit
   * it eats, WLD-106); carrying a stack -> 'haul'; a non-empty movement path ->
   * 'move'; no job -> 'idle'; otherwise by job kind (work stage): harvest -> designationWork[designation].activity,
   * build -> 'construct', repair -> 'repair', cook -> 'cook', eat -> 'eat',
   * deliver / haul / refuel -> 'haul', sleep (travel, arrived) / move -> 'idle',
   * W2-4 research -> 'research' (needsConfig.activityTier.research).
   */
  getColonistActivity(world: WorldState, colonistId: ColonistId, config: SimConfig): ColonistActivity | null;

  /** WLD-100 derived claims of every job (colonistIds order). */
  getSupplyClaims(world: WorldState, config: SimConfig): SupplyClaims;

  /** WLD-102 hatch virtual slots in use: Σ over kinds with storage[kind] > 0 of ceil(storage[kind] / maxStack). */
  getHatchSlotsUsed(world: WorldState, config: SimConfig): number;
}

// ---------------------------------------------------------------------------
// W2-3 autonomous work AI world queries (AI-02 / AI-10 / AI-33). A separate interface so the existing WorldApi
// conformance check keeps compiling until phase 2 implements them; `index.ts` re-exports the implementations.
// ---------------------------------------------------------------------------

export interface AiWorldApi {
  /** R4-01 internal schedule from the activity policy and game hour. */
  getColonistScheduleSlot(world: WorldState, colonistId: ColonistId, config: SimConfig): ScheduleSlot;

  /**
   * AI-10 work column of a job: harvest -> designationWork[kind of map.designations[String(job.target)]].workType (null
   * when the designation is gone); build / deliver / repair -> work.construction.workType; haul / unload / refuel ->
   * work.hauling.workType; sow / harvestCrop -> work.growing.workType; cook -> work.cooking.workType; eat / sleep / move
   * -> null.
   */
  getJobWorkType(world: WorldState, job: Job, config: SimConfig): WorkTypeId | null;

  /**
   * AI-33 skill trained by a job's work stage: harvest -> designationWork[kind].skill (null when the designation is
   * gone); build / repair -> work.construction.skill; sow / harvestCrop -> work.growing.skill; cook ->
   * work.cooking.skill; deliver / haul / unload / refuel / eat / sleep / move -> null.
   */
  getJobSkill(world: WorldState, job: Job, config: SimConfig): SkillId | null;
}

// ---------------------------------------------------------------------------
// W2-4 research / mood world queries (RES-21~23, WLD-113~116, MOOD-41). Pure derivations (never saved, ARCH-11);
// a separate interface so the existing WorldApi conformance keeps compiling until phase 2; `index.ts` re-exports them.
// ---------------------------------------------------------------------------

/** RES-21 / RES-23 the penalties of one research bench, judged now (overhaul R0 deletes the RES-22 dark penalty). */
export interface ResearchBenchConditions {
  readonly dedicatedLab: boolean;
}

export interface ResearchMoodWorldApi {
  /**
   * RES-21~23 conditions of a completed building whose kind is in research.benchKinds, judged at its anchor tile;
   * null when `benchId` is not such a building.
   */
  getResearchBenchConditions(world: WorldState, benchId: BuildingId, config: SimConfig): ResearchBenchConditions | null;

  /**
   * MOOD-15 talent of the skill used by the colonist's current job (any stage, travel included): getJobSkill(job) ->
   * skillTalentsById[id][skill]. null for no job, a skill-less job (haul / deliver / unload / refuel / eat / sleep /
   * move) or an unknown colonist.
   */
  getColonistWorkTalent(world: WorldState, colonistId: ColonistId, config: SimConfig): SkillTalent | null;

  /**
   * WLD-116 MoodFactorInput of a living colonist at world.tick: rest, getHungerState, getMalnutritionStage(health
   * malnutrition), isWellFed, climate exposure warning, getPainLevel(health),
   * getColonistWorkTalent, moodById[id].memoryUntilTick. null for an unknown colonist (incapacitated included — overhaul R1: nobody is dead).
   */
  getColonistMoodFactorInput(world: WorldState, colonistId: ColonistId, config: SimConfig): MoodFactorInput | null;

  /** MOOD-41 getMoodFactors(getColonistMoodFactorInput) — [] for an unknown colonist. */
  getColonistMoodFactors(world: WorldState, colonistId: ColonistId, config: SimConfig): readonly MoodFactor[];

  /** MOOD-41 getMoodTarget(getColonistMoodFactors) — null for an unknown colonist. */
  getColonistMoodTarget(world: WorldState, colonistId: ColonistId, config: SimConfig): number | null;
}

/**
 * PR-W3-2A combat world helpers (WLD-131~137). Implemented in ./combatWorld.ts, re-exported from ./index.ts. Every
 * function is pure (inputs unchanged) and reads numbers from `config` only.
 */
export interface CombatWorldApi {
  /**
   * WLD-131 / overhaul R0 WLD-169 raid spawn tiles, ascending: every passable map-edge tile (all four sides,
   * row-major). [] = no spawn (the raid is skipped).
   */
  listRaidSpawnTiles(map: MapState, config: SimConfig): readonly TileIndex[];

  /**
   * WLD-132 ② combat navigation of the current map (PR-R): buildCombatGrid (CMB-05) → enemy path grid
   * buildEnemyPathGrid(grid, world.nav.moveCost, config.combat) (CMB-46) → two PTH-08 flow fields over it (approach =
   * goal tiles, exit = spawn tiles). Goal tiles = the 4-neighbours of the shelter hatch passable on the enemy grid
   * (MAP-74 enemy 'open' or 'breakable'), ascending. (breachRequired / breach flow / gate 🗑.)
   */
  buildCombatNav(world: WorldState, config: SimConfig): CombatNavCache;

  /**
   * WLD-134 shelter grid (ORD-40~45 input): per tile, the building-layer structure or completed building spec decides —
   * roomBoundary && !passable → 'wall', roomBoundary && passable → 'door', otherwise (and empty tiles) 'open'.
   */
  buildOrdersGrid(map: MapState, config: SimConfig): OrdersGrid;

  /**
   * STY-21 an alarm radar operates at world.tick: some completed building whose kind is in combatWorld.alarmRadarKinds
   * (ARCH-18) is enabled, not broken and powered (PWR-05 slots — the PWR consumer `powered` flag).
   */
  isAlarmRadarOperating(world: WorldState, config: SimConfig): boolean;

  /**
   * WLD-135 / CMB-27 (PR-W3-3B) rounds of `kind` in the shared stock: `combat.ammoStock?.[kind]` when it is a finite
   * number (floored, clamped at >= 0), else 0 — a Save v11 file without the field / key reads 0 (never throws). The
   * stock of an unstocked kind (`config.combat.ammo[kind].stocked === false`) is not tracked: callers treat those
   * kinds as unlimited and never call this for them.
   */
  readAmmoStock(combat: Pick<WorldCombatState, 'ammoStock'>, kind: AmmoKindId): number;

  /**
   * UX-08 / PR-W3-3B [전투 준비 시트] estimate (read-only, pure): game ticks until the slowest colonist of a muster
   * issued now stands on its formation slot.
   * - Plan = the 개편 R5 ORD-70 muster of the current state (the same candidates `musterBattleFormation` gets): every
   *   deployment (colonist with a preset slot, not a patient).
   * - 개편 R5 WLD-209 per deployment: needsGearSwap (not geared) => arrival = path to the nearest locker access tile; when
   *   the effective switch (combatPowerSwitch || highest locker tier >= 2) is on, a completed power panel exists
   *   (WLD-202: no panel => no lever) and combatPowerMode is false, arrival =
   *   max(arrival, lever estimate) where lever estimate = run path of the WLD-202 operator choice (from the current
   *   positions, drafted = the deployments) to the nearest panel access tile + combatWorld.leverTicks (no reachable
   *   operator => that deployment is left out); then + combatWorld.gearSwapTicks + path from that access tile to the
   *   slot. Geared => the path to the slot. No reachable locker access tile for a needsGearSwap deployment => left out.
   *   Paths = findPathToAny over `world.nav`; path time = Σ over entered tiles of 1 / (getGaitTilesPerTick('run') ×
   *   tile speed) = 1 / (movement.baseTilesPerTick × movement.gaitMultiplier.run × tile speed) — muster legs are
   *   `move` jobs, which always run (WLD-141 / WLD-142, PR-GAIT; OQ-335 required item 2) — (pain / capacity / rain /
   *   malnutrition slowdowns ignored), rounded up per deployment. `combatWorld.gearSwapTicks` is not movement (no gait).
   * - Deployments whose slot is unreachable are left out. null = a muster is already active, no completed locker, or
   *   nothing would deploy and reach its slot.
   */
  estimateMusterTicks(world: WorldState, config: SimConfig, combatPowerSwitch: boolean): number | null;
}

// ---------------------------------------------------------------------------
// PR-GAIT (OQ-335) situational gait modes (WLD-30 / WLD-142, STY-21 / UX-14). Pure derivations, never saved (Save v11
// unchanged, ARCH-11); a separate interface so the existing WorldApi conformance keeps compiling. Implemented in
// ./gait.ts (and ./speeds.ts for getGaitTilesPerTick), re-exported from ./index.ts.
// ---------------------------------------------------------------------------

export interface GaitWorldApi {
  /**
   * WLD-30 (PR-GAIT) base tiles per tick of a gait: `config.baseTilesPerTick × config.gaitMultiplier[gait]`. The one
   * shared "base × gait" helper of colonist movement (`getMoveSpeed`), enemy movement (CMB-37 — always `'run'`), the
   * muster estimate (WLD-141 — `'run'`) and the bench arena enemy speed (BNC-20 — `'run'`).
   */
  getGaitTilesPerTick(gait: GaitMode, config: MovementConfig): number;

  /**
   * WLD-142 ① travel character of `job` (see `TravelCharacter`): null or a non-travel stage (`isTravelStage` false)
   * → 'work'; otherwise move / rescue / tend → 'urgent', eat / sleep → 'leisure', every other kind → 'work'.
   */
  getTravelCharacter(job: Job | null): TravelCharacter;

  /**
   * STY-21 / UX-14 the warning of raid `raidId` has been issued (the single sim-side judgement — the HUD `combatPhase`
   * 'warning' and `getGaitMode` both use it, ARCH-01): `storyteller.plannedRaid` is that raid and
   * `world.tick >= plannedRaid.detectorWarningTick` (the detector warning is always issued), or `eventLog` holds a
   * `raidWarning` event whose `payload.raidId === raidId` (the radar warning, emitted in stage 5 and readable from the
   * next tick). Pure, read-only.
   */
  isRaidWarningIssued(world: WorldState, raidId: number): boolean;

  /**
   * WLD-142 (PR-GAIT, OQ-335) the gait the colonist moves with if it moves this tick — called by stage-4 movement
   * (`world.tick` = the tick being simulated) and readable by the render layer (the W2 trial PR decides how frames
   * follow it). Pure: no state / RNG / event change; never saved. First matching row wins:
   *   1. `world.combat.raid !== null` (raid in progress)                                  → 'run' (everyone)
   *   2. travel character `urgent`                                                         → 'run'
   *   3. travel character `leisure` and any stroll-forbidding condition below              → 'walk'
   *   4. travel character `leisure`                                                        → 'stroll'
   *   5. otherwise (`work`, incl. no job / non-travel stage)                               → 'walk'
   * Stroll-forbidding conditions (row 3):
   *   - raid warning shown: `storyteller.plannedRaid !== null && isRaidWarningIssued(world, plannedRaid.raidId)`;
   *   - hunger critical: `needsById[colonistId].hunger < config.ai.preempt.warningHungerBelow` (AI-20 warningMeal);
   *   - fatigue critical: `needsById[colonistId].rest === 0` (AI-20 criticalSleep, non-emergency condition).
   *   A colonist without a needs entry has neither need condition.
   * Health (pain, moving capacity, incapacitation) is never read — injuries slow the same gait (WLD-30, principle ⑦).
   * Enemies never use it (CMB-37: their movement is always 'run'). Re-derived every tick: a situation change shows on
   * the next movement tick (both ways); while walking, needs only fall, so the only in-walk change caused by needs is
   * a single stroll → walk.
   */
  getGaitMode(world: WorldState, colonistId: ColonistId, config: SimConfig): GaitMode;
}

// ---------------------------------------------------------------------------
// Overhaul R3 물류안 A · 2진 부패 · 4행 조리 목표 (foodLogistics.md WLD-190~193, FOOD-53 / 56). Pure derivations.
// computeShelfIndex / getStorageRank / isTileCooled live in ./shelfIndex.ts, inProgressCookCount in ./farmFood.ts;
// all re-exported from ./index.ts.
// ---------------------------------------------------------------------------

/**
 * WLD-190 derived shelf index (`world.shelfIndex`, never saved; rebuilt when a building-layer flag is raised and on
 * load). Each list: hatch Manhattan distance ascending, then tile index ascending.
 */
export interface ShelfIndexCache {
  /** Tiles whose building-layer structure has `shelf.cooling === true` (freezer racks). */
  readonly freezerTiles: Readonly<Int32Array>;
  /** Tiles whose building-layer structure has `shelf.cooling === false` (storage racks). */
  readonly storageTiles: Readonly<Int32Array>;
}

/** WLD-191 a place an item can be: the shelter hatch storage, or a map tile (ground / shelf). */
export type StoragePlace = { readonly kind: 'storage' } | { readonly kind: 'tile'; readonly tile: TileIndex };

export interface FoodLogisticsWorldApi {
  /** WLD-190 the shelf index of `map` (see ShelfIndexCache). Pure. */
  computeShelfIndex(map: MapState, config: SimConfig): ShelfIndexCache;

  /**
   * WLD-191 rank of an item of `kind` at `place`: class = perishable iff item spoilageGroup !== 'none'.
   * storage -> storage.rank.hatch[class]; a tile whose building-layer structure has `shelf` -> that shelf's rank of
   * the class, or 0 when it is null; any other tile -> storage.rank.ground[class].
   */
  getStorageRank(map: MapState, place: StoragePlace, kind: ItemKindId, config: SimConfig): number;

  /** FOOD-53 the tile's structure has `shelf.cooling` and `world.coolingBuffer.values[tile] > 0`. */
  isTileCooled(world: WorldState, tile: TileIndex, config: SimConfig): boolean;

  /** FOOD-56 number of current cook jobs (jobById, any stage) whose recipe is `recipe`. */
  inProgressCookCount(world: WorldState, recipe: import('../../food/types').RecipeId): number;
}

// ---------------------------------------------------------------------------
// 개편 R5 combat locker hub · power lever (world.md §4-22 WLD-200~213). Pure read-only queries (no state / rng change);
// a separate interface so the WorldApi conformance keeps compiling. Implemented in ./lockerWorld.ts, re-exported from
// ./index.ts.
// ---------------------------------------------------------------------------

/** 개편 R5 WLD-206 typed view of one locker craft slot (state keys craft<slot>Recipe / Count / WorkDone). */
export interface LockerCraftSlot {
  /** A LOCKER_RECIPE_IDS entry, else null (a wrong value reads null). */
  readonly recipe: import('./config').LockerRecipeId | null;
  /** Units still to make (integer >= 0; a wrong value reads 0). */
  readonly count: number;
  /** Progress of the current unit (finite >= 0; a wrong value reads 0). */
  readonly workDone: number;
}

/** 개편 R5 ORD-72 how the sheet shows `☑ 전투 전력 전환`. */
export type CombatPowerSwitchUi = 'hidden' | 'locked' | 'optional';

export interface LockerWorldApi {
  /** WLD-200 / 208 >= 1 completed building of combatWorld.lockerKinds (blueprints never count). */
  hasCompletedCombatLocker(world: WorldState, config: SimConfig): boolean;

  /** WLD-200 >= 1 completed building of combatWorld.powerPanelKinds. */
  hasCompletedPowerPanel(world: WorldState, config: SimConfig): boolean;

  /** WLD-202 / 207 / ORD-72 the highest getHubTier among completed lockers; 0 when there is none. */
  getHighestLockerTier(world: WorldState, config: SimConfig): number;

  /** WLD-206 the two craft slots of a locker (index 0, 1) read from building.state (WLD-201 keys). */
  readLockerCraftSlots(building: import('../../map/types').BuildingInstance): readonly [LockerCraftSlot, LockerCraftSlot];

  /**
   * WLD-203 / 204 the gear swap may run at locker `lockerId` this tick: no pending lever with target true AND (tier 1 OR
   * (combat.combatPowerMode AND isCombatLockerPowered(locker))). Unknown id => false.
   */
  canSwapAtLocker(world: WorldState, config: SimConfig, lockerId: import('../../map/types').BuildingId): boolean;

  /**
   * WLD-205 the wounded release: lifeById 'incapacitated' OR activity policy 'convalesce' OR bleedRatePerHour > 0 OR
   * health.severeInjury !== null (these colonists drop the combat gear at once instead of walking to a locker).
   */
  isGearReleaseImmediate(world: WorldState, config: SimConfig, colonistId: import('./entities').ColonistId): boolean;

  /**
   * WLD-206 the locker crafting pause: battleFormation.active OR combat.combatPowerMode. (No lockerCraft candidate is
   * made and a running lockerCraft job ends — slot workDone kept — while paused.)
   */
  isLockerCraftPaused(world: WorldState): boolean;

  /** ORD-72 hidden without a completed power panel; locked when the highest locker tier >= 2; else optional. */
  getCombatPowerSwitchUi(world: WorldState, config: SimConfig): CombatPowerSwitchUi;

  /** WLD-208 / STY-63 isFirstRaidLockerWarning(world.storyteller, getGameTime(tick).day, hasCompletedCombatLocker). */
  getFirstRaidLockerWarning(world: WorldState, config: SimConfig): boolean;
}
