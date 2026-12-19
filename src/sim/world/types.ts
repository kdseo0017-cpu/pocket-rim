/**
 * World domain contract (headless). SSOT: `docs/spec/world.md` (WLD-xx).
 *
 * The world composes the other domains: map (`sim/map`), pathfinding (`sim/pathfinding`),
 * seeded PRNG streams (`sim/rng`), items (`sim/items`), health (`sim/health`), power (`sim/power`, PWR-xx) and
 * temperature / weather (`sim/temp`, TMP-xx). It owns colonists (normalized tables,
 * ARCH-02), jobs + the reservation table (ARCH-08), ground items, the shelter storage, the fixed
 * 10 TPS tick pipeline (ARCH-04/06), commands/events (ARCH-12) and the save schema (ARCH-13).
 *
 * Saved state is plain JSON (WLD-80); derived caches (`nav`, `powerGrid`, the map's room / building caches) may be
 * TypedArrays.
 * All functions are pure (inputs never mutated) and deterministic.
 */

export * from './types/entities';
export * from './types/jobs';
export * from './types/commands';
export * from './types/events';
export * from './types/config';
export * from './types/state';
export * from './types/save';
export * from './types/api';
export * from './types/start';
export * from './types/preset';
export * from './types/act1';
