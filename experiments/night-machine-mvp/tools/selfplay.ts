// Headless self-play: runs bots over many seeds and prints a "fun card".
import { createState, step } from '../src/sim/index';
import { earlyLeverBot, lateLeverBot, heuristicBot, idleBot, leverOnlyBot, noLeverBot, type Bot } from '../src/bots/bots';
import type { GameState } from '../src/sim/types';

declare const process: { argv: string[]; stdout: { write(s: string): void } };

interface RunResult {
  bot: string; seed: number; result: string; reason: string; time: number; distance: number; zone: number;
  firstAlarm: number | null; raids: number; escaped: number; meanGap: number; maxGap: number; minGap: number;
  combatFrac: number; hpLost: number; downed: number; deaths: number; crewEnd: number; survivors: number;
  research: number; built: number; parts: number; stopSec: number; overdrive: number; leverLate: number; peak: number;
  worstRaid: number; stalls: number;
}

export function runOne(makeBot: () => Bot, seed: number, maxTime = 4000): { r: RunResult; s: GameState } {
  const s = createState(seed);
  const bot = makeBot();
  let combatTicks = 0;
  let stalls = 0;
  let wasStalled = false;
  while (!s.over && s.time < maxTime) {
    const cmds = bot.think(s);
    step(s, cmds);
    if (s.combat) combatTicks++;
    if (s.gen.stalled && !wasStalled) stalls++;
    wasStalled = s.gen.stalled;
  }
  const raids = s.stats.raids;
  const gaps: number[] = [];
  for (let i = 1; i < raids.length; i++) gaps.push(raids[i].t - raids[i - 1].t);
  const r: RunResult = {
    bot: bot.name, seed, result: s.over ?? 'timeout', reason: s.overReason,
    time: s.time, distance: s.distance, zone: s.zone,
    firstAlarm: s.stats.firstAlarmT, raids: raids.length, escaped: raids.filter((x) => x.outcome === 'escaped').length,
    meanGap: gaps.length ? gaps.reduce((a, b) => a + b, 0) / gaps.length : 0,
    maxGap: gaps.length ? Math.max(...gaps) : 0, minGap: gaps.length ? Math.min(...gaps) : 0,
    combatFrac: combatTicks / Math.max(1, s.tick),
    hpLost: raids.reduce((a, x) => a + x.hpLost, 0), downed: raids.reduce((a, x) => a + x.downed, 0),
    deaths: s.stats.deaths, crewEnd: s.otters.filter((o) => !o.dead).length, survivors: s.stats.survivorsJoined,
    research: s.research.done.length, built: s.stats.built.length, parts: s.stats.partsMade,
    stopSec: s.stats.stopsSeconds, overdrive: s.stats.overdriveSeconds,
    leverLate: raids.filter((x) => x.contactT !== null && !x.leverAtContact).length,
    peak: s.stats.peakEnemies,
    worstRaid: Math.max(0, ...raids.map((x) => x.hpLost)),
    stalls,
  };
  return { r, s };
}

function fmt(n: number, d = 0): string { return n.toFixed(d); }

function main(): void {
  const args = process.argv.slice(2);
  const seeds = Number(args[0] ?? 8);
  const which = (args[1] ?? 'idle,lever,heuristic').split(',');
  const makers: Record<string, () => Bot> = { idle: idleBot, lever: leverOnlyBot, heuristic: () => heuristicBot(), nolever: noLeverBot, early: earlyLeverBot, late: lateLeverBot };
  const out = (l: string) => process.stdout.write(l + '\n');
  for (const name of which) {
    const results: RunResult[] = [];
    for (let i = 1; i <= seeds; i++) results.push(runOne(makers[name], i * 7919).r);
    out(`\n== ${name} (${seeds} seeds) ==`);
    out('seed   result  min   dist zone 1stAlarm raids esc  gap(min/avg/max) combat% hpLost down dead crew surv res built od  stop  late peak');
    for (const r of results) {
      out([
        String(r.seed).padEnd(6), r.result.padEnd(7), fmt(r.time / 60, 1).padStart(5), fmt(r.distance).padStart(5), String(r.zone).padStart(3),
        (r.firstAlarm === null ? '-' : fmt(r.firstAlarm)).padStart(8), String(r.raids).padStart(5), String(r.escaped).padStart(4),
        `${fmt(r.minGap)}/${fmt(r.meanGap)}/${fmt(r.maxGap)}`.padStart(16), fmt(r.combatFrac * 100, 1).padStart(7),
        fmt(r.hpLost).padStart(6), String(r.downed).padStart(4), String(r.deaths).padStart(4), String(r.crewEnd).padStart(4),
        String(r.survivors).padStart(4), String(r.research).padStart(3), String(r.built).padStart(5), fmt(r.overdrive).padStart(4),
        fmt(r.stopSec).padStart(5), String(r.leverLate).padStart(4), String(r.peak).padStart(4),
      ].join(' '));
    }
    const wins = results.filter((r) => r.result === 'win').length;
    out(`win rate ${wins}/${seeds}; mean time ${fmt(results.reduce((a, r) => a + r.time, 0) / seeds / 60, 1)} min; reasons: ${[...new Set(results.filter((r) => r.result !== 'win').map((r) => r.reason))].join(' | ')}`);
  }
}

main();
