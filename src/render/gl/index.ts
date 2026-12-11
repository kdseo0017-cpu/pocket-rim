/**
 * Day-2 `?renderer=gl` spike entry (lazy-loaded by the app only in GL mode, so the default 2D bundle never carries it).
 */

export { ATLAS_60 } from './atlas/manifest60';
export type { AtlasManifest } from './atlasTypes';
export { buildWorldDrawList, isWorldAnimating } from './drawList';
export type { DrawListConfigs } from './drawList';
export type { WorldDrawList } from './drawTypes';
export { createGlWorld } from './glWorld';
export type { GlView, GlWorld, GlWorldDeps, GlWorldStats, LoadedImage } from './glWorld';
export { overlayRegistryFor } from './overlayRegistry';
export { INITIAL_PACING, framePacing } from './pacing';
export type { PacingState } from './pacing';
