import type { AimConfig } from '../sim/assist/types';

/**
 * AST assist tuning (docs/spec/assist.md §6, 개편 R6). The three cores are always on — there are no AST-07 OFF settings.
 * [T] initial values (within the OQ-326 candidate ranges): snap radius 44 px (the 44 px touch target), line snap angle
 * 30°, hold grace 150 ms.
 */
export const ASSIST_CONFIG: AimConfig = {
  magnet: {
    snapRadiusPx: 44,
    snapAngleDeg: 30,
    holdGraceMs: 150,
  },
};
