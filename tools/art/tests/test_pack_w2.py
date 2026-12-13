"""
W2 시험 (가속, 디렉터 2026-12-13): pack.py merges the environment / raider bake (build/<angle>) with the path-B otter
bake (otter_w2.py, EXTRA_SOURCES) and keeps only the unit individuals the ROSTER names.

Contract tested here (no bake, no Blender):
  roster_individuals(roster) -> every individual named by colonists / casual / enemies / commander.
  merge_sources([(root, meta)]) -> (one meta, {id: root}); ValueError on an id found in two sources.
  roster_only(meta, roster) -> meta without off-roster unit sprites (environment sprites always kept); ValueError when
      a roster individual lacks idle0 in either facing.
  ROSTER: colonists = config.OTTER_W2 scarf individuals in order (8 distinct, enough for the 8-colonist cap), no
      casual look, raiders unchanged.
The committed manifest60.ts roster line must equal ROSTER.

Run:  tools/art/.venv/bin/python -m unittest discover -s tools/art/tests
"""

from __future__ import annotations

import json
import os
import re
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
ART = os.path.dirname(HERE)
REPO = os.path.dirname(os.path.dirname(ART))
sys.path.insert(0, ART)

import pack  # noqa: E402
from studio import config  # noqa: E402

MANIFEST = os.path.join(REPO, 'src', 'render', 'gl', 'atlas', 'manifest60.ts')
#: The colony cap (docs: 3~8 colonists) — every colonist gets its own scarf.
MAX_COLONISTS = 8


def unit(ind: str, gid: str = 'idle0', facing: str = 'r') -> tuple[str, dict]:
    return f'unit/{ind}/{gid}_{facing}', {'category': 'unit', 'individual': ind}


def idle_pair(ind: str) -> dict:
    return dict([unit(ind, facing='l'), unit(ind, facing='r')])


ROSTER = {'colonists': ['otterRed'], 'casual': {}, 'enemies': {'raiderShooter': 'weaselShooter'},
          'commander': 'raccoonCommander'}


class RosterOnly(unittest.TestCase):
    def test_roster_individuals(self):
        r = dict(ROSTER, casual={'otterRed': 'otterRedCasual'})
        self.assertEqual(pack.roster_individuals(r), {'otterRed', 'otterRedCasual', 'weaselShooter',
                                                      'raccoonCommander'})

    def test_off_roster_units_dropped_environment_kept(self):
        meta = {**idle_pair('otterRed'), **idle_pair('weaselShooter'), **idle_pair('raccoonCommander'),
                **idle_pair('otterA'), 'kit/wall/m00': {'category': 'kit'}}
        out = pack.roster_only(meta, ROSTER)
        self.assertNotIn('unit/otterA/idle0_r', out)
        self.assertNotIn('unit/otterA/idle0_l', out)
        self.assertIn('kit/wall/m00', out)
        self.assertEqual(len(out), 7)

    def test_missing_idle_raises(self):
        meta = {**idle_pair('weaselShooter'), **idle_pair('raccoonCommander'), **dict([unit('otterRed')])}
        with self.assertRaises(ValueError):
            pack.roster_only(meta, ROSTER)


class MergeSources(unittest.TestCase):
    def test_merge_and_root_of(self):
        meta, root_of = pack.merge_sources([('a', {'x': {'n': 1}}), ('b', {'y': {'n': 2}})])
        self.assertEqual(meta, {'x': {'n': 1}, 'y': {'n': 2}})
        self.assertEqual(root_of, {'x': 'a', 'y': 'b'})

    def test_duplicate_raises(self):
        with self.assertRaises(ValueError):
            pack.merge_sources([('a', {'x': {}}), ('b', {'x': {}})])


class W2Roster(unittest.TestCase):
    def test_colonists_are_the_scarf_set(self):
        names = [ind for ind, _label, _rgb in config.OTTER_W2['scarves']]
        self.assertEqual(pack.ROSTER['colonists'], names)
        self.assertEqual(len(set(names)), len(names))
        self.assertGreaterEqual(len(names), MAX_COLONISTS)
        self.assertEqual(pack.ROSTER['casual'], {})
        for name in names:
            self.assertRegex(name, r'^[A-Za-z_]\w*$')  # written unquoted as a TS key of `individuals`

    def test_scarf_colours_are_distinct(self):
        rgbs = [rgb for _ind, _label, rgb in config.OTTER_W2['scarves']]
        for i, a in enumerate(rgbs):
            for b in rgbs[i + 1:]:
                self.assertGreater(sum((p - q) ** 2 for p, q in zip(a, b)) ** 0.5, 0.25, (a, b))

    def test_raiders_unchanged(self):
        self.assertEqual(pack.ROSTER['enemies'], {
            'raiderShooter': 'weaselShooter', 'raiderAssault': 'hyenaAssault', 'raiderSupport': 'raccoonSupport',
            'raiderCommander': 'raccoonCommander', 'vagrantRaider': 'weaselShooter'})
        self.assertEqual(pack.ROSTER['commander'], 'raccoonCommander')

    def test_extra_source_is_the_w2_bake(self):
        self.assertEqual(tuple(os.path.basename(p) for p in pack.EXTRA_SOURCES), ('otter-w2',))

    def test_committed_manifest_roster(self):
        with open(MANIFEST) as f:
            line = next(ln for ln in f if ln.startswith('  roster: '))
        found = re.match(r'  roster: (\{.*\}),$', line.rstrip('\n'))
        self.assertIsNotNone(found)
        self.assertEqual(json.loads(found.group(1)), pack.ROSTER)


if __name__ == '__main__':
    unittest.main()
