import type { Designation, DesignationKey, MapConfig, MapState, TileIndex } from './types';

/**
 * PR-AC MAP-82 (docs/spec/map.md §4-11). Helpers shared by structure (MAP-21) and building (MAP-53) placement.
 * Kept free of `./buildings` / `./construction` imports so both can use it without an import cycle.
 */

/** MAP-82 setting: true when the tile holds a `clearForBuild` object (a blueprint may cover it). */
export function isClearForBuildTile(map: MapState, tile: TileIndex, mapConfig: MapConfig): boolean {
  const object = map.objects[tile] ?? null;
  return object !== null && mapConfig.objects[object].clearForBuild === true;
}

/** MAP-21 / 53 ①: an object blocks a blueprint (`naturalObject`) unless it is `clearForBuild`. */
export function blocksBlueprint(map: MapState, tile: TileIndex, mapConfig: MapConfig): boolean {
  return (map.objects[tile] ?? null) !== null && !isClearForBuildTile(map, tile, mapConfig);
}

/**
 * MAP-82 ② / ③. Issue the auto clear designation on every listed tile that holds a `clearForBuild` object:
 * none -> the object's own harvest designation with `autoClear: true`; an autoClear one -> kept; a player one ->
 * kept if its completion removes the object, otherwise (`forage`, MAP-26) it gains `autoClear: true` (kind and
 * workDone kept). Returns `map.designations` itself when nothing changes (MAP-29).
 */
export function issueAutoClearDesignations(
  map: MapState,
  tiles: readonly TileIndex[],
  mapConfig: MapConfig,
): Readonly<Record<DesignationKey, Designation>> {
  let designations: Record<DesignationKey, Designation> | null = null;

  for (const tile of tiles) {
    const object = map.objects[tile] ?? null;
    if (object === null) continue;
    const spec = mapConfig.objects[object];
    if (spec.clearForBuild !== true || spec.harvest === null) continue;

    const key = String(tile);
    const current = (designations ?? map.designations)[key];
    let next: Designation | null = null;
    if (current === undefined) {
      next = { kind: spec.harvest.designation, tile, workDone: 0, autoClear: true };
    } else if (current.autoClear !== true && current.kind === 'forage') {
      next = { ...current, autoClear: true };
    }
    if (next === null) continue;
    designations ??= { ...map.designations };
    designations[key] = next;
  }

  return designations ?? map.designations;
}
