import type { PowerConfig } from '../sim/power/types';
import { BOUNDARY_SNAP_EPSILON } from './numericConfig';

/**
 * Power balance values (PWR, W2-1). SSOT: `docs/spec/power.md` §6.
 *
 * [F] fixed by the GDD / director decisions:
 * - shelter battery pack ⚡10 for 15 game days (360 h = 135,000 ticks), never recharged (OQ-121)
 * - wood generator ⚡10, overdrive +40% (⚡14) with 2x fuel and heat stress (80% warning, 100% protective
 *   shutdown that needs a repair) — director W2-1 instruction
 * - solar panel ⚡16 daytime peak, ⚡0 at night (base outputs are `buildConfig.buildings[kind].powerDelta`)
 * - battery: energy unit 🔋 = ⚡·game hour, capacity 120, stored energy lost when deconstructed, 20% low warning
 *   (OQ-108); restart cooldown 1 h after load shedding (OQ-108)
 * - battery base-support reserve 20%: a combat `[기지 지원]` discharge never takes a battery below 20% of its capacity
 *   (≤ 96 🔋 per battery — PWR-35, OQ-320 revised 2026-12-07)
 * - load shedding protects coolers / heaters last at equal distance (OQ-120)
 * - the power panel is the load-shedding reference point of its net (OQ-120, loadShed.referenceKinds)
 *
 * [T] tunable initial values (Claude proposal, ARCH-14 simulator tuning in week 2):
 * - wood generator: tank 30 wood, 1 wood per game hour (24 per day), auto-refuel below 50%, overdrive heat +0.1 / h
 *   (warning after 8 h, shutdown after 10 h of continuous overdrive), cooling 0.05 / h
 * - shelter battery warnings at 72 h (3 days) and 24 h (1 day) left
 * - solar daylight 06:00~18:00 (sine curve, peak at 12:00)
 * - repair: 1 part, 150 work
 * - battery physics (director 2026-12-07, PR-W3-0.5 — OQ-108 revised): charge efficiency 0.80 (was 1.0) and
 *   self-discharge ('누전') 1.5% of the stored energy per game hour → natural ceiling E_eq = η × S / k (PWR-16)
 */
export const POWER_CONFIG: PowerConfig = {
  boundarySnapEpsilon: BOUNDARY_SNAP_EPSILON,
  shelterBattery: {
    output: 10,
    durationHours: 360,
    warnHoursLeft: [72, 24],
  },
  fuelGenerators: {
    woodGenerator: {
      fuelItem: 'wood',
      fuelCapacity: 30,
      fuelPerHour: 1,
      refuelBelowRatio: 0.5,
      overdrive: {
        outputMultiplier: 1.4,
        fuelMultiplier: 2,
        heatPerHour: 0.1,
      },
      heatRecoveryPerHour: 0.05,
      heatWarnRatio: 0.8,
    },
  },
  solarPanels: {
    solarPanel: {
      sunriseHour: 6,
      sunsetHour: 18,
    },
  },
  batteries: {
    battery: {
      capacity: 120,
      efficiency: 0.8,
      selfDischargePerHour: 0.015,
      lowWarnRatio: 0.2,
      supportReserveRatio: 0.2,
    },
  },
  loadShed: {
    restartCooldownHours: 1,
    protectedKinds: ['cooler', 'heater'],
    referenceKinds: ['powerPanel'],
  },
  repair: {
    cost: { parts: 1 },
    workTicks: 150,
  },
  autoRefuelDefault: true,
};
