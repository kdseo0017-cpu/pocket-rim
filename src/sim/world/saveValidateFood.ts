/**
 * Overhaul R3 WLD-195 save checks of the food / logistics fields (schemaVersion 1 kept, no migration): a save missing
 * one of them, or with a wrong shape / range, is invalidSave instead of a crash.
 */

import { RECIPE_IDS } from '../food/types';
import { ITEM_KIND_IDS } from '../items/types';
import { GROWING_CROP_IDS } from '../map/types';
import type { SimConfig } from './types';

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const isNonNegativeInt = (v: unknown): boolean => typeof v === 'number' && Number.isInteger(v) && v >= 0;

function fail(): never {
  throw new Error('invalidSave');
}

/** Keys must be canonical tile indices inside the grid. */
function checkTileKeys(layer: Record<string, unknown>, tileCount: number): void {
  for (const key of Object.keys(layer)) {
    const tile = Number(key);
    if (!Number.isInteger(tile) || tile < 0 || tile >= tileCount || String(tile) !== key) fail();
  }
}

export function validateFoodLogisticsSave(world: Record<string, unknown>, config: SimConfig): void {
  const map = world.map;
  if (!isPlainObject(map)) fail();
  const tileCount = Number(map.width) * Number(map.height);

  const cooling = world.coolingBuffer;
  if (!isPlainObject(cooling)) fail();
  checkTileKeys(cooling, tileCount);
  for (const v of Object.values(cooling)) {
    if (!(typeof v === 'number' && v > 0 && v <= 1 && Math.fround(v) === v)) fail();
  }

  const targets = world.mealTargets;
  if (!isPlainObject(targets) || Object.keys(targets).length !== RECIPE_IDS.length) fail();
  for (const meal of RECIPE_IDS) {
    const v = targets[meal];
    if (!isNonNegativeInt(v) || (v as number) > config.food.cooking.maxTarget) fail();
  }

  const power = world.tileModulePower;
  if (!isPlainObject(power)) fail();
  checkTileKeys(power, tileCount);
  for (const v of Object.values(power)) {
    if (!isPlainObject(v) || typeof v.powered !== 'boolean' || !isNonNegativeInt(v.restartTick)) fail();
  }

  const cooldown = world.logisticsCooldown;
  if (!isPlainObject(cooldown) || !isPlainObject(cooldown.lastTickByKind)) fail();
  if (cooldown.lastTick !== null && !isNonNegativeInt(cooldown.lastTick)) fail();
  for (const [kind, v] of Object.entries(cooldown.lastTickByKind)) {
    if (!(ITEM_KIND_IDS as readonly string[]).includes(kind) || !isNonNegativeInt(v)) fail();
  }

  const disabled = map.disabledTileModules;
  if (!isPlainObject(disabled)) fail();
  checkTileKeys(disabled, tileCount);
  for (const v of Object.values(disabled)) if (v !== true) fail();

  const crops = world.cropsByTile;
  if (!isPlainObject(crops)) fail();
  checkTileKeys(crops, tileCount);
  for (const v of Object.values(crops)) {
    if (!isPlainObject(v) || !(GROWING_CROP_IDS as readonly unknown[]).includes(v.crop)) fail();
    if (typeof v.growth !== 'number' || !(v.growth >= 0 && v.growth <= 1)) fail();
  }
}
