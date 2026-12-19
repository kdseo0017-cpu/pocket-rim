import { getRaidMainAttackTiles } from '../sim/world';
import { describe, expect, it } from 'vitest';
import { combatTopModel } from './combatScreen';
import { SIM_CONFIG } from '../data/worldConfig';
import { RAID_PRESET_CONFIG } from '../data/raidPresetConfig';
import { AMMO_KIND_IDS, BASE_SUPPORT_KINDS } from '../sim/combat/types';
import { writePowerSlots } from '../sim/power';
import type { EnemyKindId } from '../sim/combat/types';
import { RESOURCE_IDS } from '../sim/map/types';
import type { ResourceId } from '../sim/map/types';
import {
  createRaidPresetWorld,
  createWorld,
  estimateMusterTicks,
  getCombatPowerSwitchUi,
  hasCompletedCombatLocker,
  isRaidWarningIssued,
  readAmmoStock,
  stepWorld,
} from '../sim/world';
import type { SimEvent, WorldState } from '../sim/world/types';
import {
  alliesWiped,
  ammoOptionsModel,
  ammoTipDetail,
  combatTipsModel,
  combatControlsModel,
  combatFocus,
  combatPhase,
  defenseFocus,
  draftCommand,
  draftToggleModel,
  enemyCentroid,
  formationSlotMarks,
  heroCommand,
  musterCommand,
  musterSheetModel,
  musterTipDetail,
  nextAmmoKind,
  pulseTipDetail,
  raidBannerModel,
  raidSpeedCommands,
  raidWarnedAtTick,
  raidWarningIssued,
  reduceRaidTally,
  supportCommand,
  supportPopupModel,
} from './combatHud';

const cfg = SIM_CONFIG;

/** Overhaul R0 (MAP-91): the open map has no canyon mouth — the hatch centre is the fallback focus. */
const hatchCentre = (w: WorldState): { x: number; y: number } => ({
  x: (w.map.hatchIndex % w.map.width) + 0.5,
  y: Math.floor(w.map.hatchIndex / w.map.width) + 0.5,
});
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

/** WLD-131 loot of the killed kinds, summed (the config table is the oracle). */
function lootSum(kinds: readonly EnemyKindId[]): Partial<Record<ResourceId, number>> {
  const out: Partial<Record<ResourceId, number>> = {};
  for (const kind of kinds) {
    for (const [r, n] of Object.entries(cfg.combatWorld.loot[kind])) out[r as ResourceId] = (out[r as ResourceId] ?? 0) + (n ?? 0);
  }
  return out;
}

const lootList = (loot: Partial<Record<ResourceId, number>>): { resource: ResourceId; amount: number }[] =>
  RESOURCE_IDS.filter((r) => (loot[r] ?? 0) > 0).map((r) => ({ resource: r, amount: loot[r] ?? 0 }));

function withBatteries(world: WorldState, stored: number): WorldState {
  const buildingsById = { ...world.map.buildingsById };
  for (const b of Object.values(buildingsById)) if (b.kind === 'battery') buildingsById[b.id] = writePowerSlots(b, { stored });
  return { ...world, map: { ...world.map, buildingsById } };
}

const tileCentreOf = (tile: number) => ({ x: (tile % WARNING.map.width) + 0.5, y: Math.floor(tile / WARNING.map.width) + 0.5 });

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

describe('PR-GAIT 보강 1 (ARCH-01): one warning judgement — the HUD uses the sim helper isRaidWarningIssued', () => {
  it('raidWarningIssued (UI) = isRaidWarningIssued (sim) and combatPhase "warning" ⟺ planned raid warned, on every fixture', () => {
    const planned = PRESET.storyteller.plannedRaid;
    expect(planned).not.toBeNull();
    if (planned === null) return;
    const fixtures: readonly WorldState[] = [
      PEACE,
      PRESET,
      WARNING,
      COMBAT,
      { ...PRESET, tick: planned.detectorWarningTick - 1 },
      { ...PRESET, tick: planned.detectorWarningTick },
    ];
    for (const w of fixtures) {
      for (const raidId of [planned.raidId, planned.raidId + 1]) {
        expect(raidWarningIssued(w, raidId)).toBe(isRaidWarningIssued(w, raidId));
      }
      const p = w.storyteller.plannedRaid;
      const inCombat = w.combat.raid !== null || w.combat.enemies.length > 0;
      if (!inCombat) expect(combatPhase(w) === 'warning').toBe(p !== null && isRaidWarningIssued(w, p.raidId));
    }
    expect(isRaidWarningIssued(WARNING, planned.raidId)).toBe(true);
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
      // 개편 R7 WLD-248: the preset radar scans, so the banner jumps to the main attack tile (north side middle).
      at: tileCentreOf(getRaidMainAttackTiles(WARNING, cfg)[0]!),
      intel: 'scan',
      directions: ['north'],
    });
    expect(banner?.enemies).toBe(RAID_PRESET_CONFIG.enemyKinds.length);
  });

  it('개편 R7 STY-74 sign: without an operating radar no wave size and no countdown until the detector; jump = hatch', () => {
    const planned = WARNING.storyteller.plannedRaid!;
    const radarIds = Object.values(WARNING.map.buildingsById).filter((b) => b.kind === 'alarmRadar').map((b) => b.id);
    let noRadar = WARNING;
    for (const id of radarIds) {
      const b = noRadar.map.buildingsById[id]!;
      noRadar = { ...noRadar, map: { ...noRadar.map, buildingsById: { ...noRadar.map.buildingsById, [id]: { ...b, enabled: false } } } };
    }
    const early = { ...noRadar, tick: planned.detectorWarningTick - 1 };
    expect(raidBannerModel(early, cfg)).toMatchObject({ intel: 'sign', secondsLeft: null, enemies: null, at: hatchCentre(early), directions: ['north'] });
    const late = { ...noRadar, tick: planned.detectorWarningTick };
    expect(raidBannerModel(late, cfg)).toMatchObject({ intel: 'sign', enemies: null });
    expect(raidBannerModel(late, cfg)?.secondsLeft).toBe(Math.ceil((planned.arrivalTick - late.tick) / tps));
    expect(musterSheetModel(early, cfg).wave).toEqual({ phase: 'warning', enemies: null, commander: false, secondsLeft: null });
  });

  it('R7 검수 B2 sign: the ring is fixed until the detector (no 24h countdown), and the combat top band hides wave, commander and timer', () => {
    const planned = WARNING.storyteller.plannedRaid!;
    const radarIds = Object.values(WARNING.map.buildingsById).filter((b) => b.kind === 'alarmRadar').map((b) => b.id);
    let noRadar = WARNING;
    for (const id of radarIds) {
      const b = noRadar.map.buildingsById[id]!;
      noRadar = { ...noRadar, map: { ...noRadar.map, buildingsById: { ...noRadar.map.buildingsById, [id]: { ...b, enabled: false } } } };
    }
    const window = planned.arrivalTick - planned.detectorWarningTick;
    for (const tick of [planned.radarWarningTick, planned.detectorWarningTick - window, planned.detectorWarningTick - 1]) {
      expect(raidBannerModel({ ...noRadar, tick }, cfg)?.warningLeft).toBeNull();
    }
    expect(raidBannerModel({ ...noRadar, tick: planned.detectorWarningTick }, cfg)?.warningLeft).toBe(1);
    expect(raidBannerModel({ ...noRadar, tick: planned.arrivalTick - 1 }, cfg)?.warningLeft).toBeCloseTo(1 / window);
    const mustered = { ...noRadar, battleFormation: { ...noRadar.battleFormation, active: true } };
    const early = combatTopModel({ ...mustered, tick: planned.detectorWarningTick - 1 }, cfg, null);
    expect(early.enemies).toBeNull();
    expect(early.timer).toBeNull();
    const late = combatTopModel({ ...mustered, tick: planned.detectorWarningTick }, cfg, null);
    expect(late.enemies).toBeNull();
    expect(late.timer).toEqual({ mode: 'arrival', seconds: Math.ceil(window / tps) });
    // with the radar (scan) the top band shows the wave as before
    const scanned = combatTopModel({ ...WARNING, battleFormation: { ...WARNING.battleFormation, active: true } }, cfg, null);
    expect(scanned.enemies?.total).toBe(planned.enemyKinds.length);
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
    expect(defenseFocus(empty)).toEqual(hatchCentre(WARNING));
  });

  it('combat focus = raider centroid in combat, else the hatch', () => {
    expect(combatFocus(WARNING)).toEqual(hatchCentre(WARNING));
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

  it('hero commands: the single [전투 소집] with evacuation, switch unchecked (개편 R5 WLD-213 / ORD-49), or dismiss (ORD-34)', () => {
    expect(heroCommand('muster')).toEqual({ type: 'musterBattleFormation', combatPowerSwitch: false, evacuateNonCombatants: true });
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
    // PR-W3-3B: one option per kind with the CMB-27 stock (null = unlimited) — the preset carries EMP rounds.
    expect(model.ammoOptions.map((o) => o.kind)).toEqual([...AMMO_KIND_IDS]);
    expect(model.ammoOptions).toEqual(ammoOptionsModel(WARNING, cfg));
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
    const mouth = hatchCentre(COMBAT);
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
    // 개편 R1: a downed colonist on the slot still occupies it (no dead state to skip).
    const downed: WorldState = { ...standing, lifeById: { ...standing.lifeById, [id]: 'incapacitated' } };
    expect(formationSlotMarks(downed)[0]?.occupied).toBe(true);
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
        payload: { supportKind: 'weakPulse', spent: cfg.combat.support.pulses.weakPulse.cost, remainingAvailable: 0, centerTile: 0, affectedIds: [] },
      } as never),
    ];
    const open = reduceRaidTally(null, events, WARNING, cfg);
    expect(open).toEqual({
      tally: { raidId: 7, killed: 1, injuredIds: [a], energySpent: cfg.combat.support.pulses.weakPulse.cost, loot: lootSum(['raiderShooter']) },
      result: null,
    });
    const closed = reduceRaidTally(
      open.tally,
      [
        ev({ kind: 'enemyKilled', payload: { raidId: 7, enemyId: 'e2', kind: 'raiderShooter', x: 1, y: 1 } } as never),
        ev({ kind: 'raidEnded', payload: { raidId: 7, outcome: 'repelled' } } as never),
      ],
      WARNING,
      cfg,
    );
    expect(closed).toEqual({
      tally: null,
      result: {
        raidId: 7,
        kind: 'repelled',
        killed: 2,
        injured: 1,
        energySpent: cfg.combat.support.pulses.weakPulse.cost,
        loot: lootList(lootSum(['raiderShooter', 'raiderShooter'])),
      },
    });
  });

  it('a raidEnded of another raid leaves the tally open; events without a tally change nothing', () => {
    const tally = { raidId: 7, killed: 0, injuredIds: [], energySpent: 0, loot: {} };
    expect(reduceRaidTally(tally, [ev({ kind: 'raidEnded', payload: { raidId: 3, outcome: 'retreated' } } as never)], WARNING, cfg)).toEqual({
      tally,
      result: null,
    });
    expect(reduceRaidTally(null, [shot(a, true), ev({ kind: 'raidEnded', payload: { raidId: 7, outcome: 'moppedUp' } } as never)], WARNING, cfg)).toEqual({
      tally: null,
      result: null,
    });
  });

  it('every colonist down while a tally is open closes it as wiped; no wipe without an open tally', () => {
    const lifeById = Object.fromEntries(ids.map((id, i) => [id, i % 2 === 0 ? 'incapacitated' : 'dead'])) as WorldState['lifeById'];
    const wiped: WorldState = { ...WARNING, lifeById };
    expect(alliesWiped(wiped)).toBe(true);
    expect(alliesWiped(WARNING)).toBe(false);
    const tally = { raidId: 7, killed: 3, injuredIds: [a, b], energySpent: cfg.combat.support.pulses.strongPulse.cost, loot: lootSum(['raiderCommander']) };
    expect(reduceRaidTally(tally, [], wiped, cfg)).toEqual({
      tally: null,
      result: {
        raidId: 7,
        kind: 'wiped',
        killed: 3,
        injured: 2,
        energySpent: cfg.combat.support.pulses.strongPulse.cost,
        loot: lootList(lootSum(['raiderCommander'])),
      },
    });
    expect(reduceRaidTally(null, [], wiped, cfg)).toEqual({ tally: null, result: null });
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

describe('PR-W3-3B UX-08 [전투 준비 시트] / ammo stock / two-layer tooltip numbers', () => {
  it('ammo options: unstocked kinds unlimited and selectable; EMP shows its stock and is blocked at 0', () => {
    const options = ammoOptionsModel(PRESET, cfg);
    for (const o of options) {
      if (cfg.combat.ammo[o.kind].stocked) {
        expect(o.stock).toBe(readAmmoStock(PRESET.combat, o.kind));
        expect(o.enabled).toBe((o.stock ?? 0) >= 1);
      } else {
        expect(o).toEqual({ kind: o.kind, stock: null, enabled: true });
      }
    }
    expect(options.find((o) => o.kind === 'emp')).toEqual({ kind: 'emp', stock: RAID_PRESET_CONFIG.ammoStock.emp, enabled: true });
    const empty: WorldState = { ...PRESET, combat: { ...PRESET.combat, ammoStock: { emp: 0 } } };
    expect(ammoOptionsModel(empty, cfg).find((o) => o.kind === 'emp')).toEqual({ kind: 'emp', stock: 0, enabled: false });
    const legacy: WorldState = { ...PRESET, combat: { ...PRESET.combat, ammoStock: undefined } };
    expect(ammoOptionsModel(legacy, cfg).find((o) => o.kind === 'emp')?.enabled).toBe(false);
  });

  it('sheet: warning wave summary (planned size, commander in the kinds, seconds left) + WLD-213 muster fields', () => {
    const sheet = musterSheetModel(WARNING, cfg);
    const banner = raidBannerModel(WARNING, cfg);
    const planned = WARNING.storyteller.plannedRaid;
    expect(banner).not.toBeNull();
    expect(sheet.wave).toEqual({
      phase: 'warning',
      enemies: banner?.enemies,
      commander: (planned?.enemyKinds ?? []).some((k) => cfg.combat.enemies[k].commander),
      secondsLeft: banner?.secondsLeft,
    });
    const secs = (on: boolean): number | null => {
      const t = estimateMusterTicks(WARNING, cfg, on);
      return t === null ? null : Math.ceil(t / tps);
    };
    // The preset has a T1 locker and no power panel: [전투 소집] enabled, the switch row hidden (ORD-72).
    expect(sheet.canMuster).toBe(true);
    expect(sheet.powerSwitch).toBe(getCombatPowerSwitchUi(WARNING, cfg));
    expect(sheet.powerSwitch).toBe('hidden');
    expect(sheet.seconds).toEqual({ powerOff: secs(false), powerOn: secs(true) });
    expect(Object.keys(sheet)).not.toContain('options');
    expect(sheet.ammo).toBe(WARNING.combat.ammoKind);
    expect(sheet.ammoOptions).toEqual(ammoOptionsModel(WARNING, cfg));
  });

  it('sheet: no wave in peace; combat wave = raiders on the map with the commander still alive', () => {
    expect(musterSheetModel(PEACE, cfg).wave).toBeNull();
    const banner = raidBannerModel(COMBAT, cfg);
    expect(musterSheetModel(COMBAT, cfg).wave).toEqual({
      phase: 'combat',
      enemies: banner?.enemies,
      commander: banner?.commanderAlive === true,
      secondsLeft: null,
    });
  });

  it('WLD-213 sheet without a completed locker: [전투 소집] disabled (canMuster false, WLD-200)', () => {
    expect(hasCompletedCombatLocker(PEACE, cfg)).toBe(false);
    expect(musterSheetModel(PEACE, cfg).canMuster).toBe(false);
    expect(musterSheetModel(PEACE, cfg).seconds).toEqual({ powerOff: null, powerOn: null });
  });

  it('WLD-213 musterCommand carries the two checkboxes; every non-geared deployment swaps (ORD-70, no skip path)', () => {
    expect(musterCommand({ combatPowerSwitch: true, evacuateNonCombatants: false })).toEqual({
      type: 'musterBattleFormation',
      combatPowerSwitch: true,
      evacuateNonCombatants: false,
    });
    expect(musterCommand({ combatPowerSwitch: false, evacuateNonCombatants: true })).toEqual({
      type: 'musterBattleFormation',
      combatPowerSwitch: false,
      evacuateNonCombatants: true,
    });
    const after = stepWorld(WARNING, [musterCommand({ combatPowerSwitch: false, evacuateNonCombatants: true })], cfg).world;
    expect(after.battleFormation.active).toBe(true);
    expect(after.battleFormation.deployment.length).toBeGreaterThan(0);
    expect(after.battleFormation.deployment.every((d) => d.needsGearSwap)).toBe(true);
  });

  it('tooltip numbers come from config: pulse cost / radius / cooldown / disruption, ammo multipliers / disruption / stock', () => {
    const d = cfg.combat.support.disruption;
    for (const kind of BASE_SUPPORT_KINDS) {
      const spec = cfg.combat.support.pulses[kind];
      expect(pulseTipDetail(kind, cfg)).toEqual({
        kind: 'pulse',
        cost: spec.cost,
        radius: spec.radius,
        cooldownSeconds: spec.cooldownTicks / tps,
        disruptSeconds: d.durationTicks / tps,
        accuracyPenaltyPct: Math.round(d.accuracyPenalty * 100),
      });
    }
    for (const kind of AMMO_KIND_IDS) {
      const spec = cfg.combat.ammo[kind];
      expect(ammoTipDetail(kind, PRESET, cfg)).toEqual({
        kind: 'ammo',
        damageMultiplier: spec.damageMultiplier,
        penetrationPct: Math.round(spec.penetrationBonus * 100),
        disruptSeconds: spec.disruptTicks / tps,
        accuracyPenaltyPct: Math.round(d.accuracyPenalty * 100),
        stock: spec.stocked ? readAmmoStock(PRESET.combat, kind) : null,
      });
    }
    const tips = combatTipsModel(PRESET, cfg);
    expect(Object.keys(tips.pulses).sort()).toEqual([...BASE_SUPPORT_KINDS].sort());
    expect(Object.keys(tips.ammo).sort()).toEqual([...AMMO_KIND_IDS].sort());
    const sheet = musterSheetModel(WARNING, cfg);
    expect(musterTipDetail(WARNING, cfg)).toEqual({
      kind: 'muster',
      swapSeconds: cfg.combatWorld.gearSwapTicks / tps,
      seconds: sheet.seconds.powerOff,
    });
  });
});
