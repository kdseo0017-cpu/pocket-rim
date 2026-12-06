/**
 * Shared numeric tolerances (W2-4.5, not balance values).
 *
 * - boundarySnapEpsilon [F 1e-9]: after an accumulate / decrement step, a guarded gauge within this distance of one of
 *   its boundaries is written as that boundary exactly (IEEE 754 residues such as 1.3877787807814457e-16 or
 *   0.9999999999999999 must not delay an `=== 0` / `>= 1` / `>= 100` / `<= 0` check by a tick or an hour).
 *   Each domain config carries its own copy (`PowerConfig` / `FoodConfig` / `NeedsConfig` / `HealthConfig`
 *   `.boundarySnapEpsilon`) so the pure logic keeps reading only its config argument (ARCH-06).
 */
export const BOUNDARY_SNAP_EPSILON = 1e-9;
