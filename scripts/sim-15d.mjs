#!/usr/bin/env node
/**
 * ARCH-14 W2 15-day survival bench CLI (docs/spec/world.md WLD-122): `npm run sim:15d`.
 *
 * Loads the headless bench (src/sim/__bench__/sim15d) through Vite's SSR module loader (TypeScript without a build),
 * runs BENCH_CONFIG.seeds x BENCH_CONFIG.days with the base W2 policy (WLD-121), prints the ASCII report
 * (formatSim15dReport) and exits with code 1 when the verdict is FAIL (any death or a save over the budget).
 * The wall clock (performance.now) is injected here — src/sim never reads a clock (ARCH-01).
 *
 * Developer options (tuning only; the milestone verdict is the default full run):
 *   --seeds 1,42   run only these seeds        --days 3   run fewer game days
 */
import { dirname, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function readOption(name) {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

const server = await createServer({
  root: ROOT,
  configFile: false,
  logLevel: 'error',
  appType: 'custom',
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true, include: [] },
});

let exitCode = 1;
try {
  const bench = await server.ssrLoadModule('/src/sim/__bench__/sim15d.ts');
  const powerBench = await server.ssrLoadModule('/src/sim/__bench__/powerBench.ts');
  const { BENCH_CONFIG } = await server.ssrLoadModule('/src/data/benchConfig.ts');
  const { SIM_CONFIG } = await server.ssrLoadModule('/src/data/worldConfig.ts');

  const seedsOption = readOption('seeds');
  const daysOption = readOption('days');
  const seeds = seedsOption === undefined ? BENCH_CONFIG.seeds : seedsOption.split(',').map((s) => Number(s.trim()));
  const days = daysOption === undefined ? BENCH_CONFIG.days : Number(daysOption);
  if (seeds.some((s) => !Number.isInteger(s) || s < 0) || !Number.isInteger(days) || days < 1) {
    throw new Error(`invalid --seeds / --days: ${String(seedsOption)} / ${String(daysOption)}`);
  }

  const runs = [];
  for (const seed of seeds) {
    const policy = bench.createBasePolicy(BENCH_CONFIG.policy);
    const run = bench.timeSim15d({ seed, days, policy }, SIM_CONFIG, () => performance.now());
    runs.push(run);
    const r = run.result;
    process.stderr.write(
      `seed ${seed}: ${r.active}/${r.colonists} active, ${r.incapacitations.length} incapacitations, save ${r.saveBytes} B, ` +
        `${run.timing.msPerTick.toFixed(3)} ms/tick (${(run.timing.totalMs / 1000).toFixed(1)} s)\n`,
    );
  }

  const summary = bench.summarizeSim15d(runs, BENCH_CONFIG);
  process.stdout.write(bench.formatSim15dReport(runs, summary));

  // BNC-03 power sample summary over the collected hourly samples (BENCH_CONFIG.powerWindow).
  const window = BENCH_CONFIG.powerWindow;
  const stat3 = (stat) =>
    stat === null ? '-' : `${stat.min.toFixed(1)}/${stat.mean.toFixed(1)}/${stat.max.toFixed(1)}`;
  const powerLines = [
    `power samples (BNC-03, warmup ${window.warmupDays} days)`,
    'seed        samples  night  outage  rate     dawn(min/mean/max)  evening(min/mean/max)  peakStored  peakCapacity',
  ];
  for (const run of runs) {
    const stats = powerBench.summarizePowerSamples(run.result.powerSamples, window);
    const rate = stats.nightOutageRate === null ? '-' : `${(stats.nightOutageRate * 100).toFixed(1)}%`;
    powerLines.push(
      [
        String(run.result.seed).padEnd(11),
        String(stats.samples).padEnd(8),
        String(stats.nightHours).padEnd(6),
        String(stats.nightOutageHours).padEnd(7),
        rate.padEnd(7),
        stat3(stats.dawn).padEnd(18),
        stat3(stats.evening).padEnd(21),
        stats.peakStored.toFixed(1).padEnd(11),
        stats.peakCapacity.toFixed(1),
      ].join(' '),
    );
  }
  process.stdout.write(`${powerLines.join('\n')}\n`);

  if (seedsOption !== undefined || daysOption !== undefined) {
    process.stdout.write(`(partial run: seeds=${seeds.join(',')} days=${days} — not the milestone verdict)\n`);
  }
  exitCode = summary.passed ? 0 : 1;
} catch (error) {
  process.stderr.write(`sim:15d failed: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`);
  exitCode = 1;
} finally {
  await server.close();
}
process.exit(exitCode);
