import type { AmmoKindId, EnemyKindId } from '../../combat/types';
import type { ItemKindId } from '../../items/types';
import type { BuildingKindId, ResourceId } from '../../map/types';
import type { ResearchNodeId } from '../../research/types';
import type { CombatOutfit } from './entities';

// ---------------------------------------------------------------------------
// PR-W3-3A WLD-140 "습격 직전 완성 기지" playtest preset (docs/spec/world.md WLD-140)
// ---------------------------------------------------------------------------

/** A tile offset (dx, dy) from an anchor tile (the shelter hatch; overhaul R0 WLD-168: no canyon mouth). */
export interface PresetOffset {
  readonly dx: number;
  readonly dy: number;
}

/** An inclusive tile rectangle of offsets from an anchor tile (the shelter hatch). */
export interface PresetRect {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

/** One completed building of the preset: anchor = hatch + (dx, dy), MAP-51 rotation 0..3. */
export interface PresetBuildingSpec extends PresetOffset {
  readonly kind: BuildingKindId;
  readonly rotation: number;
}

/**
 * WLD-140 preset settings (values: src/data/raidPresetConfig.ts). Every number is a playtest-scene value, never a
 * simulation balance value — the preset only ASSEMBLES a legal WorldState (PR-S S2: Save v13) and never changes a rule.
 */
export interface RaidPresetConfig {
  /** [F 1] world seed (the seed-1 120x90 open map, MAP-90). */
  readonly seed: number;
  /** [F 4] colonists drawn by the WLD-20 / AI-31 pipeline (createWorld with this colonistCount). */
  readonly colonistCount: number;
  /** [F 5] calendar day of the preset tick (WLD-16). */
  readonly day: number;
  /** [T 9] clock hour of the preset tick (WLD-16). */
  readonly hour: number;
  /** [T 40] real seconds at 1x until the wave arrives (director: 30~45 s). */
  readonly arrivalRealSeconds: number;
  /** [T 30] real seconds at 1x before arrival of the shelter detector warning (STY-20 range 30~60 s). */
  readonly detectorLeadRealSeconds: number;
  /** [F] wave in spawn order (director: 5~6 regular raiders incl. one commander). */
  readonly enemyKinds: readonly EnemyKindId[];
  /** [F] completed research in completion order (the director's five nodes + their prerequisites + the placed kinds'). */
  readonly research: readonly ResearchNodeId[];
  /** [T 1050] 🔋 stored in each battery (2 × 1050 = 2100, director 2000~2200). */
  readonly batteryStored: number;
  /** [T] shelter storage (materials + food + emergency smoke). Missing materials = 0. */
  readonly storage: Readonly<Partial<Record<ResourceId | ItemKindId, number>>>;
  /** [F] every colonist's combat outfit (carbine + light armour / helmet, WLD-134 — swapped at the locker on muster). */
  readonly outfit: CombatOutfit;
  /**
   * [T] PR-W3-3B shared stock of the stocked ammo kinds (CMB-27 — `combat.ammoStock`): EMP rounds so the playtest can
   * swap ammo at once. Unstocked kinds (standard / armour-piercing) are unlimited and must not appear here.
   */
  readonly ammoStock: Readonly<Partial<Record<AmmoKindId, number>>>;
  readonly base: {
    /** Interior rectangle (inclusive) from the hatch; the wall ring is one tile outside it. Floor + roof inside. */
    readonly interior: { readonly x0: number; readonly y0: number; readonly x1: number; readonly y1: number };
    /** Door tiles on the wall ring (from the hatch). */
    readonly doors: readonly PresetOffset[];
    /** Completed buildings (inside and outside the room). */
    readonly buildings: readonly PresetBuildingSpec[];
    /** Colonist start tiles (from the hatch), in colonistIds order. */
    readonly colonistTiles: readonly PresetOffset[];
  };
  /**
   * PR-S S2 WLD-140: the defence = a closed wooden rampart ring around the hatch + a 2x2 wooden gate on its east side
   * (MAP-75), placed with `outward: 'auto'` (MAP-77). Every offset is from the hatch (the canyon-mouth line and the
   * firing platforms are gone — MAP-56).
   */
  readonly defense: {
    /** Inner ground of the ring (inclusive). The ring = the `ringThickness`-tile band just outside it. */
    readonly ringInner: PresetRect;
    /** [F 2] ring thickness in tiles (OQ-336 decision 6: outer row = firing spots, inner row = walkway). */
    readonly ringThickness: number;
    /** Gate rectangles on the ring (their tiles are gates instead of rampart). */
    readonly gates: readonly PresetRect[];
    /** Second cover line inside the gate (from the hatch; overhaul R0 WLD-168 deletes the sandbag list). */
    readonly barricades: readonly PresetOffset[];
    /**
     * 개편 R6 PWR-80: wire tiles (from the hatch) joining the base wall to the ring, so the ring is on the battery net
     * and the act-1 spells have a platform (review B-1).
     */
    readonly wires: readonly PresetOffset[];
    /** ORD-30 formation slot per colonist (colonistIds order) — outer-row rampart tiles (firing spots). */
    readonly formationSlots: readonly PresetOffset[];
  };
}

/** WLD-140 why the preset cannot be assembled (a blocked tile or a rejected building). */
export type RaidPresetError = 'blockedTile' | 'buildingRejected';
