import type { AmmoKindId } from '../../combat/types';
import type { ColonistProfile, SchedulePresetId, ScheduleSlot, SkillId, SkillTalent, SkillTalents } from '../../ai/types';
import type { FoodExposure } from '../../food/types';
import type { Capacities, HealthState, PainPenalty } from '../../health/types';
import type { ItemKindId } from '../../items/types';
import type { BuildingId, GaitMode, MapState, MovementConfig, TileIndex } from '../../map/types';
import type { MoodFactor, MoodFactorInput } from '../../mood/types';
import type { NeedsActivity, SleepSurface } from '../../needs/types';
import type { FoodPolicy, OrdersGrid } from '../../orders/types';
import type { SimCommand } from './commands';
import type { CalendarConfig, GameTime, HourlyBucketId, HourlyConfig, SimConfig, WorkConfig, WorldConfig } from './config';
import type { ColonistId, ItemId, Skills, Vec2, WorkTypeId } from './entities';
import type { SimEvent } from './events';
import type { Job, TravelCharacter } from './jobs';
import type { RleLayer, SaveFile } from './save';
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
   * climate = { weather: { rain: null, anomaly: null }, roomTemps } with every indoor room at the tick-0 outdoor
   * temperature (TMP-26 inheritRoomTemperatures(rooms, {}, rooms, outdoor)).
   * W2-2: storage = config.world.startingStorage (preservedMeal 15 included), needsById = createNeedsState() per
   * colonist, foodPolicyById {}, rationOverride { mode: 'none' }, cropsByTile {}, berryRegrowByTile {},
   * billsByBuildingId {}, nextBillSeq 1, stockpileHaul { lastTick: null, lastTickByKind: {} }.
   * W2-3 (WLD-20, AI-31/32): after generateMap the same mapGen stream generates config.world.colonistCount colonists in
   * order (c1, c2, c3): each = generateColonistProfile(stream) -> spawnColonist with its skills / talents / profile
   * (the stream continues from one colonist to the next; world.rng.mapGen = the state after the last colonist).
   * schedulePresetById {} (everyone 'standard'), XP all 0, workedSkillsById [] per colonist.
   * PR-W3-0 (WLD-20): the map is always the generateMap `mountainEast` canyon map (map.layout 'mountainEast',
   * map.canyon = MAP-19 F meta); colonists start at the hatch, which now sits west of the centre (x ~ 0.41 W, MAP-05).
   */
  createWorld(seed: number, config: SimConfig): WorldState;

  /**
   * WLD-10/11: exactly one tick (plus WLD-14 skipped ticks). Every simulated tick ends with the WLD-70 stage-6
   * selective rebuild, so the returned world has dirtyFlags all false whenever >= 1 tick was simulated. Stage 6 also
   * numbers the tick's events (WLD-18) and appends the non-excluded ones to eventLog (WLD-19); the returned `events`
   * carry their ids (all of them, excluded kinds included).
   *
   * W2-1 stage 2, in this order (`tick` = the tick being simulated):
   *   a. WLD-70 selective rebuild (also at stage 6): room -> computeRooms, then climate.roomTemps =
   *      inheritRoomTemperatures(old rooms, roomTemps, new rooms, outdoorTemperature(tick)) and one `roomFormed` per
   *      findFormedRooms (ascending id); nav -> buildNav; power -> powerGrid = computePowerGrid.
   *   b. `power` bucket due (WLD-17): runPowerHour({ map, grid: powerGrid, tick, hourOfDay: getGameTime(tick).hour,
   *      raining: isRaining(climate.weather, tick), ticksPerGameHour }) -> map.buildingsById + its events in order.
   *   c. `temp` bucket due: advanceWeatherHour(weather, tick, rng.storyteller) (+ weatherChanged); outdoor =
   *      outdoorTemperature(tick, new weather); roomTemps = runTemperatureHour with runningDeviceIds = heaters /
   *      coolers that are enabled, powered and not broken (ascending id); then runColonistTemperatureHour for every
   *      colonist whose life state is not 'dead' (colonistIds order, tile = getColonistTile) -> healthById + events.
   */
  stepWorld(world: WorldState, commands: readonly SimCommand[], config: SimConfig): StepResult;

  /**
   * WLD-17: true iff `tick mod ticksPerGameHour === hourlyOffsets[bucket]` (`tick` = the tick being simulated, an
   * integer >= 0). Every bucket is due exactly once per game hour and no two buckets share a tick.
   */
  isHourlyDue(tick: number, bucket: HourlyBucketId, config: HourlyConfig): boolean;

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
   * null, workedSkillsById = []; no schedulePresetById entry (default preset).
   */
  spawnColonist(
    world: WorldState,
    spec: ColonistSpawnSpec,
    config: SimConfig,
  ): { readonly world: WorldState; readonly colonistId: ColonistId };

  /**
   * WLD-21 + WLD-51. Unknown id => world unchanged. W2-2: also deletes needsById / foodPolicyById entries. W2-3: also
   * schedulePresetById / skillTalentsById / skillXpById / profileById / workedSkillsById entries.
   */
  removeColonist(world: WorldState, colonistId: ColonistId): WorldState;

  /** Tile index of floor(x), floor(y) (WLD-22). */
  getColonistTile(world: WorldState, colonistId: ColonistId): TileIndex;

  /** WLD-46 with no percentage modifiers. */
  getWorkSpeed(skillLevel: number, capacities: Capacities, config: WorkConfig): number;

  /**
   * WLD-30 (PR-GAIT): `getGaitTilesPerTick(gait, config) × (1 − painPenalty.moveSpeed) × capacities.moving ×
   * tileSpeed`, multiplied in that order (`baseTilesPerTick × gaitMultiplier[gait] × …`). No % modifiers here
   * (malnutrition NDS-42 and rain are applied by the caller, ARCH-11). Injuries slow the same gait down; they never
   * change it (principle ⑦ — the gait comes from `getGaitMode`, which ignores health).
   */
  getMoveSpeed(
    painPenalty: PainPenalty,
    capacities: Capacities,
    tileSpeed: number,
    gait: GaitMode,
    config: MovementConfig,
  ): number;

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

  /** WLD-81 canonical run-length encoding (see RleLayer). Pure. */
  encodeRle<T>(layer: readonly T[]): RleLayer<T>;

  /**
   * WLD-82 inverse of encodeRle for a layer of `length` cells. Throws Error('invalidSave') unless `layer` is a
   * plain object whose `values` / `runs` are arrays of equal length, every run is an integer >= 1 and the runs
   * sum to `length`. Adjacent equal values are accepted (decoding does not require canonical input).
   */
  decodeRle<T>(layer: unknown, length: number): T[];

  /**
   * WLD-84 standard default filler for old saves: a shallow copy of `value` where every key of `defaults` that is
   * absent from `value` (or holds `undefined`) takes the default. Existing values — including `null`, `0`,
   * `false` and objects — are kept as they are (no deep merge). Never mutates its inputs.
   */
  fillSaveDefaults<T extends object>(value: Readonly<Record<string, unknown>>, defaults: T): Record<string, unknown> & T;

  /**
   * WLD-81 / WLD-85. `{ schemaVersion: CURRENT_SCHEMA_VERSION, world }` where `world` is the input minus `nav`, `powerGrid`, `map.roomIdByTile`,
   * `map.rooms` and `map.buildingIdByTile`, with `map.terrain` / `map.objects` as `encodeRle(...)` and each
   * `map.structures[layer]` (wire included) as a sparse record (non-null cells only, keys ascending). Every other
   * field and value is unchanged (`seed`, dirtyFlags, buildingsById, zonesById, eventLog included). Pure.
   */
  serializeWorld(world: WorldState): SaveFile;

  /**
   * PR-S S2 WLD-98 (ARCH-13 revised 2026-12-14): NO conversion any more. invalidSave when `raw` is not a plain object
   * or `schemaVersion` is not an integer >= 1; Error('saveVersionMismatch') when it differs from CURRENT_SCHEMA_VERSION
   * (older or newer alike, before any content check; the UI offers a new game). A current-version save then gets the
   * post-chain checks below (WLD-84 seed / rng, climate, WLD-95 layout, WLD-96 combat, WLD-97 structureHp); the
   * fortification checks (facingByTile / blueprint facing / edgeWait) need the config and live in deserializeSave.
   * The N -> N+1 steps listed next are HISTORY (their functions are deleted; git keeps them).
   * WLD-82 (history). Validates the envelope and migrates older versions to the current one, one N -> N+1 step at a
   * time (each step's result has schemaVersion N+1):
   * - v1 -> v2 deletes `world.nav`, `world.map.roomIdByTile` and `world.map.rooms`, and when
   *   `world.map.ruinClusterByTile` is not a plain object (week-1 saves) backfills it: the `ruin` tiles of
   *   `map.objects` grouped into 8-connected components, ids 0, 1, 2, ... in ascending order of each
   *   component's smallest tile index (an existing plain-object `ruinClusterByTile` is kept as is).
   * - v2 -> v3 encodes `map.terrain` / `map.objects` with encodeRle and each of the three week-1 structure layers
   *   (`building`, `floor`, `roof` — v2 has no `wire`) as a sparse record, and backfills `world.seed` through fillSaveDefaults when it is missing: the original world seed is
   *   recovered exactly from the never-consumed `combat` stream (WLD-03 k = 1, unused in v1 / v2):
   *   seed = (rng.combat.s ^ imul(2, 0x9E3779B9)) >>> 0.
   * - v3 -> v4 (WLD-85) requires `world.map`, `map.structures`, `map.blueprints`, `world.items` and `world.carryById`
   *   to be plain objects (else invalidSave) and then: `map.dirtyFlags` = `{ nav: g, room: g, power: g }` with
   *   g = (`map.gridDirty === true`) when absent, `map.gridDirty` deleted; `map.structures.wire` = {} when absent;
   *   map defaults buildingsById {}, nextBuildingSeq 1, zonesById {}, nextZoneSeq 1; every blueprint gets rotation 0
   *   when absent; every ground item and every non-null carried stack without `itemKind` gets `itemKind` = its old
   *   `resource` (which is deleted) and freshness null when absent; world defaults storageFreshness {},
   *   nextEventSeq 1, eventLog []. Every fill goes through fillSaveDefaults (existing values kept).
   * - v4 -> v5 (WLD-85, W2-1): `world.climate` defaults to `{ weather: { rain: null, anomaly: null }, roomTemps: {} }`
   *   through fillSaveDefaults; `world.eventLog` (absent -> []) must be an array (else invalidSave) and loses every
   *   entry whose `kind` is in EVENT_LOG_EXCLUDED_KINDS (order kept). Power state needs no step (missing building
   *   slots read as PowerSlots defaults).
   * - v5 -> v6 (WLD-86, W2-2): `world.colonistIds`, `world.healthById` and `world.jobById` must be an array / plain
   *   objects (else invalidSave); world defaults needsById {}, foodPolicyById {}, rationOverride { mode: 'none' },
   *   cropsByTile {}, berryRegrowByTile {}, billsByBuildingId {}, nextBillSeq 1,
   *   stockpileHaul { lastTick: null, lastTickByKind: {} }; then every id of colonistIds without a needsById entry gets
   *   createNeedsState(); every healthById value gets malnutrition 0 / exhaustion 0 when absent; every non-null job of
   *   kind 'deliver' / 'refuel' gets source { kind: 'storage' } and every 'haul' job destination { kind: 'storage' } +
   *   slotKey null when absent. Storage is NOT topped up (no starting food for old saves). The `food` PRNG stream is
   *   filled by the WLD-84 post-chain rule. Every fill goes through fillSaveDefaults (existing values kept).
   * - v6 -> v7 (WLD-87, W2-3): `world.colonistIds` must be an array and `world.skillsById` / `world.jobById` plain
   *   objects (else invalidSave); world defaults schedulePresetById {}, skillTalentsById {}, skillXpById {},
   *   profileById {}, workedSkillsById {}; then every string id of colonistIds without an entry gets skillTalentsById =
   *   every SKILL_IDS skill 'none', skillXpById = every skill 0, profileById = null, workedSkillsById = []
   *   (schedulePresetById stays sparse); every non-null job of kind 'sleep' gets emergency false and every 'eat' job
   *   resumeSleepEmergency false when absent. Skill levels are NOT changed. No new PRNG stream. Every fill goes through
   *   fillSaveDefaults (existing values kept).
   * - v7 -> v8 (WLD-88, setting sync 2026-12-05): `world.map` must be a plain object, its legacy v7 index list of the
   *   1x1 fixed power sites an array and `map.objects` a plain object whose `values` is an array (else invalidSave);
   *   the legacy list moves unchanged (values and order) to `map.orbitalBeamNodeAnchors` and the legacy key is
   *   deleted; every `map.objects.values` entry equal to the legacy object id becomes 'orbitalBeamNode' (`runs`
   *   unchanged). The footprint is NOT widened: only the stored tiles change, so neighbouring buildings / structures /
   *   objects are kept and MAP-16 reports such a node as 1x1. The legacy key / id strings are save.ts constants.
   * - v8 -> v9 (WLD-89, W2-4): research / moodById defaults, a fresh mood per colonist, eat job table / plannedUnits.
   * - v9 -> v10 (WLD-95, PR-W3-0): `world.map` must be a plain object (else invalidSave); then ONLY
   *   fillSaveDefaults(map, { layout: 'legacy', canyon: null }) — terrain / objects / structures / buildings / zones /
   *   ruins / hatch / orbital beam node anchors / size and every PRNG stream stay exactly as saved (no canyon, bedrock
   *   or slope is generated retroactively). No new PRNG stream.
   * After the chain (WLD-84): `world.seed` must be an integer in [0, 2^32), `world.rng` must be a plain object, and
   * every RNG_STREAM_IDS stream missing from `world.rng` is filled through fillSaveDefaults with
   * `createRngStreams(world.seed)[id]` (a fresh, never-consumed stream).
   * Throws Error('unsupportedSchemaVersion') for a future version and Error('invalidSave') for a bad envelope, a
   * `world` / `world.map` that is not a plain object, a v1 backfill or v2 -> v3 encoding whose `map.width` /
   * `map.height` are not integers >= 1 or whose layer arrays (terrain, objects, structures.building / floor / roof)
   * are not arrays of length width * height, a seed backfill without an integer `rng.combat.s` in [0, 2^32), an
   * invalid seed or a `world.rng` that is not a plain object after the chain, or (after the chain) a `world.climate`,
   * `climate.weather` or `climate.roomTemps` that is not a plain object.
   * WLD-95 (after the chain): invalidSave when `map.layout` is neither 'mountainEast' nor 'legacy'; when 'legacy' and
   * `map.canyon !== null`; when 'mountainEast' and `map.canyon` is not a plain object; or when a canyon object has
   * `entry !== 'east'`, x0 / x1 / y0 / y1 not integers with 0 <= x0 <= x1 < map.width and 0 <= y0 <= y1 < map.height,
   * `mouthTile` not an integer in [0, width * height) or `entranceTiles` not an array of such integers.
   * PR-R WLD-97: v11 -> v12 (migrateV11ToV12, input unchanged): `map.structureHp` defaults to {} (every feature at
   * full HP), `combat.gate` is deleted (whatever its value), `map.dirtyFlags.room = true` (the first simulated tick
   * collapses out-of-range roofs, WLD-152). After the chain: invalidSave when `map.structureHp` is not a plain object,
   * a key is not the decimal string of a tile in [0, width * height), the key's tile holds no HP feature key (a
   * building-layer structure on that tile, or a completed building whose anchorTile it is), or a value is not a
   * finite number > 0. (The gate.tile check of WLD-96 is gone.)
   */
  migrateSave(raw: unknown): SaveFile;

  /**
   * WLD-82/83/85: `migrateSave(raw).world` decoded back to a WorldState: `terrain` / `objects` via decodeRle,
   * structure layers expanded to `width * height` arrays (null where absent; Error('invalidSave') when
   * `structures` or one of its four layers is not a plain object, or for a key that is not the decimal string of
   * a tile index in [0, width * height)), `buildingsById` / `zonesById` must be plain objects (else invalidSave),
   * then the derived caches rebuilt from that map: `buildingIdByTile = computeBuildingIdByTile(map, config.build)`
   * (its invalidSave propagates), `{ ...map, ...computeRooms(map, config.map, config.build) }` (dirtyFlags kept as
   * saved), `nav = buildNav(map, config)` and `powerGrid = computePowerGrid(map, config.build, config.power)`. Throws
   * the same errors as `migrateSave` and `decodeRle`. PR-R WLD-97: a structureHp entry whose value is >= the feature's
   * maxHp (config.build) is dropped (invariant 0 < hp < maxHp; a lowered maxHp normalizes old saves).
   * PR-S S2 WLD-98 fortification checks (invalidSave): `map.facingByTile` a plain object; every key the canonical decimal
   * string of an in-grid tile whose building-layer structure has `fortification`; every value an integer 0..15, a gate
   * tile's value exactly one bit; every fortification tile has an entry (MAP-76). A blueprint `facing` (when present)
   * an integer 0..15. A movement `edgeWait` (when present) has in-grid integer `from` / `to`, `kind` 'climb' |
   * 'descend' and an integer `readyAtTick`.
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

/** FOOD-41 spoilage conditions of a tile. */
export interface TileFoodClimate {
  /** roomTemps[room] for a tile of an indoor room, else the outdoor temperature at world.tick. */
  readonly tempC: number;
  /** 'shelter' for map.hatchIndex storage is decided by the caller; here: 'roofed' when the tile has a roof, else 'outdoor'. */
  readonly exposure: FoodExposure;
}

export interface NeedsFoodWorldApi {
  /**
   * NDS-20 / ORD-51: getEffectiveFoodPolicy(foodPolicyById[id] ?? config.needs.defaultPolicy, world.rationOverride).
   */
  getColonistFoodPolicy(world: WorldState, colonistId: ColonistId, config: SimConfig): FoodPolicy;

  /**
   * WLD-101, first match: unknown or dead -> null; incapacitated -> sleep / floor (collapsed); job 'sleep' in stage
   * 'sleep' -> sleep / (bedId !== null ? 'bed' : 'floor'); job 'eat' in stage 'eat' -> eat (even while holding the unit
   * it eats, WLD-106); carrying a stack -> 'haul'; a non-empty movement path ->
   * 'move'; no job -> 'idle'; otherwise by job kind (work stage): harvest -> designationWork[designation].activity,
   * build -> 'construct', repair -> 'repair', sow / harvestCrop -> 'plant', cook -> 'cook', eat -> 'eat',
   * deliver / haul / unload / refuel -> 'haul', sleep (travel, arrived) / move -> 'idle',
   * W2-4 research -> 'research' (needsConfig.activityTier.research). An eat job in stage 'toTable' carries its meal,
   * so it reads 'haul' (carrying) or 'move' (path) first (WLD-113).
   */
  getColonistActivity(world: WorldState, colonistId: ColonistId, config: SimConfig): ColonistActivity | null;

  /** WLD-100 derived claims of every job (colonistIds order). */
  getSupplyClaims(world: WorldState, config: SimConfig): SupplyClaims;

  /**
   * WLD-102 effective priority rank of a ground item where it lies: the stockpile zone of its tile accepts its kind
   * (allowedCategories has its category and deniedItems does not list it) -> priorityRank[zone.priority]; refused by
   * that zone's filter (OQ-126 보완 ①) or not on a stockpile tile -> 0. Unknown item -> 0.
   */
  getStoredPriority(world: WorldState, itemId: ItemId, config: SimConfig): number;

  /** WLD-102 hatch virtual slots in use: Σ over kinds with storage[kind] > 0 of ceil(storage[kind] / maxStack). */
  getHatchSlotsUsed(world: WorldState, config: SimConfig): number;

  /** FOOD-41 temperature + exposure of a tile (see TileFoodClimate). */
  getTileFoodClimate(world: WorldState, tile: TileIndex, config: SimConfig): TileFoodClimate;
}

// ---------------------------------------------------------------------------
// W2-3 autonomous work AI world queries (AI-02 / AI-10 / AI-33). A separate interface so the existing WorldApi
// conformance check keeps compiling until phase 2 implements them; `index.ts` re-exports the implementations.
// ---------------------------------------------------------------------------

export interface AiWorldApi {
  /** AI-02 effective preset: `schedulePresetById[colonistId] ?? config.ai.defaultPreset`. */
  getColonistSchedulePreset(world: WorldState, colonistId: ColonistId, config: SimConfig): SchedulePresetId;

  /**
   * AI-02 current slot at `world.tick` (the tick being simulated inside stepWorld):
   * getScheduleSlot(getColonistSchedulePreset(...), getGameTime(world.tick, config.world).hour, config.ai).
   */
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

/** RES-21~23 the three penalties of one research bench, judged now (world.tick). */
export interface ResearchBenchConditions {
  /** RES-21 food getStoveHygiene(map, bench, ...) === 'dirty' (FOOD-35 reused: soil floor in the room / footprint). */
  readonly dirty: boolean;
  /** RES-22 !isTileLit(world, bench anchor). */
  readonly dark: boolean;
  /** RES-23 temperatureAt(bench anchor) < temp.comfort.min || > temp.comfort.max (boundaries comfortable). */
  readonly temperatureOutOfRange: boolean;
}

export interface ResearchMoodWorldApi {
  /**
   * RES-22 (director W2-4 1B) is `tile` lit at world.tick? Working source = a completed building of
   * research.light.sourceKinds that is enabled AND powered AND not broken (PWR-05 slots). r = research.light.radius,
   * distance from `tile` to the source's anchor tile: dx² + dy² <= r² (Euclidean, inclusive).
   * - `tile` in an indoor room (MAP-40 rooms[roomIdByTile].indoor): lit iff a working source in range has its anchor in
   *   the SAME room (roomIdByTile equal). Daylight never reaches indoors.
   * - otherwise (outdoor: no room or a non-indoor room): lit iff daytime (PWR-13 window reused: power.solarPanels.solarPanel
   *   .sunriseHour <= clock hour < .sunsetHour, WLD-16 getGameTime(world.tick).hour) OR a working source in range has its anchor outdoors too (not in
   *   an indoor room).
   */
  isTileLit(world: WorldState, tile: TileIndex, config: SimConfig): boolean;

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
   * malnutrition), isWellFed, getTemperatureFeel(temperatureAt(colonist tile), temp.comfort), getPainLevel(health),
   * getColonistWorkTalent, moodById[id].memoryUntilTick. null for an unknown or dead colonist (incapacitated included).
   */
  getColonistMoodFactorInput(world: WorldState, colonistId: ColonistId, config: SimConfig): MoodFactorInput | null;

  /** MOOD-41 getMoodFactors(getColonistMoodFactorInput) — [] for an unknown or dead colonist. */
  getColonistMoodFactors(world: WorldState, colonistId: ColonistId, config: SimConfig): readonly MoodFactor[];

  /** MOOD-41 getMoodTarget(getColonistMoodFactors) — null for an unknown or dead colonist. */
  getColonistMoodTarget(world: WorldState, colonistId: ColonistId, config: SimConfig): number | null;
}

/**
 * PR-W3-2A combat world helpers (WLD-131~137). Implemented in ./combatWorld.ts, re-exported from ./index.ts. Every
 * function is pure (inputs unchanged) and reads numbers from `config` only.
 */
export interface CombatWorldApi {
  /**
   * WLD-131 raid spawn tiles, ascending: map.canyon.entranceTiles when the canyon meta exists; else the passable tiles
   * of the east edge (x = width − 1); else every passable edge tile (row-major). [] = no spawn (the raid is skipped).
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
   * - Plan = the ORD-36 / 37 muster of the current state (the same candidates, locker check and `skipGearSwap` option
   *   `musterBattleFormation` gets): every deployment (colonist with a preset slot, not a patient).
   * - Per deployment: when it needs a gear swap and a locker access tile is reachable (WLD-134): path to the nearest
   *   access tile + `combatWorld.gearSwapTicks` + path from that tile to the slot; otherwise the path to the slot.
   *   Paths = findPathToAny over `world.nav`; path time = Σ over entered tiles of 1 / (getGaitTilesPerTick('run') ×
   *   tile speed) = 1 / (movement.baseTilesPerTick × movement.gaitMultiplier.run × tile speed) — muster legs are
   *   `move` jobs, which always run (WLD-141 / WLD-142, PR-GAIT; OQ-335 required item 2) — (pain / capacity / rain /
   *   malnutrition slowdowns ignored), rounded up per deployment. `combatWorld.gearSwapTicks` is not movement (no gait).
   * - Deployments whose slot is unreachable are left out. null = a muster is already active, or nothing would deploy
   *   and reach its slot.
   */
  estimateMusterTicks(world: WorldState, config: SimConfig, skipGearSwap: boolean): number | null;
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
   *   - emergency work: `getColonistSchedulePreset(world, colonistId, config) === 'emergencyWork'` (AI-02);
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
