import type { Catalog } from './types';
import { KO_ALERTS } from './ko/alerts';
import { KO_COMBAT } from './ko/combat';
import { KO_HUB } from './ko/hub';
import { KO_HUD } from './ko/hud';
import { KO_SETUP } from './ko/setup';
import { KO_SHEETS } from './ko/sheets';
import { KO_WORLD } from './ko/world';

/**
 * Korean player-facing text catalog (ARCH-17).
 * The simulation only returns identifier keys; every displayed string comes from here.
 */
export const KO: Catalog = {
  ...KO_HUD,
  ...KO_WORLD,
  ...KO_SHEETS,
  ...KO_HUB,
  ...KO_ALERTS,
  ...KO_SETUP,
  ...KO_COMBAT,
};
