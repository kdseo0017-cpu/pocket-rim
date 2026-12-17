/**
 * PR-W3-0.5 layer-1 power stress bench (docs/BALANCE_BENCH.md BNC-01~14).
 *
 * Pure and deterministic like the 15-day bench: every balance number comes from the injected `SimConfig` or the
 * injected `PowerSweepConfig` (ARCH-14). The synthetic net (BNC-10) uses the real `runPowerHour` as is — battery
 * physics (charge efficiency / self-discharge) lives in `src/sim/power`, never here. `enabled` / slots are patched
 * into new building objects right before each balance; the injected configs and maps are never mutated.
 */

import { computeBuildingIdByTile } from '../map';
import type {
  BuildConfig,
  BuildingId,
  BuildingInstance,
  BuildingKindId,
  MapState,
  StructureKind,
} from '../map/types';
import { hvacDemand } from '../temp';
import { computePowerGrid, getPowerSummary, readPowerSlots, runPowerHour, writePowerSlots } from '../power';
import type { PowerConfig } from '../power/types';
import type { SimConfig } from '../world/types';
import type {
  PowerDistributionStats,
  PowerHourSample,
  PowerSampleWindow,
  PowerSweepAxes,
  PowerSweepCell,
  PowerSweepCellResult,
  PowerSweepConfig,
  StoredStat,
} from './types';

/** BNC-03 min / mean / max of `values`; null when empty. Pure. */
function storedStats(values: readonly number[]): StoredStat | null {
  if (values.length === 0) return null;
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  let sum = 0;
  for (const value of values) {
    if (value < min) min = value;
    if (value > max) max = value;
    sum += value;
  }
  return { count: values.length, min, mean: sum / values.length, max };
}

/** BNC-03. Aggregate the samples with day > warmupDays (BNC-02 night window; dawn / evening stored stats). Pure. */
export function summarizePowerSamples(
  samples: readonly PowerHourSample[],
  sampling: PowerSampleWindow,
): PowerDistributionStats {
  let counted = 0;
  let nightHours = 0;
  let nightOutageHours = 0;
  let peakStored = 0;
  let peakCapacity = 0;
  const dawnValues: number[] = [];
  const eveningValues: number[] = [];

  for (const sample of samples) {
    if (sample.day <= sampling.warmupDays) continue;
    counted += 1;

    const night = sample.hour >= sampling.nightStartHour || sample.hour < sampling.nightEndHour;
    if (night) {
      nightHours += 1;
      if (sample.shedCount > 0) nightOutageHours += 1;
    }
    if (sample.hour === sampling.dawnHour) dawnValues.push(sample.stored);
    if (sample.hour === sampling.eveningHour) eveningValues.push(sample.stored);
    if (sample.stored > peakStored) peakStored = sample.stored;
    if (sample.capacity > peakCapacity) peakCapacity = sample.capacity;
  }

  return {
    samples: counted,
    nightHours,
    nightOutageHours,
    nightOutageRate: nightHours === 0 ? null : nightOutageHours / nightHours,
    dawn: storedStats(dawnValues),
    evening: storedStats(eveningValues),
    peakStored,
    peakCapacity,
  };
}

/** BNC-11. 4-axis cartesian product (efficiency → selfDischarge → solarPeak → batteryCount, last fastest). */
export function listPowerSweepCells(axes: PowerSweepAxes): readonly PowerSweepCell[] {
  const cells: PowerSweepCell[] = [];
  for (const efficiency of axes.efficiency) {
    for (const selfDischargePerHour of axes.selfDischargePerHour) {
      for (const solarPeak of axes.solarPeak) {
        for (const batteryCount of axes.batteryCount) {
          cells.push({ efficiency, selfDischargePerHour, solarPeak, batteryCount });
        }
      }
    }
  }
  return cells;
}

/** `[fromHour, toHour)`; fromHour > toHour wraps past midnight; fromHour === toHour = all day. */
function isScheduled(hour: number, fromHour: number, toHour: number): boolean {
  if (fromHour === toHour) return true;
  if (fromHour > toHour) return hour >= fromHour || hour < toHour;
  return hour >= fromHour && hour < toHour;
}

type EntryRole = 'battery' | 'generator' | 'solar' | 'load';

interface NetEntry {
  readonly role: EntryRole;
  readonly kind: BuildingKindId;
  readonly fromHour: number;
  readonly toHour: number;
}

interface PlacedBuilding {
  readonly id: BuildingId;
  readonly entry: NetEntry;
}

interface NetRunOutcome {
  readonly samples: PowerHourSample[];
  readonly loss: number;
  readonly storedAtPrepEnd: number | null;
}

/**
 * BNC-10/12/13. One synthetic layer-1 net (real `runPowerHour`, no shelter pack) for one cell, plus the BNC-12
 * raid-warning prep run. Pure: `cell`, `sweep` and `config` are never mutated (new config / map / building objects).
 */
export function runPowerSweepCell(
  cell: PowerSweepCell,
  sweep: PowerSweepConfig,
  config: SimConfig,
): PowerSweepCellResult {
  const batterySpec = config.power.batteries[sweep.batteryKind];
  if (batterySpec === undefined) {
    throw new Error('powerBench: unknown battery kind');
  }
  const generatorSpec = config.power.fuelGenerators[sweep.generatorKind];
  if (sweep.generators > 0 && generatorSpec === undefined) {
    throw new Error('powerBench: unknown fuel generator kind');
  }
  const fuelCapacity = generatorSpec?.fuelCapacity ?? 0;

  // BNC-10 cell injection: new config objects built with spreads (the injected ones stay untouched).
  const powerConfig: PowerConfig = {
    ...config.power,
    batteries: {
      ...config.power.batteries,
      [sweep.batteryKind]: {
        ...batterySpec,
        efficiency: cell.efficiency,
        selfDischargePerHour: cell.selfDischargePerHour,
      },
    },
  };
  // This synthetic net has no rooms. Model maximum coverage in clear weather.
  const loads = { ...config.build.buildings };
  for (const { kind } of sweep.loads) {
    const spec = loads[kind];
    if (spec.dynamicLoad === 'hvac') {
      const { tilesPerUnit, demand } = config.temp.hvac;
      loads[kind] = { ...spec, powerDelta: -hvacDemand(tilesPerUnit, demand.clear) };
    }
  }
  const buildConfig: BuildConfig = {
    ...config.build,
    buildings: {
      ...loads,
      [sweep.solarKind]: {
        ...config.build.buildings[sweep.solarKind],
        powerDelta: cell.solarPeak,
      },
    },
  };

  // 1. Building list, in the contract order, with each load's own schedule (never keyed by kind).
  const entries: NetEntry[] = [];
  const add = (role: EntryRole, kind: BuildingKindId): void => {
    entries.push({ role, kind, fromHour: 0, toHour: 0 });
  };
  for (let i = 0; i < cell.batteryCount; i++) add('battery', sweep.batteryKind);
  for (let i = 0; i < sweep.generators; i++) add('generator', sweep.generatorKind);
  for (let i = 0; i < sweep.solarPanels; i++) add('solar', sweep.solarKind);
  for (const load of sweep.loads) {
    for (let i = 0; i < load.count; i++) {
      entries.push({ role: 'load', kind: load.kind, fromHour: load.fromHour, toHour: load.toHour });
    }
  }

  // 2. One row of buildings at y = 1, anchored left to right.
  let sumW = 0;
  let maxH = 1;
  for (const entry of entries) {
    const size = config.build.buildings[entry.kind].size;
    sumW += size.w;
    if (size.h > maxH) maxH = size.h;
  }
  const width = sumW + 1;
  const height = 1 + maxH + 1;
  const size = width * height;

  // 3. Blank map (the shape `src/sim/power/power.test.ts` uses) with a wire row at y = 0 and an isolated hatch.
  const nulls = (): null[] => new Array<null>(size).fill(null);
  const wireRow: (StructureKind | null)[] = nulls();
  for (let x = 0; x < width; x++) wireRow[x] = 'wire';

  const blank: MapState = {
    width,
    height,
    terrain: new Array(size).fill('soil'),
    objects: nulls(),
    structures: { building: nulls(), floor: nulls(), roof: nulls(), wire: wireRow },
    buildingsById: {},
    nextBuildingSeq: 1,
    buildingIdByTile: new Int32Array(size).fill(-1),
    blueprints: {},
    designations: {},
    ruinParts: {},
    ruinTextile: {},
    ruinClusterByTile: {},
    hatchIndex: (height - 1) * width + (width - 1),
    orbitalBeamNodeAnchors: [],
    lastPlacement: [],
    dirtyFlags: { nav: false, room: false, power: false,hvac:false,safeZone:false },
    structureHp: {},
    facingByTile: {},
    disabledTileModules: {},
    enclosedDoors: [],
    roomIdByTile: new Int32Array(size).fill(-1),
    rooms: [],
  };

  const buildingsById: Record<BuildingId, BuildingInstance> = {};
  const placed: PlacedBuilding[] = [];
  let x = 0;
  let id = 1;
  for (const entry of entries) {
    buildingsById[id] = {
      id,
      kind: entry.kind,
      anchorTile: width + x,
      rotation: 0,
      enabled: true,
      state: {},
    };
    placed.push({ id, entry });
    x += config.build.buildings[entry.kind].size.w;
    id += 1;
  }

  const populated: MapState = { ...blank, buildingsById, nextBuildingSeq: id };
  const placedMap: MapState = {
    ...populated,
    buildingIdByTile: computeBuildingIdByTile(populated, buildConfig),
  };
  const grid = computePowerGrid(placedMap, buildConfig, powerConfig);

  // Programming-error guard: every placed building sits in one net, and the hatch stays out of it.
  if (placed.length > 0) {
    const first = placed[0] as PlacedBuilding;
    const firstInstance = buildingsById[first.id];
    if (firstInstance === undefined) {
      throw new Error('powerBench: a placed building is missing from the map');
    }
    const netId = grid.netByTile[firstInstance.anchorTile];
    const net = grid.nets.find((candidate) => candidate.id === netId);
    if (net === undefined || net.hasHatch || net.buildingIds.length !== placed.length) {
      throw new Error('powerBench: the synthetic buildings did not form one hatch-free net');
    }
    for (const building of placed) {
      const instance = buildingsById[building.id];
      if (instance === undefined || grid.netByTile[instance.anchorTile] !== netId) {
        throw new Error('powerBench: the synthetic buildings span multiple nets');
      }
    }
  }

  const hpd = config.world.hoursPerGameDay;
  const tph = config.world.ticksPerGameHour;
  const balanceCount = sweep.days * hpd;
  const prepStart = (sweep.prep.day - 1) * hpd + sweep.prep.startHour;
  const prepEnd = prepStart + sweep.prep.hours - 1;
  const shedKinds = sweep.prep.shedKinds;
  const rain = config.weather.rain;

  const runNet = (prepMode: boolean): NetRunOutcome => {
    let map: MapState = placedMap;
    const samples: PowerHourSample[] = [];
    let loss = 0;
    let storedAtPrepEnd: number | null = null;
    const lastBalance = prepMode ? prepEnd : balanceCount - 1;

    for (let i = 0; i <= lastBalance; i++) {
      const hour = i % hpd;
      const tick = i * tph;
      const inPrep = prepMode && i >= prepStart && i <= prepEnd;

      // 5. Right before the balance: refuel every generator, set overdrive and every load's `enabled`.
      let buildings = map.buildingsById;
      for (const building of placed) {
        const instance = buildings[building.id];
        if (instance === undefined) continue;
        const entry = building.entry;
        if (entry.role === 'generator') {
          const next = writePowerSlots(instance, { fuel: fuelCapacity, overdrive: inPrep });
          if (next !== instance) buildings = { ...buildings, [instance.id]: next };
        } else if (entry.role === 'load') {
          const enabled = isScheduled(hour, entry.fromHour, entry.toHour) && !(inPrep && shedKinds.includes(instance.kind));
          if (instance.enabled !== enabled) buildings = { ...buildings, [instance.id]: { ...instance, enabled } };
        }
      }
      const patched: MapState = buildings === map.buildingsById ? map : { ...map, buildingsById: buildings };

      // BNC-13 self-discharge loss: stored right before the balance x k, baseline run only.
      if (!prepMode) {
        for (const building of placed) {
          if (building.entry.role !== 'battery') continue;
          const instance = patched.buildingsById[building.id];
          if (instance === undefined) continue;
          loss += readPowerSlots(instance, powerConfig).stored * cell.selfDischargePerHour;
        }
      }

      const result = runPowerHour(
        { map: patched, grid, tick, hourOfDay: hour, raining: false, ticksPerGameHour: tph },
        { power: powerConfig, build: buildConfig, rain },
      );
      map = { ...patched, buildingsById: result.buildingsById };

      // 6. Right after the balance: one BNC-01-shaped sample (with the cell-injected configs).
      const summary = getPowerSummary(map, tick, tph, powerConfig, buildConfig);
      if (!prepMode) {
        samples.push({
          day: Math.floor(i / hpd) + 1,
          hour,
          stored: summary.stored,
          capacity: summary.capacity,
          shedCount: summary.shedCount,
        });
      }
      if (i === prepEnd) storedAtPrepEnd = summary.stored;
    }

    return { samples, loss, storedAtPrepEnd };
  };

  const baseline = runNet(false);
  const prepped = runNet(true);
  if (baseline.storedAtPrepEnd === null || prepped.storedAtPrepEnd === null) {
    throw new Error('powerBench: the prep range lies outside the sweep days');
  }

  return {
    cell,
    capacity: cell.batteryCount * batterySpec.capacity,
    stats: summarizePowerSamples(baseline.samples, sweep.sampling),
    selfDischargeLoss: baseline.loss,
    prep: { baselineStored: baseline.storedAtPrepEnd, preppedStored: prepped.storedAtPrepEnd },
  };
}

/** BNC-11. Every cell of `sweep.axes` in `listPowerSweepCells` order. Pure. */
export function runPowerSweep(
  sweep: PowerSweepConfig,
  config: SimConfig,
): readonly PowerSweepCellResult[] {
  return listPowerSweepCells(sweep.axes).map((cell) => runPowerSweepCell(cell, sweep, config));
}

const REPORT_HEADER =
  'eta k solarPeak batteries capacity nightOutage dawnMin eveningMean peakStored selfDischargeLoss prepBaseline prepPrepped';

/** BNC-14. ASCII table: a header, one line per result in order, trailing newline. Values are `toFixed(1)`; null → `-`. */
export function formatPowerSweepReport(results: readonly PowerSweepCellResult[]): string {
  const lines: string[] = [REPORT_HEADER];
  for (const result of results) {
    const { cell, capacity, stats, selfDischargeLoss, prep } = result;
    const rate =
      stats.nightOutageRate === null ? '-' : `${(stats.nightOutageRate * 100).toFixed(1)}%`;
    const dawn = stats.dawn === null ? '-' : stats.dawn.min.toFixed(1);
    const evening = stats.evening === null ? '-' : stats.evening.mean.toFixed(1);
    lines.push(
      [
        String(cell.efficiency),
        String(cell.selfDischargePerHour),
        String(cell.solarPeak),
        String(cell.batteryCount),
        capacity.toFixed(1),
        rate,
        dawn,
        evening,
        stats.peakStored.toFixed(1),
        selfDischargeLoss.toFixed(1),
        prep.baselineStored.toFixed(1),
        prep.preppedStored.toFixed(1),
      ].join(' '),
    );
  }
  return `${lines.join('\n')}\n`;
}
