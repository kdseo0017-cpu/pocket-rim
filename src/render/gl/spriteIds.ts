/**
 * Atlas sprite id resolution (pure, memoized per manifest object). Id scheme of tools/art/pack.py:
 * - kit:      kit/<kind>/m<mask 2 digits>[_<Dir><otherKind>...] (cross-kind neighbours by bit order N, E, S, W)
 * - building: building/<kind>/r<rotation>_f<fill x 100, 3 digits>
 * - unit:     unit/<individual>/<action><frame>_<l|r>
 * Every lookup falls back to a plainer id and finally null (the caller then draws through the 2D fallback cache).
 */

import type { AtlasDir, AtlasManifest } from './atlasTypes';

export const KIT_DIRS: ReadonlyArray<readonly [AtlasDir, number, number, number]> = [
  ['N', 1, 0, -1],
  ['E', 2, 1, 0],
  ['S', 4, 0, 1],
  ['W', 8, -1, 0],
];

/** W2: 'run' = the path-B run A' pictures (WLD-142 gait 'run'); an individual without run pictures walks instead. */
export type UnitAction = 'idle' | 'walk' | 'run' | 'aim';

interface AtlasIndex {
  readonly frames: Map<string, number>;
  readonly fills: Map<string, readonly number[]>;
  readonly kitKinds: Set<string>;
}

const INDEX = new WeakMap<AtlasManifest, AtlasIndex>();

function indexOf(atlas: AtlasManifest): AtlasIndex {
  const cached = INDEX.get(atlas);
  if (cached !== undefined) return cached;
  const frames = new Map<string, number>();
  const fills = new Map<string, number[]>();
  const kitKinds = new Set<string>();
  for (const sprite of Object.values(atlas.sprites)) {
    if (sprite.cat === 'unit' && sprite.individual !== undefined && sprite.action !== undefined) {
      const key = `${sprite.individual}/${sprite.action}`;
      frames.set(key, Math.max(frames.get(key) ?? 0, (sprite.frame ?? 0) + 1));
    } else if (sprite.cat === 'building' && sprite.kind !== undefined && sprite.fill !== undefined) {
      const key = `${sprite.kind}/r${sprite.rotation ?? 0}`;
      const list = fills.get(key) ?? [];
      list.push(sprite.fill);
      fills.set(key, list);
    } else if (sprite.cat === 'kit' && sprite.kind !== undefined) {
      kitKinds.add(sprite.kind);
    }
  }
  for (const list of fills.values()) list.sort((a, b) => a - b);
  const built: AtlasIndex = { frames, fills, kitKinds };
  INDEX.set(atlas, built);
  return built;
}

function pad(value: number, digits: number): string {
  return String(value).padStart(digits, '0');
}

/** True when the atlas has kit sprites for `kind`. */
export function hasKit(atlas: AtlasManifest, kind: string): boolean {
  return indexOf(atlas).kitKinds.has(kind);
}

/**
 * Kit sprite for `kind` with connection `mask`; `cross` = the other kit kind on each connected side whose kind differs
 * (junction sprites exist only for the pairs the bake listed). Junction id -> plain mask id -> null.
 */
export function kitSpriteId(
  atlas: AtlasManifest,
  kind: string,
  mask: number,
  cross: Readonly<Partial<Record<AtlasDir, string>>>,
): string | null {
  const base = `kit/${kind}/m${pad(mask, 2)}`;
  const suffix = KIT_DIRS.map(([dir]) => (cross[dir] !== undefined ? `_${dir}${cross[dir]}` : '')).join('');
  if (suffix !== '' && atlas.sprites[base + suffix] !== undefined) return base + suffix;
  return atlas.sprites[base] !== undefined ? base : null;
}

/**
 * Building sprite: rotation `rotation`, the baked fill variant nearest to `fill` (null fill = the fullest variant).
 * A rotation without variants falls back to null.
 */
export function buildingSpriteId(atlas: AtlasManifest, kind: string, rotation: number, fill: number | null): string | null {
  const fills = indexOf(atlas).fills.get(`${kind}/r${rotation}`);
  if (fills === undefined || fills.length === 0) return null;
  let best = fills[fills.length - 1] as number;
  if (fill !== null) {
    let bestDist = Number.POSITIVE_INFINITY;
    for (const f of fills) {
      const d = Math.abs(f - fill);
      if (d < bestDist) {
        bestDist = d;
        best = f;
      }
    }
  }
  return `building/${kind}/r${rotation}_f${pad(Math.round(best * 100), 3)}`;
}

/** Number of baked frames of `action` for `individual` (0 = none). */
export function unitFrameCount(atlas: AtlasManifest, individual: string, action: UnitAction): number {
  return indexOf(atlas).frames.get(`${individual}/${action}`) ?? 0;
}

/** unit/<individual>/<action><frame>_<facing>, falling back to frame 0, then idle0, then null. */
export function unitSpriteId(
  atlas: AtlasManifest,
  individual: string,
  action: UnitAction,
  frame: number,
  facing: 'l' | 'r',
): string | null {
  const candidates = [
    `unit/${individual}/${action}${frame}_${facing}`,
    `unit/${individual}/${action}0_${facing}`,
    `unit/${individual}/idle0_${facing}`,
  ];
  for (const id of candidates) if (atlas.sprites[id] !== undefined) return id;
  return null;
}

/** Roster individual of colonist `index` (spawn order); the casual look off duty when the roster has one. */
export function colonistIndividual(atlas: AtlasManifest, index: number, onDuty: boolean): string | null {
  const list = atlas.roster.colonists;
  if (list.length === 0) return null;
  const base = list[((index % list.length) + list.length) % list.length] as string;
  const casual = atlas.roster.casual[base];
  return !onDuty && casual !== undefined ? casual : base;
}

/** Roster individual of a raider kind (the commander has its own); null when the roster has no entry. */
export function enemyIndividual(atlas: AtlasManifest, kind: string, commander: boolean): string | null {
  if (commander) return atlas.roster.commander;
  return atlas.roster.enemies[kind] ?? null;
}
