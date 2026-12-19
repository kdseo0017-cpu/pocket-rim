#!/usr/bin/env node
/**
 * 개편 R8 WRP-40~43 tick performance bench CLI (docs/spec/act1Wrap.md §5): `npm run bench:tick`.
 *
 * Builds the WRP-40 scene (120x90, 8 colonists, 24 raiders on the siege, ~300 indoor tiles with hvac + room lights),
 * times 2-tick bundles of stepWorld (TICK_BENCH_CONFIG.samples, after the JIT warm-up pass), prints p50 / p95 / p99 and
 * exits with code 1 when the WRP-42 gate fails (p95 >= 5.0 ms or p99 >= 8.0 ms). Machine-dependent: the gate is judged
 * here, never in CI (WRP-42). The wall clock (performance.now) is injected — src/sim never reads a clock (ARCH-01).
 *
 *   --samples 200   fewer samples (tuning only)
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
  const tick = await server.ssrLoadModule('/src/sim/__bench__/tickBench.ts');
  const { TICK_BENCH_CONFIG } = await server.ssrLoadModule('/src/data/act1BenchConfig.ts');
  const { SIM_CONFIG } = await server.ssrLoadModule('/src/data/worldConfig.ts');
  const samplesOption = readOption('samples');
  const samples = samplesOption === undefined ? TICK_BENCH_CONFIG.samples : Number(samplesOption);
  if (!Number.isInteger(samples) || samples < 1) throw new Error(`invalid --samples: ${String(samplesOption)}`);
  const report = tick.runTickBenchReport(SIM_CONFIG, TICK_BENCH_CONFIG, () => performance.now(), samples);
  process.stdout.write(report.text);
  exitCode = report.passed ? 0 : 1;
} catch (error) {
  process.stderr.write(`bench:tick failed: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`);
  exitCode = 1;
} finally {
  await server.close();
}
process.exit(exitCode);
