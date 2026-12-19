/**
 * Static architecture checks (ARCH-01, ARCH-12, ARCH-16, ARCH-17, ARCH-18). Complements tsconfig.sim.json
 * (which makes DOM / timer / IndexedDB references in src/sim and src/data a type error).
 * Scans source text with comments removed; *.test.ts files are not scanned.
 */
import { describe, expect, it } from 'vitest';

const RAW = import.meta.glob(['./**/*.ts', './**/*.tsx', '!./**/*.test.ts'], {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

/** Path relative to src/, e.g. "sim/world/step.ts". */
const FILES: ReadonlyArray<readonly [string, string]> = Object.entries(RAW).map(([path, text]) => [
  path.replace(/^\.\//, ''),
  stripComments(text),
]);

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
}

function filesUnder(...dirs: readonly string[]): ReadonlyArray<readonly [string, string]> {
  return FILES.filter(([path]) => dirs.some((dir) => path.startsWith(`${dir}/`)));
}

function importsOf(source: string): readonly string[] {
  return [...source.matchAll(/(?:from|import)\s*['"]([^'"]+)['"]/g)].map((m) => m[1] as string);
}

/** Top-level src directory an import resolves to ("sim", "ui", ...), or the package name for bare imports. */
function importTarget(fromPath: string, spec: string): string {
  if (!spec.startsWith('.')) return `pkg:${spec}`;
  const parts = fromPath.split('/').slice(0, -1);
  for (const seg of spec.split('/')) {
    if (seg === '..') parts.pop();
    else if (seg !== '.') parts.push(seg);
  }
  return parts[0] ?? '';
}

function violations(
  files: ReadonlyArray<readonly [string, string]>,
  pattern: RegExp,
  allow: (path: string) => boolean = () => false,
): string[] {
  const out: string[] = [];
  for (const [path, text] of files) {
    if (allow(path)) continue;
    const match = text.match(pattern);
    if (match) out.push(`${path}: ${match[0]}`);
  }
  return out;
}

describe('static architecture checks', () => {
  it('scans the source tree', () => {
    const dirs = new Set(FILES.map(([p]) => p.split('/')[0]));
    for (const dir of ['sim', 'data', 'render', 'ui', 'host', 'platform', 'save']) expect(dirs.has(dir), dir).toBe(true);
  });

  it('ARCH-01: src/sim and src/data use no browser / timer / clock / randomness APIs', () => {
    const forbidden =
      /\b(window|document|globalThis|requestAnimationFrame|cancelAnimationFrame|setTimeout|setInterval|localStorage|sessionStorage|indexedDB|navigator|HTMLCanvasElement|CanvasRenderingContext2D|performance)\b|Math\.random|Date\.now/;
    expect(violations(filesUnder('sim', 'data'), forbidden)).toEqual([]);
  });

  it('ARCH-01: src/sim and src/data import no app layer (render / ui / host / platform / save / app / react)', () => {
    const bad: string[] = [];
    for (const [path, text] of filesUnder('sim', 'data')) {
      for (const spec of importsOf(text)) {
        const target = importTarget(path, spec);
        if (!['sim', 'data', 'pkg:vitest'].includes(target)) bad.push(`${path} -> ${spec}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('ARCH-01 (AI, W2-3): src/sim/ai imports only its own modules, sim/needs and sim/rng (never sim/world)', () => {
    const bad: string[] = [];
    for (const [path, text] of filesUnder('sim/ai')) {
      for (const spec of importsOf(text)) {
        if (!/^\.\/[\w-]+$/.test(spec) && !/^\.\.\/(needs|rng)(\/types)?$/.test(spec)) bad.push(`${path} -> ${spec}`);
      }
    }
    expect(filesUnder('sim/ai').length).toBeGreaterThan(0);
    expect(bad).toEqual([]);
  });

  it('ARCH-01 (RES, W2-4): src/sim/research imports only its own modules (never sim/world or another domain)', () => {
    const bad: string[] = [];
    for (const [path, text] of filesUnder('sim/research')) {
      for (const spec of importsOf(text)) {
        if (!/^\.\/[\w-]+$/.test(spec)) bad.push(`${path} -> ${spec}`);
      }
    }
    expect(filesUnder('sim/research').length).toBeGreaterThan(0);
    expect(bad).toEqual([]);
  });

  it('ARCH-01 (MOOD, W2-4): src/sim/mood imports only its own modules and needs / health / ai / items types (never sim/world)', () => {
    const bad: string[] = [];
    for (const [path, text] of filesUnder('sim/mood')) {
      for (const spec of importsOf(text)) {
        if (!/^\.\/[\w-]+$/.test(spec) && !/^\.\.\/(needs|health|ai|items)\/types$/.test(spec)) bad.push(`${path} -> ${spec}`);
      }
    }
    expect(filesUnder('sim/mood').length).toBeGreaterThan(0);
    expect(bad).toEqual([]);
  });

  it('ARCH-01 (MAP, W2-4): src/sim/map never imports sim/research (requiredResearch stays a plain string, RES-14)', () => {
    const bad: string[] = [];
    for (const [path, text] of filesUnder('sim/map')) {
      for (const spec of importsOf(text)) {
        if (/(^|\/)research(\/|$)/.test(spec)) bad.push(`${path} -> ${spec}`);
      }
    }
    expect(filesUnder('sim/map').length).toBeGreaterThan(0);
    expect(bad).toEqual([]);
  });

  it('ARCH-01 (PTH, PR-W3-0): src/sim/pathfinding modules import only ./types (flow field PTH-08 included); index.ts re-exports its own modules', () => {
    const bad: string[] = [];
    const files = filesUnder('sim/pathfinding');
    for (const [path, text] of files) {
      const isIndex = path.endsWith('/index.ts');
      for (const spec of importsOf(text)) {
        const ok = isIndex ? /^\.\/[\w-]+$/.test(spec) : spec === './types';
        if (!ok) bad.push(`${path} -> ${spec}`);
      }
    }
    expect(files.map(([path]) => path)).toContain('sim/pathfinding/flowField.ts');
    expect(bad).toEqual([]);
  });

  it('ARCH-01 (CMB, PR-W3-1): src/sim/combat imports only its own modules and map / pathfinding / power / health / assist / rng (never world, data or another domain)', () => {
    const bad: string[] = [];
    const files = filesUnder('sim/combat');
    for (const [path, text] of files) {
      // Test-only fixtures (never imported by production code) may read src/data like the *.test.ts files do.
      if (path === 'sim/combat/testHelpers.ts') continue;
      for (const spec of importsOf(text)) {
        if (!/^\.\/[\w-]+$/.test(spec) && !/^\.\.\/(map|pathfinding|power|health|assist|rng)(\/types)?$/.test(spec)) {
          bad.push(`${path} -> ${spec}`);
        }
      }
    }
    expect(files.map(([path]) => path)).toContain('sim/combat/types.ts');
    expect(bad).toEqual([]);
  });

  it('ARCH-01 (STY, PR-W3-2A): src/sim/storyteller imports only its own modules, the types of map / combat / rng and the rng entry point', () => {
    const bad: string[] = [];
    const files = filesUnder('sim/storyteller');
    for (const [path, text] of files) {
      for (const spec of importsOf(text)) {
        if (!/^\.\/[\w-]+$/.test(spec) && !/^\.\.\/(map|combat|rng)\/types$/.test(spec) && spec !== '../rng') {
          bad.push(`${path} -> ${spec}`);
        }
      }
    }
    expect(files.map(([path]) => path)).toContain('sim/storyteller/types.ts');
    expect(bad).toEqual([]);
  });

  it('ARCH-01: src/data imports only data files and src/sim/**/types', () => {
    const bad: string[] = [];
    for (const [path, text] of filesUnder('data')) {
      for (const spec of importsOf(text)) {
        if (!/^\.\/[\w-]+$/.test(spec) && !/^\.\.\/sim\/[\w/-]+\/types$/.test(spec)) bad.push(`${path} -> ${spec}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('ARCH-12: only the host calls stepWorld (render / ui / app / platform / save never advance the world)', () => {
    expect(violations(filesUnder('render', 'ui', 'app', 'platform', 'save'), /\bstepWorld\b/)).toEqual([]);
  });

  it('ARCH-16: no tile-size multiplication outside the Projection / Camera', () => {
    const multiply = /\b(zoom|tileSize|pxPerTile)\b\s*\*|\*\s*[\w.]*\b(zoom|tileSize|pxPerTile)\b/;
    const allow = (p: string): boolean => p === 'render/projection.ts' || p === 'render/camera.ts';
    expect(violations(filesUnder('render', 'ui', 'app'), multiply, allow)).toEqual([]);
  });

  it('ARCH-16 (PR-2.5B-1): colour literals in src/render only in visuals/palette.ts', () => {
    const colourLiteral = /['"`](#[0-9a-fA-F]{3,8}|rgba?\()/;
    const allow = (p: string): boolean => p === 'render/visuals/palette.ts' || p === 'render/testHelpers.ts';
    expect(violations(filesUnder('render'), colourLiteral, allow)).toEqual([]);
  });

  it('ARCH-15 (PR-2.5B-1): no canvas text in production', () => {
    const allow = (p: string): boolean => p === 'render/testHelpers.ts';
    expect(violations(filesUnder('render'), /\b(fillText|strokeText)\b/, allow)).toEqual([]);
  });

  it('ARCH-16 (PR-2.5B-1): render visuals position everything through the Projection (no canvas transforms)', () => {
    const transform = /\.(translate|rotate|scale|transform|setTransform|resetTransform)\s*\(/;
    expect(violations(filesUnder('render/visuals'), transform)).toEqual([]);
  });

  it('ARCH-16 (PR-2.5B-1): render is deterministic — animation only from env.timeMs, details from tile hashes', () => {
    expect(violations(filesUnder('render'), /\b(Math\.random|Date\.now|performance\.now)\b/)).toEqual([]);
  });

  it('ARCH-17: Hangul text only in src/ui/i18n', () => {
    expect(violations(FILES, /[ㄱ-ㆎ가-힣]/, (p) => p.startsWith('ui/i18n/'))).toEqual([]);
  });

  it('ARCH-17: SVG markup only in the icon catalog / Icon component', () => {
    const allow = (p: string): boolean => p === 'ui/icons.ts' || p === 'ui/Icon.tsx';
    expect(violations(FILES, /<(svg|path)\b/, allow)).toEqual([]);
  });

  it('ARCH-18: IndexedDB / Web Audio / vibration / localStorage only behind src/platform ports', () => {
    const platformApi = /\b(indexedDB|IDBFactory|IDBDatabase|IDBObjectStore|AudioContext|vibrate|localStorage)\b/;
    expect(violations(FILES, platformApi, (p) => p.startsWith('platform/'))).toEqual([]);
  });

  it('overhaul R0 invariant 2 (WLD-162): the pocketRim_prefs key and the PrefsPort adapter live only in src/platform', () => {
    expect(violations(FILES, /pocketRim_prefs|\bWebPrefsAdapter\b/, (p) => p.startsWith('platform/'))).toEqual([]);
    expect(filesUnder('platform').some(([p]) => p === 'platform/webPrefs.ts')).toBe(true);
  });

  it('overhaul R0 invariant 4: no zone / canyon / emergency-order symbol left in src/sim', () => {
    const legacy = /\b(zonesById|nextZoneSeq|Zone|ZoneId|ZoneSettings|CanyonMeta|CanyonEntry|MapLayout|emergencyWork|powerSaving|rationOverride|RationOverrideState|decaySkillsHour|sandbag|ateWithoutTable)\b/;
    expect(violations(filesUnder('sim'), legacy)).toEqual([]);
  });

  it('개편 R5 ORD-71: the gear-swap skip option and the emergency muster mode are gone from the source', () => {
    expect(violations(FILES, /\b(skipGearSwap|MusterMode|MUSTER_MODES|MusterOptionModel|gearSwapTicksLeft)\b/)).toEqual([]);
  });

  it('개편 R5 STY-64: the storyteller never reads the locker kind / locker or combat-power state (only the STY-60 boolean)', () => {
    const lockerInfo = /['"`]combatLocker['"`]|\b(lockerKinds|lockerTiers|lockerCraft|gearedById|combatPowerMode|powerLever|getHubTier)\b/;
    expect(violations(filesUnder('sim/storyteller'), lockerInfo)).toEqual([]);
  });

  it('개편 R5 ARCH-18: sim logic never names the hub kinds (combatLocker / powerPanel come from config)', () => {
    const hubKind = /['"`](combatLocker|powerPanel)['"`]/;
    const allow = (p: string): boolean => p.endsWith('/types.ts') || p.includes('/types/') || p.endsWith('testHelpers.ts');
    expect(violations(filesUnder('sim'), hubKind, allow)).toEqual([]);
  });

  it('ARCH-01 (AST, R6): src/sim/assist imports only its own modules and map / combat / power types (never world)', () => {
    const bad: string[] = [];
    const files = filesUnder('sim/assist');
    for (const [path, text] of files) {
      for (const spec of importsOf(text)) {
        if (!/^\.\/[\w-]+$/.test(spec) && !/^\.\.\/(map|combat|power)\/types$/.test(spec)) bad.push(`${path} -> ${spec}`);
      }
    }
    expect(files.map(([path]) => path)).toContain('sim/assist/types.ts');
    expect(files.map(([path]) => path)).toContain('sim/assist/aim.ts');
    expect(bad).toEqual([]);
  });

  it('개편 R6 AST-07 deleted: no assist OFF settings / settings command / save key exists', () => {
    expect(violations(FILES, /\b(assistSettings|AssistSettings|setAssistSetting|setAssistSettings)\b/)).toEqual([]);
  });

  it('개편 R6 ORD-83: outsideCitadelMask is used only inside sim/orders (never for movement / exitBlocked)', () => {
    const allow = (p: string): boolean => p.startsWith('sim/orders/');
    expect(violations(FILES, /\boutsideCitadelMask\b/, allow)).toEqual([]);
  });

  it('ARCH-04: requestAnimationFrame only in the host runtime and the app entry wiring', () => {
    const allow = (p: string): boolean => p.startsWith('host/') || p.startsWith('app/') || p === 'main.tsx';
    expect(violations(FILES, /\b(requestAnimationFrame|cancelAnimationFrame)\b/, allow)).toEqual([]);
  });
});
