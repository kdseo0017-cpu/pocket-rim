"""
메시지 Z (2026-12-14): rampart / gate art in four tiers — the piece set, the overlay selection rule S3 connects the game
to, and the packed atlas (siege batch on pages of its own, env / unit pages carried over unchanged).

Contract tested here (no bake, no Blender):
  registry.rampart_jobs(): per tier Wood / Stone / Concrete / Alloy, kit/rampart<Tier>/m00..m15 + the 12 overlays
      (crenel_n|e|s|w, corner_ne|nw|se|sw, notch_ne|nw|se|sw) + kit/gate<Tier>/<closed|open>_<ns|ew>; appended after
      every earlier job (the existing bake order is unchanged).
  kit_layout.rampart_overlays(outward): corner pieces first (ne, nw, se, sw, each edge used once), crenels on the
      edges left over, notches on inside corners; walkway tiles (no outer edge) carry none.
  kit_layout.ring_outward(walls, gates): only edges facing open ground outside every enclosure are outer.
  kit_layout.rampart_masks(walls, gates): gate tiles count as connected.
  pack: batch_of / page_batch / read_manifest / kept_batches / remap_entry, and the committed manifest60.ts: env, unit,
      siege pages in that order, siege pages labelled 'env', every rampart / gate sprite (and only those) on a siege
      page, every page file on disk and <= LIMIT, every sprite line re-written byte-identically by ts_literal.

Run:  tools/art/.venv/bin/python -m unittest discover -s tools/art/tests
"""

from __future__ import annotations

import os
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
ART = os.path.dirname(HERE)
REPO = os.path.dirname(os.path.dirname(ART))
sys.path.insert(0, ART)

import pack  # noqa: E402
from studio import config, registry  # noqa: E402
from studio.kit_layout import rampart_masks, rampart_overlays, ring_outward  # noqa: E402

MANIFEST = os.path.join(REPO, 'src', 'render', 'gl', 'atlas', 'manifest60.ts')
TIERS = config.RAMPART['tiers']
OVERLAYS = registry.RAMPART_OVERLAYS


def ring(x0: int, y0: int, size: int, thick: int = 2) -> set[tuple[int, int]]:
    return {(x, y) for x in range(x0, x0 + size) for y in range(y0, y0 + size)
            if not (x0 + thick <= x < x0 + size - thick and y0 + thick <= y < y0 + size - thick)}


class RampartConfig(unittest.TestCase):
    def test_spec_values(self) -> None:
        # OQ-336 결정 9: deck = about one otter (1.06 tiles), 4 tiers in upgrade order
        self.assertEqual(TIERS, ('Wood', 'Stone', 'Concrete', 'Alloy'))
        self.assertAlmostEqual(config.RAMPART['deckHeight'], 1.06)
        # the parapet stands on the deck; merlons stay inside a tile (a strip end never cuts one)
        half = config.RAMPART['merlonWidth'] / 2
        for c in config.RAMPART['merlonCentres']:
            self.assertLessEqual(abs(c) + half, 0.5)
            self.assertGreaterEqual(abs(c) - half, 0.0)
        self.assertGreater(config.RAMPART['merlonHeight'], config.RAMPART['sillHeight'])


class RampartJobs(unittest.TestCase):
    def test_ids(self) -> None:
        ids = [j.id for j in registry.rampart_jobs()]
        self.assertEqual(len(ids), len(set(ids)))
        self.assertEqual(len(ids), len(TIERS) * (16 + len(OVERLAYS) + 4))
        for t in TIERS:
            for m in range(16):
                self.assertIn(f'kit/rampart{t}/m{m:02d}', ids)
            for part in OVERLAYS:
                self.assertIn(f'kit/rampart{t}/{part}', ids)
            for state in ('closed', 'open'):
                for orient in ('ns', 'ew'):
                    self.assertIn(f'kit/gate{t}/{state}_{orient}', ids)
        for j in registry.rampart_jobs():
            self.assertEqual((j.category, j.mode, j.outline, j.partition), ('kit', 'oblique', True, True), j.id)

    def test_appended_after_the_existing_jobs(self) -> None:
        ids = [j.id for j in registry.all_jobs()]
        siege = [j.id for j in registry.rampart_jobs()]
        self.assertEqual(ids[-len(siege):], siege)
        for sid in ids[:-len(siege)]:
            self.assertFalse(sid.split('/')[1] in pack.SIEGE_KINDS, sid)

    def test_overlay_names(self) -> None:
        self.assertEqual(len(OVERLAYS), 12)
        self.assertEqual({p.split('_')[0] for p in OVERLAYS}, {'crenel', 'corner', 'notch'})


class OverlayRule(unittest.TestCase):
    def test_two_thick_ring(self) -> None:
        walls = ring(0, 0, 6)
        ov = rampart_overlays(ring_outward(walls))
        self.assertEqual(set(ov), walls)
        self.assertEqual(ov[(0, 0)], ['corner_nw'])
        self.assertEqual(ov[(5, 0)], ['corner_ne'])
        self.assertEqual(ov[(0, 5)], ['corner_sw'])
        self.assertEqual(ov[(5, 5)], ['corner_se'])
        self.assertEqual(ov[(2, 0)], ['crenel_n'])
        self.assertEqual(ov[(5, 3)], ['crenel_e'])
        self.assertEqual(ov[(3, 5)], ['crenel_s'])
        self.assertEqual(ov[(0, 2)], ['crenel_w'])
        # inner row (walkway) and the inside corners of the walkway carry nothing: teeth on the outside only
        for t in [(1, 1), (2, 1), (1, 3), (4, 4), (4, 2)]:
            self.assertEqual(ov[t], [], t)

    def test_inside_corner_gets_a_notch(self) -> None:
        # J (1, 1): its east neighbour carries the north parapet, its north neighbour the east parapet
        outward = {(1, 1): set(), (2, 1): {'n'}, (1, 0): {'e'}}
        self.assertEqual(rampart_overlays(outward)[(1, 1)], ['notch_ne'])
        outward = {(1, 1): set(), (0, 1): {'s'}, (1, 2): {'w'}}
        self.assertEqual(rampart_overlays(outward)[(1, 1)], ['notch_sw'])
        # the tile's own outer edge on that corner: no notch (its strip already covers it)
        outward = {(1, 1): {'n'}, (2, 1): {'n'}, (1, 0): {'e'}}
        self.assertEqual(rampart_overlays(outward)[(1, 1)], ['crenel_n'])

    def test_concave_enclosure(self) -> None:
        # an L-shaped walled area (10 x 10 without its north-east quarter), wall 2 tiles thick: the outer parapet turns
        # round one inside corner, at the point (5, 5) between tiles (4, 4) and (5, 5) -> the notch goes on (4, 5)
        area = {(x, y) for x in range(10) for y in range(10) if not (x >= 5 and y < 5)}
        walls = {(x, y) for x, y in area
                 if any((x + dx, y + dy) not in area for dx in range(-2, 3) for dy in range(-2, 3))}
        out = ring_outward(walls)
        self.assertEqual(out[(5, 5)], {'n'})
        self.assertEqual(out[(4, 4)], {'e'})
        ov = rampart_overlays(out)
        notches = {t: p for t, parts in ov.items() for p in parts if p.startswith('notch')}
        self.assertEqual(notches, {(4, 5): 'notch_ne'})
        names = {p for parts in ov.values() for p in parts}
        self.assertTrue(names <= set(OVERLAYS))
        self.assertEqual(sum(p.startswith('corner') for parts in ov.values() for p in parts), 5)

    def test_three_outer_edges(self) -> None:
        self.assertEqual(rampart_overlays({(0, 0): {'n', 'e', 's'}})[(0, 0)], ['corner_ne', 'crenel_s'])
        self.assertEqual(rampart_overlays({(0, 0): {'n', 's'}})[(0, 0)], ['crenel_n', 'crenel_s'])

    def test_gate_and_shared_walls(self) -> None:
        walls = ring(0, 0, 8)
        gates = {(x, y) for x in (6, 7) for y in (3, 4)}                # east gate, passage east-west
        walls -= gates
        out = ring_outward(walls, gates)
        self.assertNotIn((6, 3), out)
        self.assertEqual(out[(7, 2)], {'e'})
        self.assertEqual(out[(7, 5)], {'e'})
        masks = rampart_masks(walls, gates)
        self.assertEqual(masks[(7, 2)] & 4, 4)      # S bit: the wall runs into the gate
        self.assertEqual(masks[(6, 5)] & 1, 1)      # N bit
        # two rings sharing a wall: the shared wall faces two yards -> no parapet on it
        walls = ring(0, 0, 6) | ring(4, 0, 6)
        out = ring_outward(walls)
        self.assertEqual(out[(4, 3)], set())
        self.assertEqual(out[(5, 3)], set())
        self.assertEqual(out[(0, 3)], {'w'})
        self.assertEqual(out[(9, 3)], {'e'})


class PackBatches(unittest.TestCase):
    def test_batch_of(self) -> None:
        self.assertEqual(pack.batch_of('kit/rampartWood/m05', {'category': 'kit', 'kind': 'rampartWood'}), 'siege')
        self.assertEqual(pack.batch_of('kit/gateAlloy/open_ns', {'category': 'kit', 'kind': 'gateAlloy'}), 'siege')
        self.assertEqual(pack.batch_of('kit/wall/m05', {'category': 'kit', 'kind': 'wall'}), 'env')
        self.assertEqual(pack.batch_of('kit/firingPlatform/m00', {'category': 'kit'}), 'env')
        self.assertEqual(pack.batch_of('building/battery/r0_f100', {'category': 'building'}), 'env')
        self.assertEqual(pack.batch_of('unit/otterRed/idle0_r', {'category': 'unit'}), 'unit')

    def test_page_batch(self) -> None:
        self.assertEqual(pack.page_batch('art/atlas60/siege_color_1.0123abcd.webp'), 'siege')
        self.assertEqual(pack.page_batch('art/atlas60/unit_shadow_0.0123abcd.webp'), 'unit')
        with self.assertRaises(ValueError):
            pack.page_batch('art/atlas60/misc_color_0.0123abcd.webp')

    def test_remap_entry(self) -> None:
        e = {'c': [1, 4, 8, 10, 12, 5.0, 6.0], 's': [0, 4, 4, 6, 6, 3.0, 3.0], 'cat': 'unit'}
        r = pack.remap_entry(e, {'color': {1: 3}, 'shadow': {0: 2}, 'fx': {}})
        self.assertEqual(r['c'], [3, 4, 8, 10, 12, 5.0, 6.0])
        self.assertEqual(r['s'], [2, 4, 4, 6, 6, 3.0, 3.0])
        self.assertEqual(e['c'][0], 1)      # input not mutated

    def test_kept_batches_split_by_colour_page(self) -> None:
        old = {'pages': {'color': [{'file': 'a/env_color_0.x.webp', 'group': 'env'},
                                   {'file': 'a/siege_color_0.x.webp', 'group': 'env'}],
                         'shadow': [{'file': 'a/env_shadow_0.x.webp', 'group': 'env'},
                                    {'file': 'a/siege_shadow_0.x.webp', 'group': 'env'}],
                         'fx': []},
               'sprites': {'kit/wall/m00': ({'c': [0, 0, 0, 1, 1, 0, 0], 's': [0, 0, 0, 1, 1, 0, 0]}, ''),
                           'kit/gateWood/open_ns': ({'c': [1, 0, 0, 1, 1, 0, 0], 's': [1, 0, 0, 1, 1, 0, 0]}, '')}}
        pages, sprites = pack.kept_batches(old, ('env',))
        self.assertEqual([p['old'] for p in pages['color']], [0])
        self.assertEqual(set(sprites), {'kit/wall/m00'})
        old['sprites']['kit/wall/m00'][0]['s'][0] = 1
        with self.assertRaises(ValueError):
            pack.kept_batches(old, ('env',))


class CommittedAtlas(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        with open(MANIFEST) as f:
            cls.m = pack.read_manifest(f.read())

    def test_lines_round_trip(self) -> None:
        for sid, (entry, line) in self.m['sprites'].items():
            self.assertEqual(f"    '{sid}': {pack.ts_literal(entry)},", line, sid)

    def test_pages_by_batch(self) -> None:
        for layer, pages in self.m['pages'].items():
            batches = [pack.page_batch(p['file']) for p in pages]
            self.assertEqual(batches, sorted(batches, key=pack.BATCHES.index), layer)
            for p, b in zip(pages, batches):
                self.assertEqual(p['group'], pack.BATCH_GROUP[b], p['file'])
                path = os.path.join(pack.OUT_ASSETS, os.path.basename(p['file']))
                self.assertTrue(os.path.exists(path), p['file'])
                self.assertLessEqual(os.path.getsize(path), pack.LIMIT, p['file'])
        self.assertIn('siege', [pack.page_batch(p['file']) for p in self.m['pages']['color']])

    def test_siege_sprites(self) -> None:
        pages = self.m['pages']
        seen = set()
        for sid, (e, _line) in self.m['sprites'].items():
            siege = e.get('kind') in pack.SIEGE_KINDS
            self.assertEqual(pack.page_batch(pages['color'][e['c'][0]]['file']) == 'siege', siege, sid)
            self.assertEqual(pack.page_batch(pages['shadow'][e['s'][0]]['file']) == 'siege', siege, sid)
            if siege:
                seen.add(sid)
                if sid.split('/')[2].startswith('m'):
                    self.assertEqual(e['height'], config.RAMPART['deckHeight'], sid)
                    self.assertEqual(e['mask'], int(sid.split('/')[2][1:]), sid)
                if e['kind'].startswith('gate'):
                    self.assertEqual(e['footprint'], [2, 2], sid)
        self.assertEqual(seen, {j.id for j in registry.rampart_jobs()})


if __name__ == '__main__':
    unittest.main()
