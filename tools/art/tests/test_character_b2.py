"""
길 B 2차 실험 (실험 단계) tests — the rigged A-pose otter (character_b2.py):
  - in place: the swagger's straight-line Hips travel removed, the sway kept, the loop closed (studio/motion.py)
  - gait cycle: loop length + left-contact frame of a baked walk
  - penguin waddle rules (config.WADDLE): tail swings opposite to the body lean, head counter-tilts, shoulders still,
    every value carries a Korean comment
  - part label map + luminance-keeping recolour (studio/partmap.py, config.PART_GROUPS / COLOR_VARIANTS)
  - night readability fill (studio/figure.py): noon has none and develops exactly as before
  - bpy (art venv only): intake of the A-pose glb, swagger in place on the real Tripo clip, the label map on the real
    model — each run twice where determinism is the point.
Run:
    tools/art/.venv/bin/python -m unittest discover -s tools/art/tests
"""

from __future__ import annotations

import json
import math
import os
import re
import sys
import tempfile
import unittest

import numpy as np

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)

from studio import config, motion, partmap  # noqa: E402
from studio.figure import develop_figure, fill_dir, fill_term, sun_norm  # noqa: E402

IMG3D = os.path.join(HERE, 'assets_in', 'img3d')
#: The PR #45 noon scene (길 B 1차): the night fixes must not touch it (noon stays pixel-identical).
NOON_V1 = {
    'ambient': (0.62, 0.61, 0.73), 'groundAmbient': (0.61, 0.53, 0.59), 'rim': (1.0, 0.95, 0.86),
    'catch': (1.0, 1.0, 1.0),
    'lights': [
        {'kind': 'sun', 'azimuth': 22.0, 'elevation': 56.0, 'colour': (0.44, 0.40, 0.22),
         'spec': (1.0, 0.97, 0.90), 'ground': (0.39, 0.47, 0.41)},
    ],
}


def need_bpy():
    try:
        import bpy  # noqa: F401
    except ImportError:
        raise unittest.SkipTest('bpy not available (run with tools/art/.venv/bin/python)')


# ---------------------------------------------------------------------------------------------------------------
# in place
# ---------------------------------------------------------------------------------------------------------------


def travelling_track(n: int = 89, period: float = 29.0) -> tuple[np.ndarray, np.ndarray]:
    """Hips like Tripo's swagger: forward (-y) travel + side sway (x) + a double-frequency bob (z) and surge (y)."""
    t = np.arange(n, dtype=np.float64)
    w = 2 * math.pi * t / period
    pos = np.column_stack([0.03 * np.sin(w) + 0.002, -0.009 * t + 0.004 * np.sin(2 * w), 1.0 + 0.01 * np.cos(2 * w)])
    return pos, t


class InPlace(unittest.TestCase):
    def test_endpoint_fit_closes_the_loop_and_keeps_the_sway(self):
        pos, t = travelling_track()
        frozen = pos.copy()
        t0, P = 50, 29
        fit = (t == t0) | (t == t0 + P)
        rest = np.array([0.0, 0.05])
        corr = motion.remove_horizontal_drift(pos, t, rest_xy=rest, fit=fit)
        new = pos[:, :2] + corr
        np.testing.assert_array_equal(pos, frozen)  # input untouched
        self.assertEqual(corr.shape, (len(t), 2))
        self.assertLess(np.linalg.norm(new[t0 + P] - new[t0]), 1e-12)  # exact loop closure
        np.testing.assert_allclose(new[t0], rest, atol=1e-12)  # the cycle starts on the rest point
        # the travel is gone (0.8 before) and the side sway is exactly the original one
        self.assertGreater(abs(pos[-1, 1] - pos[0, 1]), 0.75)
        self.assertLess(np.ptp(new[:, 1]), 0.01)
        np.testing.assert_allclose(new[:, 0] - new[:, 0].mean(), pos[:, 0] - pos[:, 0].mean(), atol=1e-12)

    def test_default_fit_keeps_the_mean(self):
        pos, t = travelling_track()
        new = pos[:, :2] + motion.remove_horizontal_drift(pos, t)
        np.testing.assert_allclose(new.mean(0), pos[:, :2].mean(0), atol=1e-12)
        slope = np.polyfit(t, new[:, 1], 1)[0]
        self.assertAlmostEqual(slope, 0.0, places=10)


class GaitCycle(unittest.TestCase):
    def test_period_of_a_baked_walk(self):
        t = np.arange(89, dtype=np.float64)
        w = 2 * math.pi * t / 29
        rng = np.random.default_rng(3)
        feats = np.column_stack([np.sin(w), np.cos(w), 0.4 * np.sin(2 * w)]) + rng.normal(0, 0.01, (89, 3))
        P, cost = motion.gait_period(feats, 20, 40)
        self.assertEqual(P, 29)
        self.assertLess(cost, 0.01)

    def test_ties_take_the_shorter_loop(self):
        t = np.arange(80, dtype=np.float64)
        feats = np.column_stack([np.sin(2 * math.pi * t / 10)])
        self.assertEqual(motion.gait_period(feats, 10, 30)[0], 10)

    def test_left_contact_in_the_central_window(self):
        t = np.arange(89, dtype=np.float64)
        stride = np.cos(2 * math.pi * (t - 7) / 29)  # left foot furthest in front at 7, 36, 65
        self.assertEqual(motion.left_contact_frame(stride, 29), 36)

    def test_cycle_times_close_the_loop(self):
        self.assertEqual(motion.cycle_times(50.0, 29.0, 4), [50.0, 57.25, 64.5, 71.75])
        ts = motion.cycle_times(50.0, 29.0, 8)
        self.assertEqual(len(ts), 8)
        self.assertLess(ts[-1], 79.0)


# ---------------------------------------------------------------------------------------------------------------
# penguin waddle
# ---------------------------------------------------------------------------------------------------------------


class Waddle(unittest.TestCase):
    cfg = config.WADDLE
    phases = np.linspace(0.0, 1.0, 97)

    def poses(self):
        return [motion.waddle_pose(float(p), self.cfg) for p in self.phases]

    def test_tail_swings_opposite_to_the_lean(self):
        """hipsRoll > 0 = lean to the otter's left (+x); tailYaw > 0 = the tail tip swings to -x (its right)."""
        ps = self.poses()
        lean = np.array([p['hipsRoll'] for p in ps])
        tip = np.array([p['tailYaw'][-1] for p in ps])
        corr = np.corrcoef(lean, tip)[0, 1]
        self.assertGreater(corr, 0.5)  # same sign = opposite sides; only the tail's lag keeps it below 1
        self.assertAlmostEqual(corr, math.cos(2 * math.pi * self.cfg['tailLagFrac']), delta=0.02)
        peak = motion.waddle_pose(0.25 + self.cfg['tailLagFrac'], self.cfg)  # the tail's own peak, a little late
        self.assertAlmostEqual(peak['tailYaw'][-1], self.cfg['tailWagDeg'] * self.cfg['tailBoneShare'][-1])
        self.assertGreater(motion.waddle_pose(0.25, self.cfg)['hipsRoll'], 0.0)

    def test_tail_whips_root_to_tip(self):
        y = motion.waddle_pose(0.3, self.cfg)['tailYaw']
        self.assertEqual(len(y), config.TAIL_RIG['bones'])
        self.assertTrue(all(abs(a) < abs(b) for a, b in zip(y, y[1:])))

    def test_head_and_chest_counter_tilt(self):
        for p in self.poses():
            if abs(p['hipsRoll']) > 1e-9:
                self.assertLess(p['headRoll'] * p['hipsRoll'], 0.0)
                self.assertLess(p['spineRoll'] * p['hipsRoll'], 0.0)
                self.assertLess(abs(p['headRoll']), abs(p['hipsRoll']))

    def test_shoulders_held_still(self):
        self.assertEqual(self.cfg['shoulderDeg'], 0.0)
        self.assertTrue(all(p['shoulder'] == 0.0 for p in self.poses()))

    def test_arms_never_close_into_the_side(self):
        for p in self.poses():
            self.assertLessEqual(p['armAbduct'], -self.cfg['armRestOpenDeg'] + 1e-12)
            self.assertGreaterEqual(p['armAbduct'], -(self.cfg['armRestOpenDeg'] + self.cfg['armFlapDeg']) - 1e-12)

    def test_loop_and_left_right_mirror(self):
        a, b = motion.waddle_pose(0.0, self.cfg), motion.waddle_pose(1.0, self.cfg)
        for k in ('hipsRoll', 'bob', 'armAbduct'):
            self.assertAlmostEqual(a[k], b[k], places=9)
        np.testing.assert_allclose(a['thigh'], b['thigh'], atol=1e-9)
        for p in (0.1, 0.2, 0.37):
            x, y = motion.waddle_pose(p, self.cfg), motion.waddle_pose(p + 0.5, self.cfg)
            self.assertAlmostEqual(x['hipsRoll'], -y['hipsRoll'], places=9)
            self.assertAlmostEqual(x['thigh'][0], y['thigh'][1], places=9)
            self.assertAlmostEqual(x['knee'][0], y['knee'][1], places=9)
            self.assertAlmostEqual(x['bob'], y['bob'], places=9)

    def test_bob_lands_on_each_contact(self):
        bobs = np.array([p['bob'] for p in self.poses()])
        self.assertGreaterEqual(bobs.min(), 0.0)
        self.assertAlmostEqual(motion.waddle_pose(0.0, self.cfg)['bob'], 0.0)
        self.assertAlmostEqual(motion.waddle_pose(0.5, self.cfg)['bob'], 0.0)
        self.assertAlmostEqual(motion.waddle_pose(0.25, self.cfg)['bob'], self.cfg['bobHeight'])

    def test_every_value_has_a_korean_comment(self):
        src = open(os.path.join(HERE, 'studio', 'config.py'), encoding='utf-8').read()
        block = src[src.index('WADDLE = {'):]
        block = block[:block.index('\n}')]
        lines = [ln for ln in block.splitlines()[1:] if re.match(r"\s+'\w+':", ln)]
        self.assertEqual(len(lines), len(self.cfg))
        for ln in lines:
            self.assertRegex(ln.split('#', 1)[1] if '#' in ln else '', '[가-힣]', ln)


# ---------------------------------------------------------------------------------------------------------------
# part label map + recolour
# ---------------------------------------------------------------------------------------------------------------


def quad_grid(n: int) -> list[list[int]]:
    return [[r * (n + 1) + c, r * (n + 1) + c + 1, (r + 1) * (n + 1) + c + 1, (r + 1) * (n + 1) + c]
            for r in range(n) for c in range(n)]


class PartMap(unittest.TestCase):
    def test_nearest_part_label(self):
        parts = np.array([[0, 0, 0], [0, 0, 1], [1, 0, 0]], np.float64)
        labs = np.array([3, 9, 12])
        lab, d = partmap.label_points(np.array([[0.1, 0, 0.9], [0.8, 0.1, 0], [0, 0, -0.2]]), parts, labs)
        np.testing.assert_array_equal(lab, [9, 12, 3])
        np.testing.assert_allclose(d, [math.hypot(0.1, 0.1), math.hypot(0.2, 0.1), 0.2])

    def test_face_adjacency(self):
        adj = partmap.face_adjacency(quad_grid(2))
        np.testing.assert_array_equal(adj, [[0, 1], [0, 2], [1, 3], [2, 3]])

    def test_smoothing_removes_islands_keeps_regions(self):
        n = 10
        faces = quad_grid(n)
        lab = np.array([0 if (i % n) < n // 2 else 1 for i in range(n * n)], np.int32)
        noisy = lab.copy()
        noisy[3 * n + 2] = 2  # a lone mislabelled face inside part 0
        noisy[6 * n + 8] = 0  # and one of part 0 inside part 1
        frozen = noisy.copy()
        adj = partmap.face_adjacency(faces)
        out = partmap.smooth_labels(noisy, adj, config.PART_SMOOTH_ITER, n_labels=3)
        np.testing.assert_array_equal(noisy, frozen)
        np.testing.assert_array_equal(out, lab)  # islands gone, the straight border kept
        np.testing.assert_array_equal(out, partmap.smooth_labels(noisy, adj, config.PART_SMOOTH_ITER, n_labels=3))

    def test_colorize_keeps_painted_shading(self):
        rgb = np.array([[0.2, 0.2, 0.2], [0.4, 0.4, 0.4]])
        target = (0.22, 0.42, 0.70)  # x 4/3 at the brighter texel stays under 1 (no clamp)
        out = partmap.colorize(rgb, target, ref_lum=0.3)
        np.testing.assert_allclose(out.mean(0), target, atol=1e-12)  # the region's mean becomes the target
        np.testing.assert_allclose(out[1], 2 * out[0], atol=1e-12)  # folds / shading ratio kept
        self.assertLessEqual(partmap.colorize(np.ones((1, 3)), (0.9, 0.9, 0.9), 0.2).max(), 1.0)

    def test_groups_and_variants(self):
        seen = {}
        for g, labels in config.PART_GROUPS.items():
            for k in labels:
                self.assertTrue(0 <= k < 18)
                self.assertNotIn(k, seen, f'label {k} in {g} and {seen.get(k)}')
                seen[k] = g
        self.assertEqual(len(config.COLOR_VARIANTS['scarf']), 3)
        self.assertEqual(len(config.COLOR_VARIANTS['helmet']), 3)
        for kind in ('scarf', 'helmet'):
            cols = [c for _k, _label, c in config.COLOR_VARIANTS[kind]]
            self.assertEqual(len(set(cols)), 3)
            for _k, label, _c in config.COLOR_VARIANTS[kind]:
                self.assertRegex(label, '[가-힣]')


# ---------------------------------------------------------------------------------------------------------------
# night readability fill
# ---------------------------------------------------------------------------------------------------------------


def fake_passes(rng: np.random.Generator, h: int = 64, w: int = 48) -> dict[str, np.ndarray]:
    a = np.zeros((h, w, 4), np.float32)
    yy, xx = np.mgrid[0:h, 0:w]
    inside = ((yy - h / 2) / (h * 0.4)) ** 2 + ((xx - w / 2) / (w * 0.4)) ** 2 < 1
    a[..., :] = inside[..., None]
    n = rng.normal(size=(h, w, 3)).astype(np.float32)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return {
        'Alpha': a,
        'DiffCol': rng.uniform(0, 0.8, (h, w, 4)).astype(np.float32) * a,
        'AO': rng.uniform(0.5, 1, (h, w, 4)).astype(np.float32) * a,
        'Normal': np.concatenate([n, np.ones((h, w, 1), np.float32)], -1) * a,
        'Depth': np.where(inside, 50.0, 1e6)[..., None].astype(np.float32),
        'mask': rng.uniform(0.5, 1, (h, w, 4)).astype(np.float32) * a,
        'DiffDir': rng.uniform(0, 0.4, (h, w, 4)).astype(np.float32) * a,
        'GlossDir': rng.uniform(0, 0.6, (h, w, 4)).astype(np.float32) * a,
    }


class NightFill(unittest.TestCase):
    def setUp(self):
        self.p = fake_passes(np.random.default_rng(7))
        self.lights = [{'diff': self.p['DiffDir'], 'gloss': self.p['GlossDir'], 'norm': sun_norm(1.0),
                        'colour': (0.08, 0.10, 0.19), 'spec': (0.3, 0.38, 0.6)}]
        self.kw = dict(ambient=(0.14, 0.18, 0.33), rim_colour=(0.3, 0.42, 0.72), rough_median=0.5, downsample=False)

    def test_noon_is_the_pr45_scene_without_fill(self):
        noon = config.LIGHT_SCENES['noon']
        self.assertEqual(noon, NOON_V1)
        self.assertNotIn('fill', noon)
        self.assertNotIn('figure', noon)

    def test_no_fill_develops_exactly_as_before(self):
        a = develop_figure(self.p, self.lights, **self.kw)['rgba']
        b = develop_figure(self.p, self.lights, fill=None, **self.kw)['rgba']
        np.testing.assert_array_equal(a, b)
        dark = dict(config.LIGHT_SCENES['nightLamp']['fill'], colour=(0.0, 0.0, 0.0))
        np.testing.assert_array_equal(a, develop_figure(self.p, self.lights, fill=dark, **self.kw)['rgba'])

    def test_fill_only_lightens_surfaces_facing_it(self):
        fill = config.LIGHT_SCENES['nightLamp']['fill']
        frozen = {k: v.copy() for k, v in self.p.items()}
        a = develop_figure(self.p, self.lights, **self.kw)['rgba']
        b = develop_figure(self.p, self.lights, fill=fill, **self.kw)['rgba']
        for k in self.p:
            np.testing.assert_array_equal(self.p[k], frozen[k])
        inside = self.p['Alpha'][..., 0] > 0.5
        n = self.p['Normal'][..., :3]
        term = fill_term(n / np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-6),
                         config.UNIT_PORTRAIT_ELEVATION_DEG, fill)
        self.assertTrue(np.all(b[..., :3] >= a[..., :3] - 1e-6))
        away = inside & (term == 0.0)
        facing = inside & (term > 0.5)
        self.assertGreater(away.sum(), 50)
        np.testing.assert_array_equal(a[away], b[away])
        self.assertGreater(float((b[facing, :3] - a[facing, :3]).mean()), 0.02)

    def test_fill_direction(self):
        e = config.UNIT_PORTRAIT_ELEVATION_DEG
        np.testing.assert_allclose(fill_dir(e, 0.0, 0.0), [0.0, -math.cos(math.radians(e)), math.sin(math.radians(e))],
                                   atol=1e-6)
        self.assertGreater(fill_dir(e, 0.0, 30.0)[0], 0.0)  # rightDeg > 0 turns toward +x
        self.assertLess(fill_dir(e, -8.0, 0.0)[2], fill_dir(e, 0.0, 0.0)[2])  # upDeg < 0 lowers it

    def test_night_scenes_carry_the_fix(self):
        for name in ('nightLamp', 'rimOnly'):
            s = config.LIGHT_SCENES[name]
            self.assertEqual(set(s['fill']), {'colour', 'upDeg', 'rightDeg', 'lo', 'hi'})
            self.assertLess(s['fill']['lo'], s['fill']['hi'])
        self.assertTrue(set(config.LIGHT_SCENES['rimOnly']['figure']) <= set(config.FIGURE_DEVELOP))


# ---------------------------------------------------------------------------------------------------------------
# bpy: the real Tripo exports
# ---------------------------------------------------------------------------------------------------------------


class AposeIntake(unittest.TestCase):
    """ingest_tex on the A-pose glb: face-safe decimation, height = otterA's, feet on the origin, textures kept."""

    @classmethod
    def setUpClass(cls):
        need_bpy()

    def test_intake(self):
        import ingest_tex
        with tempfile.TemporaryDirectory(prefix='chb2_test_') as tmp:
            rep = ingest_tex.ingest_textured(os.path.join(IMG3D, 'otter_tripo_h35_apose.glb'), 'probeApose', 1.25,
                                             out_dir=tmp)
        self.assertGreater(rep['facesIn'], ingest_tex.FACE_SAFE_MIN_FACES)
        self.assertGreaterEqual(rep['facesOut'], int(ingest_tex.FACE_SAFE_MIN_FACES * 0.98))
        self.assertLessEqual(rep['facesOut'], ingest_tex.FACE_SAFE_MIN_FACES + 2)
        self.assertAlmostEqual(rep['extentTiles'][2], 1.25, delta=0.002)  # decimation may nudge the top vertex
        self.assertEqual(set(rep['textures']), {'base', 'rm', 'normal'})


def import_rig():
    """The swagger glb in a fresh scene -> (armature, its action, the skinned mesh), as prepare_rig starts."""
    import addon_utils
    import bpy
    bpy.ops.wm.read_factory_settings(use_empty=True)
    addon_utils.enable('io_scene_gltf2', default_set=True)
    bpy.ops.import_scene.gltf(filepath=os.path.join(IMG3D, 'otter_tripo_h35_apose_swagger.glb'))
    arm = next(o for o in bpy.context.scene.objects if o.type == 'ARMATURE')
    mesh = next(o for o in bpy.context.scene.objects
                if o.type == 'MESH' and any(m.type == 'ARMATURE' for m in o.modifiers))
    return arm, arm.animation_data.action, mesh


class SwaggerInPlace(unittest.TestCase):
    """make_in_place on the real swagger clip, twice: same cycle, same keys, the loop closed, the height untouched."""

    @classmethod
    def setUpClass(cls):
        need_bpy()

    def test_in_place_twice(self):
        import bpy
        import character_b2 as c2
        runs = []
        for _ in range(2):
            arm, action, _mesh = import_rig()
            sc = bpy.context.scene
            z_before = []
            for fr in (50, 60, 70):
                sc.frame_set(fr)
                z_before.append(float((arm.matrix_world @ arm.pose.bones[c2.B + 'Hips'].head)[2]))
            rep = {}
            c2.make_in_place(arm, action, rep)
            sw = rep['swagger']
            t0, P = sw['cycleStart'], sw['period']
            hips = []
            for fr in range(t0, t0 + P + 1):
                sc.frame_set(fr)
                hips.append(np.array(arm.matrix_world @ arm.pose.bones[c2.B + 'Hips'].head))
            hips = np.array(hips)
            z_after = []
            for fr in (50, 60, 70):
                sc.frame_set(fr)
                z_after.append(float((arm.matrix_world @ arm.pose.bones[c2.B + 'Hips'].head)[2]))
            keys = [tuple(kp.co) for fc in action.fcurves if fc.data_path.endswith('Hips"].location')
                    for kp in fc.keyframe_points]
            runs.append((json.dumps(sw, sort_keys=True), keys))
            self.assertGreater(sw['hipsTravelBefore'], 0.4)  # Tripo's clip walks off
            self.assertTrue(20 <= P <= 40)
            self.assertLess(sw['cycleDriftAfter'], 1e-4)
            self.assertLess(np.linalg.norm(hips[-1, :2] - hips[0, :2]), 1e-4)
            self.assertGreater(np.ptp(hips[:, 0]), 1e-3)  # the side sway is kept
            np.testing.assert_allclose(z_after, z_before, atol=1e-6)  # vertical never touched
            self.assertEqual(action.name, 'swaggerInPlace')
        self.assertEqual(runs[0][0], runs[1][0])
        self.assertEqual(runs[0][1], runs[1][1])


class LabelMapOnModel(unittest.TestCase):
    """part_labels on the rig's own mesh (decimated like prepare_rig), twice: the same face labels."""

    @classmethod
    def setUpClass(cls):
        need_bpy()

    def test_labels_twice(self):
        import bpy
        import character_b2 as c2
        outs = []
        for _ in range(2):
            _arm, _action, mesh = import_rig()
            bpy.ops.object.select_all(action='DESELECT')
            bpy.context.view_layer.objects.active = mesh
            mesh.select_set(True)
            mod = mesh.modifiers.new('decimate', 'DECIMATE')
            mod.ratio = 0.2
            bpy.ops.object.modifier_move_to_index(modifier=mod.name, index=0)
            bpy.ops.object.modifier_apply(modifier=mod.name)
            rep = c2.part_labels(mesh, os.path.join(IMG3D, 'otter_tripo_h35_apose_parts.glb'))
            lab = np.empty(len(mesh.data.polygons), np.float32)
            mesh.data.attributes['part'].data.foreach_get('value', lab)
            co = c2.world_co(mesh)
            cent = np.array([co[list(p.vertices)].mean(0) for p in mesh.data.polygons])
            outs.append((lab, rep, cent))
        np.testing.assert_array_equal(outs[0][0], outs[1][0])
        self.assertEqual(outs[0][1], outs[1][1])
        lab, rep, cent = outs[0]
        self.assertLess(rep['partDistP99'], 0.02)  # the parts lie on the same surface (height 1.0)
        counts = np.bincount(lab.astype(int), minlength=18)
        for g, labels in config.PART_GROUPS.items():
            self.assertGreater(sum(int(counts[k]) for k in labels), 0, g)

        def mean_z(group):
            return float(cent[np.isin(lab.astype(int), config.PART_GROUPS[group]), 2].mean())
        self.assertGreater(mean_z('helmet'), mean_z('face'))  # helmet over the face over the scarf over the body
        self.assertGreater(mean_z('face'), mean_z('scarf'))
        self.assertGreater(mean_z('scarf'), mean_z('body'))


if __name__ == '__main__':
    unittest.main()
