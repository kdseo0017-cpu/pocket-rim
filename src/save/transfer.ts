import { SIM_CONFIG } from '../data/worldConfig';
import { deserializeSave, serializeWorld } from '../sim/world/save';
import type { SimConfig, WorldState } from '../sim/world/types';
import { SaveError } from './types';

/** Maps a `deserializeSave` failure to its player-facing key (ARCH-13/17). */
export function toSaveError(error: unknown): SaveError {
  if (error instanceof Error && error.message === 'unsupportedSchemaVersion') {
    return new SaveError('unsupportedSchemaVersion');
  }
  return new SaveError('invalidSave');
}

/** JSON text of `serializeWorld(world)` for a downloadable save file. */
export function exportSaveJson(world: WorldState): string {
  return JSON.stringify(serializeWorld(world));
}

/** Parses and validates exported save text. Throws `SaveError`. */
export function importSaveJson(text: string, config: SimConfig = SIM_CONFIG): WorldState {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new SaveError('invalidSave');
  }
  try {
    return deserializeSave(parsed, config);
  } catch (error) {
    throw toSaveError(error);
  }
}

/** `pocket-rim-t<tick>.json` */
export function exportFileName(world: WorldState): string {
  return `pocket-rim-t${world.tick}.json`;
}
