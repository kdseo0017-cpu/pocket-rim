"""
Path B experiment tests ([실험, 머지 안 함]): texture-keeping intake normalisation (ingest_tex.py) and the figure
develop (studio/figure.py) — normalisation, determinism, no input mutation, and the noon light = the studio toon light.
The bpy round trip runs only where bpy imports (the art venv).  Run:
    tools/art/.venv/bin/python -m unittest discover -s tools/art/tests
"""

from __future__ import annotations

import json
import math
import os
import sys
import tempfile
import unittest

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import ingest_tex  # noqa: E402
from studio import config  # noqa: E402
from studio.develop import toon_light  # noqa: E402
from studio.figure import (develop_figure, eye_texels, figure_light, gloss_mask, highlight, point_norm,  # noqa: E402
                           sun_norm)


def otter_cloud(rng: np.random.Generator) -> np.ndarray:
    """A +z-up cloud like the Tripo otters: feet on the ground in front (y < 0), a tail resting behind (y > 0)."""
    feet = np.column_stack([rng.uniform(-0.2, 0.2, 600), rng.uniform(-0.28, 0.0, 600), rng.uniform(0, 0.01, 600)])
    tail = np.column_stack([rng.uniform(-0.05, 0.05, 150), rng.uniform(0.15, 0.40, 150), rng.uniform(0, 0.01, 150)])
    body = np.column_stack([rng.uniform(-0.3, 0.3, 2000), rng.uniform(-0.3, 0.3, 2000), rng.uniform(0.05, 1.0, 2000)])
    return np.concatenate([feet, tail, body]) + np.array([0.3, -0.1, 2.0])


class FootPoint(unittest.TestCase):
    def setUp(self):
        self.co = otter_cloud(np.random.default_rng(1))

    def test_bbox_mode_is_ingest_rule(self):
        lo, hi = self.co.min(0), self.co.max(0)
        f = ingest_tex.foot_point(self.co, 'bbox')
        np.testing.assert_allclose(f, [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, lo[2]])

    def test_feet_mode_ignores_the_resting_tail(self):
        f = ingest_tex.foot_point(self.co, 'feet')
        # the feet cluster is centred at y = -0.14 (+ the -0.1 offset); the bbox centre sits behind it
        self.assertAlmostEqual(f[1], -0.14 - 0.1, delta=0.02)
        self.assertLess(f[1], ingest_tex.foot_point(self.co, 'bbox')[1] - 0.05)
        self.assertAlmostEqual(f[2], self.co[:, 2].min())

    def test_unknown_mode(self):
        with self.assertRaises(ValueError):
            ingest_tex.foot_point(self.co, 'centroid')


class Normalise(unittest.TestCase):
    def test_height_origin_uniform_scale(self):
        co = otter_cloud(np.random.default_rng(2))
        out, info = ingest_tex.normalise_points(co, 1.0627, 'feet')
        self.assertAlmostEqual(out[:, 2].min(), 0.0)
        self.assertAlmostEqual(out[:, 2].max(), 1.0627)
        np.testing.assert_allclose(ingest_tex.foot_point(out, 'feet')[:2], [0.0, 0.0], atol=1e-9)
        # uniform: every extent scales by the same factor
        np.testing.assert_allclose(out.max(0) - out.min(0), (co.max(0) - co.min(0)) * info['scale'])

    def test_input_untouched_and_deterministic(self):
        co = otter_cloud(np.random.default_rng(3))
        before = co.copy()
        a, ia = ingest_tex.normalise_points(co, 1.0)
        b, ib = ingest_tex.normalise_points(co, 1.0)
        np.testing.assert_array_equal(co, before)
        np.testing.assert_array_equal(a, b)
        self.assertEqual(ia, ib)

    def test_decimate_floor(self):
        floor = ingest_tex.FACE_SAFE_MIN_FACES
        self.assertEqual(ingest_tex.decimate_ratio(floor - 1, 1000), 1.0)
        self.assertAlmostEqual(ingest_tex.decimate_ratio(4 * floor, 1000), 0.25)  # budget below the floor -> floor
        self.assertAlmostEqual(ingest_tex.decimate_ratio(4 * floor, 2 * floor), 0.5)
        self.assertAlmostEqual(ingest_tex.decimate_ratio(100, 10, floor=20), 0.2)


def fake_passes(rng: np.random.Generator, h: int = 64, w: int = 48) -> dict[str, np.ndarray]:
    a = np.zeros((h, w, 4), np.float32)
    yy, xx = np.mgrid[0:h, 0:w]
    inside = ((yy - h / 2) / (h * 0.4)) ** 2 + ((xx - w / 2) / (w * 0.4)) ** 2 < 1
    a[..., :] = inside[..., None]
    n = rng.normal(size=(h, w, 3)).astype(np.float32)
    n[..., 2] = np.abs(n[..., 2])
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    p = {
        'Alpha': a,
        'DiffCol': rng.uniform(0, 1, (h, w, 4)).astype(np.float32) * a,
        'AO': rng.uniform(0.5, 1, (h, w, 4)).astype(np.float32) * a,
        'Normal': np.concatenate([n, np.ones((h, w, 1), np.float32)], -1) * a,
        'Depth': np.where(inside, 50.0, 1e6)[..., None].astype(np.float32),
        'mask': rng.uniform(0, 1, (h, w, 4)).astype(np.float32) * a,
        'DiffDir': rng.uniform(0, 0.4, (h, w, 4)).astype(np.float32) * a,
        'GlossDir': rng.uniform(0, 0.6, (h, w, 4)).astype(np.float32) * a,
    }
    return p


class FigureDevelop(unittest.TestCase):
    def test_noon_light_is_the_studio_toon_light(self):
        """One light with ambient = shadowMul and colour = litMul - shadowMul reproduces develop.toon_light."""
        d = config.DEVELOP
        fig = dict(config.FIGURE_DEVELOP, bandSoft=d['bandSoft'], aoStrength=d['aoStrength'])
        sun = np.linspace(0, 1.2, 50, dtype=np.float32).reshape(5, 10)
        ao = np.linspace(0.3, 1.0, 50, dtype=np.float32).reshape(5, 10)
        colour = tuple(np.subtract(d['litMul'], d['shadowMul']))
        np.testing.assert_allclose(figure_light([(sun, colour)], d['shadowMul'], ao, fig), toon_light(sun, ao, d),
                                   atol=1e-6)

    def test_noon_scene_matches_that_split(self):
        d = config.DEVELOP
        noon = config.LIGHT_SCENES['noon']
        np.testing.assert_allclose(noon['ambient'], d['shadowMul'])
        np.testing.assert_allclose(np.add(noon['ambient'], noon['lights'][0]['colour']), d['litMul'], atol=1e-6)

    def test_gloss_only_on_smooth_texels(self):
        f = config.FIGURE_DEVELOP
        rel = np.array([[f['specMaskLo'] * 0.5, f['specMaskHi'] * 1.5]], np.float32)
        self.assertEqual(gloss_mask(rel, f)[0, 0], 1.0)
        self.assertEqual(gloss_mask(rel, f)[0, 1], 0.0)
        hl = highlight(np.full(rel.shape, 10.0, np.float32), rel, np.ones(rel.shape, np.float32), f, 256.0)
        self.assertGreater(hl[0, 0], 0.99)
        self.assertEqual(hl[0, 1], 0.0)

    def test_sparkle_grows_only_on_eye_texels(self):
        f = config.FIGURE_DEVELOP
        rel = np.full((41, 41), f['sparkleRel'] * 0.5, np.float32)
        gloss = np.zeros_like(rel)
        gloss[20, 10] = gloss[20, 30] = 10.0
        gloss[20, 18] = 10.0  # near the eye edge: its sparkle must not cross into the lens
        eyes = np.zeros(rel.shape, bool)
        eyes[:, :20] = True  # left half: an eye; right half: a smooth but bright goggle lens
        hl = highlight(gloss, rel, np.ones_like(rel), f, 256.0, eyes)
        r = f['sparkleTiles'] * 256.0
        self.assertGreater((hl[:, :20] > 0.5).sum(), math.pi * (r - 1) ** 2 / 2)  # grown, clipped at the eye edge
        self.assertEqual(int((hl[:, 20:] > 0.5).sum()), 1)
        self.assertEqual(float(hl[20, 20:22].max()), 0.0)  # nothing spills past the eye

    def test_eye_texels_need_dark_and_smooth(self):
        f = config.FIGURE_DEVELOP
        rel = np.array([[0.1, 0.1, 1.0]], np.float32)
        alb = np.array([[[0.05, 0.04, 0.03], [0.6, 0.6, 0.6], [0.05, 0.04, 0.03]]], np.float32)
        np.testing.assert_array_equal(eye_texels(rel, alb, f), [[True, False, False]])

    def test_deterministic_and_inputs_untouched(self):
        p = fake_passes(np.random.default_rng(4))
        frozen = {k: v.copy() for k, v in p.items()}
        lights = [{'diff': p['DiffDir'], 'gloss': p['GlossDir'], 'norm': sun_norm(1.0), 'colour': (0.4, 0.4, 0.2),
                   'spec': (1, 1, 1)}]
        kw = dict(ambient=(0.6, 0.6, 0.7), rim_colour=(1, 0.9, 0.8), rough_median=0.5)
        a = develop_figure(p, lights, **kw)
        b = develop_figure(p, lights, **kw)
        np.testing.assert_array_equal(a['rgba'], b['rgba'])
        for k in p:
            np.testing.assert_array_equal(p[k], frozen[k])
        self.assertEqual(a['rgba'].shape, (64 // config.DEV_SCALE, 48 // config.DEV_SCALE, 4))
        self.assertEqual(develop_figure(p, lights, downsample=False, **kw)['rgba'].shape, (64, 48, 4))

    def test_term_normalisers(self):
        self.assertAlmostEqual(sun_norm(1.0), config.SUN_NORM)
        # Cycles point light: DiffDir = P cos / (4 pi^2 d^2) -> 1 at the reference distance
        P, d = 10.0, 0.85
        self.assertAlmostEqual(P / (4 * math.pi ** 2 * d ** 2) * point_norm(P, d), 1.0)


class IngestRoundTrip(unittest.TestCase):
    """bpy: a textured glb -> ingest_textured twice -> the same normalised mesh and report (determinism)."""

    @classmethod
    def setUpClass(cls):
        try:
            import bpy  # noqa: F401
        except ImportError:
            raise unittest.SkipTest('bpy not available (run with tools/art/.venv/bin/python)')

    def _glb(self, tmp: str) -> str:
        import addon_utils
        import bpy
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.ops.mesh.primitive_uv_sphere_add(radius=0.5, location=(0.2, 0.1, 1.5), segments=24, ring_count=12)
        obj = bpy.context.active_object
        img = bpy.data.images.new('base', 16, 16)
        img.pixels.foreach_set(np.tile([0.8, 0.4, 0.2, 1.0], 256).astype(np.float32))
        mat = bpy.data.materials.new('m')
        mat.use_nodes = True
        tex = mat.node_tree.nodes.new('ShaderNodeTexImage')
        tex.image = img
        mat.node_tree.links.new(tex.outputs['Color'], mat.node_tree.nodes['Principled BSDF'].inputs['Base Color'])
        obj.data.materials.append(mat)
        img.filepath_raw = os.path.join(tmp, 'base.png')
        img.file_format = 'PNG'
        img.save()
        addon_utils.enable('io_scene_gltf2', default_set=True)
        path = os.path.join(tmp, 'sphere.glb')
        bpy.ops.export_scene.gltf(filepath=path, export_format='GLB')
        return path

    def test_twice_identical(self):
        import bpy
        tmp = tempfile.mkdtemp(prefix='ingest_tex_test_')
        glb = self._glb(tmp)
        outs = []
        for run in range(2):
            out = os.path.join(tmp, f'run{run}')
            rep = ingest_tex.ingest_textured(glb, 'probe', 1.25, 'feet', out_dir=out)
            with bpy.data.libraries.load(rep['path'], link=False) as (src, dst):
                dst.objects = list(src.objects)
            me = dst.objects[0].data
            co = np.empty(len(me.vertices) * 3)
            me.vertices.foreach_get('co', co)
            rep.pop('path')
            outs.append((co, json.dumps(rep, sort_keys=True), dict(dst.objects[0].items())))
        np.testing.assert_array_equal(outs[0][0], outs[1][0])
        self.assertEqual(outs[0][1], outs[1][1])
        co = outs[0][0].reshape(-1, 3)
        self.assertAlmostEqual(co[:, 2].min(), 0.0, places=5)
        self.assertAlmostEqual(co[:, 2].max(), 1.25, places=5)
        rep = json.loads(outs[0][1])
        self.assertEqual(rep['textures'], {'base': 'probe_base'})
        self.assertEqual(outs[0][2].get('tex_base'), 'probe_base')


if __name__ == '__main__':
    unittest.main()
