import type { Blueprint, BuildConfig, Designation, DesignationKey, MapState, TileIndex } from './types';
import { getBlueprintFootprint, isTileUnderBlueprint } from './buildings';

/**
 * PR-AC MAP-82 ⑤ withdrawal, shared by cancelBlueprints / undoLastPlacement (MAP-22 / 23) and the roof collapse
 * (MAP-73, review fix 2026-12-15). Kept apart from `./autoClear` (which `./buildings` imports) to avoid an import cycle.
 *
 * `remaining` is the map once `cancelled` left it (its `blueprints` = what remains, its `designations` untouched).
 * Every footprint tile of a cancelled blueprint holding an autoClear designation that no remaining blueprint covers
 * (isTileUnderBlueprint) loses it. Player designations stay. `withdrawn` is ascending and unique; nothing withdrawn ->
 * the same `designations` reference (MAP-29).
 */
export function withdrawAutoClear(
  remaining: MapState,
  cancelled: readonly Blueprint[],
  buildConfig: BuildConfig,
): { readonly designations: MapState['designations']; readonly withdrawn: readonly TileIndex[] } {
  const candidates = new Set<TileIndex>();
  for (const blueprint of cancelled) {
    for (const tile of getBlueprintFootprint(remaining, blueprint, buildConfig)) {
      if (remaining.designations[String(tile)]?.autoClear === true) candidates.add(tile);
    }
  }
  const withdrawn = [...candidates]
    .filter((tile) => !isTileUnderBlueprint(remaining, tile, buildConfig))
    .sort((a, b) => a - b);
  if (withdrawn.length === 0) return { designations: remaining.designations, withdrawn };

  const designations: Record<DesignationKey, Designation> = { ...remaining.designations };
  for (const tile of withdrawn) delete designations[String(tile)];
  return { designations, withdrawn };
}
