import { describe, expect, it } from 'vitest';
import { HOST_CONFIG } from '../data/hostConfig';
import { FORT_TOOL_IDS, VIEW_CONFIG } from '../data/viewConfig';
import { SIM_CONFIG, WORLD_CONFIG } from '../data/worldConfig';
import { blueprintKey, computeOutwardMasks, createZone, designate, placeBlueprints, toIndex } from '../sim/map';
import type { TilePos, ZoneSettings } from '../sim/map/types';
import type { ResearchNodeId } from '../sim/research/types';
import { createWorld } from '../sim/world';
import type { WorldState } from '../sim/world/types';
import {
  clockSignal,
  formatClock,
  formatTemplate,
  indoorRoomCount,
  nextSpeed,
  pickColonist,
  previewCost,
  resourceSignal,
  speedIcon,
} from './hudModel';
import { KO } from './i18n/ko';
import { facilityPreview } from './powerTemp';
import { clipToMap, mergeTiles, previewTiles, rectTiles, toggleTile, toolCommands, upgradeResearchLocked } from './selection';
import { TOOL_SPECS, toolsForMode } from './tools';
import { RESOURCE_IDS } from '../sim/map/types';
import { SPEED_ICON_IDS, TOOL_IDS } from './types';

const cfg = SIM_CONFIG;
const W0 = createWorld(77, cfg);
const WIDTH = W0.map.width;
const HATCH = { x: W0.map.hatchIndex % WIDTH, y: Math.floor(W0.map.hatchIndex / WIDTH) };
const at = (dx: number, dy: number): TilePos => ({ x: HATCH.x + dx, y: HATCH.y + dy });
const tileOfObject = (id: string): TilePos => {
  const i = W0.map.objects.findIndex((o) => o === id);
  if (i < 0) throw new Error(`no ${id} on the fixture map`);
  return { x: i % WIDTH, y: Math.floor(i / WIDTH) };
};

describe('tool registry', () => {
  it('tools; build tray = wall/door/floor/roof/wire; designate tray = mine/chop/deconstruct/demolish/forage/cancel', () => {
    expect(Object.keys(TOOL_SPECS).sort()).toEqual([...TOOL_IDS].sort());
    // W2-2 (UX-07 / UX-16): [취소] lives only in the command tray (it cancels blueprints and designations alike), so the
    // build tray fits the 780x360 20% budget with [구역 ▸] [설비] [되돌리기].
    expect(toolsForMode('build')).toEqual(['wall', 'door', 'floor', 'roof', 'wire']);
    expect(TOOL_SPECS.cancel.modes).toEqual(['designate']);
    // W2-2 P1a-03: [채집] joins the designate tray.
    expect(toolsForMode('designate')).toEqual(['mine', 'chop', 'deconstruct', 'demolish', 'forage', 'cancel']);
    expect(toolsForMode('select')).toEqual([]);
    // W2-2 P1a-03: the [구역] tools live only in the build tray's [구역 ▸] category (no direct tray slot).
    for (const id of ['stockpile', 'growing', 'zoneErase'] as const) expect(TOOL_SPECS[id].modes).toEqual([]);
    expect(TOOL_SPECS.stockpile.action).toEqual({ kind: 'zone', zone: 'stockpile' });
    expect(TOOL_SPECS.growing.action).toEqual({ kind: 'zone', zone: 'growing' });
    expect(TOOL_SPECS.zoneErase.action).toEqual({ kind: 'zoneErase' });
    expect(TOOL_SPECS.forage.action).toEqual({ kind: 'designate', designation: 'forage' });
  });
});

describe('two-step selection geometry', () => {
  it('rectTiles filled: every tile of the rectangle, row-major, any corner order', () => {
    const expected = [
      { x: 2, y: 5 },
      { x: 3, y: 5 },
      { x: 4, y: 5 },
      { x: 2, y: 6 },
      { x: 3, y: 6 },
      { x: 4, y: 6 },
    ];
    expect(rectTiles({ x: 2, y: 5 }, { x: 4, y: 6 }, 'filled')).toEqual(expected);
    expect(rectTiles({ x: 4, y: 6 }, { x: 2, y: 5 }, 'filled')).toEqual(expected);
    expect(rectTiles({ x: 3, y: 3 }, { x: 3, y: 3 }, 'filled')).toEqual([{ x: 3, y: 3 }]);
  });

  it('rectTiles outline: only the 1-tile perimeter (a line when 1 tile thick)', () => {
    const ring = rectTiles({ x: 0, y: 0 }, { x: 3, y: 2 }, 'outline');
    expect(ring).toEqual([
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 2, y: 0 },
      { x: 3, y: 0 },
      { x: 0, y: 1 },
      { x: 3, y: 1 },
      { x: 0, y: 2 },
      { x: 1, y: 2 },
      { x: 2, y: 2 },
      { x: 3, y: 2 },
    ]);
    expect(rectTiles({ x: 5, y: 1 }, { x: 5, y: 4 }, 'outline')).toHaveLength(4);
    expect(rectTiles({ x: 0, y: 0 }, { x: 1, y: 1 }, 'outline')).toHaveLength(4);
  });

  it('mergeTiles keeps order and drops duplicates; toggleTile adds or removes one tile', () => {
    const a = [
      { x: 1, y: 1 },
      { x: 2, y: 1 },
    ];
    expect(mergeTiles(a, [{ x: 2, y: 1 }, { x: 3, y: 1 }])).toEqual([...a, { x: 3, y: 1 }]);
    expect(toggleTile(a, { x: 1, y: 1 })).toEqual([{ x: 2, y: 1 }]);
    expect(toggleTile(a, { x: 9, y: 9 })).toEqual([...a, { x: 9, y: 9 }]);
    expect(a).toHaveLength(2); // input untouched
  });

  it('clipToMap drops tiles outside the grid', () => {
    expect(
      clipToMap(
        [
          { x: -1, y: 0 },
          { x: 0, y: 0 },
          { x: WIDTH, y: 0 },
          { x: 3, y: W0.map.height - 1 },
        ],
        WIDTH,
        W0.map.height,
      ),
    ).toEqual([
      { x: 0, y: 0 },
      { x: 3, y: W0.map.height - 1 },
    ]);
  });
});

describe('two-step preview (green / red) mirrors the simulation rules', () => {
  it('blueprint tools: valid exactly where placeBlueprints would place', () => {
    const rock = tileOfObject('rockHill');
    const tiles = [at(1, 1), at(2, 1), rock];
    const frozen = JSON.stringify(W0.map.blueprints);
    const preview = previewTiles(W0, 'wall', tiles, cfg);
    const placed = new Set(placeBlueprints(W0.map, 'wall', tiles, cfg.map, cfg.build).placed);
    expect(preview).toEqual(
      tiles.map((t) => ({ x: t.x, y: t.y, valid: placed.has(`building:${toIndex(WIDTH, t.x, t.y)}`) })),
    );
    expect(preview.map((p) => p.valid)).toEqual([true, true, false]);
    expect(JSON.stringify(W0.map.blueprints)).toBe(frozen);
  });

  it('PR-AC MAP-82: a tree / berry bush tile previews valid (green) for walls and facilities; a rock hill stays red', () => {
    const tree = tileOfObject('tree');
    const bush = tileOfObject('berryBush');
    const rock = tileOfObject('rockHill');
    expect(previewTiles(W0, 'wall', [tree, bush, rock], cfg).map((p) => p.valid)).toEqual([true, true, false]);
    expect(facilityPreview(W0, 'lamp', tree, 0, cfg).valid).toBe(true);
    expect(facilityPreview(W0, 'lamp', rock, 0, cfg).reason).toBe('naturalObject');
  });

  it('designation tools: valid exactly where designate would add', () => {
    const rock = tileOfObject('rockHill');
    const tiles = [rock, at(1, 1)];
    expect(previewTiles(W0, 'mine', tiles, cfg).map((p) => p.valid)).toEqual([true, false]);
    expect(previewTiles(W0, 'chop', [tileOfObject('tree')], cfg).map((p) => p.valid)).toEqual([true]);
  });

  it('cancel tool: valid where a blueprint (any layer) or a designation exists', () => {
    const rock = tileOfObject('rockHill');
    let map = placeBlueprints(W0.map, 'floor', [at(1, 1)], cfg.map, cfg.build).map;
    map = designate(map, 'mine', [rock], cfg.map).map;
    const world: WorldState = { ...W0, map };
    expect(previewTiles(world, 'cancel', [at(1, 1), rock, at(2, 2)], cfg).map((p) => p.valid)).toEqual([
      true,
      true,
      false,
    ]);
  });

  it('W2-2 zone tools: stockpile / growing preview = MAP-61 createZone dry run with the tool settings; erase = tile in a zone', () => {
    const tiles = [at(1, 1), at(2, 1), tileOfObject('rockHill'), { x: -1, y: 0 }];
    const settingsOf: Record<'stockpile' | 'growing', ZoneSettings> = {
      stockpile: { kind: 'stockpile', priority: 'normal', allowedCategories: [...VIEW_CONFIG.stockpilePresets.all.categories], deniedItems: [] },
      growing: { kind: 'growing', crop: 'rice' },
    };
    for (const tool of ['stockpile', 'growing'] as const) {
      const added = new Set(createZone(W0.map, settingsOf[tool], tiles, cfg.map, cfg.build).added);
      if (tool === 'stockpile') expect(added.size).toBeGreaterThan(0);
      const preview = previewTiles(W0, tool, tiles, cfg);
      expect(preview.map((p) => [p.x, p.y])).toEqual(tiles.map((t) => [t.x, t.y]));
      expect(preview.map((p) => p.valid)).toEqual(tiles.map((t) => added.has(toIndex(WIDTH, t.x, t.y))));
    }
    const zoned: WorldState = { ...W0, map: createZone(W0.map, settingsOf.stockpile, [at(1, 1)], cfg.map, cfg.build).map };
    expect(previewTiles(zoned, 'zoneErase', [at(1, 1), at(2, 1), { x: -1, y: 0 }], cfg).map((p) => p.valid)).toEqual([true, false, false]);
    // The zone commands themselves come from needsFood.zoneToolCommands (they need the world); toolCommands stays [].
    expect(toolCommands('stockpile', [at(1, 1)])).toEqual([]);
  });

  it('toolCommands builds the SimCommands for the confirmed tiles', () => {
    const tiles = [at(1, 1)];
    expect(toolCommands('wall', tiles)).toEqual([{ type: 'placeBlueprints', structure: 'wall', tiles }]);
    expect(toolCommands('roof', tiles)).toEqual([{ type: 'placeBlueprints', structure: 'roof', tiles }]);
    expect(toolCommands('demolish', tiles)).toEqual([{ type: 'designateHarvest', designation: 'demolish', tiles }]);
    expect(toolCommands('cancel', tiles)).toEqual([
      { type: 'cancelBlueprints', tiles },
      { type: 'cancelDesignations', tiles },
    ]);
    expect(toolCommands('mine', [])).toEqual([]);
  });
});

describe('PR-S S2 [방어 ▸] tools: rampart line · gate stamp · outward · upgrade', () => {
  const key = (t: TilePos): string => `${t.x},${t.y}`;
  /** A world whose building layer holds `kind` (completed) on `tiles`. */
  const withBuilt = (kind: 'rampartWood' | 'rampartStone' | 'gateWood', tiles: readonly TilePos[]): WorldState => {
    const building = [...W0.map.structures.building];
    for (const t of tiles) building[toIndex(WIDTH, t.x, t.y)] = kind;
    return { ...W0, map: { ...W0.map, structures: { ...W0.map.structures, building } } };
  };

  it('registry: FORT_TOOL_IDS live only in the [방어 ▸] category; rampart = wood outline, gate = wood 2×2, upgrade', () => {
    expect(FORT_TOOL_IDS).toEqual(['rampart', 'gate', 'fortUpgrade']);
    for (const id of FORT_TOOL_IDS) expect(TOOL_SPECS[id].modes).toEqual([]);
    expect(TOOL_SPECS.rampart).toMatchObject({ action: { kind: 'blueprint', structure: 'rampartWood' }, shape: 'outline' });
    expect(TOOL_SPECS.gate).toMatchObject({ action: { kind: 'blueprint', structure: 'gateWood' }, shape: 'block2' });
    expect(TOOL_SPECS.fortUpgrade.action).toEqual({ kind: 'upgrade' });
  });

  it('rectTiles outline at thickness 2: a closed 2-thick ring; a one-row drag still gives a full 2-row line', () => {
    const ring = rectTiles({ x: 0, y: 0 }, { x: 5, y: 5 }, 'outline', 2);
    expect(ring).toHaveLength(36 - 4);
    expect(new Set(ring.map(key)).has('2,2')).toBe(false);
    expect(new Set(ring.map(key)).has('1,1')).toBe(true);
    const line = rectTiles({ x: 3, y: 4 }, { x: 7, y: 4 }, 'outline', 2);
    expect(line).toHaveLength(10);
    expect(line.every((t) => t.y === 4 || t.y === 5)).toBe(true);
    // Thickness 1 (default) is the old 1-tile perimeter.
    expect(rectTiles({ x: 0, y: 0 }, { x: 5, y: 5 }, 'outline')).toEqual(rectTiles({ x: 0, y: 0 }, { x: 5, y: 5 }, 'outline', 1));
  });

  it("rectTiles block2: the gate stamp = the 2×2 block whose top-left is the end tile ('a' ignored)", () => {
    const block = [
      { x: 4, y: 7 },
      { x: 5, y: 7 },
      { x: 4, y: 8 },
      { x: 5, y: 8 },
    ];
    expect(rectTiles({ x: 0, y: 0 }, { x: 4, y: 7 }, 'block2')).toEqual(block);
    expect(rectTiles({ x: 4, y: 7 }, { x: 4, y: 7 }, 'block2')).toEqual(block);
  });

  it('rampart preview carries the outward mask the command will store (MAP-77 auto: closed ring → outside)', () => {
    const ring = rectTiles(at(-6, -6), at(5, 5), 'outline', 2);
    const preview = previewTiles(W0, 'rampart', ring, cfg);
    expect(preview.every((p) => p.valid)).toBe(true);
    const placed = placeBlueprints(W0.map, 'rampartWood', ring, cfg.map, cfg.build, 'auto');
    const masks = computeOutwardMasks(W0.map, 'rampartWood', ring.map((t) => toIndex(WIDTH, t.x, t.y)), 'auto', cfg.build);
    for (const p of preview) {
      const i = toIndex(WIDTH, p.x, p.y);
      expect(p.outward ?? 0).toBe(placed.map.blueprints[blueprintKey('building', i)]?.facing ?? 0);
      expect(p.outward ?? 0).toBe(masks[i] ?? 0);
    }
    // Outer north row faces north, the inner walkway row has no outward edge.
    expect(preview.find((p) => key(p) === key(at(0, -6)))?.outward).toBe(1);
    expect(preview.find((p) => key(p) === key(at(0, -5)))?.outward ?? 0).toBe(0);
  });

  it('an arrow forces the outward side; a non-fortification preview never carries outward', () => {
    const line = rectTiles(at(-3, 2), at(3, 2), 'outline', 2);
    const south = previewTiles(W0, 'rampart', line, cfg, 'south');
    expect(south.filter((p) => p.y === at(0, 3).y).every((p) => p.outward === 4)).toBe(true);
    expect(south.filter((p) => p.y === at(0, 2).y).every((p) => (p.outward ?? 0) === 0)).toBe(true);
    expect(previewTiles(W0, 'wall', line, cfg, 'south').some((p) => p.outward !== undefined)).toBe(false);
  });

  it('gate preview: the shared outward bit is drawn on the 2×2 outer edge only (stored facing keeps it on all 4)', () => {
    const block = rectTiles(at(2, 2), at(2, 2), 'block2');
    const preview = previewTiles(W0, 'gate', block, cfg, 'north');
    expect(preview.every((p) => p.valid)).toBe(true);
    const placed = placeBlueprints(W0.map, 'gateWood', block, cfg.map, cfg.build, 'north');
    for (const t of block) expect(placed.map.blueprints[blueprintKey('building', toIndex(WIDTH, t.x, t.y))]?.facing).toBe(1);
    // Top row (outer edge) keeps the north band; the bottom row's north side is the other gate row — no band.
    expect(preview.filter((p) => p.y === at(0, 2).y).every((p) => p.outward === 1)).toBe(true);
    expect(preview.filter((p) => p.y === at(0, 3).y).every((p) => p.outward === 0)).toBe(true);
  });

  it('toolCommands: outward rides along only when given; the upgrade tool sends upgradeStructures', () => {
    const tiles = [at(1, 1)];
    expect(toolCommands('rampart', tiles, 'east')).toEqual([{ type: 'placeBlueprints', structure: 'rampartWood', tiles, outward: 'east' }]);
    expect(toolCommands('gate', tiles, 'auto')).toEqual([{ type: 'placeBlueprints', structure: 'gateWood', tiles, outward: 'auto' }]);
    expect(toolCommands('wall', tiles)).toEqual([{ type: 'placeBlueprints', structure: 'wall', tiles }]);
    expect(toolCommands('fortUpgrade', tiles)).toEqual([{ type: 'upgradeStructures', tiles }]);
  });

  it('upgrade preview = MAP-78 dry run; a research-locked next tier (steel before baseDefense) makes every tile red', () => {
    const wood = withBuilt('rampartWood', [at(1, 1)]);
    expect(previewTiles(wood, 'fortUpgrade', [at(1, 1), at(2, 1)], cfg).map((p) => p.valid)).toEqual([true, false]);
    expect(upgradeResearchLocked(wood, [at(1, 1)], cfg)).toBe(false);
    const stone = withBuilt('rampartStone', [at(1, 1)]);
    const steelNode = cfg.build.structures.rampartSteel.requiredResearch;
    expect(steelNode).not.toBeUndefined();
    expect(upgradeResearchLocked(stone, [at(1, 1)], cfg)).toBe(true);
    expect(previewTiles(stone, 'fortUpgrade', [at(1, 1)], cfg).map((p) => p.valid)).toEqual([false]);
    const researched: WorldState = { ...stone, research: { ...stone.research, completed: [...stone.research.completed, steelNode as ResearchNodeId] } };
    expect(upgradeResearchLocked(researched, [at(1, 1)], cfg)).toBe(false);
    expect(previewTiles(researched, 'fortUpgrade', [at(1, 1)], cfg).map((p) => p.valid)).toEqual([true]);
  });
});

describe('HUD model (icon + number + 3-colour signal)', () => {
  const s = VIEW_CONFIG.signals;

  it('resource signal: green >= yellowBelow, yellow >= redBelow, otherwise red', () => {
    expect(resourceSignal(s.resource.yellowBelow, VIEW_CONFIG)).toBe('green');
    expect(resourceSignal(s.resource.yellowBelow - 1, VIEW_CONFIG)).toBe('yellow');
    expect(resourceSignal(s.resource.redBelow, VIEW_CONFIG)).toBe('yellow');
    expect(resourceSignal(s.resource.redBelow - 1, VIEW_CONFIG)).toBe('red');
  });

  it('clock: running green, paused yellow', () => {
    expect(clockSignal(false)).toBe('green');
    expect(clockSignal(true)).toBe('yellow');
  });

  it('indoorRoomCount counts indoor rooms only', () => {
    const world: WorldState = {
      ...W0,
      map: {
        ...W0.map,
        rooms: [
          { id: 0, tileCount: 4, roofedCount: 4, indoor: true },
          { id: 1, tileCount: 4, roofedCount: 0, indoor: false },
          { id: 2, tileCount: 9, roofedCount: 9, indoor: true },
        ],
      },
    };
    expect(indoorRoomCount(world)).toBe(2);
  });

  it('formatClock: zero-padded HH:MM (digits only)', () => {
    expect(formatClock({ day: 3, hour: 7, minute: 5 })).toBe('07:05');
    expect(formatClock({ day: 1, hour: HOST_CONFIG.hoursPerGameDay - 1, minute: 59 })).toBe(`${HOST_CONFIG.hoursPerGameDay - 1}:59`);
  });

  it('nextSpeed cycles through the speed options (UX-06: 1 -> 3 -> 6 -> 12 -> 1)', () => {
    const opts = WORLD_CONFIG.speedOptions;
    expect(nextSpeed(opts[0] as number, opts)).toBe(opts[1]);
    expect(nextSpeed(opts[opts.length - 1] as number, opts)).toBe(opts[0]);
    expect(nextSpeed(999, opts)).toBe(opts[0]);
    const seen = [opts[0] as number];
    for (let i = 0; i < opts.length; i++) seen.push(nextSpeed(seen[seen.length - 1] as number, opts));
    expect(seen).toEqual([1, 3, 6, 12, 1]);
  });

  it('speedIcon: one current-speed icon per speed option in order (UX-06); unknown speed -> null', () => {
    const opts = WORLD_CONFIG.speedOptions;
    expect(SPEED_ICON_IDS).toHaveLength(opts.length);
    opts.forEach((speed, i) => expect(speedIcon(speed, opts)).toBe(SPEED_ICON_IDS[i]));
    expect(speedIcon(12, opts)).toBe('speed12');
    expect(speedIcon(10, opts)).toBeNull();
  });

  it('formatTemplate fills every {name} placeholder; unknown placeholders stay as written', () => {
    expect(formatTemplate('a{x}b{y}c{x}', { x: 1, y: 'z' })).toBe('a1bzc1');
    expect(formatTemplate('{missing}!', {})).toBe('{missing}!');
    expect(formatTemplate('plain', { x: 1 })).toBe('plain');
    // UX-06 long-press tooltip "현재 N× · 누르면 M×"
    const opts = WORLD_CONFIG.speedOptions;
    expect(formatTemplate(KO.templates.speedTip, { current: 12, next: nextSpeed(12, opts) })).toBe('현재 12× · 누르면 1×');
    expect(formatTemplate(KO.templates.speedTip, { current: 3, next: nextSpeed(3, opts) })).toBe('현재 3× · 누르면 6×');
  });

  it('previewCost (UX-03 resource bar): blueprint cost x valid tiles per resource (> 0 only); other tools cost nothing', () => {
    const wallCost = cfg.build.structures.wall.cost;
    const expected: Record<string, number> = {};
    for (const id of RESOURCE_IDS) {
      const per = wallCost[id] ?? 0;
      if (per > 0) expected[id] = per * 3;
    }
    expect(Object.keys(expected).length).toBeGreaterThan(0);
    expect(previewCost('wall', 3, cfg)).toEqual(expected);
    expect(previewCost('wall', 0, cfg)).toEqual({});
    expect(previewCost('roof', 5, cfg)).toEqual({}); // roof costs nothing
    expect(previewCost('chop', 5, cfg)).toEqual({});
    expect(previewCost('cancel', 5, cfg)).toEqual({});
  });

  it('pickColonist: nearest colonist within the pick radius, in spawn order on ties; else null', () => {
    const r = VIEW_CONFIG.pickRadiusTiles;
    const ids = ['c1', 'c2', 'c3'];
    const positions = { c1: { x: 5.5, y: 5.5 }, c2: { x: 5.5, y: 5.5 }, c3: { x: 8.5, y: 5.5 } };
    expect(pickColonist(ids, positions, { x: 5.6, y: 5.5 }, VIEW_CONFIG)).toBe('c1');
    expect(pickColonist(ids, positions, { x: 8.5 - r + 0.01, y: 5.5 }, VIEW_CONFIG)).toBe('c3');
    expect(pickColonist(ids, positions, { x: 7, y: 5.5 }, VIEW_CONFIG)).toBeNull();
  });
});
