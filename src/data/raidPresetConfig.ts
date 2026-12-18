/**
 * PR-W3-3A WLD-140 "습격 직전 완성 기지" playtest preset (docs/spec/world.md WLD-140).
 *
 * Scene values for `createRaidPresetWorld` (`?preset=raid` / [전투 테스트 바로 시작]). Nothing here is a simulation
 * balance value: the preset assembles a legal WorldState (PR-S S2: Save v13) on the seed-1 canyon map and the normal
 * rules run it.
 * [F] director PR-W3-3A order (2026-12-09), [T] Claude scene choices (tunable without a rule change).
 *
 * Layout (seed 1: hatch (70, 56), canyon mouth (122, 57)):
 * - room = interior 12 x 8 around the hatch (dx -5..+6, dy -4..+3) + wall ring + one east door, floor + roof inside:
 *   4 beds · research bench · electric stove · hvac · 2x4 combat locker · 2 batteries inside,
 *   2 solar panels + the alarm radar outside the south wall (walls conduct power, PWR-01).
 * - PR-S S2 (WLD-140 revised, 2026-12-14): the canyon-mouth line + firing platforms are gone. Defence = a closed
 *   2-tile wooden rampart ring around the base (inner ground dx -10..+11, dy -9..+9 → ring dx -12..+13, dy -11..+11),
 *   a 2x2 wooden gate on the east side at the door row (dx 12..13, dy 0..1), a second cover line inside the gate
 *   (barricades west of it, the dy 0..1 lane left open — overhaul R0 WLD-168 deletes the sandbags) and one formation slot per colonist on the east
 *   outer row (the firing spots). Placed with outward 'auto' (MAP-77) → outer faces out, the gate opens east.
 */
import type { RaidPresetConfig } from '../sim/world/types';

export const RAID_PRESET_CONFIG: RaidPresetConfig = {
  seed: 1,
  colonistCount: 4,
  day: 5,
  hour: 9,
  arrivalRealSeconds: 40,
  detectorLeadRealSeconds: 30,
  // [T] 개편 R8 (WLD-168 메모 해소): 5명 — 사격 1 · 돌격 3 · 지휘 1. R7 4방위 스폰(변 가운데) 뒤 6명 웨이브(사격 2 · 지원 1)는
  // 성문 정면 원거리 교전에서 도착 전 소집을 전멸시켰다. 디렉터 장면 명세(5~6명 · 지휘병 1) 안에서 소집 시점 +0~+600틱 모두
  // 퇴각, 소집 없으면 패배(헤드리스 실측) — "소집하면 이기는" 플레이테스트 장면.
  enemyKinds: ['raiderShooter', 'raiderAssault', 'raiderCommander', 'raiderAssault', 'raiderAssault'],
  research: [
    'electricCooking',
    'woodFiredPower',
    'climateControl',
    'componentCrafting',
    'solarPower',
    'baseDefense',
    'warningRadar',
    't2LightArms',
    't2BasicArmor',
  ],
  batteryStored: 1050,
  storage: {
    wood: 120,
    stone: 80,
    steel: 60,
    parts: 12,
    textile: 20,
    preservedMeal: 20,
    simpleMeal: 16,
    rice: 30,
    emergencySmoke: 4,
  },
  outfit: { weapon: 'carbine', armor: ['lightArmor', 'lightHelmet'] },
  // [T] PR-W3-3B: EMP rounds for the ammo swap (CMB-27). 4 carbines fire 12 rounds a volley: ~2.5 volleys of EMP.
  ammoStock: { emp: 30 },
  base: {
    interior: { x0: -5, y0: -4, x1: 6, y1: 3 },
    doors: [{ dx: 7, dy: 0 }],
    buildings: [
      { kind: 'bed', dx: -5, dy: -4, rotation: 0 },
      { kind: 'bed', dx: -4, dy: -4, rotation: 0 },
      { kind: 'bed', dx: -3, dy: -4, rotation: 0 },
      { kind: 'bed', dx: -2, dy: -4, rotation: 0 },
      { kind: 'researchBench', dx: 2, dy: -4, rotation: 0 },
      { kind: 'electricStove', dx: 5, dy: -4, rotation: 0 },
      { kind: 'hvac', dx: -4, dy: 2, rotation: 0 },
      { kind: 'combatLocker', dx: 2, dy: -1, rotation: 0 },
      { kind: 'battery', dx: 5, dy: 2, rotation: 0 },
      { kind: 'battery', dx: 6, dy: 2, rotation: 0 },
      { kind: 'solarPanel', dx: -4, dy: 5, rotation: 0 },
      { kind: 'solarPanel', dx: -1, dy: 5, rotation: 0 },
      { kind: 'alarmRadar', dx: 2, dy: 5, rotation: 0 },
    ],
    colonistTiles: [
      { dx: -2, dy: -1 },
      { dx: -1, dy: 1 },
      { dx: 1, dy: 1 },
      { dx: 0, dy: -2 },
    ],
  },
  defense: {
    ringInner: { x0: -10, y0: -9, x1: 11, y1: 9 },
    ringThickness: 2,
    // Overhaul R0 WLD-168: the defence faces north — on the open map the raid always enters from the first passable
    // tiles of the north edge (WLD-169 ascending spawn tiles, k mod n), so the gate, the cover line and the firing
    // spots moved from the east (old canyon mouth) to the north band of the ring.
    gates: [{ x0: 0, y0: -11, x1: 1, y1: -10 }],
    barricades: [
      { dx: -1, dy: -8 },
      { dx: 2, dy: -8 },
    ],
    // [T] 개편 R6 PWR-80: wall (dx 7, dy 1) → wires dx 8..11 → ring (dx 12, dy 1): the ring joins the battery net.
    wires: [
      { dx: 8, dy: 1 },
      { dx: 9, dy: 1 },
      { dx: 10, dy: 1 },
      { dx: 11, dy: 1 },
    ],
    // 개편 R7 WLD-247 [T]: raids now spawn at the middle of their side, i.e. straight in front of this north gate, so the
    // firing spots flank the gate (2 east, then 2 west) to cover the approach lane. The first two (east) are reached by
    // one climb from the east door; the west pair may walk the ring top over the gate (descend + climb, S2 edge waits).
    // (Was dx 3..6 east only — the lane in front of the gate was out of sight and the raid stalled at the hatch.)
    formationSlots: [
      { dx: 2, dy: -11 },
      { dx: 3, dy: -11 },
      { dx: -2, dy: -11 },
      { dx: -3, dy: -11 },
    ],
  },
};
