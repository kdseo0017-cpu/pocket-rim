"""
W0 (graphics track): per-individual `anim` of the generated atlas manifest (tools/art/pack.py) — no re-bake, no
manifest regeneration. pack.py reads each unit individual's animation mode from

  1. the ANIM_BY_INDIVIDUAL table at the top of pack.py (wins: flips one individual without a re-bake), else
  2. the bake meta (build/<angle>/sprites.json: an optional 'anim' on that individual's unit sprites), else
  3. 'frames' (the default; 'procedural' = one cut-out pose animated in code, the B-plan characters).

Contract tested here:
  individual_anims(meta, table=None) -> {individual: anim} for every unit individual of the meta (table None =
      pack.ANIM_BY_INDIVIDUAL); ValueError on an anim outside ANIM_MODES, on two different anims within one individual's
      sprites, and on a table entry naming an individual the meta does not have (typo guard).
  individuals_lines(anims) -> the manifest's `individuals` block lines, individuals sorted.
The shipped table + the current individuals (no anim in their meta) must give the committed manifest60.ts block byte
for byte.

Run:  tools/art/.venv/bin/python -m unittest discover -s tools/art/tests
"""

from __future__ import annotations

import os
import re
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
ART = os.path.dirname(HERE)
REPO = os.path.dirname(os.path.dirname(ART))
sys.path.insert(0, ART)

import pack  # noqa: E402

MANIFEST = os.path.join(REPO, 'src', 'render', 'gl', 'atlas', 'manifest60.ts')
ATLAS_TYPES = os.path.join(REPO, 'src', 'render', 'gl', 'atlasTypes.ts')


def unit(individual: str, action: str = 'idle', frame: int = 0, facing: str = 'r', **extra) -> tuple[str, dict]:
    meta = {'category': 'unit', 'individual': individual, 'action': action, 'frame': frame, 'facing': facing}
    meta.update(extra)
    return f'unit/{individual}/{action}{frame}_{facing}', meta


def meta_of(*entries: tuple[str, dict]) -> dict:
    out = {sid: m for sid, m in entries}
    # an environment sprite (no individual) is never an individual
    out['kit/wall/m00'] = {'category': 'kit', 'kind': 'wall', 'mask': 0}
    return out


def manifest_block() -> list[str]:
    with open(MANIFEST) as f:
        lines = f.read().split('\n')
    start = lines.index('  individuals: {')
    end = lines.index('  },', start)
    return lines[start:end + 1]


class IndividualAnims(unittest.TestCase):
    def test_default_is_frames(self):
        meta = meta_of(unit('otterA'), unit('otterA', 'walk', 1), unit('weaselShooter', facing='l'))
        self.assertEqual(pack.individual_anims(meta, {}), {'otterA': 'frames', 'weaselShooter': 'frames'})

    def test_bake_meta_procedural(self):
        meta = meta_of(unit('otterA', anim='procedural'), unit('otterA', facing='l', anim='procedural'),
                       unit('weaselShooter'))
        self.assertEqual(pack.individual_anims(meta, {}), {'otterA': 'procedural', 'weaselShooter': 'frames'})

    def test_one_sprite_naming_the_anim_is_enough(self):
        meta = meta_of(unit('otterA', anim='procedural'), unit('otterA', facing='l'), unit('otterA', 'walk', 2))
        self.assertEqual(pack.individual_anims(meta, {}), {'otterA': 'procedural'})

    def test_table_wins_over_the_bake_meta(self):
        meta = meta_of(unit('otterA', anim='procedural'), unit('weaselShooter'))
        anims = pack.individual_anims(meta, {'otterA': 'frames', 'weaselShooter': 'procedural'})
        self.assertEqual(anims, {'otterA': 'frames', 'weaselShooter': 'procedural'})

    def test_default_table_is_the_module_table(self):
        meta = meta_of(unit('otterA'))
        self.assertEqual(pack.individual_anims(meta), pack.individual_anims(meta, pack.ANIM_BY_INDIVIDUAL))

    def test_conflicting_meta_anims_raise(self):
        meta = meta_of(unit('otterA', anim='procedural'), unit('otterA', facing='l', anim='frames'))
        with self.assertRaises(ValueError):
            pack.individual_anims(meta, {})

    def test_unknown_mode_raises(self):
        with self.assertRaises(ValueError):
            pack.individual_anims(meta_of(unit('otterA', anim='wobble')), {})
        with self.assertRaises(ValueError):
            pack.individual_anims(meta_of(unit('otterA')), {'otterA': 'wobble'})

    def test_table_entry_for_a_missing_individual_raises(self):
        with self.assertRaises(ValueError):
            pack.individual_anims(meta_of(unit('otterA')), {'otterGhost': 'procedural'})

    def test_modes_match_the_manifest_contract(self):
        with open(ATLAS_TYPES) as f:
            src = f.read()
        found = re.search(r"readonly anim: ([^;]+);", src)
        self.assertIsNotNone(found)
        modes = tuple(re.findall(r"'(\w+)'", found.group(1)))
        self.assertEqual(tuple(sorted(pack.ANIM_MODES)), tuple(sorted(modes)))
        self.assertIn('frames', pack.ANIM_MODES)


class IndividualsLines(unittest.TestCase):
    def test_sorted_block(self):
        self.assertEqual(pack.individuals_lines({'otterB': 'procedural', 'otterA': 'frames'}), [
            '  individuals: {',
            "    otterA: { anim: 'frames' },",
            "    otterB: { anim: 'procedural' },",
            '  },',
        ])

    def test_current_manifest_block_is_unchanged(self):
        block = manifest_block()
        names = [m.group(1) for m in (re.match(r'    (\w+): \{ anim: ', line) for line in block[1:-1]) if m]
        self.assertEqual(len(names), len(block) - 2)
        self.assertGreater(len(names), 0)
        meta = meta_of(*[unit(n) for n in names], *[unit(n, 'walk', 1, 'l') for n in names])
        self.assertEqual(pack.individuals_lines(pack.individual_anims(meta)), block)


if __name__ == '__main__':
    unittest.main()
