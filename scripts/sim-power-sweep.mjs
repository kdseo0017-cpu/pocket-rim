#!/usr/bin/env node
/**
 * PR-W3-0.5 layer-1 power stress sweep CLI (docs/BALANCE_BENCH.md BNC-10~14): `npm run sim:power`.
 *
 * Loads the headless bench (src/sim/__bench__/powerBench) through Vite's SSR module loader (TypeScript without a
 * build), runs every cell of POWER_SWEEP_CONFIG.axes against SIM_CONFIG and prints the ASCII table
 * (formatPowerSweepReport) plus a final `cells=<n> elapsed=<s>s` line. This is a measuring tool: no pass / fail
 * verdict; the exit code is 1 only on an error. The wall clock (performance.now) is read here — src/sim never reads a
 * clock (ARCH-01).
 */
import { dirname, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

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
  const bench = await server.ssrLoadModule('/src/sim/__bench__/powerBench.ts');
  const { POWER_SWEEP_CONFIG } = await server.ssrLoadModule('/src/data/benchConfig.ts');
  const { SIM_CONFIG } = await server.ssrLoadModule('/src/data/worldConfig.ts');

  const cells = bench.listPowerSweepCells(POWER_SWEEP_CONFIG.axes);
  const startedAt = performance.now();
  const results = [];
  for (let i = 0; i < cells.length; i++) {
    const cell = cells[i];
    const result = bench.runPowerSweepCell(cell, POWER_SWEEP_CONFIG, SIM_CONFIG);
    results.push(result);
    process.stderr.write(
      `cell ${i + 1}/${cells.length}: eta=${cell.efficiency} k=${cell.selfDischargePerHour} ` +
        `solar=${cell.solarPeak} batteries=${cell.batteryCount}\n`,
    );
  }
  const elapsedMs = performance.now() - startedAt;

  process.stdout.write(bench.formatPowerSweepReport(results));
  process.stdout.write(`cells=${results.length} elapsed=${(elapsedMs / 1000).toFixed(1)}s\n`);
  exitCode = 0;
} catch (error) {
  process.stderr.write(
    `sim:power failed: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`,
  );
  exitCode = 1;
} finally {
  await server.close();
}
process.exit(exitCode);
