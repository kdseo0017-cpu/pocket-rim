/**
 * 개편 R5 WLD-213 minimal UI view models: the hub part of the building sheet (combat locker / power panel), its verbs,
 * the [이설] placement preview and the first-raid locker warning chip. Expected values come from config, the map hub
 * API (MAP-123 / 125 dry runs) and the LockerWorldApi queries — never from the implementation under test.
 */
import { describe, expect, it } from 'vitest';
import { RAID_PRESET_CONFIG } from '../data/raidPresetConfig';
import { SIM_CONFIG } from '../data/worldConfig';
import { placeBuildingBlueprint, placeRelocationBlueprint, toIndex } from '../sim/map';
import type { BuildingId, BuildingKindId, TilePos } from '../sim/map/types';
import { createStorytellerState } from '../sim/storyteller';
import { createRaidPresetWorld, readLockerCraftSlots, stepWorld } from '../sim/world';
import { LOCKER_RECIPE_IDS } from '../sim/world/types';
import type { SimCommand, WorldState } from '../sim/world/types';
import { at, W0, withBuildingPatch, withBuildings, withoutRaids } from '../sim/world/testHelpers';
import * as alertsUi from './alerts';
import { firstRaidWarningChip } from './alerts';
import { KO } from './i18n/ko';
import { buildingSheetModel, facilityPreview, hubSheetCommands } from './powerTemp';
import { previewTiles } from './selection';
import type { BuildingSheetModel, HubSheetModel, LockerWarningUiApi } from './types';

const cfg = SIM_CONFIG;
const LOCKER_WARNING_API: LockerWarningUiApi = alertsUi;

const P0: WorldState = withoutRaids(createRaidPresetWorld(cfg, RAID_PRESET_CONFIG));
const LOCKER = Object.values(P0.map.buildingsById).find((b) => cfg.build.lockerTiers.kinds.includes(b.kind))!.id;
const BED = Object.values(P0.map.buildingsById).find((b) => b.kind === 'bed')!.id;

const BUILD_NO_CAP = {
  ...cfg.build,
  buildings: Object.fromEntries(Object.entries(cfg.build.buildings).map(([k, s]) => [k, { ...s, maxPerBase: null }])),
} as typeof cfg.build;

function spotFor(w: WorldState, kind: BuildingKindId, from: number): TilePos {
  for (let r = from; r < 30; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const pos = at(dx, dy);
        if (placeBuildingBlueprint(w.map, kind, pos, 0, cfg.map, BUILD_NO_CAP).placed !== null) return pos;
      }
    }
  }
  throw new Error(`setup: no spot for ${kind}`);
}

function withPanel(w: WorldState): { world: WorldState; panelId: BuildingId } {
  const r = withBuildings(w, [{ kind: 'powerPanel', pos: spotFor(w, 'powerPanel', 8) }]);
  return { world: r.world, panelId: r.ids[0]! };
}

const withTier = (w: WorldState, tier: number): WorldState =>
  withBuildingPatch(w, LOCKER, { state: { ...w.map.buildingsById[LOCKER]!.state, tier } });

const sheet = (w: WorldState, id: BuildingId): BuildingSheetModel => buildingSheetModel(w, id, cfg)!;
const hubOf = (w: WorldState, id: BuildingId): HubSheetModel => sheet(w, id).hub!;

const step1 = (w: WorldState, commands: readonly SimCommand[]): WorldState => stepWorld(w, commands, cfg).world;

describe('WLD-213 hub sheet model (buildingSheetModel.hub)', () => {
  it('WLD-213 a building without relocatableOnly has hub null', () => {
    expect(sheet(P0, BED).hub).toBeNull();
  });

  it('WLD-213 T1 locker without a panel: tier 1, [업그레이드] refused requiresPowerPanel, cost of tier 2, slots, recipes by research', () => {
    const hub = hubOf(P0, LOCKER);
    expect(hub.busy).toBe(false);
    expect(hub.relocating).toBe(false);
    expect(hub.canRelocate).toBe(true);
    expect(hub.panel).toBeNull();
    const locker = hub.locker!;
    expect(locker.tier).toBe(1);
    expect(locker.upgradeRejected).toBe('requiresPowerPanel');
    expect(locker.upgradeCost).toEqual(cfg.build.lockerTiers.tiers[2]!.cost);
    expect(locker.slots).toEqual(readLockerCraftSlots(P0.map.buildingsById[LOCKER]!));
    expect(locker.craftPaused).toBe(false);
    const recipes = cfg.combatWorld.lockerCraft.recipes;
    expect(locker.recipes).toEqual(
      LOCKER_RECIPE_IDS.filter((id) => {
        const node = recipes[id].research;
        return node === null || P0.research.completed.includes(node);
      }),
    );
    expect(locker.recipes).not.toContain('firstAidKit');
  });

  it('WLD-213 with a completed panel the upgrade is enabled; at maxTierAct1 it is tierMax with no cost', () => {
    const { world } = withPanel(P0);
    expect(hubOf(world, LOCKER).locker!.upgradeRejected).toBeNull();
    const top = withTier(world, cfg.build.lockerTiers.maxTierAct1);
    expect(hubOf(top, LOCKER).locker).toMatchObject({ tier: cfg.build.lockerTiers.maxTierAct1, upgradeRejected: 'tierMax', upgradeCost: null });
  });

  it('WLD-213 a relocation in progress: busy, relocating, [이설] disabled, upgrade refused hubBusy', () => {
    const pos = spotFor(P0, 'combatLocker', 8);
    const w = step1(P0, [{ type: 'placeRelocation', buildingId: LOCKER, x: pos.x, y: pos.y, rotation: 0 }]);
    const hub = hubOf(w, LOCKER);
    expect(hub).toMatchObject({ busy: true, relocating: true, canRelocate: false });
    expect(hub.locker!.upgradeRejected).toBe('hubBusy');
  });

  it('WLD-213 an upgrade in progress: busy but not relocating', () => {
    const { world } = withPanel(P0);
    const w = step1(world, [{ type: 'upgradeHub', buildingId: LOCKER }]);
    expect(hubOf(w, LOCKER)).toMatchObject({ busy: true, relocating: false, canRelocate: false });
  });

  it('WLD-213 craftPaused follows isLockerCraftPaused (combatPowerMode)', () => {
    const w: WorldState = { ...P0, combat: { ...P0.combat, combatPowerMode: true } };
    expect(hubOf(w, LOCKER).locker!.craftPaused).toBe(true);
  });

  it('WLD-213 power panel sheet: locker null, panel { combatPowerOn, pendingTarget }', () => {
    const { world, panelId } = withPanel(P0);
    expect(hubOf(world, panelId)).toMatchObject({ busy: false, canRelocate: true, locker: null, panel: { combatPowerOn: false, pendingTarget: null } });
    const pending: WorldState = { ...world, combat: { ...world.combat, powerLever: { target: true, source: 'manual', operatorId: null } } };
    expect(hubOf(pending, panelId).panel).toEqual({ combatPowerOn: false, pendingTarget: true });
  });
});

describe('WLD-213 hubSheetCommands', () => {
  it('WLD-213 upgrade → upgradeHub; setCraft → setLockerCraft', () => {
    const m = sheet(P0, LOCKER);
    expect(hubSheetCommands(P0, m, { kind: 'upgrade' }, cfg)).toEqual([{ type: 'upgradeHub', buildingId: LOCKER }]);
    expect(hubSheetCommands(P0, m, { kind: 'setCraft', slot: 1, recipe: 'empAmmo', count: 4 }, cfg)).toEqual([
      { type: 'setLockerCraft', buildingId: LOCKER, slot: 1, recipe: 'empAmmo', count: 4 },
    ]);
  });

  it('WLD-213 toggleCombatPower → toggleCombatPower { on: !(pendingTarget ?? combatPowerOn) }', () => {
    const { world, panelId } = withPanel(P0);
    expect(hubSheetCommands(world, sheet(world, panelId), { kind: 'toggleCombatPower' }, cfg)).toEqual([{ type: 'toggleCombatPower', on: true }]);
    const pending: WorldState = { ...world, combat: { ...world.combat, powerLever: { target: true, source: 'manual', operatorId: null } } };
    expect(hubSheetCommands(pending, sheet(pending, panelId), { kind: 'toggleCombatPower' }, cfg)).toEqual([{ type: 'toggleCombatPower', on: false }]);
    const on: WorldState = { ...world, combat: { ...world.combat, combatPowerMode: true } };
    expect(hubSheetCommands(on, sheet(on, panelId), { kind: 'toggleCombatPower' }, cfg)).toEqual([{ type: 'toggleCombatPower', on: false }]);
  });

  it('WLD-213 a verb that does not fit the hub → [] (no hub, panel verb on a locker, locker verb on a panel)', () => {
    const { world, panelId } = withPanel(P0);
    expect(hubSheetCommands(world, sheet(world, BED), { kind: 'upgrade' }, cfg)).toEqual([]);
    expect(hubSheetCommands(world, sheet(world, LOCKER), { kind: 'toggleCombatPower' }, cfg)).toEqual([]);
    expect(hubSheetCommands(world, sheet(world, panelId), { kind: 'upgrade' }, cfg)).toEqual([]);
    expect(hubSheetCommands(world, sheet(world, panelId), { kind: 'setCraft', slot: 0, recipe: null, count: 0 }, cfg)).toEqual([]);
  });
});

describe('WLD-213 [이설] placement preview (facilityPreview relocateFrom)', () => {
  it('WLD-213 relocate mode follows the MAP-123 dry run (maxPerBase ignored, overlapsSource at the own anchor)', () => {
    const free = spotFor(P0, 'combatLocker', 8);
    // control: an ordinary placement of a second locker is refused by maxPerBase
    expect(facilityPreview(P0, 'combatLocker', free, 0, cfg).valid).toBe(false);
    const ok = facilityPreview(P0, 'combatLocker', free, 0, cfg, LOCKER);
    const dry = placeRelocationBlueprint(P0.map, LOCKER, free, 0, cfg.map, cfg.build);
    expect(ok.valid).toBe(true);
    expect(ok.reason).toBeNull();
    expect(dry.rejected).toBeNull();
    const own = P0.map.buildingsById[LOCKER]!.anchorTile;
    const ownPos = { x: own % P0.map.width, y: Math.floor(own / P0.map.width) };
    const bad = facilityPreview(P0, 'combatLocker', ownPos, 0, cfg, LOCKER);
    expect(bad.valid).toBe(false);
    expect(bad.reason).toBe('overlapsSource');
    expect(bad.tiles.every((t) => t.valid === false)).toBe(true);
    expect(toIndex(P0.map.width, ownPos.x, ownPos.y)).toBe(own);
  });
});

describe('MAP-122 / WLD-213 demolish tool on a hub', () => {
  it('MAP-122 the demolish preview marks hub tiles invalid (the command is refused relocateOnly); an ordinary building stays valid', () => {
    const tileOf = (id: BuildingId): TilePos => {
      const a = P0.map.buildingsById[id]!.anchorTile;
      return { x: a % P0.map.width, y: Math.floor(a / P0.map.width) };
    };
    expect(previewTiles(P0, 'demolish', [tileOf(BED)], cfg)).toEqual([{ ...tileOf(BED), valid: true }]);
    expect(previewTiles(P0, 'demolish', [tileOf(LOCKER)], cfg)).toEqual([{ ...tileOf(LOCKER), valid: false }]);
  });
});

describe('WLD-208 / 213 first-raid locker warning chip', () => {
  const { ticksPerGameHour: tph, hoursPerGameDay, startHour } = cfg.world;
  const dayStart = (day: number): number => ((day - 1) * hoursPerGameDay - startHour) * tph;

  it('LockerWarningUiApi conformance', () => {
    expect(typeof LOCKER_WARNING_API.firstRaidWarningChip).toBe('function');
  });

  it('WLD-213 no locker from warnFromDay → a yellow chip with the warning tip; with a locker → null', () => {
    const fresh: WorldState = { ...W0, tick: dayStart(cfg.storyteller.lockerGate.warnFromDay), storyteller: createStorytellerState() };
    expect(firstRaidWarningChip(fresh, cfg)).toEqual({ level: 'yellow', tip: KO.combat.texts.firstRaidLockerWarning });
    expect(firstRaidWarningChip({ ...fresh, tick: dayStart(cfg.storyteller.lockerGate.warnFromDay) - 1 }, cfg)).toBeNull();
    expect(firstRaidWarningChip(P0, cfg)).toBeNull();
  });
});
