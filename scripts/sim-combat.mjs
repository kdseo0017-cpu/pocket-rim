#!/usr/bin/env node
/**
 * PR-W3-2A layer-2 combat arena bench CLI (docs/BALANCE_BENCH.md BNC-24): `npm run sim:combat`.
 *
 * Loads the headless bench (src/sim/__bench__/combatBench) through Vite's SSR module loader (TypeScript without a
 * build), runs COMBAT_BENCH_CONFIG.seeds x the ten variants (runCombatBench), prints formatCombatBenchReport and exits
 * with code 1 when any KPI verdict is 'fail' ('taste' / 'unset' / 'invalid' exit 0). The wall clock
 * (performance.now) is injected here — src/sim never reads a clock (ARCH-01).
 *
 * PR-W3-2A stage 2: the bench is implemented (BNC-20~23); the report goes to stdout, the run count / wall time to stderr.
 * Developer option (tuning only; the verdict is the default full run): --seeds 1,42 runs only these seeds.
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
  const bench = await server.ssrLoadModule('/src/sim/__bench__/combatBench.ts');
  const { COMBAT_BENCH_CONFIG } = await server.ssrLoadModule('/src/data/combatBenchConfig.ts');
  const { SIM_CONFIG } = await server.ssrLoadModule('/src/data/worldConfig.ts');

  const seedsOption = readOption('seeds');
  const seeds = seedsOption === undefined ? undefined : seedsOption.split(',').map((s) => Number(s.trim()));
  if (seeds !== undefined && seeds.some((s) => !Number.isInteger(s) || s < 0)) {
    throw new Error(`invalid --seeds: ${String(seedsOption)}`);
  }
  const options = seeds === undefined ? {} : { seeds };
  const result = bench.runCombatBench(options, SIM_CONFIG, COMBAT_BENCH_CONFIG, () => performance.now());
  process.stdout.write(bench.formatCombatBenchReport(result));
  process.stderr.write(`${result.runs.length} arena runs in ${(result.elapsedMs / 1000).toFixed(1)} s\n`);
  exitCode = result.kpis.some((kpi) => kpi.verdict === 'fail') ? 1 : 0;
} catch (error) {
  process.stderr.write(`sim:combat failed: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`);
  exitCode = 1;
} finally {
  await server.close();
}
process.exit(exitCode);
