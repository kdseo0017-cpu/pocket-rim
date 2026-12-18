/**
 * Combat screen HUD v4 models (UX-12 v4 / UX-03 / UX-16, director 2026-12-13 — message T). Pure read-only functions
 * over the world + session UI state (ARCH-04): no mutation, no clock, no randomness. Every number comes from the
 * SimConfig or the ViewConfig; the commands they build are existing commands dispatched by the app (no new sim rule).
 */

import type { ViewConfig } from '../data/viewConfig';
import type { AtlasManifest } from '../render/gl/atlasTypes';
import type { RangeCircleMark } from '../render/types';
import { colonistIndividual } from '../render/gl/spriteIds';
import { evaluateWaveMorale, getRemainingEhp } from '../sim/combat';
import type { SpellKind, SupportKind } from '../sim/combat/types';
import { scaleHealthConfig } from '../sim/health';
import type { TilePos } from '../sim/map/types';
import type { IconId } from './types';
import type { ColonistId, SimCommand, SimConfig, SimEvent, WorldState } from '../sim/world/types';
import { getFortDerived } from '../sim/world';
import { ammoOptionsModel, combatPhase, raidWarningView, supportPopupModel } from './combatHud';
import { colonistRangeCircle } from './rangeCircle';
import { SPELL_CARD_IDS } from './types/combat';
import type {
  AmmoButtonModel,
  CardTapStep,
  ColonistCardModel,
  CombatScreen,
  CombatScreenInput,
  CombatTimerMode,
  CombatTimerModel,
  CombatTopModel,
  EnemyMoraleModel,
  HpBand,
  PendingCardTap,
  SpellCardId,
  SpellCardModel,
  WorkOrderTarget,
} from './types/combat';

type CardView = Pick<ViewConfig, 'combatHud'>;

// ---------------------------------------------------------------------------
// A. Domestic / combat screen switch
// ---------------------------------------------------------------------------

/** The screen a freshly loaded / replaced world opens on: the combat screen while the formation is mustered. */
export function initialCombatScreen(world: WorldState): CombatScreen {
  return world.battleFormation.active ? 'combat' : 'domestic';
}

/**
 * One step of the screen switch: not mustered → domestic (dismissed, or never mustered); the raid closed → domestic
 * (the result card shows over the domestic HUD); a muster from the sheet or a raid start while mustered → combat;
 * otherwise unchanged.
 */
export function nextCombatScreen(prev: CombatScreen, input: CombatScreenInput): CombatScreen {
  if (!input.mustered) return 'domestic';
  if (input.raidClosed) return 'domestic';
  if (input.musterIssued || input.raidStarted) return 'combat';
  return prev;
}

// ---------------------------------------------------------------------------
// E. Colonist card tap / double tap
// ---------------------------------------------------------------------------

/**
 * A tap lands on card `id` at time `at` (ms). A second tap on the same card within `windowMs` of the pending one is a
 * double tap (fires now, nothing pending). Otherwise this tap becomes the pending one, and a still pending earlier tap
 * (another card, or the same card past its window) fires as a single tap right away.
 */
export function cardTapDown(pending: PendingCardTap | null, id: ColonistId, at: number, windowMs: number): CardTapStep {
  if (pending !== null && pending.id === id && at - pending.at <= windowMs) {
    return { fire: { kind: 'double', id }, pending: null };
  }
  const fire = pending !== null ? ({ kind: 'single', id: pending.id } as const) : null;
  return { fire, pending: { id, at } };
}

/** The window of the pending tap is over at `now`: it fires as a single tap. Too early = unchanged. */
export function cardTapExpire(pending: PendingCardTap | null, now: number, windowMs: number): CardTapStep {
  if (pending === null) return { fire: null, pending: null };
  if (now - pending.at < windowMs) return { fire: null, pending };
  return { fire: { kind: 'single', id: pending.id }, pending: null };
}

// ---------------------------------------------------------------------------
// B. Top band (read only)
// ---------------------------------------------------------------------------

/** "m:ss" of whole seconds (negative values read as 0). */
export function formatCombatClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const m = Math.floor(s / 60);
  const rest = s % 60;
  return `${m}:${rest < 10 ? '0' : ''}${rest}`;
}

/** The timer line: the mode's catalog template with {clock} = m:ss. */
export function combatTimerLabel(
  timer: CombatTimerModel,
  templates: Readonly<Record<CombatTimerMode, string>>,
): string {
  return templates[timer.mode].replace('{clock}', formatCombatClock(timer.seconds));
}

/** Total raiders of raid `raidId`: its raidStarted event in eventLog, else the raiders on the map now. */
export function raidTotalEnemies(world: WorldState, raidId: number): number {
  for (const event of world.eventLog) {
    if (event.kind === 'raidStarted' && event.payload.raidId === raidId) return event.payload.enemyKinds.length;
  }
  return world.combat.enemies.filter((e) => e.raidId === raidId).length;
}

/**
 * CMB-32 wave morale left on the same terms as the sim (Σ remaining eHP of the raiders on the map, commander kills):
 * remaining = 1 − moraleLoss; the retreat line = 1 − retreatMoraleLoss. A warned raid not started yet = full morale.
 * null in peace.
 */
export function enemyMoraleModel(world: WorldState, config: Pick<SimConfig, 'combat' | 'health'>): EnemyMoraleModel | null {
  const retreatLine = 1 - config.combat.morale.retreatMoraleLoss;
  const raid = world.combat.raid;
  if (raid === null) return combatPhase(world) === 'peace' ? null : { remaining: 1, retreatLine };
  let power = 0;
  for (const enemy of world.combat.enemies) {
    const roster = config.combat.enemies[enemy.kind];
    power += getRemainingEhp(enemy.health, true, roster.baseEhp, scaleHealthConfig(config.health, roster.healthScale));
  }
  const loss = evaluateWaveMorale(raid.morale, power, config.combat).moraleLoss;
  return { remaining: Math.min(1, Math.max(0, 1 - loss)), retreatLine };
}

/**
 * First-shot tick of the raid running now (session state from the runtime's SimEvents; shotResolved is not kept in
 * eventLog — WLD-138): a raidStarted resets it, the first shotResolved after that sets it, no raid = null.
 */
export function firstShotTickStep(prev: number | null, events: readonly SimEvent[], world: WorldState): number | null {
  let tick = prev;
  for (const event of events) {
    if (event.kind === 'raidStarted' || event.kind === 'raidEnded') tick = null;
    else if (event.kind === 'shotResolved' && tick === null && world.combat.raid !== null) tick = event.tick;
  }
  return world.combat.raid === null ? null : tick;
}

/**
 * Read-only top band: warning = planned wave (left = total), arrival countdown, full morale; combat = raiders left /
 * the raid's total, commander still on the map, wave morale, "교전" elapsed since the first shot (0 before it);
 * peace muster = no enemy block and no timer. The battery block is always there.
 */
export function combatTopModel(world: WorldState, config: SimConfig, firstShotTick: number | null): CombatTopModel {
  const support = supportPopupModel(world, config);
  const battery = { stored: support.stored, capacity: support.capacity, reserve: support.reserve, available: support.available };
  const tps = config.world.ticksPerRealSecond1x;
  const phase = combatPhase(world);
  const morale = enemyMoraleModel(world, config);
  if (phase === 'warning') {
    const planned = world.storyteller.plannedRaid;
    const kinds = planned?.enemyKinds ?? [];
    const ticksLeft = planned === null ? 0 : Math.max(0, planned.arrivalTick - world.tick);
    // 개편 R7 STY-74 (R7 독립 검수 B2): a sign hides the wave and the commander, and the countdown until the detector.
    const view = planned === null ? { scan: false, imminent: false } : raidWarningView(world, planned, config);
    return {
      enemies: view.scan
        ? { left: kinds.length, total: kinds.length, commanderAlive: kinds.some((kind) => config.combat.enemies[kind].commander) }
        : null,
      morale,
      timer: view.scan || view.imminent ? { mode: 'arrival', seconds: Math.ceil(ticksLeft / tps) } : null,
      battery,
    };
  }
  if (phase === 'combat') {
    const enemies = world.combat.enemies;
    const raidId = world.combat.raid?.raidId ?? enemies[0]?.raidId ?? 0;
    const seconds = firstShotTick === null ? 0 : Math.floor(Math.max(0, world.tick - firstShotTick) / tps);
    return {
      enemies: {
        left: enemies.length,
        total: Math.max(enemies.length, raidTotalEnemies(world, raidId)),
        commanderAlive: enemies.some((e) => config.combat.enemies[e.kind].commander),
      },
      morale,
      timer: { mode: 'engaged', seconds },
      battery,
    };
  }
  return { enemies: null, morale: null, timer: null, battery };
}

/** Display helper of the siege PR S staging phase: whole seconds at 1× until the assault tick (ceil, >= 0). */
export function assaultTimer(world: WorldState, assaultTick: number, config: Pick<SimConfig, 'world'>): CombatTimerModel {
  return { mode: 'assault', seconds: Math.ceil(Math.max(0, assaultTick - world.tick) / config.world.ticksPerRealSecond1x) };
}

// ---------------------------------------------------------------------------
// C. Colonist cards
// ---------------------------------------------------------------------------

/** CMB-31 remaining eHP of a colonist / colonistBaseEhp, clamped to [0, 1]; 0 when unknown (개편 R1: never dead). */
export function colonistHpRatio(world: WorldState, id: ColonistId, config: Pick<SimConfig, 'combat' | 'health'>): number {
  const health = world.healthById[id];
  const base = config.combat.morale.colonistBaseEhp;
  if (health === undefined || base <= 0) return 0;
  return Math.min(1, Math.max(0, getRemainingEhp(health, true, base, config.health) / base));
}

/** 3-colour HP band (viewConfig.combatHud.hpBar). */
export function hpBandOf(ratio: number, view: CardView): HpBand {
  const bar = view.combatHud.hpBar;
  if (ratio >= bar.yellowBelow) return 'green';
  if (ratio >= bar.redBelow) return 'yellow';
  return 'red';
}

/** The dock's colonist cards, one per colonist in world.colonistIds order (the order never changes on a crisis). */
export function colonistCardModels(world: WorldState, config: Pick<SimConfig, 'combat' | 'health'>, view: CardView): ColonistCardModel[] {
  const formation = world.battleFormation;
  const deployed = new Set(formation.deployment.map((entry) => entry.colonistId));
  return world.colonistIds.map((id, index) => {
    const life = world.lifeById[id] ?? 'active';
    const health = world.healthById[id];
    const hpRatio = colonistHpRatio(world, id, config);
    const bleeding = health !== undefined && health.bleedRatePerHour > 0;
    const active = life === 'active';
    return {
      id,
      index,
      life,
      hpRatio,
      hpBand: hpBandOf(hpRatio, view),
      bleeding,
      crisis: active && (hpRatio < view.combatHud.crisisHpBelow || bleeding),
      covered: world.combat.coveredById[id] === true,
      tending: world.combat.selfTendById[id] !== undefined,
      waiting: formation.active && active && !deployed.has(id),
      smokeCharges: world.combat.colonistById[id]?.smokeCharges ?? 0,
      canWork: active,
    };
  });
}

/**
 * Which edges of the horizontally scrolled card strip hide a card in crisis (the red dot at that end). A card counts
 * as hidden when less than half of it is inside [scrollLeft, scrollLeft + viewWidth].
 */
export function hiddenCrisisSides(
  cards: readonly { readonly left: number; readonly width: number; readonly crisis: boolean }[],
  scrollLeft: number,
  viewWidth: number,
): { readonly left: boolean; readonly right: boolean } {
  let left = false;
  let right = false;
  const viewRight = scrollLeft + viewWidth;
  for (const card of cards) {
    if (!card.crisis) continue;
    const centre = card.left + card.width / 2;
    if (centre < scrollLeft) left = true;
    else if (centre > viewRight) right = true;
  }
  return { left, right };
}

/** Atlas page crop of a colonist portrait (head of `unit/<individual>/idle0_r`), in page px. */
export interface PortraitCrop {
  /** Page file under the public base URL. */
  readonly file: string;
  /** Colour page side in px. */
  readonly pageSize: number;
  readonly x: number;
  readonly y: number;
  readonly size: number;
}

/** Portrait crop of colonist `index` (atlas roster individual), null when the atlas has no idle picture for it. */
export function portraitCrop(atlas: AtlasManifest, index: number, view: CardView): PortraitCrop | null {
  const individual = colonistIndividual(atlas, index, true);
  if (individual === null) return null;
  const sprite = atlas.sprites[`unit/${individual}/idle0_r`];
  const page = sprite === undefined ? undefined : atlas.pages.color[sprite.c[0]];
  const head = sprite?.sockets?.head;
  if (sprite === undefined || page === undefined || head === undefined) return null;
  const p = view.combatHud.portrait;
  const size = p.sizePpt * atlas.ppt;
  const cx = sprite.c[1] + head[0] + p.offsetXPpt * atlas.ppt;
  const cy = sprite.c[2] + head[1] + p.offsetYPpt * atlas.ppt;
  return { file: page.file, pageSize: atlas.pageSize.color, x: cx - size / 2, y: cy - size / 2, size };
}

/** Scarf accent of colonist `index` (viewConfig.combatHud.scarfColours by atlas individual), null when unknown. */
export function scarfColour(atlas: AtlasManifest, index: number, view: CardView): string | null {
  const individual = colonistIndividual(atlas, index, true);
  return individual === null ? null : (view.combatHud.scarfColours[individual] ?? null);
}

// ---------------------------------------------------------------------------
// Wrench work order (existing commands only)
// ---------------------------------------------------------------------------

/**
 * A map tap while colonist `actorId` picks a work target: a downed ally on the tile = rescue, a hurt ally (HP below
 * full or bleeding) = treat — both name the order only (no command exists yet: WLD-137 doctor jobs are automatic), any
 * other in-map tile = move with the existing command (deployed → repositionDeployedColonist ORD-32, else moveColonist).
 * The actor's own tile, a dead colonist, an unable actor or a tap off the map = nothing.
 */
export function workOrderTarget(
  world: WorldState,
  config: Pick<SimConfig, 'combat' | 'health'>,
  actorId: ColonistId,
  tile: TilePos | null,
): WorkOrderTarget {
  const none: WorkOrderTarget = { kind: null, targetId: null, command: null };
  if (tile === null || (world.lifeById[actorId] ?? 'active') !== 'active') return none;
  if (tile.x < 0 || tile.y < 0 || tile.x >= world.map.width || tile.y >= world.map.height) return none;
  const onTile = (id: ColonistId): boolean => {
    const pos = world.positionById[id];
    return pos !== undefined && Math.floor(pos.x) === tile.x && Math.floor(pos.y) === tile.y;
  };
  if (onTile(actorId)) return none;
  for (const id of world.colonistIds) {
    if (id === actorId || !onTile(id)) continue;
    const life = world.lifeById[id] ?? 'active';
    if (life === 'incapacitated') return { kind: 'rescue', targetId: id, command: null };
    const health = world.healthById[id];
    const hurt =
      colonistHpRatio(world, id, config) < 1 || (health !== undefined && health.bleedRatePerHour > 0);
    if (hurt) return { kind: 'treat', targetId: id, command: null };
  }
  const deployed = world.battleFormation.deployment.some((entry) => entry.colonistId === actorId);
  const command: SimCommand = deployed
    ? { type: 'repositionDeployedColonist', colonistId: actorId, tile: { x: tile.x, y: tile.y } }
    : { type: 'moveColonist', colonistId: actorId, x: tile.x, y: tile.y };
  return { kind: 'move', targetId: null, command };
}

// ---------------------------------------------------------------------------
// C. Ammo buttons · spell cards
// ---------------------------------------------------------------------------

/** The dock's ammo buttons (CMB-25 shared kind, CMB-27 stock of the stocked kinds). */
export function ammoButtonModels(world: WorldState, config: Pick<SimConfig, 'combat'>): AmmoButtonModel[] {
  return ammoOptionsModel(world, config).map((option) => ({
    kind: option.kind,
    selected: world.combat.ammoKind === option.kind,
    stock: option.stock,
    enabled: option.enabled,
  }));
}

/**
 * 개편 R6 CMB-80~86: the three spell cards fire the real act-1 spells (empPulse / rampartPulse / emergencyReinforce).
 */
export const SPELL_CARD_PULSES: Readonly<Record<SpellCardId, SpellKind>> = {
  emPulse: 'empPulse',
  barrierPulse: 'rampartPulse',
  emergencyReinforce: 'emergencyReinforce',
};

/** The spell card that fires `pulse` (the aim hint names the card), null when no card does. */
export function spellCardForPulse(pulse: SupportKind): SpellCardId | null {
  return SPELL_CARD_IDS.find((id) => SPELL_CARD_PULSES[id] === pulse) ?? null;
}

/** No spell card is provisional after R6. */
const PROVISIONAL_SPELLS: readonly SpellCardId[] = [];

/**
 * The 3 spell cards: cost from config; cooling down first, then 🔋 short (the 20% reserve included — PWR-35
 * getSupportAvailableEnergy), the same order activateDischargePulse checks; a card without a pulse is locked.
 */
export function spellCardModels(world: WorldState, config: Pick<SimConfig, 'world' | 'combat' | 'power' | 'build'>): SpellCardModel[] {
  const support = supportPopupModel(world, config);
  // CMB-83 order: cooling down → no powered rampart / gate (WLD-230 cache, O(1)) → 🔋 short.
  const hasPlatform = getFortDerived(world, config).poweredTiles.length > 0;
  return SPELL_CARD_IDS.map((id) => {
    const pulse = SPELL_CARD_PULSES[id];
    const provisional = PROVISIONAL_SPELLS.includes(id);
    const spec = config.combat.spells[pulse];
    const ticksLeft = Math.max(0, world.combat.spellReadyAtTick[pulse] - world.tick);
    const state: SpellCardModel['state'] =
      ticksLeft > 0
        ? 'coolingDown'
        : !hasPlatform
          ? 'noFortPower'
          : spec.cost > support.available
            ? 'insufficientEnergy'
            : 'ready';
    return {
      id,
      pulse,
      state,
      cost: spec.cost,
      cooldownLeft: state === 'coolingDown' && spec.cooldownTicks > 0 ? Math.min(1, ticksLeft / spec.cooldownTicks) : 0,
      cooldownSeconds:
        state === 'coolingDown' ? Math.ceil(ticksLeft / config.world.ticksPerRealSecond1x) : 0,
      provisional,
    };
  });
}

/**
 * UX-12 v4 card tap → the picked colonist's white weapon-range circle (PR #52 `colonistRangeCircle`), added to the
 * circles the map / roster selection already draws (useSelection). Not added twice when the map selection is the
 * same colonist. `cardId` = the card selection while the combat screen shows its dock (null on the domestic HUD and
 * on the combat screen's [건설] screen, whose placement draws its own circles).
 */
export function withCardRangeCircle(
  circles: readonly RangeCircleMark[],
  world: WorldState,
  cardId: ColonistId | null,
  config: Pick<SimConfig, 'combat'>,
): readonly RangeCircleMark[] {
  const mark = colonistRangeCircle(world, cardId, config);
  if (mark === null) return circles;
  if (circles.some((c) => c.at === 'colonist' && mark.at === 'colonist' && c.id === mark.id)) return circles;
  return [...circles, mark];
}

// ---------------------------------------------------------------------------
// D. [3× 자동 소탕]
// ---------------------------------------------------------------------------

/** CMB-34 victory confirmed (auto mop-up fired) while raiders remain: the [3× 자동 소탕] button shows. */
export function mopUpShown(world: WorldState): boolean {
  const raid = world.combat.raid;
  return raid !== null && raid.mopUpTriggered && world.combat.enemies.length > 0;
}

/** [3× 자동 소탕]: switch to the mop-up speed and resume when paused (existing setSpeed / togglePause). */
export function mopUpCommands(world: WorldState, speed: number): SimCommand[] {
  const out: SimCommand[] = [];
  if (world.speed !== speed) out.push({ type: 'setSpeed', speed });
  if (world.paused) out.push({ type: 'togglePause' });
  return out;
}

/** R6 spell card icon mapping (field cards draw icons; the names are tooltip heads). */
export const SPELL_CARD_ICONS: Readonly<Record<SpellCardId, IconId>> = {
  emPulse: 'emPulse',
  barrierPulse: 'barrierPulse',
  emergencyReinforce: 'reinforce',
};
