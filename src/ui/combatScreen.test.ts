import { describe, expect, it } from 'vitest';
import { RAID_PRESET_CONFIG } from '../data/raidPresetConfig';
import { VIEW_CONFIG } from '../data/viewConfig';
import { SIM_CONFIG } from '../data/worldConfig';
import { ATLAS_60 } from '../render/gl/atlas/manifest60';
import { evaluateWaveMorale, getRemainingEhp } from '../sim/combat';
import { AMMO_KIND_IDS } from '../sim/combat/types';
import { getBleedRatePerHour, isBleedOutImminent, scaleHealthConfig } from '../sim/health';
import { writePowerSlots } from '../sim/power';
import { createRaidPresetWorld, createWorld, readAmmoStock, stepWorld } from '../sim/world';
import type { ColonistId, SimCommand, SimEvent, WorldState } from '../sim/world/types';
import { heroCommand, supportPopupModel } from './combatHud';
import { colonistRangeCircle } from './rangeCircle';
import {
  ammoButtonModels,
  assaultTimer,
  cardTapDown,
  cardTapExpire,
  colonistCardModels,
  colonistHpRatio,
  combatTimerLabel,
  combatTopModel,
  enemyMoraleModel,
  firstShotTickStep,
  formatCombatClock,
  hiddenCrisisSides,
  hpBandOf,
  initialCombatScreen,
  mopUpCommands,
  mopUpShown,
  nextCombatScreen,
  portraitCrop,
  raidTotalEnemies,
  scarfColour,
  SPELL_CARD_PULSES,
  spellCardForPulse,
  spellCardModels,
  withCardRangeCircle,
  workOrderTarget,
} from './combatScreen';
import { KO } from './i18n/ko';
import { SPELL_CARD_IDS } from './types/combat';
import type { CombatScreenInput } from './types/combat';

/*
 * Combat screen HUD v4 (UX-12 v4 / UX-03 / UX-16, director 2026-12-13 — message T): the pure view models behind the
 * domestic / combat switch, the card gestures, the crisis overlay, the spell cards, the ammo buttons, the morale bar
 * and the timer. Values are derived from SIM_CONFIG / VIEW_CONFIG (the [T] values are fixed in viewConfig only).
 */

const cfg = SIM_CONFIG;
const view = VIEW_CONFIG;
const tps = cfg.world.ticksPerRealSecond1x;

const PEACE = createWorld(1, cfg);
const PRESET = createRaidPresetWorld(cfg, RAID_PRESET_CONFIG);
const WARNING = stepWorld(PRESET, [], cfg).world;
const MUSTERED = stepWorld(WARNING, [heroCommand('muster')], cfg).world;
const COMBAT: WorldState = (() => {
  let world = MUSTERED;
  for (let i = 0; i < 4000 && world.combat.enemies.length === 0; i++) world = stepWorld(world, [], cfg).world;
  return world;
})();

const ev = (event: Omit<SimEvent, 'id' | 'tick' | 'causeKey'> & { tick?: number; causeKey?: string }): SimEvent =>
  ({ id: 0, tick: 0, causeKey: 'combat', ...event }) as SimEvent;

function withBatteries(world: WorldState, stored: number): WorldState {
  const buildingsById = { ...world.map.buildingsById };
  for (const b of Object.values(buildingsById)) if (b.kind === 'battery') buildingsById[b.id] = writePowerSlots(b, { stored });
  return { ...world, map: { ...world.map, buildingsById } };
}

/** Torso hits through the existing debug command until the colonist's eHP share drops below `below`. */
function woundUntil(world: WorldState, id: ColonistId, below: number): WorldState {
  let w = world;
  for (let i = 0; i < 40 && colonistHpRatio(w, id, cfg) >= below; i++) {
    w = stepWorld(w, [{ type: 'debugDamageColonist', colonistId: id, part: 'torso', amount: 5 }], cfg).world;
  }
  return w;
}

const first = (world: WorldState): ColonistId => world.colonistIds[0] as ColonistId;
const second = (world: WorldState): ColonistId => world.colonistIds[1] as ColonistId;
const tileOf = (world: WorldState, id: ColonistId): { x: number; y: number } => {
  const p = world.positionById[id];
  if (p === undefined) throw new Error(`no position for ${id}`);
  return { x: Math.floor(p.x), y: Math.floor(p.y) };
};

describe('combat screen v4 — fixtures', () => {
  it('the preset warns, the hero musters, and raiders reach the map', () => {
    expect(WARNING.battleFormation.active).toBe(false);
    expect(MUSTERED.battleFormation.active).toBe(true);
    expect(COMBAT.combat.enemies.length).toBeGreaterThan(0);
    expect(COMBAT.battleFormation.active).toBe(true);
  });
});

describe('A. domestic / combat screen switch', () => {
  it('a loaded world opens on the combat screen only while the formation is mustered', () => {
    expect(initialCombatScreen(PEACE)).toBe('domestic');
    expect(initialCombatScreen(WARNING)).toBe('domestic');
    expect(initialCombatScreen(MUSTERED)).toBe('combat');
    expect(initialCombatScreen(COMBAT)).toBe('combat');
  });

  const base: CombatScreenInput = { mustered: true, musterIssued: false, raidStarted: false, raidClosed: false };

  it('a muster from the sheet (or a raid start while mustered) opens the combat screen', () => {
    expect(nextCombatScreen('domestic', { ...base, musterIssued: true })).toBe('combat');
    expect(nextCombatScreen('domestic', { ...base, raidStarted: true })).toBe('combat');
    expect(nextCombatScreen('combat', base)).toBe('combat');
    // Mustered without a new trigger (e.g. the result card was read over the domestic HUD) keeps the screen.
    expect(nextCombatScreen('domestic', base)).toBe('domestic');
  });

  it('[소집해제] (not mustered) and the raid end (result card) return to the domestic HUD', () => {
    expect(nextCombatScreen('combat', { ...base, mustered: false })).toBe('domestic');
    expect(nextCombatScreen('combat', { ...base, mustered: false, raidStarted: true })).toBe('domestic');
    expect(nextCombatScreen('combat', { ...base, raidClosed: true })).toBe('domestic');
    expect(nextCombatScreen('combat', { ...base, raidClosed: true, raidStarted: true })).toBe('domestic');
  });
});

describe('E. colonist card tap / double tap', () => {
  const w = view.combatHud.cardDoubleTapMs;

  it('the window is a [T] viewConfig value (about 250 ms)', () => {
    expect(w).toBe(250);
  });

  it('a first tap only waits; the same card again inside the window is a double tap (cover)', () => {
    const a = cardTapDown(null, 'c1', 1000, w);
    expect(a).toEqual({ fire: null, pending: { id: 'c1', at: 1000 } });
    expect(cardTapDown(a.pending, 'c1', 1000 + w, w)).toEqual({ fire: { kind: 'double', id: 'c1' }, pending: null });
  });

  it('the window passing fires the pending tap as a single tap (select); too early changes nothing', () => {
    const pending = { id: 'c1', at: 1000 };
    expect(cardTapExpire(pending, 1000 + w - 1, w)).toEqual({ fire: null, pending });
    expect(cardTapExpire(pending, 1000 + w, w)).toEqual({ fire: { kind: 'single', id: 'c1' }, pending: null });
    expect(cardTapExpire(null, 5000, w)).toEqual({ fire: null, pending: null });
  });

  it('a tap on another card fires the pending one as a single tap and waits on the new one', () => {
    const step = cardTapDown({ id: 'c1', at: 1000 }, 'c2', 1100, w);
    expect(step).toEqual({ fire: { kind: 'single', id: 'c1' }, pending: { id: 'c2', at: 1100 } });
  });

  it('the same card past the window is not a double tap: the old tap fires single, the new one waits', () => {
    const step = cardTapDown({ id: 'c1', at: 1000 }, 'c1', 1000 + w + 1, w);
    expect(step).toEqual({ fire: { kind: 'single', id: 'c1' }, pending: { id: 'c1', at: 1000 + w + 1 } });
  });
});

describe('C. colonist cards — order, HP band, crisis, waiting', () => {
  it('one card per colonist in colonistIds order (a crisis never reorders), full HP is green', () => {
    const cards = colonistCardModels(MUSTERED, cfg, view);
    expect(cards.map((c) => c.id)).toEqual(MUSTERED.colonistIds);
    expect(cards.map((c) => c.index)).toEqual(MUSTERED.colonistIds.map((_, i) => i));
    for (const card of cards) {
      expect(card).toMatchObject({ life: 'active', hpRatio: 1, hpBand: 'green', bleeding: false, crisis: false, covered: false });
      expect(card.canWork).toBe(true);
      expect(card.smokeCharges).toBe(MUSTERED.combat.colonistById[card.id]?.smokeCharges ?? 0);
    }
    const hurt = woundUntil(MUSTERED, first(MUSTERED), view.combatHud.crisisHpBelow);
    expect(colonistCardModels(hurt, cfg, view).map((c) => c.id)).toEqual(MUSTERED.colonistIds);
  });

  it('HP ratio = remaining eHP / colonistBaseEhp (CMB-31 terms)', () => {
    const id = first(MUSTERED);
    const hurt = woundUntil(MUSTERED, id, 0.9);
    const health = hurt.healthById[id];
    if (health === undefined) throw new Error('no health');
    const base = cfg.combat.morale.colonistBaseEhp;
    expect(colonistHpRatio(hurt, id, cfg)).toBeCloseTo(getRemainingEhp(health, true, base, cfg.health) / base, 9);
  });

  it('3-colour band boundaries come from viewConfig.combatHud.hpBar', () => {
    const bar = view.combatHud.hpBar;
    expect(hpBandOf(1, view)).toBe('green');
    expect(hpBandOf(bar.yellowBelow, view)).toBe('green');
    expect(hpBandOf(bar.yellowBelow - 1e-6, view)).toBe('yellow');
    expect(hpBandOf(bar.redBelow, view)).toBe('yellow');
    expect(hpBandOf(bar.redBelow - 1e-6, view)).toBe('red');
    expect(hpBandOf(0, view)).toBe('red');
  });

  it('crisis = active and (HP below crisisHpBelow or bleeding); a bleed shows the red warning', () => {
    const id = first(MUSTERED);
    const hurt = woundUntil(MUSTERED, id, view.combatHud.crisisHpBelow);
    const card = colonistCardModels(hurt, cfg, view)[0];
    const health = hurt.healthById[id];
    if (card === undefined || health === undefined) throw new Error('no card');
    expect(card.hpRatio).toBeLessThan(view.combatHud.crisisHpBelow);
    expect(card.crisis).toBe(true);
    expect(card.bleeding).toBe(true);
    // The other colonists stay calm.
    expect(colonistCardModels(hurt, cfg, view).slice(1).every((c) => !c.crisis)).toBe(true);
    // A small wound above the HP line: a crisis exactly while it bleeds (director "체력이 낮거나 출혈"; oracle = the sim's
    // bleed rate), whether or not the bleed-out is imminent yet.
    const light = woundUntil(MUSTERED, id, 0.99);
    const lightCard = colonistCardModels(light, cfg, view)[0];
    const lightHealth = light.healthById[id];
    if (lightCard === undefined || lightHealth === undefined) throw new Error('no card');
    expect(lightCard.hpRatio).toBeGreaterThanOrEqual(view.combatHud.crisisHpBelow);
    expect(lightCard.bleeding).toBe(getBleedRatePerHour(lightHealth, cfg.health) > 0);
    expect(lightCard.crisis).toBe(lightCard.bleeding);
    expect(lightCard.bleeding).toBe(true);
    expect(isBleedOutImminent(lightHealth, cfg.health)).toBe(false);
  });

  it('a downed or dead colonist is never in crisis and cannot take a work order', () => {
    const id = first(MUSTERED);
    const hurt = woundUntil(MUSTERED, id, view.combatHud.crisisHpBelow);
    for (const life of ['incapacitated', 'dead'] as const) {
      const w: WorldState = { ...hurt, lifeById: { ...hurt.lifeById, [id]: life } };
      const card = colonistCardModels(w, cfg, view)[0];
      expect(card).toMatchObject({ life, crisis: false, canWork: false, waiting: false });
    }
    const dead: WorldState = { ...hurt, lifeById: { ...hurt.lifeById, [id]: 'dead' } };
    expect(colonistCardModels(dead, cfg, view)[0]?.smokeCharges).toBe(0);
  });

  it('"대기": a mustered, able colonist without a formation spot; never while not mustered', () => {
    const id = first(MUSTERED);
    const unplaced: WorldState = {
      ...MUSTERED,
      battleFormation: {
        ...MUSTERED.battleFormation,
        deployment: MUSTERED.battleFormation.deployment.filter((entry) => entry.colonistId !== id),
      },
    };
    const cards = colonistCardModels(unplaced, cfg, view);
    expect(cards[0]?.waiting).toBe(true);
    expect(cards.slice(1).map((c) => c.waiting)).toEqual(
      unplaced.colonistIds.slice(1).map((cid) => !unplaced.battleFormation.deployment.some((e) => e.colonistId === cid)),
    );
    expect(colonistCardModels(WARNING, cfg, view).every((c) => !c.waiting)).toBe(true);
  });

  it('the red dot marks a strip edge that hides a card in crisis (card centre outside the view)', () => {
    const cards = [
      { left: 0, width: 88, crisis: true },
      { left: 92, width: 88, crisis: false },
      { left: 184, width: 88, crisis: false },
      { left: 276, width: 88, crisis: true },
    ];
    expect(hiddenCrisisSides(cards, 0, 230)).toEqual({ left: false, right: true });
    expect(hiddenCrisisSides(cards, 134, 230)).toEqual({ left: true, right: false });
    expect(hiddenCrisisSides(cards, 0, 364)).toEqual({ left: false, right: false });
    expect(hiddenCrisisSides([{ left: 300, width: 88, crisis: false }], 0, 100)).toEqual({ left: false, right: false });
  });
});

describe('E. card tap → weapon range circle (PR #52 colonistRangeCircle)', () => {
  it('the combat screen adds the picked colonist\'s circle: radius = its weapon rangeTiles, at the colonist', () => {
    const id = first(MUSTERED);
    const weapon = MUSTERED.combat.colonistById[id]?.weapon;
    if (weapon === undefined) throw new Error('no combat state');
    const circles = withCardRangeCircle([], MUSTERED, id, cfg);
    expect(circles).toEqual([{ at: 'colonist', id, radius: cfg.combat.weapons[weapon].rangeTiles }]);
    expect(circles[0]).toEqual(colonistRangeCircle(MUSTERED, id, cfg));
  });

  it('keeps the map selection circles, never draws the same colonist twice, and adds nothing when not applicable', () => {
    const id = first(MUSTERED);
    const point = { at: 'point', center: { x: 1, y: 1 }, radius: 2 } as const;
    expect(withCardRangeCircle([point], MUSTERED, id, cfg)).toHaveLength(2);
    const mapPick = colonistRangeCircle(MUSTERED, id, cfg);
    if (mapPick === null) throw new Error('no circle');
    const already = [mapPick];
    expect(withCardRangeCircle(already, MUSTERED, id, cfg)).toBe(already);
    const none = [point];
    // No card pick (the domestic HUD or the combat [건설] screen passes null).
    expect(withCardRangeCircle(none, MUSTERED, null, cfg)).toBe(none);
    // Peace (no raid): colonistRangeCircle gives null, so nothing is added.
    expect(withCardRangeCircle(none, PEACE, first(PEACE), cfg)).toBe(none);
  });
});

describe('C. portraits — gl atlas otter head, scarf colour per colonist', () => {
  it('crops the head of the roster individual from its unit colour page', () => {
    const crop = portraitCrop(ATLAS_60, 0, view);
    const sprite = ATLAS_60.sprites['unit/otterRed/idle0_r'];
    if (crop === null || sprite === undefined) throw new Error('no portrait');
    expect(crop.file).toBe(ATLAS_60.pages.color[sprite.c[0]]?.file);
    expect(crop.size).toBeCloseTo(view.combatHud.portrait.sizePpt * ATLAS_60.ppt, 9);
    expect(crop.pageSize).toBe(ATLAS_60.pageSize.color);
    // The crop stays inside the sprite's page rectangle.
    expect(crop.x).toBeGreaterThanOrEqual(sprite.c[1] - 1);
    expect(crop.y).toBeGreaterThanOrEqual(sprite.c[2] - 1);
    expect(crop.x + crop.size).toBeLessThanOrEqual(sprite.c[1] + sprite.c[3] + 1);
  });

  it('each of the 8 roster individuals has its own scarf colour; the roster wraps after 8 colonists', () => {
    const colours = ATLAS_60.roster.colonists.map((_, i) => scarfColour(ATLAS_60, i, view));
    expect(colours.every((c) => c !== null)).toBe(true);
    expect(new Set(colours).size).toBe(ATLAS_60.roster.colonists.length);
    expect(scarfColour(ATLAS_60, ATLAS_60.roster.colonists.length, view)).toBe(colours[0]);
    expect(portraitCrop(ATLAS_60, ATLAS_60.roster.colonists.length, view)).toEqual(portraitCrop(ATLAS_60, 0, view));
  });
});

describe('C. wrench work order — existing commands only', () => {
  it('ground = move: deployed → repositionDeployedColonist (ORD-32), else moveColonist', () => {
    const id = first(MUSTERED);
    const at = tileOf(MUSTERED, id);
    const ground = { x: at.x, y: Math.max(0, at.y - 2) };
    const deployed = workOrderTarget(MUSTERED, cfg, id, ground);
    expect(MUSTERED.battleFormation.deployment.some((e) => e.colonistId === id)).toBe(true);
    expect(deployed).toEqual({
      kind: 'move',
      targetId: null,
      command: { type: 'repositionDeployedColonist', colonistId: id, tile: ground },
    });
    const loose = workOrderTarget(PEACE, cfg, first(PEACE), { x: 1, y: 1 });
    const command: SimCommand = { type: 'moveColonist', colonistId: first(PEACE), x: 1, y: 1 };
    expect(loose).toEqual({ kind: 'move', targetId: null, command });
  });

  it('a downed ally = rescue, a hurt ally = treat — named only (no command exists yet: WLD-137 doctors are automatic)', () => {
    const actor = first(MUSTERED);
    const other = second(MUSTERED);
    const at = tileOf(MUSTERED, other);
    const downed: WorldState = { ...MUSTERED, lifeById: { ...MUSTERED.lifeById, [other]: 'incapacitated' } };
    expect(workOrderTarget(downed, cfg, actor, at)).toEqual({ kind: 'rescue', targetId: other, command: null });
    const hurt = woundUntil(MUSTERED, other, 0.95);
    expect(workOrderTarget(hurt, cfg, actor, tileOf(hurt, other))).toEqual({ kind: 'treat', targetId: other, command: null });
    // A healthy ally's tile is plain ground (move).
    expect(workOrderTarget(MUSTERED, cfg, actor, at).kind).toBe('move');
  });

  it('nothing: the actor itself, a dead colonist, off the map, no tile, or an unable actor', () => {
    const actor = first(MUSTERED);
    const other = second(MUSTERED);
    const none = { kind: null, targetId: null, command: null };
    expect(workOrderTarget(MUSTERED, cfg, actor, tileOf(MUSTERED, actor))).toEqual(none);
    const dead: WorldState = { ...MUSTERED, lifeById: { ...MUSTERED.lifeById, [other]: 'dead' } };
    expect(workOrderTarget(dead, cfg, actor, tileOf(MUSTERED, other))).toEqual(none);
    expect(workOrderTarget(MUSTERED, cfg, actor, { x: -1, y: 0 })).toEqual(none);
    expect(workOrderTarget(MUSTERED, cfg, actor, { x: MUSTERED.map.width, y: 0 })).toEqual(none);
    expect(workOrderTarget(MUSTERED, cfg, actor, null)).toEqual(none);
    const down: WorldState = { ...MUSTERED, lifeById: { ...MUSTERED.lifeById, [actor]: 'incapacitated' } };
    expect(workOrderTarget(down, cfg, actor, { x: 1, y: 1 })).toEqual(none);
  });
});

describe('C. ammo buttons — EMP stock badge, 0 = grey', () => {
  it('one button per ammo kind; only the shared kind is selected; unstocked kinds have no badge', () => {
    const buttons = ammoButtonModels(MUSTERED, cfg);
    expect(buttons.map((b) => b.kind)).toEqual([...AMMO_KIND_IDS]);
    expect(buttons.filter((b) => b.selected).map((b) => b.kind)).toEqual([MUSTERED.combat.ammoKind]);
    for (const b of buttons) {
      if (cfg.combat.ammo[b.kind].stocked) expect(b.stock).toBe(readAmmoStock(MUSTERED.combat, b.kind));
      else expect(b).toMatchObject({ stock: null, enabled: true });
    }
  });

  it('EMP shows its stock and is greyed (cannot be picked) at 0', () => {
    expect(cfg.combat.ammo.emp.stocked).toBe(true);
    const emp = ammoButtonModels(MUSTERED, cfg).find((b) => b.kind === 'emp');
    expect(emp).toMatchObject({ stock: RAID_PRESET_CONFIG.ammoStock.emp, enabled: true });
    const empty: WorldState = { ...MUSTERED, combat: { ...MUSTERED.combat, ammoStock: { emp: 0 } } };
    expect(ammoButtonModels(empty, cfg).find((b) => b.kind === 'emp')).toMatchObject({ stock: 0, enabled: false });
    const picked: WorldState = { ...MUSTERED, combat: { ...MUSTERED.combat, ammoKind: 'emp' } };
    expect(ammoButtonModels(picked, cfg).filter((b) => b.selected).map((b) => b.kind)).toEqual(['emp']);
  });
});

describe('C. spell cards — ready / 🔋 short / cooling down / locked', () => {
  it('three cards in the director order; EM pulse = weak pulse, barrier pulse = strong pulse (temporary), reinforce locked', () => {
    expect([...SPELL_CARD_IDS]).toEqual(['emPulse', 'barrierPulse', 'emergencyReinforce']);
    expect(SPELL_CARD_PULSES).toEqual({ emPulse: 'weakPulse', barrierPulse: 'strongPulse', emergencyReinforce: null });
    expect(spellCardForPulse('weakPulse')).toBe('emPulse');
    expect(spellCardForPulse('strongPulse')).toBe('barrierPulse');
    const cards = spellCardModels(MUSTERED, cfg);
    expect(cards.map((c) => c.provisional)).toEqual([false, true, false]);
    expect(cards[2]).toEqual({
      id: 'emergencyReinforce',
      pulse: null,
      state: 'locked',
      cost: null,
      cooldownLeft: 0,
      cooldownSeconds: 0,
      provisional: false,
    });
  });

  it('cost badges read config; with enough available energy (20% reserve kept) both pulses are ready', () => {
    const support = supportPopupModel(MUSTERED, cfg);
    for (const card of spellCardModels(MUSTERED, cfg)) {
      if (card.pulse === null) continue;
      const cost = cfg.combat.support.pulses[card.pulse].cost;
      expect(card.cost).toBe(cost);
      expect(card.state).toBe(support.available >= cost ? 'ready' : 'insufficientEnergy');
    }
    expect(support.available).toBeGreaterThanOrEqual(cfg.combat.support.pulses.strongPulse.cost);
  });

  it('empty batteries: both pulses 🔋 short; the locked card stays locked', () => {
    const cards = spellCardModels(withBatteries(MUSTERED, 0), cfg);
    expect(cards.map((c) => c.state)).toEqual(['insufficientEnergy', 'insufficientEnergy', 'locked']);
  });

  it('a pulse on cooldown: cooling down (before the energy check), shrinking overlay share and whole seconds', () => {
    const pulse = 'weakPulse';
    const spec = cfg.combat.support.pulses[pulse];
    const ticks = Math.floor(spec.cooldownTicks / 2) + 1;
    const cooling: WorldState = {
      ...withBatteries(MUSTERED, 0),
      combat: { ...MUSTERED.combat, supportReadyAtTick: { ...MUSTERED.combat.supportReadyAtTick, [pulse]: MUSTERED.tick + ticks } },
    };
    const card = spellCardModels(cooling, cfg).find((c) => c.id === 'emPulse');
    expect(card).toMatchObject({ state: 'coolingDown', cooldownSeconds: Math.ceil(ticks / tps) });
    expect(card?.cooldownLeft).toBeCloseTo(ticks / spec.cooldownTicks, 9);
    expect(spellCardModels(cooling, cfg).find((c) => c.id === 'barrierPulse')?.state).toBe('insufficientEnergy');
  });
});

describe('B. top band — enemies / morale bar / timer / battery', () => {
  it('peace muster: no enemy block, no morale, no timer; the battery numbers are the [기지 지원] ones', () => {
    const top = combatTopModel(PEACE, cfg, null);
    const support = supportPopupModel(PEACE, cfg);
    expect(top).toEqual({
      enemies: null,
      morale: null,
      timer: null,
      battery: { stored: support.stored, capacity: support.capacity, reserve: support.reserve, available: support.available },
    });
    expect(enemyMoraleModel(PEACE, cfg)).toBeNull();
  });

  it('battery reserve line = capacity × supportReserveRatio; available excludes it', () => {
    const top = combatTopModel(MUSTERED, cfg, null);
    // Every battery of the preset is the one 'battery' kind: the line sits at its supportReserveRatio (the 20% line).
    expect(top.battery.reserve).toBeCloseTo(top.battery.capacity * (cfg.power.batteries.battery?.supportReserveRatio ?? Number.NaN), 9);
    expect(top.battery.available).toBeLessThanOrEqual(Math.max(0, top.battery.stored - top.battery.reserve) + 1e-9);
  });

  it('warning: planned wave as left / total, commander from the planned kinds, arrival countdown, full morale', () => {
    const planned = MUSTERED.storyteller.plannedRaid;
    if (planned === null) throw new Error('no planned raid');
    const top = combatTopModel(MUSTERED, cfg, null);
    expect(top.enemies).toEqual({
      left: planned.enemyKinds.length,
      total: planned.enemyKinds.length,
      commanderAlive: planned.enemyKinds.some((k) => cfg.combat.enemies[k].commander),
    });
    expect(top.timer).toEqual({ mode: 'arrival', seconds: Math.ceil((planned.arrivalTick - MUSTERED.tick) / tps) });
    expect(top.morale).toEqual({ remaining: 1, retreatLine: 1 - cfg.combat.morale.retreatMoraleLoss });
  });

  it('the retreat line sits where 60% of the morale is lost (40% left — CMB-32)', () => {
    expect(enemyMoraleModel(MUSTERED, cfg)?.retreatLine).toBeCloseTo(1 - cfg.combat.morale.retreatMoraleLoss, 9);
    expect(1 - cfg.combat.morale.retreatMoraleLoss).toBeCloseTo(0.4, 9);
  });

  it('combat: raiders left / the raid total, morale = 1 − wave morale loss (sim terms), shrinking as raiders fall', () => {
    const raid = COMBAT.combat.raid;
    if (raid === null) throw new Error('no raid');
    const top = combatTopModel(COMBAT, cfg, null);
    expect(top.enemies?.left).toBe(COMBAT.combat.enemies.length);
    expect(top.enemies?.total).toBe(raidTotalEnemies(COMBAT, raid.raidId));
    const power = COMBAT.combat.enemies.reduce((sum, e) => {
      const roster = cfg.combat.enemies[e.kind];
      return sum + getRemainingEhp(e.health, true, roster.baseEhp, scaleHealthConfig(cfg.health, roster.healthScale));
    }, 0);
    const loss = evaluateWaveMorale(raid.morale, power, cfg.combat).moraleLoss;
    expect(top.morale?.remaining).toBeCloseTo(Math.min(1, Math.max(0, 1 - loss)), 9);
    // Half the raiders gone: less morale left, and fewer raiders left out of the same total.
    const half: WorldState = {
      ...COMBAT,
      combat: { ...COMBAT.combat, enemies: COMBAT.combat.enemies.slice(0, Math.ceil(COMBAT.combat.enemies.length / 2)) },
    };
    const halfTop = combatTopModel(half, cfg, null);
    expect(halfTop.morale?.remaining ?? 1).toBeLessThan(top.morale?.remaining ?? 0);
    expect(halfTop.enemies?.total).toBe(top.enemies?.total);
  });

  it('combat timer: "교전" = whole 1× seconds since the first shot, 0 before it', () => {
    expect(combatTopModel(COMBAT, cfg, null).timer).toEqual({ mode: 'engaged', seconds: 0 });
    const shotAt = COMBAT.tick - (102 * tps + tps - 1);
    expect(combatTopModel(COMBAT, cfg, shotAt).timer).toEqual({ mode: 'engaged', seconds: 102 });
  });

  it('first shot tick: set by the first shotResolved of the running raid, reset by raidStarted / raidEnded', () => {
    const shot = ev({ kind: 'shotResolved', tick: COMBAT.tick } as never);
    expect(firstShotTickStep(null, [shot], COMBAT)).toBe(COMBAT.tick);
    expect(firstShotTickStep(5, [shot], COMBAT)).toBe(5);
    expect(firstShotTickStep(5, [ev({ kind: 'raidStarted', payload: { raidId: 9, enemyKinds: [] } } as never)], COMBAT)).toBeNull();
    expect(firstShotTickStep(5, [], MUSTERED)).toBeNull();
  });

  it('assault countdown (display only until the siege PR S): whole 1× seconds left, never negative', () => {
    expect(assaultTimer(MUSTERED, MUSTERED.tick + 75 * tps, cfg)).toEqual({ mode: 'assault', seconds: 75 });
    expect(assaultTimer(MUSTERED, MUSTERED.tick - 10, cfg)).toEqual({ mode: 'assault', seconds: 0 });
  });

  it('timer text: m:ss with the director wording "교전 m:ss" / "돌격까지 m:ss"', () => {
    expect(formatCombatClock(0)).toBe('0:00');
    expect(formatCombatClock(9.9)).toBe('0:09');
    expect(formatCombatClock(61)).toBe('1:01');
    expect(formatCombatClock(600)).toBe('10:00');
    expect(formatCombatClock(-3)).toBe('0:00');
    const t = KO.combatScreen.texts;
    const templates = { arrival: t.timerArrival, assault: t.timerAssault, engaged: t.timerEngaged };
    expect(combatTimerLabel({ mode: 'engaged', seconds: 102 }, templates)).toBe('교전 1:42');
    expect(combatTimerLabel({ mode: 'assault', seconds: 75 }, templates)).toBe('돌격까지 1:15');
    expect(combatTimerLabel({ mode: 'arrival', seconds: 36 }, templates)).toBe('도착까지 0:36');
  });
});

describe('D. [3× 자동 소탕]', () => {
  it('shows once CMB-34 confirmed the victory while raiders remain', () => {
    const raid = COMBAT.combat.raid;
    if (raid === null) throw new Error('no raid');
    expect(mopUpShown(COMBAT)).toBe(raid.mopUpTriggered && COMBAT.combat.enemies.length > 0);
    const won: WorldState = { ...COMBAT, combat: { ...COMBAT.combat, raid: { ...raid, mopUpTriggered: true } } };
    expect(mopUpShown(won)).toBe(true);
    expect(mopUpShown({ ...won, combat: { ...won.combat, enemies: [] } })).toBe(false);
    expect(mopUpShown(PEACE)).toBe(false);
  });

  it('switches to the mop-up speed (a speed option) and resumes a paused game with existing commands', () => {
    const speed = view.combatHud.mopUpSpeed;
    expect(cfg.world.speedOptions).toContain(speed);
    const slow: WorldState = { ...COMBAT, speed: 1, paused: true };
    expect(mopUpCommands(slow, speed)).toEqual([{ type: 'setSpeed', speed }, { type: 'togglePause' }]);
    expect(mopUpCommands({ ...COMBAT, speed, paused: false }, speed)).toEqual([]);
  });
});
