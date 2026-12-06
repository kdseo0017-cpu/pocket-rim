/**
 * ARCH-14 (W2-5, docs/spec/world.md WLD-122): the full 15-day bench is a separate CLI, never part of `npm test`.
 * RED until phase 2 adds scripts/sim-15d.mjs and the package.json script.
 */
import { describe, expect, it } from 'vitest';

const ROOT = import.meta.glob(['/package.json', '/scripts/sim-15d.mjs'], {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

describe('ARCH-14 batch simulator CLI wiring (WLD-122)', () => {
  it('`npm run sim:15d` runs scripts/sim-15d.mjs, which loads src/sim/__bench__/sim15d', () => {
    expect(ROOT['/package.json']).toBeDefined();
    const pkg = JSON.parse(ROOT['/package.json'] ?? '{}') as { scripts?: Record<string, string> };
    expect(pkg.scripts?.test).toBe('vitest run');
    expect(pkg.scripts?.['sim:15d'] ?? '').toContain('scripts/sim-15d.mjs');
    expect(ROOT['/scripts/sim-15d.mjs'] ?? '').toContain('src/sim/__bench__/sim15d');
  });
});
