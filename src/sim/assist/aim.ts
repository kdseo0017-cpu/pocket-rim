/**
 * AST-10~16 magnetic aim (docs/spec/assist.md §11). Pure and deterministic: no randomness, no clock, inputs are never
 * mutated. Only domain types are imported (ARCH-01: assist never imports the world or other logic).
 */
import type { AimCandidate, AimConfig, AimPoint, AimResolution, AssistApi, ResolveAimInput } from './types';

const EPS = 1e-9;

function tileCentre(tile: number, width: number): AimPoint {
  const x = tile % width;
  const y = Math.floor(tile / width);
  return { x: x + 0.5, y: y + 0.5 };
}

function dist(a: AimPoint, b: AimPoint): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function tileAtPoint(point: AimPoint, input: ResolveAimInput): number | null {
  const x = Math.floor(point.x);
  const y = Math.floor(point.y);
  if (x < 0 || x >= input.width) return null;
  if (input.height !== undefined && (y < 0 || y >= input.height)) return null;
  if (y < 0) return null;
  return y * input.width + x;
}

function eligible(candidate: AimCandidate, faction: AimCandidate['faction']): boolean {
  return candidate.faction === faction && candidate.alive !== false && candidate.incapacitated !== true;
}

interface Scored {
  readonly candidate: AimCandidate;
  readonly index: number;
  readonly distance: number;
  readonly threatRank: number;
}

function byThreatThenDistance(a: Scored, b: Scored): number {
  return (
    b.threatRank - a.threatRank ||
    a.distance - b.distance ||
    a.index - b.index
  );
}

function nearestOrigin(point: AimPoint, origins: readonly number[] | undefined, width: number): { tile: number; distance: number } | null {
  if (origins === undefined || origins.length === 0) return null;
  let best: { tile: number; distance: number } | null = null;
  for (const tile of origins) {
    const d = dist(point, tileCentre(tile, width));
    if (best === null || d < best.distance - EPS || (Math.abs(d - best.distance) <= EPS && tile < best.tile)) {
      best = { tile, distance: d };
    }
  }
  return best;
}

function clampToRange(point: AimPoint, input: ResolveAimInput): AimPoint {
  if (input.origins === undefined || input.origins.length === 0 || input.rangeTiles === undefined) return point;
  const nearest = nearestOrigin(point, input.origins, input.width);
  if (nearest === null) return point;
  const centre = tileCentre(nearest.tile, input.width);
  const dx = point.x - centre.x;
  const dy = point.y - centre.y;
  const d = Math.hypot(dx, dy);
  if (d <= input.rangeTiles + EPS) return point;
  const scale = input.rangeTiles / d;
  return { x: centre.x + dx * scale, y: centre.y + dy * scale };
}

/** AST-10 "능력 사거리 안인 개체": with origins + rangeTiles, a candidate is within range of at least one origin. */
function withinOriginRange(tile: number, input: ResolveAimInput): boolean {
  if (input.origins === undefined || input.origins.length === 0 || input.rangeTiles === undefined) return true;
  const centre = tileCentre(tile, input.width);
  const nearest = nearestOrigin(centre, input.origins, input.width);
  return nearest !== null && nearest.distance <= input.rangeTiles + EPS;
}

function circleAttack(input: ResolveAimInput): AimResolution {
  const point = clampToRange(input.point, input);
  const scored: Scored[] = [];
  input.candidates.forEach((candidate, index) => {
    if (!eligible(candidate, 'enemy')) return;
    if (!withinOriginRange(candidate.tile, input)) return;
    const d = dist(point, tileCentre(candidate.tile, input.width));
    if (d <= input.radiusTiles + EPS) scored.push({ candidate, index, distance: d, threatRank: candidate.threatRank ?? 0 });
  });
  scored.sort(byThreatThenDistance);
  const picked = scored[0];
  if (picked === undefined) {
    return { shape: 'circleAttack', tile: tileAtPoint(point, input), targetId: null, dir: null, segment: null };
  }
  return {
    shape: 'circleAttack',
    tile: picked.candidate.tile,
    targetId: picked.candidate.id,
    dir: null,
    segment: null,
  };
}

function circleDefense(input: ResolveAimInput): AimResolution {
  const scored: Scored[] = [];
  input.candidates.forEach((candidate, index) => {
    if (!eligible(candidate, 'colonist')) return;
    const d = dist(input.point, tileCentre(candidate.tile, input.width));
    if (d <= input.radiusTiles + EPS) scored.push({ candidate, index, distance: d, threatRank: candidate.threatRank ?? 0 });
  });
  scored.sort((a, b) => a.distance - b.distance || a.index - b.index);
  const picked = scored[0];
  if (picked === undefined) {
    return { shape: 'circleDefense', tile: tileAtPoint(input.point, input), targetId: null, dir: null, segment: null };
  }
  return {
    shape: 'circleDefense',
    tile: picked.candidate.tile,
    targetId: picked.candidate.id,
    dir: null,
    segment: null,
  };
}

function lineAim(input: ResolveAimInput, config: AimConfig): AimResolution {
  const originTile = input.originTile ?? tileAtPoint(input.point, input) ?? 0;
  const origin = tileCentre(originTile, input.width);
  let dir = input.direction ?? { x: input.point.x - origin.x, y: input.point.y - origin.y };
  const dirLen = Math.hypot(dir.x, dir.y);
  if (dirLen > EPS) dir = { x: dir.x / dirLen, y: dir.y / dirLen };
  else dir = { x: 1, y: 0 };
  const range = input.rangeTiles ?? Number.POSITIVE_INFINITY;
  const maxAngle = Math.acos(Math.min(1, Math.max(-1, Math.cos(config.magnet.snapAngleDeg * Math.PI / 180))));

  const scored: (Scored & { angle: number })[] = [];
  input.candidates.forEach((candidate, index) => {
    if (!eligible(candidate, 'enemy')) return;
    const c = tileCentre(candidate.tile, input.width);
    const vx = c.x - origin.x;
    const vy = c.y - origin.y;
    const d = Math.hypot(vx, vy);
    if (d > range + EPS) return;
    const dot = d > EPS ? Math.min(1, Math.max(-1, (vx * dir.x + vy * dir.y) / d)) : 1;
    const angle = Math.acos(dot);
    if (angle > maxAngle + EPS) return;
    scored.push({ candidate, index, distance: d, threatRank: candidate.threatRank ?? 0, angle });
  });
  scored.sort(
    (a, b) =>
      b.threatRank - a.threatRank ||
      a.angle - b.angle ||
      a.index - b.index,
  );
  const picked = scored[0];
  if (picked === undefined) {
    return { shape: 'line', tile: null, targetId: null, dir, segment: null };
  }
  const c = tileCentre(picked.candidate.tile, input.width);
  const vx = c.x - origin.x;
  const vy = c.y - origin.y;
  const len = Math.hypot(vx, vy);
  const snappedDir = len > EPS ? { x: vx / len, y: vy / len } : dir;
  return { shape: 'line', tile: picked.candidate.tile, targetId: picked.candidate.id, dir: snappedDir, segment: null };
}

function singleAim(input: ResolveAimInput): AimResolution {
  const scored: Scored[] = [];
  input.candidates.forEach((candidate, index) => {
    if (!eligible(candidate, 'enemy')) return;
    const d = dist(input.point, tileCentre(candidate.tile, input.width));
    if (d <= input.radiusTiles + EPS) scored.push({ candidate, index, distance: d, threatRank: candidate.threatRank ?? 0 });
  });
  scored.sort(byThreatThenDistance);
  const picked = scored[0];
  if (picked === undefined) return { shape: 'single', tile: null, targetId: null, dir: null, segment: null };
  return { shape: 'single', tile: picked.candidate.tile, targetId: picked.candidate.id, dir: null, segment: null };
}

function rampartSegmentAim(input: ResolveAimInput): AimResolution {
  const snapRadius = input.snapRadiusTiles ?? input.radiusTiles;
  const nearest = nearestOrigin(input.point, input.origins, input.width);
  if (nearest === null || nearest.distance > snapRadius + EPS) {
    return { shape: 'rampartSegment', tile: null, targetId: null, dir: null, segment: null };
  }
  const segment = input.segmentsByTile?.[nearest.tile] ?? [nearest.tile];
  return { shape: 'rampartSegment', tile: nearest.tile, targetId: null, dir: null, segment: [...segment] };
}

export const resolveAim: AssistApi['resolveAim'] = (input: ResolveAimInput, config: AimConfig): AimResolution => {
  switch (input.shape) {
    case 'circleAttack':
      return circleAttack(input);
    case 'circleDefense':
      return circleDefense(input);
    case 'line':
      return lineAim(input, config);
    case 'single':
      return singleAim(input);
    case 'rampartSegment':
      return rampartSegmentAim(input);
  }
};

export const applyHoldGrace: AssistApi['applyHoldGrace'] = (
  previous: AimResolution | null,
  next: AimResolution,
  elapsedMs: number,
  config: AimConfig,
): AimResolution => {
  if (
    previous !== null &&
    elapsedMs < config.magnet.holdGraceMs &&
    next.targetId === null &&
    previous.targetId !== null
  ) {
    return previous;
  }
  return next;
};
