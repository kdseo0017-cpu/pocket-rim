import { describe, expect, it } from 'vitest';
import { SIM_CONFIG } from '../data/worldConfig';
import { RAID_PRESET_CONFIG } from '../data/raidPresetConfig';
import { AMMO_KIND_IDS, BASE_SUPPORT_KINDS } from '../sim/combat/types';
import { writePowerSlots } from '../sim/power';
import { createRaidPresetWorld, createWorld, stepWorld } from '../sim/world';
import type { SimEvent, WorldState } from '../sim/world/types';
import {
  alliesWiped,
  canyonMouthCentre,
  combatControlsModel,
  combatFocus,
  combatPhase,
  defenseFocus,
  draftCommand,
  draftToggleModel,
  enemyCentroid,
  formationSlotMarks,
  heroCommand,
  nextAmmoKind,
  raidBannerModel,
  raidSpeedCommands,
  raidWarnedAtTick,
  reduceRaidTally,
  supportCommand,
  supportPopupModel,
} from './combatHud';

const cfg = SIM_CONFIG;
const tps = cfg.world.ticksPerRealSecond1x;

/** Fixtures (built once): a plain start world, the raid preset one step in (warning), and the first combat tick. */
const PEACE = createWorld(1, cfg);
const PRESET = createRaidPresetWorld(cfg, RAID_PRESET_CONFIG);
const WARNING = stepWorld(PRESET, [], cfg).world;
const COMBAT: WorldState = (() => {
  let world = WARNING;
  for (let i = 0; i < 4000 && world.combat.enemies.length === 0; i++) world = stepWorld(world, [], cfg).world;
  return world;
})();

const ev = (event: Omit<SimEvent, 'id' | 'tick' | 'causeKey'> & { causeKey?: string }): SimEvent =>
  ({ id: 0, tick: 0, causeKey: 'combat', ...event }) as SimEvent;

function withBatteries(world: WorldState, stored: number): WorldState {
  const buildingsById = { ...world.map.buildingsById };
  for (const b of Object.values(buildingsById)) if (b.kind === 'battery') buildingsById[b.id] = writePowerSlots(b, { stored });
  return { ...world, map: { ...world.map, buildingsById } };
}

describe('PR-W3-3A UX-14 combat phase', () => {
  it('a plain start world is at peace: no banner, no hero, no support, no slot marks', () => {
    expect(PEACE.storyteller.plannedRaid).toBeNull();
    expect(combatPhase(PEACE)).toBe('peace');
    expect(raidBannerModel(PEACE, cfg)).toBeNull();
    expect(combatControlsModel(PEACE, cfg)).toEqual({ hero: null, heroUrgent: false, support: false, supportReady: false });
    expect(formationSlotMarks(PEACE)).toEqual([]);
  });

  it('the raid preset is in warning once its radar warning is logged (STY-21), and in combat once raiders are on the map', () => {
    expect(WARNING.eventLog.some((e) => e.kind === 'raidWarning')).toBe(true);
    expect(combatPhase(WARNING)).toBe('warning');
    expect(COMBAT.combat.enemies.length).toBeGreaterThan(0);
    expect(combatPhase(COMBAT)).toBe('combat');
  });

  it('a planned raid counts as warned from the detector tick even without a logged warning (detector always issued)', () => {
    const planned = PRESET.storyteller.plannedRaid;
    expect(planned).not.toBeNull();
    if (planned === null) return;
    expect(combatPhase({ ...PRESET, tick: planned.detectorWarningTick - 1 })).toBe('peace');
    expect(combatPhase({ ...PRESET, tick: planned.detectorWarningTick })).toBe('warning');
  });
});

describe('PR-W3-3A UX-04 raid banner', () => {
  it('warning: seconds to arrival (ceil, 1× real seconds), the planned wave size, no commander mark, at the canyon mouth', () => {
    const planned = WARNING.storyteller.plannedRaid;
    expect(planned).not.toBeNull();
    if (planned === null) return;
    const banner = raidBannerModel(WARNING, cfg);
    expect(banner).toEqual({
      phase: 'warning',
      raidId: planned.raidId,
      secondsLeft: Math.ceil((planned.arrivalTick - WARNING.tick) / tps),
      warningLeft: (planned.arrivalTick - WARNING.tick) / (planned.arrivalTick - planned.radarWarningTick),
      enemies: planned.enemyKinds.length,
      commanderAlive: null,
      at: canyonMouthCentre(WARNING),
    });
    expect(banner?.enemies).toBe(RAID_PRESET_CONFIG.enemyKinds.length);
  });

  it('warning ring: the lead runs from the first issued warning (radar here) to the arrival; without a logged warning the detector tick starts it', () => {
    const planned = WARNING.storyteller.plannedRaid;
    expect(planned).not.toBeNull();
    if (planned === null) return;
    const radar = WARNING.eventLog.find((e) => e.kind === 'raidWarning');
    expect(radar?.tick).toBe(planned.radarWarningTick);
    expect(raidBannerModel({ ...WARNING, tick: planned.radarWarningTick }, cfg)?.warningLeft).toBe(1);
    expect(raidBannerModel({ ...WARNING, tick: planned.arrivalTick - 1 }, cfg)?.warningLeft).toBeCloseTo(
      1 / (planned.arrivalTick - planned.radarWarningTick),
    );
    const unlogged: WorldState = { ...PRESET, tick: planned.detectorWarningTick };
    expect(raidWarnedAtTick(unlogged, planned.raidId, planned.detectorWarningTick)).toBe(planned.detectorWarningTick);
    expect(raidBannerModel(unlogged, cfg)?.warningLeft).toBe(1);
  });

  it('combat: raiders left, commander alive while one is on the map, centred on the raiders', () => {
    const banner = raidBannerModel(COMBAT, cfg);
    expect(banner?.phase).toBe('combat');
    expect(banner?.secondsLeft).toBeNull();
    expect(banner?.warningLeft).toBeNull();
    expect(banner?.enemies).toBe(COMBAT.combat.enemies.length);
    expect(banner?.at).toEqual(enemyCentroid(COMBAT));
    const commanderOnMap = COMBAT.combat.enemies.some((e) => cfg.combat.enemies[e.kind].commander);
    expect(banner?.commanderAlive).toBe(commanderOnMap ? true : null);
  });

  it('combat: the commander mark turns false once the commander is killed and off the map, null when there never was one', () => {
    const raid = COMBAT.combat.raid;
    expect(raid).not.toBeNull();
    if (raid === null) return;
    const noCommander = COMBAT.combat.enemies.filter((e) => !cfg.combat.enemies[e.kind].commander);
    const killed: WorldState = {
      ...COMBAT,
      combat: {
        ...COMBAT.combat,
        enemies: noCommander,
        raid: { ...raid, morale: { ...raid.morale, commanderKillIds: ['enemy-x'] } },
      },
    };
    expect(raidBannerModel(killed, cfg)?.commanderAlive).toBe(false);
    const never: WorldState = { ...killed, combat: { ...killed.combat, raid: { ...raid, morale: { ...raid.morale, commanderKillIds: [] } } } };
    expect(raidBannerModel(never, cfg)?.commanderAlive).toBeNull();
  });
});

describe('PR-W3-3A camera focus points', () => {
  it('defence focus = the centroid of the formation preset slots; without slots the canyon mouth', () => {
    const slots = WARNING.battleFormation.preset;
    expect(slots.length).toBe(RAID_PRESET_CONFIG.defense.formationSlots.length);
    const x = slots.reduce((s, slot) => s + slot.tile.x + 0.5, 0) / slots.length;
    const y = slots.reduce((s, slot) => s + slot.tile.y + 0.5, 0) / slots.length;
    expect(defenseFocus(WARNING)).toEqual({ x, y });
    const empty: WorldState = { ...WARNING, battleFormation: { ...WARNING.battleFormation, preset: [] } };
    expect(defenseFocus(empty)).toEqual(canyonMouthCentre(WARNING));
  });

  it('combat focus = raider centroid in combat, else the canyon mouth', () => {
    expect(combatFocus(WARNING)).toEqual(canyonMouthCentre(WARNING));
    expect(combatFocus(COMBAT)).toEqual(enemyCentroid(COMBAT));
  });
});

describe('PR-W3-3A UX-08 hero one-touch and UX-12 support entry', () => {
  it('warning with an inactive formation: urgent [전투준비] + [기지 지원]', () => {
    const controls = combatControlsModel(WARNING, cfg);
    expect(controls.hero).toBe('muster');
    expect(controls.heroUrgent).toBe(true);
    expect(controls.support).toBe(true);
    expect(controls.supportReady).toBe(supportPopupModel(WARNING, cfg).pulses.some((p) => p.available));
  });

  it('an active formation shows [소집해제] (never urgent); at peace a set preset still shows a calm [전투준비]', () => {
    const active: WorldState = { ...WARNING, battleFormation: { ...WARNING.battleFormation, active: true } };
    expect(combatControlsModel(active, cfg)).toMatchObject({ hero: 'dismiss', heroUrgent: false });
    const calm: WorldState = { ...PRESET, tick: 0, storyteller: { ...PRESET.storyteller, plannedRaid: null } };
    expect(combatPhase(calm)).toBe('peace');
    expect(combatControlsModel(calm, cfg)).toEqual({ hero: 'muster', heroUrgent: false, support: false, supportReady: false });
  });

  it('hero commands: muster with gear swap and evacuation (ORD-36 / ORD-49), or dismiss (ORD-34)', () => {
    expect(heroCommand('muster')).toEqual({ type: 'musterBattleFormation', skipGearSwap: false, evacuateNonCombatants: true });
    expect(heroCommand('dismiss')).toEqual({ type: 'dismissBattleFormation' });
  });

  it('the hero command is accepted by the sim and flips the formation active, then dismiss flips it back', () => {
    const mustered = stepWorld(WARNING, [heroCommand('muster')], cfg);
    expect(mustered.events.some((e) => e.kind === 'commandRejected')).toBe(false);
    expect(mustered.world.battleFormation.active).toBe(true);
    expect(combatControlsModel(mustered.world, cfg).hero).toBe('dismiss');
    const dismissed = stepWorld(mustered.world, [heroCommand('dismiss')], cfg).world;
    expect(dismissed.battleFormation.active).toBe(false);
  });
});

describe('PR-W3-3A [기지 지원] popup model', () => {
  it('battery bar over the working batteries: stored, capacity and the reserve line (capacity × supportReserveRatio)', () => {
    const model = supportPopupModel(WARNING, cfg);
    const batteries = Object.values(WARNING.map.buildingsById).filter((b) => b.kind === 'battery');
    const spec = cfg.power.batteries.battery;
    expect(spec).toBeDefined();
    if (spec === undefined) return;
    expect(batteries.length).toBeGreaterThan(0);
    expect(model.capacity).toBe(batteries.length * spec.capacity);
    expect(model.reserve).toBeCloseTo(batteries.length * spec.capacity * spec.supportReserveRatio);
    expect(model.stored).toBeGreaterThan(0);
    expect(model.stored).toBeLessThanOrEqual(model.capacity);
    expect(model.available).toBeLessThanOrEqual(model.stored - model.reserve + 1e-9);
  });

  it('one option per pulse kind with its config cost and radius; ammo toggle over every ammo kind', () => {
    const model = supportPopupModel(WARNING, cfg);
    expect(model.pulses.map((p) => p.kind)).toEqual([...BASE_SUPPORT_KINDS]);
    for (const p of model.pulses) {
      expect(p.cost).toBe(cfg.combat.support.pulses[p.kind].cost);
      expect(p.radius).toBe(cfg.combat.support.pulses[p.kind].radius);
      expect(p.available).toBe(p.reason === null);
      expect(p.available).toBe(p.cost <= model.available);
    }
    expect(model.ammo).toBe(WARNING.combat.ammoKind);
    expect(model.ammoOptions).toEqual(AMMO_KIND_IDS);
  });

  it('empty batteries block every pulse with insufficientEnergy', () => {
    const model = supportPopupModel(withBatteries(WARNING, 0), cfg);
    expect(model.available).toBe(0);
    for (const p of model.pulses) expect(p).toMatchObject({ available: false, reason: 'insufficientEnergy', cooldownSeconds: 0 });
  });

  it('a pulse on cooldown reports coolingDown (before the energy check) with the seconds left, rounded up', () => {
    const kind = BASE_SUPPORT_KINDS[0];
    if (kind === undefined) return;
    const ticks = 2 * tps + 1;
    const cooling: WorldState = {
      ...withBatteries(WARNING, 0),
      combat: { ...WARNING.combat, supportReadyAtTick: { ...WARNING.combat.supportReadyAtTick, [kind]: WARNING.tick + ticks } },
    };
    const option = supportPopupModel(cooling, cfg).pulses.find((p) => p.kind === kind);
    expect(option).toMatchObject({ available: false, reason: 'coolingDown', cooldownSeconds: Math.ceil(ticks / tps) });
  });

  it('the toggle cycles through the ammo kinds and wraps', () => {
    AMMO_KIND_IDS.forEach((kind, i) => {
      expect(nextAmmoKind(kind)).toBe(AMMO_KIND_IDS[(i + 1) % AMMO_KIND_IDS.length]);
    });
  });

  it('one tap fires activateBaseSupport at the tapped tile (WLD-135); the sim spends the cost', () => {
    const kind = BASE_SUPPORT_KINDS[0];
    if (kind === undefined) return;
    const at = { x: 3, y: 4 };
    expect(supportCommand(kind, at)).toEqual({ type: 'activateBaseSupport', kind, center: { x: 3, y: 4 } });
    const mouth = canyonMouthCentre(COMBAT);
    if (mouth === null) return;
    const step = stepWorld(COMBAT, [supportCommand(kind, { x: Math.floor(mouth.x), y: Math.floor(mouth.y) })], cfg);
    const used = step.events.find((e) => e.kind === 'baseSupportUsed');
    expect(used?.kind === 'baseSupportUsed' ? used.payload.spent : null).toBe(cfg.combat.support.pulses[kind].cost);
  });
});

describe('PR-W3-3A formation slot marks and the colonist draft toggle (ORD-38)', () => {
  it('warning: one mark per preset slot; occupied once a living colonist stands on it', () => {
    const marks = formationSlotMarks(WARNING);
    expect(marks.map((m) => ({ x: m.x, y: m.y }))).toEqual(WARNING.battleFormation.preset.map((s) => ({ x: s.tile.x, y: s.tile.y })));
    expect(marks.every((m) => !m.occupied)).toBe(true);
    const slot = WARNING.battleFormation.preset[0];
    const id = WARNING.colonistIds[0];
    if (slot === undefined || id === undefined) return;
    const standing: WorldState = { ...WARNING, positionById: { ...WARNING.positionById, [id]: { x: slot.tile.x + 0.5, y: slot.tile.y + 0.5 } } };
    expect(formationSlotMarks(standing)[0]?.occupied).toBe(true);
    const dead: WorldState = { ...standing, lifeById: { ...standing.lifeById, [id]: 'dead' } };
    expect(formationSlotMarks(dead)[0]?.occupied).toBe(false);
  });

  it('the toggle reads drafted state, is enabled only for an active colonist, and builds setColonistDrafted', () => {
    const id = WARNING.colonistIds[0];
    if (id === undefined) return;
    expect(draftToggleModel(WARNING, id)).toEqual({ drafted: false, enabled: true });
    expect(draftCommand(WARNING, id)).toEqual({ type: 'setColonistDrafted', colonistId: id, drafted: true });
    const drafted: WorldState = { ...WARNING, battleFormation: { ...WARNING.battleFormation, drafted: [id] } };
    expect(draftToggleModel(drafted, id).drafted).toBe(true);
    expect(draftCommand(drafted, id)).toEqual({ type: 'setColonistDrafted', colonistId: id, drafted: false });
    const down: WorldState = { ...WARNING, lifeById: { ...WARNING.lifeById, [id]: 'incapacitated' } };
    expect(draftToggleModel(down, id).enabled).toBe(false);
    const after = stepWorld(WARNING, [draftCommand(WARNING, id)], cfg).world;
    expect(after.battleFormation.drafted).toContain(id);
  });
});

describe('PR-W3-3A raid result tally (UX-14 one-line result banner)', () => {
  const ids = WARNING.colonistIds;
  const a = ids[0] ?? 'a';
  const b = ids[1] ?? 'b';
  const shot = (targetId: string, hit: boolean) =>
    ev({
      kind: 'shotResolved',
      payload: { shooterId: 'enemy-1', targetId, weapon: 'carbine', p: 0.5, hit, part: null, damage: hit ? 3 : 0, prdStreak: null },
    } as Omit<SimEvent, 'id' | 'tick' | 'causeKey'>);

  it('counts kills of this raid, distinct colonists hit, and pulse energy, and closes on raidEnded with its outcome', () => {
    const events: SimEvent[] = [
      ev({ kind: 'raidStarted', payload: { raidId: 7, enemyKinds: [] } } as never),
      ev({ kind: 'enemyKilled', payload: { raidId: 7, enemyId: 'e1', kind: 'raiderShooter', x: 1, y: 1 } } as never),
      ev({ kind: 'enemyKilled', payload: { raidId: 6, enemyId: 'e0', kind: 'raiderShooter', x: 1, y: 1 } } as never),
      shot(a, true),
      shot(a, true),
      shot(b, false),
      shot('enemy-2', true),
      ev({
        kind: 'baseSupportUsed',
        payload: { supportKind: 'weakPulse', spent: 25, remainingAvailable: 0, centerTile: 0, affectedIds: [] },
      } as never),
    ];
    const open = reduceRaidTally(null, events, WARNING);
    expect(open).toEqual({ tally: { raidId: 7, killed: 1, injuredIds: [a], energySpent: 25 }, result: null });
    const closed = reduceRaidTally(
      open.tally,
      [
        ev({ kind: 'enemyKilled', payload: { raidId: 7, enemyId: 'e2', kind: 'raiderShooter', x: 1, y: 1 } } as never),
        ev({ kind: 'raidEnded', payload: { raidId: 7, outcome: 'repelled' } } as never),
      ],
      WARNING,
    );
    expect(closed).toEqual({ tally: null, result: { raidId: 7, kind: 'repelled', killed: 2, injured: 1, energySpent: 25 } });
  });

  it('a raidEnded of another raid leaves the tally open; events without a tally change nothing', () => {
    const tally = { raidId: 7, killed: 0, injuredIds: [], energySpent: 0 };
    expect(reduceRaidTally(tally, [ev({ kind: 'raidEnded', payload: { raidId: 3, outcome: 'retreated' } } as never)], WARNING)).toEqual({
      tally,
      result: null,
    });
    expect(reduceRaidTally(null, [shot(a, true), ev({ kind: 'raidEnded', payload: { raidId: 7, outcome: 'moppedUp' } } as never)], WARNING)).toEqual({
      tally: null,
      result: null,
    });
  });

  it('every colonist down while a tally is open closes it as wiped; no wipe without an open tally', () => {
    const lifeById = Object.fromEntries(ids.map((id, i) => [id, i % 2 === 0 ? 'incapacitated' : 'dead'])) as WorldState['lifeById'];
    const wiped: WorldState = { ...WARNING, lifeById };
    expect(alliesWiped(wiped)).toBe(true);
    expect(alliesWiped(WARNING)).toBe(false);
    const tally = { raidId: 7, killed: 3, injuredIds: [a, b], energySpent: 70 };
    expect(reduceRaidTally(tally, [], wiped)).toEqual({
      tally: null,
      result: { raidId: 7, kind: 'wiped', killed: 3, injured: 2, energySpent: 70 },
    });
    expect(reduceRaidTally(null, [], wiped)).toEqual({ tally: null, result: null });
  });
});

describe('PR-W3-3A UX-06 raid speed drop', () => {
  const warning = ev({ kind: 'raidWarning', payload: { raidId: 1, source: 'radar', arrivalTick: 10, enemyCount: 2 } } as never);
  const started = ev({ kind: 'raidStarted', payload: { raidId: 1, enemyKinds: [] } } as never);
  const options = cfg.world.speedOptions;
  const first = options[0] ?? 1;
  const fast = options[options.length - 1] ?? first;

  it('a raid warning or start at a higher gear drops to the first speed option', () => {
    expect(fast).not.toBe(first);
    const world: WorldState = { ...WARNING, speed: fast };
    expect(raidSpeedCommands([warning], world, options)).toEqual([{ type: 'setSpeed', speed: first }]);
    expect(raidSpeedCommands([started], world, options)).toEqual([{ type: 'setSpeed', speed: first }]);
  });

  it('nothing at the first gear already, or without a raid event', () => {
    expect(raidSpeedCommands([warning], { ...WARNING, speed: first }, options)).toEqual([]);
    expect(raidSpeedCommands([], { ...WARNING, speed: fast }, options)).toEqual([]);
  });
});
