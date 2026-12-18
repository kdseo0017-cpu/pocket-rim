#!/usr/bin/env node
/**
 * 개편 R8 WRP-30~36 35-day act-1 batch simulator CLI (docs/spec/act1Wrap.md §4): `npm run sim:act1`.
 *
 * Loads the headless bench (src/sim/__bench__/act1Batch) through Vite's SSR module loader (TypeScript without a build),
 * runs ACT1_BENCH_CONFIG.seeds x days with the WRP-31 policy plus the WRP-32 relay scenario, prints the report and exits
 * with code 1 when the WRP-34 verdict is FAIL (a starvation deadlock, a power cycle block, or no relay completion).
 * The wall clock (performance.now) is injected here — src/sim never reads a clock (ARCH-01).
 *
 * Developer options (tuning only; the PR record is the default full run):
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
  const bench = await server.ssrLoadModule('/src/sim/__bench__/act1Batch.ts');
  const { ACT1_BENCH_CONFIG } = await server.ssrLoadModule('/src/data/act1BenchConfig.ts');
  const { SIM_CONFIG } = await server.ssrLoadModule('/src/data/worldConfig.ts');

  const seedsOption = readOption('seeds');
  const daysOption = readOption('days');
  const options = {};
  if (seedsOption !== undefined) options.seeds = seedsOption.split(',').map((s) => Number(s.trim()));
  if (daysOption !== undefined) options.days = Number(daysOption);
  if ((options.seeds ?? []).some((s) => !Number.isInteger(s) || s < 0) || (options.days !== undefined && !(options.days >= 1))) {
    throw new Error(`invalid --seeds / --days: ${String(seedsOption)} / ${String(daysOption)}`);
  }
  const started = performance.now();
  const report = bench.runAct1BatchReport(options, SIM_CONFIG, ACT1_BENCH_CONFIG, () => performance.now());
  process.stdout.write(report.text);
  process.stdout.write(`(wall ${((performance.now() - started) / 1000).toFixed(1)} s)\n`);
  if (seedsOption !== undefined || daysOption !== undefined) {
    process.stdout.write('(partial run — not the PR record)\n');
  }
  exitCode = report.passed ? 0 : 1;
} catch (error) {
  process.stderr.write(`sim:act1 failed: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`);
  exitCode = 1;
} finally {
  await server.close();
}
process.exit(exitCode);
