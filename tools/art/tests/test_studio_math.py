"""
Pure-math tests for the photo studio (no Blender): oblique projection, pixel-snapped frames, render setup, area
resampling, toon light, kit masks.  Run:  tools/art/.venv/bin/python -m unittest discover -s tools/art/tests
"""

from __future__ import annotations

import math
import os
import sys
import unittest

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from studio import config  # noqa: E402
from studio.develop import box_down, crease_lines, outline_alpha, toon_light  # noqa: E402
from studio.kit_layout import kit_masks, showcase_tiles  # noqa: E402
from studio.oblique import (area_weights, frame_from_points, project, render_setup, resample, shadow_points,  # noqa: E402
                            snap_frame, sun_vector, vscale)


class ObliqueProjection(unittest.TestCase):
    def test_ground_stays_square(self):
        for theta in config.ANGLES:
            # a unit square on the ground projects to a unit square (the game Projection is unchanged)
            u0, v0 = project('oblique', theta, 0, 0, 0)
            u1, v1 = project('oblique', theta, 1, 1, 0)
            self.assertAlmostEqual(u1 - u0, 1.0)
            self.assertAlmostEqual(v1 - v0, 1.0)

    def test_height_rises_cot_theta(self):
        for theta in config.ANGLES:
            _, v = project('oblique', theta, 0, 0, 1)
            self.assertAlmostEqual(v, 1 / math.tan(math.radians(theta)))

    def test_ortho_is_the_camera_plane(self):
        t = 45
        _, v = project('ortho', t, 0, 2, 1)
        self.assertAlmostEqual(v, 2 * math.sin(math.radians(t)) + math.cos(math.radians(t)))
        self.assertAlmostEqual(vscale('oblique', 60), math.sin(math.radians(60)))
        self.assertEqual(vscale('ortho', 60), 1.0)

    def test_cavalier_distortion_numbers(self):
        # README finding: a sphere's vertical stretch on the oblique grid is 1 / sin(theta)
        self.assertAlmostEqual(1 / math.sin(math.radians(60)), 1.1547, places=4)
        self.assertAlmostEqual(1 / math.sin(math.radians(45)), 1.4142, places=4)


class Frames(unittest.TestCase):
    def test_snap_puts_anchor_on_integer_pixel(self):
        f = snap_frame(-0.503, 0.511, -0.27, 0.9, 128)
        ax, ay = f.anchor_px
        self.assertAlmostEqual(ax, -f.u0 * 128)
        self.assertAlmostEqual(ay, f.v1 * 128)
        self.assertLessEqual(f.u0, -0.503)
        self.assertGreaterEqual(f.u1, 0.511)

    def test_frame_from_points_covers_points(self):
        pts = [(-0.5, -0.5, 0), (0.5, 0.5, 0.85)]
        f = frame_from_points('oblique', 60, pts, 128)
        for p in pts:
            u, v = project('oblique', 60, *p)
            self.assertTrue(f.u0 <= u <= f.u1 and f.v0 <= v <= f.v1)

    def test_render_setup_squeeze(self):
        f = snap_frame(-0.5, 0.5, -0.5, 1.0, 128)
        for theta in config.ANGLES:
            s = render_setup('oblique', theta, f, 2)
            # vertical: exactly ss px per master px; horizontal: squeezed by sin(theta)
            self.assertEqual(s.res_y, int(round(1.5 * 128 * 2)))
            self.assertAlmostEqual(s.px_per_cam, 2 * 128 / math.sin(math.radians(theta)))
            self.assertGreaterEqual(s.res_x / s.px_per_cam, 1.0 - 1e-9)

    def test_shadow_points_land_on_ground(self):
        to_sun = sun_vector(config.SUN_AZIMUTH_DEG, config.SUN_ELEVATION_DEG)
        (x, y, z), = shadow_points([(0, 0, 1)], to_sun)
        self.assertAlmostEqual(z, 0.0)
        # shadows fall away from the sun (west / south-west: left-down on screen)
        self.assertLess(x, 0)
        self.assertLess(y, 0)


class Resampling(unittest.TestCase):
    def test_area_weights_rows_sum_to_one(self):
        w = area_weights(10, 23, 2.3)
        np.testing.assert_allclose(w.sum(axis=1), 1.0, atol=1e-9)

    def test_resample_conserves_mean(self):
        rng = np.random.default_rng(0)
        img = rng.random((40, 46, 2)).astype(np.float32)
        out = resample(img, 20, 20, 2.3, 2.0)
        self.assertAlmostEqual(float(out.mean()), float(img.mean()), places=2)

    def test_box_down(self):
        img = np.arange(16, dtype=np.float32).reshape(4, 4)
        np.testing.assert_allclose(box_down(img, 2), [[2.5, 4.5], [10.5, 12.5]])


class Develop(unittest.TestCase):
    def test_toon_light_is_monotonic_and_banded(self):
        sun = np.linspace(0, 1, 200, dtype=np.float32)
        light = toon_light(sun, np.ones_like(sun))
        lum = light.mean(axis=-1)
        self.assertTrue(np.all(np.diff(lum) >= -1e-6))
        np.testing.assert_allclose(light[0], config.DEVELOP['shadowMul'], atol=1e-5)
        np.testing.assert_allclose(light[-1], config.DEVELOP['litMul'], atol=1e-5)

    def test_crease_lines_find_a_fold(self):
        n = np.zeros((8, 8, 3), dtype=np.float32)
        n[:, :4] = (0, 0, 1)
        n[:, 4:] = (0, -1, 0)
        lines = crease_lines(n, np.full((8, 8), 60.0, np.float32), np.ones((8, 8), bool))
        self.assertTrue(lines[:, 3].all() and lines[:, 4].all())
        self.assertFalse(lines[:, 0].any())

    def test_outline_outside_only(self):
        u = np.zeros((20, 20), bool)
        u[8:12, 8:12] = True
        oa = outline_alpha(u, 3.0)
        self.assertEqual(float(oa[u].max()), 0.0)
        self.assertGreater(float(oa[7, 10]), 0.9)
        self.assertEqual(float(oa[0, 0]), 0.0)


class KitMasks(unittest.TestCase):
    def test_showcase_covers_all_16_masks(self):
        m = kit_masks({'wall': showcase_tiles()}, {})
        self.assertEqual(sorted({v[1] for v in m.values()}), list(range(16)))

    def test_defence_family_connects_across_kinds(self):
        m = kit_masks({'sandbag': [(0, 0)], 'barricade': [(0, 1)], 'firingPlatform': [(1, 0)]},
                      {'sandbag': 'defence', 'barricade': 'defence', 'firingPlatform': 'platform'})
        self.assertEqual(m[(0, 0)][1], 4)          # S only (the platform to the east is another family)
        self.assertEqual(m[(0, 0)][2], {4: 'barricade'})
        self.assertEqual(m[(0, 1)][1], 1)


if __name__ == '__main__':
    unittest.main()
